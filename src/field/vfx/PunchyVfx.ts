/**
 * Shared punchy VFX kit — boil-class energy without per-effect rewrites.
 * fal sprites = ingredients; code = motion, rings, eruptions.
 */
import * as THREE from 'three';
import { loadVfxTexture, VFX_PARTICLES } from '../vfxAssets';

export type PunchySprite =
  | 'steam_puff'
  | 'bubble'
  | 'heat_glow'
  | 'spark'
  | 'miasma'
  | 'void_swirl'
  | 'wind_ribbon'
  | 'smoke_puff'
  | 'ember'
  | 'curse_mote'
  | 'shock_arc'
  | 'accretion_spark'
  | 'star_mote'
  | 'crow';

export interface BurstOpts {
  x: number;
  y: number;
  z: number;
  radius?: number;
  /** Primary sprite for plumes */
  plume?: PunchySprite;
  /** Secondary flecks */
  fleck?: PunchySprite;
  plumeColor?: number;
  fleckColor?: number;
  ringColor?: number;
  power?: number;
  plumeN?: number;
  fleckN?: number;
  /** Expanding floor ring (default false — flat stamps read as residual indicators). */
  ring?: boolean;
  /** Ground flash disc (default false). Opt in only when needed. */
  flash?: boolean;
  /** Upward bias for plumes */
  lift?: number;
}

export interface LoopOpts {
  radius: number;
  plume: PunchySprite;
  fleck?: PunchySprite;
  plumeColor?: number;
  fleckColor?: number;
  ringColor?: number;
  underglowColor?: number;
  surfaceColor?: number;
  plumeCap?: number;
  fleckCap?: number;
  spawnEvery?: number;
  eruptEvery?: number;
  lift?: number;
  spread?: number;
  plumeSize?: [number, number];
  fleckSize?: [number, number];
  /** Erupt shockwave lifetime (default 0.5). Longer = clearer outward radiate. */
  ringLife?: number;
  /** End radius mult vs loop radius (default ~1.1–1.3). */
  ringEndMult?: number;
  /**
   * Flat underglow + surface discs (default false).
   * Opt in only for intentional ground plates — not residual indicators.
   */
  groundPlates?: boolean;
  /** Expanding ring on erupt (default false). */
  eruptRing?: boolean;
}

interface LiveP {
  sprite: THREE.Sprite;
  kind: 'plume' | 'fleck';
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
}

interface LiveRing {
  mesh: THREE.Mesh;
  age: number;
  life: number;
  startR: number;
  endR: number;
}

const texCache = new Map<string, THREE.Texture>();
let busRoot: THREE.Group | null = null;
const oneShots: { root: THREE.Group; life: number; tick: (dt: number) => void; dispose: () => void }[] = [];

function particleUrl(key: PunchySprite): string {
  return VFX_PARTICLES[key] ?? VFX_PARTICLES.heat_glow;
}

async function tex(key: PunchySprite): Promise<THREE.Texture> {
  const url = particleUrl(key);
  const hit = texCache.get(url);
  if (hit) return hit;
  const t = await loadVfxTexture(url);
  texCache.set(url, t);
  return t;
}

function makeSprite(
  map: THREE.Texture,
  color: number,
  opacity: number
): THREE.Sprite {
  const mat = new THREE.SpriteMaterial({
    map,
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
  });
  const s = new THREE.Sprite(mat);
  s.visible = false;
  s.scale.setScalar(0.01);
  return s;
}

function makeRingMesh(color: number): THREE.Mesh {
  return new THREE.Mesh(
    new THREE.RingGeometry(0.12, 0.32, 36),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })
  );
}

/** Global one-shot bus parented under ability root. */
export function ensureVfxBus(parent: THREE.Object3D): THREE.Group {
  if (busRoot && busRoot.parent) return busRoot;
  busRoot = new THREE.Group();
  busRoot.name = 'punchy-vfx-bus';
  parent.add(busRoot);
  return busRoot;
}

