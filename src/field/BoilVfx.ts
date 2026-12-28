/**
 * Boiling-pool VFX — loud, readable hazard.
 * fal sprites (steam / bubble / heat) are ingredients; motion is code.
 */
import * as THREE from 'three';
import { VFX_PARTICLES, loadVfxTexture } from './vfxAssets';

interface P {
  kind: 0 | 1 | 2; // steam | bubble | heat
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  sprite: THREE.Sprite;
}

interface Ring {
  mesh: THREE.Mesh;
  age: number;
  life: number;
  startR: number;
  endR: number;
}

/**
 * Perf middle ground: keep eruptions + rings + tint (the “sick” read),
 * cut sprite budget / spawn rate / light (the cost).
 * Full juice was ~136 sprites + point light every frame — too heavy on laptop GPUs.
 */
const STEAM_CAP = 36;
const BUBBLE_CAP = 18;
const HEAT_CAP = 10;

export class BoilVfx {
  readonly root = new THREE.Group();
  private readonly particles: P[] = [];
  private readonly freeSteam: THREE.Sprite[] = [];
  private readonly freeBubble: THREE.Sprite[] = [];
  private readonly freeHeat: THREE.Sprite[] = [];
  private readonly rings: Ring[] = [];
  private underglow: THREE.Mesh | null = null;
  private boilSurface: THREE.Mesh | null = null;
  private radius = 2;
  private ready = false;
  private spawnAcc = 0;
  private eruptAcc = 0;
  private t = 0;
  private alive = true;
  private waterRoot: THREE.Object3D | null = null;
  private savedMats: { mat: THREE.MeshBasicMaterial | THREE.MeshStandardMaterial; color: number; emissive?: number; ei?: number }[] = [];

  constructor() {
    this.root.name = 'boil-vfx';
    void this.init();
  }

  private async init(): Promise<void> {
    try {
      const [steamTex, bubbleTex, glowTex] = await Promise.all([
        loadVfxTexture(VFX_PARTICLES.steam_puff),
        loadVfxTexture(VFX_PARTICLES.bubble),
        loadVfxTexture(VFX_PARTICLES.heat_glow),
      ]);

      this.fillPool(this.freeSteam, STEAM_CAP, steamTex, 0xffffff, 0.85);
      this.fillPool(this.freeBubble, BUBBLE_CAP, bubbleTex, 0xccffff, 0.95);
      this.fillPool(this.freeHeat, HEAT_CAP, glowTex, 0xff6622, 0.9);

      // Aggressive underglow
      this.underglow = new THREE.Mesh(
        new THREE.CircleGeometry(1, 48),
        new THREE.MeshBasicMaterial({
          map: glowTex,
          color: 0xff4400,
          transparent: true,
          opacity: 0.75,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        })
      );
      this.underglow.rotation.x = -Math.PI / 2;
      this.underglow.position.y = 0.04;
      this.root.add(this.underglow);

      // Churning surface disc (teal→orange pulse)
      this.boilSurface = new THREE.Mesh(
        new THREE.CircleGeometry(1, 48),
        new THREE.MeshBasicMaterial({
          color: 0xff8833,
          transparent: true,
          opacity: 0.35,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        })
      );
      this.boilSurface.rotation.x = -Math.PI / 2;
      this.boilSurface.position.y = 0.07;
      this.root.add(this.boilSurface);

      this.ready = true;
      this.erupt(1.15);
      for (let i = 0; i < 10; i++) this.spawnSteam(1.1);
      for (let i = 0; i < 6; i++) this.spawnBubble(1.0);
    } catch (err) {
      console.warn('BoilVfx init failed', err);
      this.ready = true;
    }
  }

  private fillPool(
    pool: THREE.Sprite[],
    n: number,
    map: THREE.Texture,
    color: number,
    opacity: number
  ): void {
    for (let i = 0; i < n; i++) {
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
      this.root.add(s);
      pool.push(s);
    }
  }

  attach(parent: THREE.Object3D, radius: number): void {
    this.radius = Math.max(1.2, radius);
    this.waterRoot = parent;
    if (this.underglow) this.underglow.scale.setScalar(this.radius * 1.05);
    if (this.boilSurface) this.boilSurface.scale.setScalar(this.radius * 0.98);
    parent.add(this.root);
    this.tintWater(parent, true);
  }

