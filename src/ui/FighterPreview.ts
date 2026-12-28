import * as THREE from 'three';
import { CharacterRig } from '../model/CharacterRig';
import {
  getFighterDef,
  type FighterSlug,
} from '../model/fighterRegistry';

export type PreviewAccent = 'tide' | 'ember';

/**
 * Small WebGL portrait for char select dossiers.
 * Canvas survives CharSelect re-renders by re-mounting into a host slot.
 */
export class FighterPreview {
  readonly canvas = document.createElement('canvas');
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly timer = new THREE.Timer();

  private host: HTMLElement | null = null;
  private statusEl: HTMLElement | null = null;
  private rig: CharacterRig | null = null;
  private slug: FighterSlug | null = null;
  private loadGen = 0;
  private raf = 0;
  private running = false;
  private yaw = 0;
  /**
   * Root Y facing the dossier camera. Rival (ember) value looks head-on;
   * player (tide) uses the same — the old mirror flip (-0.35) left models
   * looking off-camera on the you-side plate.
   */
  private readonly baseYaw = 0.35;
  private ro: ResizeObserver | null = null;
  /** Host currently observed by ResizeObserver (rebind on remount). */
  private roHost: HTMLElement | null = null;

  constructor(accent: PreviewAccent) {
    this.canvas.className = 'cs-preview-canvas';
    this.canvas.setAttribute('aria-hidden', 'true');

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'low-power',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.setClearColor(0x000000, 0);

    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 40);
    // 3/4 full-body for 1:1 plates — mirrored per side
    const side = accent === 'tide' ? 1 : -1;
    this.camera.position.set(side * 1.1, 1.05, 4);
    this.camera.lookAt(0, 0.9, 0);

    const hemi = new THREE.HemisphereLight(0xc8d8f0, 0x1a1218, 0.55);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(
      accent === 'tide' ? 0xa8f0e8 : 0xffc8b8,
      1.15
    );
    key.position.set(side * 2.2, 3.5, 2.5);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(
      accent === 'tide' ? 0x5ec8c0 : 0xd46a5c,
      0.55
    );
    rim.position.set(side * -2.5, 1.8, -1.5);
    this.scene.add(rim);
  }

  /** Attach canvas into a dossier preview stage (after CharSelect re-render). */
  mount(host: HTMLElement, statusEl?: HTMLElement | null): void {
    this.host = host;
    this.statusEl = statusEl ?? host.querySelector('.cs-preview-status');
    if (this.canvas.parentElement !== host) {
      host.appendChild(this.canvas);
    }
    // Rebind RO when shell rebuilds a new host node (m8)
    if (this.roHost !== host) {
      this.ro?.disconnect();
      this.ro = new ResizeObserver(() => this.resize());
      this.ro.observe(host);
      this.roHost = host;
    }
    this.resize();
    this.start();
  }

  async show(slug: FighterSlug): Promise<void> {
    if (this.slug === slug && this.rig?.isLoaded) {
      this.setStatus('');
      return;
    }
    const gen = ++this.loadGen;
    this.slug = slug;
    this.setStatus('Summoning…');

    const def = getFighterDef(slug);
    if (!def) {
      this.setStatus('Unknown fighter');
      return;
    }
    const next = new CharacterRig(def);
    try {
      await next.load(def, { idleOnly: true });
    } catch (err) {
      console.warn('preview load failed', slug, err);
      next.dispose();
      if (gen === this.loadGen) this.setStatus('Preview failed');
      return;
    }
    if (gen !== this.loadGen) {
      next.dispose();
      return;
    }

    if (this.rig) {
      this.scene.remove(this.rig.root);
      this.rig.dispose();
    }
    this.rig = next;
    // Head-on toward viewer — same yaw as rival (ember) preview; do not
    // mirror-flip the player (tide) side or they face off-camera.
    next.root.rotation.y = this.baseYaw;
    this.scene.add(next.root);
    if (next.hasClip('Idle')) {
      next.applyClip({ key: 'Idle', loop: true, blend: 0, timeScale: 1 });
    }
    this.setStatus('');
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.timer.connect(document);
    this.timer.reset();
    const tick = (now: number) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(tick);
      this.timer.update(now);
      const dt = Math.min(this.timer.getDelta(), 0.05);
      // Slow turntable — reads as a living card portrait
      this.yaw += dt * 0.35;
      if (this.rig) {
        this.rig.root.rotation.y =
          this.baseYaw + Math.sin(this.yaw) * 0.22;
        this.rig.update(dt);
      }
      this.renderer.render(this.scene, this.camera);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  dispose(): void {
    this.stop();
    this.timer.dispose();
    this.ro?.disconnect();
    this.ro = null;
    this.roHost = null;
    if (this.rig) {
      this.scene.remove(this.rig.root);
      this.rig.dispose();
      this.rig = null;
    }
    this.renderer.dispose();
    this.canvas.remove();
    this.host = null;
  }

  private resize(): void {
    if (!this.host) return;
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private setStatus(msg: string): void {
    if (!this.statusEl) return;
    this.statusEl.textContent = msg;
    this.statusEl.classList.toggle('hidden', !msg);
  }
}