export function tickPunchyBus(dt: number): void {
  const still: typeof oneShots = [];
  for (const o of oneShots) {
    o.life -= dt;
    o.tick(dt);
    if (o.life <= 0) {
      o.dispose();
      continue;
    }
    still.push(o);
  }
  oneShots.length = 0;
  oneShots.push(...still);
}

export function clearPunchyBus(): void {
  for (const o of oneShots) o.dispose();
  oneShots.length = 0;
}

/**
 * One-shot boom at world position (lightning, detonate, execute, etc.).
 */
export function punchyBurst(
  parent: THREE.Object3D,
  opts: BurstOpts
): void {
  const bus = ensureVfxBus(parent);
  const power = opts.power ?? 1;
  const R = opts.radius ?? 1.5;
  const plumeKey = opts.plume ?? 'heat_glow';
  const fleckKey = opts.fleck ?? 'spark';
  const plumeColor = opts.plumeColor ?? 0xffffff;
  const fleckColor = opts.fleckColor ?? 0xffee88;
  const ringColor = opts.ringColor ?? 0xffaa44;
  const lift = opts.lift ?? 2.2;
  const plumeN = opts.plumeN ?? Math.floor(10 * power);
  const fleckN = opts.fleckN ?? Math.floor(8 * power);

  const group = new THREE.Group();
  group.position.set(opts.x, opts.y, opts.z);
  bus.add(group);

  const particles: LiveP[] = [];
  const rings: LiveRing[] = [];
  let life = 0.85;

  void (async () => {
    const [pTex, fTex] = await Promise.all([tex(plumeKey), tex(fleckKey)]);
    const freeP: THREE.Sprite[] = [];
    const freeF: THREE.Sprite[] = [];
    for (let i = 0; i < plumeN + 4; i++) {
      const s = makeSprite(pTex, plumeColor, 0.9);
      group.add(s);
      freeP.push(s);
    }
    for (let i = 0; i < fleckN + 4; i++) {
      const s = makeSprite(fTex, fleckColor, 0.95);
      group.add(s);
      freeF.push(s);
    }

    const spawn = (
      free: THREE.Sprite[],
      kind: 'plume' | 'fleck',
      n: number
    ) => {
      for (let i = 0; i < n; i++) {
        const sprite = free.pop();
        if (!sprite) break;
        const a = Math.random() * Math.PI * 2;
        const rr = Math.sqrt(Math.random()) * R * 0.55;
        const x = Math.cos(a) * rr;
        const z = Math.sin(a) * rr;
        const size =
          kind === 'plume'
            ? (1.2 + Math.random() * 1.6) * power
            : (0.4 + Math.random() * 0.7) * power;
        sprite.visible = true;
        sprite.position.set(x, 0.2, z);
        sprite.scale.setScalar(size);
        particles.push({
          sprite,
          kind,
          x,
          y: 0.2 + Math.random() * 0.3,
          z,
          vx: Math.cos(a) * (1.5 + Math.random() * 2.5) * power,
          vy: lift * (0.7 + Math.random() * 0.9) * power,
          vz: Math.sin(a) * (1.5 + Math.random() * 2.5) * power,
          life: 0,
          maxLife: kind === 'plume' ? 0.55 + Math.random() * 0.4 : 0.35 + Math.random() * 0.3,
          size,
        });
      }
    };

    spawn(freeP, 'plume', plumeN);
    spawn(freeF, 'fleck', fleckN);

    if (opts.ring === true) {
      const mesh = makeRingMesh(ringColor);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = 0.08;
      group.add(mesh);
      rings.push({
        mesh,
        age: 0,
        life: 0.5,
        startR: 0.2,
        endR: R * (1.2 + 0.3 * power),
      });
    }

    // Core flash disc — opt-in only (default off)
    if (opts.flash === true) {
      const flash = new THREE.Mesh(
        new THREE.CircleGeometry(R * 0.45, 28),
        new THREE.MeshBasicMaterial({
          color: ringColor,
          transparent: true,
          opacity: 0.7,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        })
      );
      flash.rotation.x = -Math.PI / 2;
      flash.position.y = 0.06;
      group.add(flash);
    }
  })();

  const entry = {
    root: group,
    life,
    tick(dt: number) {
      life -= dt;
      entry.life = life;
      const still: LiveP[] = [];
      for (const p of particles) {
        p.life += dt;
        if (p.life >= p.maxLife) {
          p.sprite.visible = false;
          continue;
        }
        const t = p.life / p.maxLife;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.vx *= 1 + dt * 0.5;
        p.vz *= 1 + dt * 0.5;
        const fade = t < 0.15 ? t / 0.15 : t > 0.5 ? (1 - t) / 0.5 : 1;
        const grow = 1 + t * (p.kind === 'plume' ? 1.5 : 0.8);
        p.sprite.position.set(p.x, p.y, p.z);
        p.sprite.scale.setScalar(p.size * grow);
        (p.sprite.material as THREE.SpriteMaterial).opacity = 0.9 * fade;
        still.push(p);
      }
      particles.length = 0;
      particles.push(...still);

      for (let i = rings.length - 1; i >= 0; i--) {
        const r = rings[i]!;
        r.age += dt;
        const u = r.age / r.life;
        if (u >= 1) {
          group.remove(r.mesh);
          r.mesh.geometry.dispose();
          (r.mesh.material as THREE.Material).dispose();
          rings.splice(i, 1);
          continue;
        }
        r.mesh.scale.setScalar(r.startR + (r.endR - r.startR) * u);
        (r.mesh.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - u);
      }

      // fade flash
      const flash = group.children.find(
        (c) => (c as THREE.Mesh).isMesh && c !== rings[0]?.mesh
      ) as THREE.Mesh | undefined;
      if (flash && (flash.material as THREE.MeshBasicMaterial).opacity != null) {
        (flash.material as THREE.MeshBasicMaterial).opacity *= 1 - dt * 3.5;
      }
    },
    dispose() {
      bus.remove(group);
      group.traverse((o) => {
        const m = o as THREE.Mesh | THREE.Sprite;
        if ((m as THREE.Mesh).isMesh) (m as THREE.Mesh).geometry?.dispose();
        const mat = (m as THREE.Mesh).material as THREE.Material | undefined;
        if (mat && !Array.isArray(mat)) mat.dispose();
      });
    },
  };
  oneShots.push(entry);
}