  /** Push water materials toward hot teal/orange while boiling. */
  private tintWater(root: THREE.Object3D, on: boolean): void {
    if (!on) {
      for (const s of this.savedMats) {
        s.mat.color.setHex(s.color);
        if ('emissive' in s.mat && s.emissive != null) {
          (s.mat as THREE.MeshStandardMaterial).emissive.setHex(s.emissive);
          (s.mat as THREE.MeshStandardMaterial).emissiveIntensity = s.ei ?? 0;
        }
      }
      this.savedMats = [];
      return;
    }
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const raw of mats) {
        const mat = raw as THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;
        if (!mat || !('color' in mat)) continue;
        this.savedMats.push({
          mat,
          color: mat.color.getHex(),
          emissive:
            'emissive' in mat
              ? (mat as THREE.MeshStandardMaterial).emissive.getHex()
              : undefined,
          ei:
            'emissiveIntensity' in mat
              ? (mat as THREE.MeshStandardMaterial).emissiveIntensity
              : undefined,
        });
        // hot teal-orange water
        mat.color.lerp(new THREE.Color(0xff6622), 0.55);
        if ('emissive' in mat) {
          const sm = mat as THREE.MeshStandardMaterial;
          sm.emissive.setHex(0xff4400);
          sm.emissiveIntensity = Math.max(sm.emissiveIntensity, 0.65);
        }
        if ('opacity' in mat && mat.transparent) {
          mat.opacity = Math.min(1, (mat.opacity ?? 0.5) + 0.15);
        }
      }
    });
  }

  private take(pool: THREE.Sprite[]): THREE.Sprite | null {
    return pool.pop() ?? null;
  }

  private release(kind: 0 | 1 | 2, sprite: THREE.Sprite): void {
    sprite.visible = false;
    sprite.scale.setScalar(0.01);
    if (kind === 0) this.freeSteam.push(sprite);
    else if (kind === 1) this.freeBubble.push(sprite);
    else this.freeHeat.push(sprite);
  }

  private randDisc(scale = 0.92): { x: number; z: number } {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * this.radius * scale;
    return { x: Math.cos(a) * r, z: Math.sin(a) * r };
  }

  private spawnSteam(power = 1): void {
    const sprite = this.take(this.freeSteam);
    if (!sprite) return;
    const p = this.randDisc();
    const size = (1.1 + Math.random() * 1.8) * power;
    sprite.visible = true;
    sprite.position.set(p.x, 0.15, p.z);
    sprite.scale.setScalar(size);
    this.particles.push({
      kind: 0,
      x: p.x,
      y: 0.15,
      z: p.z,
      vx: (Math.random() - 0.5) * 1.2 * power,
      vy: (1.8 + Math.random() * 2.8) * power,
      vz: (Math.random() - 0.5) * 1.2 * power,
      life: 0,
      maxLife: 0.9 + Math.random() * 1.0,
      size,
      sprite,
    });
  }

  private spawnBubble(power = 1): void {
    const sprite = this.take(this.freeBubble);
    if (!sprite) return;
    const p = this.randDisc(0.85);
    const size = (0.35 + Math.random() * 0.55) * power;
    sprite.visible = true;
    sprite.position.set(p.x, 0.08, p.z);
    sprite.scale.setScalar(size);
    this.particles.push({
      kind: 1,
      x: p.x,
      y: 0.08,
      z: p.z,
      vx: (Math.random() - 0.5) * 0.4,
      vy: (0.9 + Math.random() * 1.4) * power,
      vz: (Math.random() - 0.5) * 0.4,
      life: 0,
      maxLife: 0.45 + Math.random() * 0.4,
      size,
      sprite,
    });
  }

  private spawnHeat(power = 1): void {
    const sprite = this.take(this.freeHeat);
    if (!sprite) return;
    const p = this.randDisc(0.7);
    const size = (1.4 + Math.random() * 2.0) * power;
    sprite.visible = true;
    sprite.position.set(p.x, 0.12, p.z);
    sprite.scale.setScalar(size);
    this.particles.push({
      kind: 2,
      x: p.x,
      y: 0.12,
      z: p.z,
      vx: (Math.random() - 0.5) * 0.6,
      vy: (0.5 + Math.random() * 1.0) * power,
      vz: (Math.random() - 0.5) * 0.6,
      life: 0,
      maxLife: 0.5 + Math.random() * 0.45,
      size,
      sprite,
    });
  }

  /** Big intermittent plume + shock ring — fewer particles, same silhouette. */
  private erupt(power = 1): void {
    const n = Math.floor(7 * power);
    for (let i = 0; i < n; i++) this.spawnSteam(1.35 * power);
    for (let i = 0; i < 4; i++) this.spawnBubble(1.15 * power);
    for (let i = 0; i < 3; i++) this.spawnHeat(1.3 * power);
    this.spawnRing(power);
  }

  private spawnRing(power = 1): void {
    const mesh = new THREE.Mesh(
      new THREE.RingGeometry(0.15, 0.35, 40),
      new THREE.MeshBasicMaterial({
        color: 0xffaa44,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      })
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.09;
    this.root.add(mesh);
    this.rings.push({
      mesh,
      age: 0,
      life: 0.55,
      startR: 0.25,
      endR: this.radius * (1.15 + 0.25 * power),
    });
  }

  tick(dt: number): void {
    if (!this.alive || !this.ready) return;
    this.t += dt;

    // Steady simmer (not double-steam spam)
    this.spawnAcc += dt;
    while (this.spawnAcc >= 0.055) {
      this.spawnAcc -= 0.055;
      this.spawnSteam(1);
      if (Math.random() < 0.65) this.spawnBubble(1);
      if (Math.random() < 0.35) this.spawnHeat(1);
    }

    // Eruptions sell danger — slightly rarer, still punchy
    this.eruptAcc += dt;
    if (this.eruptAcc >= 0.85 + Math.random() * 0.35) {
      this.eruptAcc = 0;
      this.erupt(1.1 + Math.random() * 0.35);
    }

    // Particles
    const still: P[] = [];
    for (const p of this.particles) {
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.release(p.kind, p.sprite);
        continue;
      }
      const t = p.life / p.maxLife;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.kind === 0) {
        p.vx *= 1 + dt * 0.8;
        p.vz *= 1 + dt * 0.8;
        p.vy *= 1 - dt * 0.15;
      }
      if (p.kind === 1) {
        // swell then pop
        const swell = t < 0.7 ? 1 + t * 1.8 : 1.8 * (1 - (t - 0.7) / 0.3);
        p.sprite.scale.setScalar(p.size * swell);
        if (t > 0.7) p.vy *= 0.3;
      } else {
        const fade =
          t < 0.12 ? t / 0.12 : t > 0.55 ? Math.max(0, (1 - t) / 0.45) : 1;
        const grow = p.kind === 0 ? 1 + t * 1.6 : 1 + t * 0.8;
        p.sprite.scale.setScalar(p.size * grow * (0.5 + fade * 0.5));
        (p.sprite.material as THREE.SpriteMaterial).opacity =
          (p.kind === 0 ? 0.75 : 0.85) * fade;
      }
      p.sprite.position.set(p.x, p.y, p.z);
      still.push(p);
    }
    this.particles.length = 0;
    this.particles.push(...still);

    // Shock rings
    const ringsLeft: Ring[] = [];
    for (const r of this.rings) {
      r.age += dt;
      const u = r.age / r.life;
      if (u >= 1) {
        this.root.remove(r.mesh);
        r.mesh.geometry.dispose();
        (r.mesh.material as THREE.Material).dispose();
        continue;
      }
      const rad = r.startR + (r.endR - r.startR) * u;
      r.mesh.scale.setScalar(rad);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - u);
      ringsLeft.push(r);
    }
    this.rings.length = 0;
    this.rings.push(...ringsLeft);

    // Surface churn + light
    if (this.boilSurface) {
      const pulse = 0.28 + Math.sin(this.t * 11) * 0.12 + Math.sin(this.t * 3.7) * 0.08;
      (this.boilSurface.material as THREE.MeshBasicMaterial).opacity = pulse;
      const s = this.radius * (0.96 + Math.sin(this.t * 9) * 0.04);
      this.boilSurface.scale.setScalar(s);
      this.boilSurface.rotation.z += dt * 1.8;
    }
    if (this.underglow) {
      // Cheaper pulse (one sin) — still reads hot
      const u = 0.5 + Math.sin(this.t * 6) * 0.18;
      (this.underglow.material as THREE.MeshBasicMaterial).opacity = u;
      this.underglow.rotation.z -= dt * 0.7;
      const s = this.radius * (1.0 + Math.sin(this.t * 4) * 0.06);
      this.underglow.scale.setScalar(s);
    }
  }

  dispose(): void {
    this.alive = false;
    if (this.waterRoot) this.tintWater(this.waterRoot, false);
    for (const p of this.particles) this.release(p.kind, p.sprite);
    this.particles.length = 0;
    for (const r of this.rings) {
      this.root.remove(r.mesh);
      r.mesh.geometry.dispose();
      (r.mesh.material as THREE.Material).dispose();
    }
    this.rings.length = 0;
    this.root.removeFromParent();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh | THREE.Sprite;
      if ((m as THREE.Mesh).isMesh) {
        (m as THREE.Mesh).geometry?.dispose();
      }
      const mat = (m as THREE.Mesh).material as
        | THREE.Material
        | THREE.Material[]
        | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else if (mat && (m as THREE.Sprite).isSprite) mat.dispose();
      else if (mat && (m as THREE.Mesh).isMesh) mat.dispose();
    });
  }
}