/**
 * Looping zone effect (tornado swirl, bog simmer, fire patch, void shaft, etc.).
 */
export class PunchyLoop {
  readonly root = new THREE.Group();
  private readonly particles: LiveP[] = [];
  private readonly freePlume: THREE.Sprite[] = [];
  private readonly freeFleck: THREE.Sprite[] = [];
  private readonly rings: LiveRing[] = [];
  private underglow: THREE.Mesh | null = null;
  private surface: THREE.Mesh | null = null;
  private opts: LoopOpts;
  private ready = false;
  private spawnAcc = 0;
  private eruptAcc = 0;
  private t = 0;
  private alive = true;
  private radius: number;
  /** When parent is a ground disc (rot.x=-π/2), counter-host keeps Y-up. */
  private uprightHost: THREE.Group | null = null;

  constructor(opts: LoopOpts) {
    this.opts = opts;
    this.radius = Math.max(0.8, opts.radius);
    this.root.name = 'punchy-loop';
    void this.init();
  }

  private async init(): Promise<void> {
    const o = this.opts;
    const pCap = o.plumeCap ?? 28;
    const fCap = o.fleckCap ?? 14;
    const wantPlates = o.groundPlates === true;
    const loads: Promise<THREE.Texture>[] = [
      tex(o.plume),
      tex(o.fleck ?? o.plume),
    ];
    if (wantPlates) loads.push(tex('heat_glow'));
    const [pTex, fTex, gTex] = await Promise.all(loads);
    for (let i = 0; i < pCap; i++) {
      const s = makeSprite(pTex, o.plumeColor ?? 0xffffff, 0.85);
      this.root.add(s);
      this.freePlume.push(s);
    }
    for (let i = 0; i < fCap; i++) {
      const s = makeSprite(fTex, o.fleckColor ?? 0xffffff, 0.9);
      this.root.add(s);
      this.freeFleck.push(s);
    }

    if (wantPlates && gTex) {
      this.underglow = new THREE.Mesh(
        new THREE.CircleGeometry(1, 40),
        new THREE.MeshBasicMaterial({
          map: gTex,
          color: o.underglowColor ?? 0xffffff,
          transparent: true,
          opacity: 0.55,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        })
      );
      this.underglow.rotation.x = -Math.PI / 2;
      this.underglow.position.y = 0.04;
      this.underglow.scale.setScalar(this.radius);
      this.root.add(this.underglow);

      if (o.surfaceColor != null) {
        this.surface = new THREE.Mesh(
          new THREE.CircleGeometry(1, 40),
          new THREE.MeshBasicMaterial({
            color: o.surfaceColor,
            transparent: true,
            opacity: 0.3,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
          })
        );
        this.surface.rotation.x = -Math.PI / 2;
        this.surface.position.y = 0.07;
        this.surface.scale.setScalar(this.radius * 0.95);
        this.root.add(this.surface);
      }
    }

    this.ready = true;
    this.erupt(1);
  }

  attach(parent: THREE.Object3D): void {
    // Ground discs (fire/death/ash hosts) use rotation.x = -π/2. Parenting the
    // loop under them double-tilts rings/plates → half circle buried in floor.
    // Insert a counter-rotated host so local Y stays world up for PunchyLoop.
    const groundTilt =
      Math.abs(parent.rotation.x + Math.PI / 2) < 0.02 &&
      Math.abs(parent.rotation.y) < 0.02 &&
      Math.abs(parent.rotation.z) < 0.02;
    if (groundTilt) {
      const host = new THREE.Group();
      host.name = 'punchy-loop-upright';
      host.rotation.x = Math.PI / 2;
      parent.add(host);
      host.add(this.root);
      this.uprightHost = host;
    } else {
      parent.add(this.root);
      this.uprightHost = null;
    }
  }

  setRadius(r: number): void {
    this.radius = Math.max(0.8, r);
    this.underglow?.scale.setScalar(this.radius);
    this.surface?.scale.setScalar(this.radius * 0.95);
  }

  private randDisc(scale = 0.9): { x: number; z: number } {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * this.radius * scale;
    return { x: Math.cos(a) * r, z: Math.sin(a) * r };
  }

  private spawnPlume(power = 1): void {
    const sprite = this.freePlume.pop();
    if (!sprite) return;
    const o = this.opts;
    const p = this.randDisc();
    const [s0, s1] = o.plumeSize ?? [0.9, 2.0];
    const size = (s0 + Math.random() * (s1 - s0)) * power;
    const lift = o.lift ?? 1.6;
    const spread = o.spread ?? 1;
    sprite.visible = true;
    sprite.position.set(p.x, 0.12, p.z);
    sprite.scale.setScalar(size);
    this.particles.push({
      sprite,
      kind: 'plume',
      x: p.x,
      y: 0.12,
      z: p.z,
      vx: (Math.random() - 0.5) * 1.1 * spread * power,
      vy: lift * (0.8 + Math.random() * 0.9) * power,
      vz: (Math.random() - 0.5) * 1.1 * spread * power,
      life: 0,
      maxLife: 0.75 + Math.random() * 0.7,
      size,
    });
  }

  private spawnFleck(power = 1): void {
    if (!this.opts.fleck) return;
    const sprite = this.freeFleck.pop();
    if (!sprite) return;
    const o = this.opts;
    const p = this.randDisc(0.8);
    const [s0, s1] = o.fleckSize ?? [0.3, 0.7];
    const size = (s0 + Math.random() * (s1 - s0)) * power;
    sprite.visible = true;
    sprite.position.set(p.x, 0.1, p.z);
    sprite.scale.setScalar(size);
    this.particles.push({
      sprite,
      kind: 'fleck',
      x: p.x,
      y: 0.1,
      z: p.z,
      vx: (Math.random() - 0.5) * 0.8 * power,
      vy: (0.7 + Math.random() * 1.1) * power,
      vz: (Math.random() - 0.5) * 0.8 * power,
      life: 0,
      maxLife: 0.4 + Math.random() * 0.4,
      size,
    });
  }

  private erupt(power = 1): void {
    const n = Math.floor(6 * power);
    for (let i = 0; i < n; i++) this.spawnPlume(1.25 * power);
    for (let i = 0; i < 3; i++) this.spawnFleck(1.15 * power);
    if (this.opts.eruptRing !== true) return;
    const mesh = makeRingMesh(this.opts.ringColor ?? 0xffffff);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.08;
    this.root.add(mesh);
    const endMult = this.opts.ringEndMult ?? 1.15;
    this.rings.push({
      mesh,
      age: 0,
      life: this.opts.ringLife ?? 0.5,
      startR: 0.18,
      endR: this.radius * (endMult + 0.2 * power),
    });
  }

  tick(dt: number): void {
    if (!this.alive || !this.ready) return;
    this.t += dt;
    const every = this.opts.spawnEvery ?? 0.06;
    this.spawnAcc += dt;
    while (this.spawnAcc >= every) {
      this.spawnAcc -= every;
      this.spawnPlume(1);
      if (Math.random() < 0.6) this.spawnFleck(1);
    }
    const eruptEvery = this.opts.eruptEvery ?? 0;
    if (eruptEvery > 0) {
      this.eruptAcc += dt;
      if (this.eruptAcc >= eruptEvery) {
        this.eruptAcc = 0;
        this.erupt(1.05 + Math.random() * 0.3);
      }
    }

    const still: LiveP[] = [];
    for (const p of this.particles) {
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.sprite.visible = false;
        if (p.kind === 'plume') this.freePlume.push(p.sprite);
        else this.freeFleck.push(p.sprite);
        continue;
      }
      const t = p.life / p.maxLife;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      // optional swirl for air-like
      if ((this.opts.spread ?? 1) > 1.2) {
        const ang = dt * 3;
        const nx = p.x * Math.cos(ang) - p.z * Math.sin(ang);
        const nz = p.x * Math.sin(ang) + p.z * Math.cos(ang);
        p.x = nx;
        p.z = nz;
      }
      const fade = t < 0.12 ? t / 0.12 : t > 0.55 ? (1 - t) / 0.45 : 1;
      const grow = 1 + t * (p.kind === 'plume' ? 1.4 : 0.7);
      p.sprite.position.set(p.x, p.y, p.z);
      p.sprite.scale.setScalar(p.size * grow);
      (p.sprite.material as THREE.SpriteMaterial).opacity = 0.85 * fade;
      still.push(p);
    }
    this.particles.length = 0;
    this.particles.push(...still);

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]!;
      r.age += dt;
      const u = r.age / r.life;
      if (u >= 1) {
        this.root.remove(r.mesh);
        r.mesh.geometry.dispose();
        (r.mesh.material as THREE.Material).dispose();
        this.rings.splice(i, 1);
        continue;
      }
      r.mesh.scale.setScalar(r.startR + (r.endR - r.startR) * u);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - u);
    }

    if (this.underglow) {
      (this.underglow.material as THREE.MeshBasicMaterial).opacity =
        0.45 + Math.sin(this.t * 5.5) * 0.15;
      this.underglow.rotation.z -= dt * 0.6;
    }
    if (this.surface) {
      (this.surface.material as THREE.MeshBasicMaterial).opacity =
        0.22 + Math.sin(this.t * 8) * 0.1;
      this.surface.rotation.z += dt * 1.2;
      const s = this.radius * (0.94 + Math.sin(this.t * 7) * 0.04);
      this.surface.scale.setScalar(s);
    }
  }

  dispose(): void {
    this.alive = false;
    this.root.removeFromParent();
    this.uprightHost?.removeFromParent();
    this.uprightHost = null;
    this.root.traverse((o) => {
      const m = o as THREE.Mesh | THREE.Sprite;
      if ((m as THREE.Mesh).isMesh) (m as THREE.Mesh).geometry?.dispose();
      const mat = (m as THREE.Mesh).material as THREE.Material | undefined;
      if (mat && !Array.isArray(mat)) mat.dispose();
    });
  }
}
