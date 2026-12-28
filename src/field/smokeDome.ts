/**
 * Fire + Air smoke dome — FOW tent + layered generative smoke_puff skin.
 *
 * Density without thrash:
 *  - Fixed pool, no per-frame alloc
 *  - 3 layers (skin / peel / haze): different radial, size, life, spin
 *  - Generative transforms: rotation, spin, non-uniform stretch, breath, tint
 *  - Mottled dome shells (same plate, cloned UV scroll) for bulk mass
 */
import * as THREE from 'three';
import type { AbilityRuntime } from '../ability/AbilityRuntime';
import type { ActiveZone } from '../ability/abilityTypes';
import { makeDisc } from '../ability/abilityVisuals';
import { INTERPLAY } from './interplay/balance';
import { refreshZoneTtl } from './interplay/crossRefresh';
import { punchyBurst } from './vfx/PunchyVfx';
import { loadVfxTexture, VFX_PARTICLES } from './vfxAssets';

export function smokeDomeRadius(airRadius: number): number {
  return airRadius * INTERPLAY.smokeRadiusMult;
}

export function smokeDomeHeight(airRadius: number): number {
  return Math.max(
    airRadius * INTERPLAY.smokeHeightFromTornado,
    INTERPLAY.smokeMinHeight
  );
}

/** Live layered smoke skin on the dome. */
export interface SmokeSurfaceVfx {
  tick(dt: number): void;
  dispose(): void;
}

type Layer = 'skin' | 'peel' | 'haze';

interface SurfP {
  sprite: THREE.Sprite;
  life: number;
  maxLife: number;
  vx: number;
  vy: number;
  vz: number;
  size0: number;
  stretchX: number;
  stretchY: number;
  op0: number;
  rot0: number;
  spin: number;
  breathHz: number;
  breathAmp: number;
  phase: number;
  layer: Layer;
}

const LAYER_CAP: Record<Layer, number> = {
  skin: 18,
  peel: 22,
  haze: 14,
};
const POOL_CAP = LAYER_CAP.skin + LAYER_CAP.peel + LAYER_CAP.haze;

const LAYER_CFG: Record<
  Layer,
  {
    radial: [number, number];
    tileMul: [number, number];
    peel: [number, number];
    life: [number, number];
    op: [number, number];
    spin: [number, number];
    stretch: [number, number];
    grow: number;
    renderOrder: number;
  }
> = {
  skin: {
    radial: [0.98, 1.04],
    tileMul: [0.7, 1.15],
    peel: [0.06, 0.16],
    life: [2.8, 4.6],
    op: [0.72, 0.92],
    spin: [-0.35, 0.35],
    stretch: [0.7, 1.45],
    grow: 0.35,
    renderOrder: 4,
  },
  peel: {
    radial: [1.02, 1.1],
    tileMul: [0.55, 1.0],
    peel: [0.28, 0.55],
    life: [1.6, 2.8],
    op: [0.55, 0.8],
    spin: [-0.9, 0.9],
    stretch: [0.55, 1.65],
    grow: 0.85,
    renderOrder: 5,
  },
  haze: {
    radial: [1.08, 1.22],
    tileMul: [1.1, 1.7],
    peel: [0.1, 0.28],
    life: [3.5, 5.5],
    op: [0.22, 0.42],
    spin: [-0.25, 0.25],
    stretch: [0.85, 1.5],
    grow: 0.55,
    renderOrder: 3,
  },
};

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function randRange(a: number, b: number): number {
  return lerp(a, b, Math.random());
}

/** Cool-grey generative tint — breaks identical hex stamps. */
function randSmokeTint(): number {
  const base = 0x48 + ((Math.random() * 40) | 0);
  const cool = (Math.random() * 18) | 0;
  const r = Math.min(255, base - 4 + ((Math.random() * 12) | 0));
  const g = Math.min(255, base + ((Math.random() * 10) | 0));
  const b = Math.min(255, base + 8 + cool);
  return (r << 16) | (g << 8) | b;
}

function makeHemi(
  color: number,
  opacity: number,
  depthWrite: boolean,
  scaleR: number,
  scaleH: number,
  wSeg = 28,
  hSeg = 16,
  map?: THREE.Texture | null
): THREE.Mesh {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(1, wSeg, hSeg, 0, Math.PI * 2, 0, Math.PI * 0.5),
    new THREE.MeshBasicMaterial({
      color,
      map: map ?? null,
      transparent: true,
      opacity,
      depthWrite,
      side: THREE.DoubleSide,
      alphaTest: map ? 0.03 : 0,
    })
  );
  m.scale.set(scaleR, scaleH, scaleR);
  m.position.y = 0.02;
  return m;
}

/**
 * Layered generative smoke_puff skin — born on shell, peel by layer.
 */
export function createSmokeSurfaceVfx(
  parent: THREE.Object3D,
  radius: number,
  height: number
): SmokeSurfaceVfx {
  const root = new THREE.Group();
  root.name = 'smoke-surface';
  parent.add(root);

  const free: THREE.Sprite[] = [];
  const live: SurfP[] = [];
  let ready = false;
  let spawnAcc = 0;
  let tSec = 0;
  let tex: THREE.Texture | null = null;
  const tile = Math.max(radius * 0.38, height * 0.26);
  const liveCount: Record<Layer, number> = { skin: 0, peel: 0, haze: 0 };

  void loadVfxTexture(VFX_PARTICLES.smoke_puff).then((t) => {
    tex = t;
    t.colorSpace = THREE.SRGBColorSpace;
    for (let i = 0; i < POOL_CAP; i++) {
      const mat = new THREE.SpriteMaterial({
        map: t,
        color: 0x6e6e76,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.NormalBlending,
        alphaTest: 0.015,
        sizeAttenuation: true,
        rotation: 0,
      });
      const s = new THREE.Sprite(mat);
      s.visible = false;
      s.frustumCulled = false;
      root.add(s);
      free.push(s);
    }
    ready = true;
    // Layered preseed — stack layers on shared shell cells
    const cells = Math.max(LAYER_CAP.skin, LAYER_CAP.peel, LAYER_CAP.haze);
    for (let i = 0; i < cells; i++) {
      const slot = i / cells;
      if (i < LAYER_CAP.skin) spawn('skin', true, slot);
      if (i < LAYER_CAP.peel) spawn('peel', true, (slot + 0.17) % 1);
      if (i < LAYER_CAP.haze) spawn('haze', true, (slot + 0.31) % 1);
    }
  });

  function sampleSurface(
    slot01?: number,
    radial = 1,
    jitter = 0
  ): { p: THREE.Vector3; nx: number; ny: number; nz: number } {
    let phi: number;
    let theta: number;
    if (slot01 != null) {
      const i = slot01 * 64;
      phi = (i * 2.399963 + jitter) % (Math.PI * 2);
      const t = (slot01 + jitter * 0.05) % 1;
      theta = Math.acos(1 - Math.min(0.98, t * 0.95)) * 0.9;
    } else {
      phi = Math.random() * Math.PI * 2;
      theta = Math.pow(Math.random(), 0.7) * Math.PI * 0.48;
    }
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    const p = new THREE.Vector3(
      Math.cos(phi) * sinT * radius * radial,
      Math.max(0.18, cosT * height * radial),
      Math.sin(phi) * sinT * radius * radial
    );
    let nx = p.x / (radius * radius);
    let ny = p.y / (height * height);
    let nz = p.z / (radius * radius);
    const nLen = Math.hypot(nx, ny, nz) || 1;
    nx /= nLen;
    ny /= nLen;
    nz /= nLen;
    return { p, nx, ny, nz };
  }

  function applyTransform(p: SurfP, u: number): void {
    const breath = 1 + Math.sin(p.life * p.breathHz + p.phase) * p.breathAmp;
    const grow = 1 + u * LAYER_CFG[p.layer].grow;
    const s = p.size0 * breath * grow;
    p.sprite.scale.set(s * p.stretchX, s * p.stretchY, 1);
    (p.sprite.material as THREE.SpriteMaterial).rotation =
      p.rot0 + p.life * p.spin;
  }

  function spawn(layer: Layer, preseed = false, slot01?: number): void {
    if (!ready || free.length === 0) return;
    if (liveCount[layer] >= LAYER_CAP[layer]) return;

    const cfg = LAYER_CFG[layer];
    const sprite = free.pop()!;
    const radial = randRange(cfg.radial[0], cfg.radial[1]);
    const jitter = (Math.random() - 0.5) * 0.8;
    const { p, nx, ny, nz } = sampleSurface(slot01, radial, jitter);

    const peel = randRange(cfg.peel[0], cfg.peel[1]);
    const tx = -nz;
    const tz = nx;
    const tLen = Math.hypot(tx, tz) || 1;
    const swirl = (Math.random() - 0.5) * (layer === 'peel' ? 0.4 : 0.18);

    const size0 = tile * randRange(cfg.tileMul[0], cfg.tileMul[1]);
    const stretchAxis = randRange(cfg.stretch[0], cfg.stretch[1]);
    const stretchX = Math.random() < 0.5 ? stretchAxis : 1 / stretchAxis;
    const stretchY =
      Math.random() < 0.5
        ? stretchAxis
        : 1 / Math.max(0.55, stretchAxis * 0.85);

    const maxLife = randRange(cfg.life[0], cfg.life[1]);
    const life0 = preseed ? Math.random() * 0.55 * maxLife : 0;
    const op0 = randRange(cfg.op[0], cfg.op[1]);

    sprite.visible = true;
    sprite.renderOrder = cfg.renderOrder;
    sprite.position.copy(p);

    const mat = sprite.material as THREE.SpriteMaterial;
    mat.color.setHex(randSmokeTint());
    mat.opacity = op0 * (preseed ? 0.85 : 0.2);
    mat.rotation = Math.random() * Math.PI * 2;

    const particle: SurfP = {
      sprite,
      life: life0,
      maxLife,
      vx: nx * peel + (tx / tLen) * swirl,
      vy:
        ny * peel * 0.7 +
        (layer === 'haze' ? 0.06 : 0.14) +
        Math.random() * 0.12,
      vz: nz * peel + (tz / tLen) * swirl,
      size0,
      stretchX,
      stretchY,
      op0,
      rot0: mat.rotation,
      spin: randRange(cfg.spin[0], cfg.spin[1]),
      breathHz: 1.2 + Math.random() * 2.4,
      breathAmp: layer === 'haze' ? 0.12 : 0.07 + Math.random() * 0.06,
      phase: Math.random() * Math.PI * 2,
      layer,
    };
    applyTransform(particle, life0 / maxLife);
    live.push(particle);
    liveCount[layer]++;
  }

  function pickLayerToSpawn(): Layer | null {
    const order: Layer[] = ['skin', 'peel', 'haze'];
    order.sort((a, b) => {
      const fa = liveCount[a] / LAYER_CAP[a];
      const fb = liveCount[b] / LAYER_CAP[b];
      return fa - fb + (Math.random() - 0.5) * 0.15;
    });
    for (const L of order) {
      if (liveCount[L] < LAYER_CAP[L]) return L;
    }
    return null;
  }

  return {
    tick(dt: number) {
      if (!ready) return;
      tSec += dt;
      spawnAcc += dt;
      while (spawnAcc >= 0.038) {
        spawnAcc -= 0.038;
        if (free.length === 0) break;
        const L = pickLayerToSpawn();
        if (!L) break;
        const slot = Math.random();
        spawn(L, false, slot);
        // Stack a second layer on the same shell cell for density
        if (free.length > 0 && Math.random() < 0.45) {
          const L2: Layer =
            L === 'skin' ? 'peel' : L === 'peel' ? 'haze' : 'skin';
          if (liveCount[L2] < LAYER_CAP[L2]) spawn(L2, false, slot + 0.015);
        }
      }

      for (let i = live.length - 1; i >= 0; i--) {
        const p = live[i]!;
        p.life += dt;
        const u = p.life / p.maxLife;
        if (u >= 1) {
          p.sprite.visible = false;
          (p.sprite.material as THREE.SpriteMaterial).opacity = 0;
          liveCount[p.layer]--;
          free.push(p.sprite);
          live.splice(i, 1);
          continue;
        }

        p.sprite.position.x += p.vx * dt;
        p.sprite.position.y += p.vy * dt;
        p.sprite.position.z += p.vz * dt;

        if (p.layer === 'skin') {
          const crawl = 0.05 * radius * dt;
          p.sprite.position.x += Math.sin(tSec * 0.7 + p.phase) * crawl;
          p.sprite.position.z += Math.cos(tSec * 0.55 + p.phase) * crawl;
        }

        const px = p.sprite.position.x;
        const py = p.sprite.position.y;
        const pz = p.sprite.position.z;
        const er = Math.sqrt(
          (px * px) / (radius * radius) +
            (py * py) / (height * height) +
            (pz * pz) / (radius * radius)
        );

        const lifeFade =
          u < 0.12
            ? u / 0.12
            : u > 0.68
              ? Math.max(0, 1 - (u - 0.68) / 0.32)
              : 1;
        const fadeStart =
          p.layer === 'haze' ? 1.15 : p.layer === 'skin' ? 1.08 : 1.06;
        const fadeSpan = p.layer === 'haze' ? 0.55 : 0.4;
        const peelFade =
          er > fadeStart ? Math.max(0, 1 - (er - fadeStart) / fadeSpan) : 1;

        (p.sprite.material as THREE.SpriteMaterial).opacity =
          Math.max(0, lifeFade * peelFade) * p.op0;
        applyTransform(p, u);
      }
    },
    dispose() {
      parent.remove(root);
      root.traverse((o) => {
        const s = o as THREE.Sprite;
        if (s.isSprite) (s.material as THREE.Material)?.dispose();
      });
      free.length = 0;
      live.length = 0;
      liveCount.skin = liveCount.peel = liveCount.haze = 0;
      void tex;
    },
  };
}

/**
 * Build smoke zone + layered generative surface + mottled FOW shells.
 */
export function buildSmokeDome(
  air: ActiveZone,
  rt: AbilityRuntime
): Omit<ActiveZone, 'id'> {
  refreshZoneTtl(air, INTERPLAY.crossRefreshSec);
  const r = smokeDomeRadius(air.radius);
  const h = smokeDomeHeight(air.radius);

  const root = new THREE.Group();
  root.name = 'smoke-dome';
  root.position.copy(air.pos);
  rt.root.add(root);

  const floor = makeDisc(r, 0x2a2a2e, 0.55);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.04;
  root.add(floor);

  // Solid FOW core (depth occluder — no plate)
  const outer = makeHemi(0x2a2a30, 0.94, true, r, h, 32, 18);
  outer.name = 'smokeDomeOuter';
  root.add(outer);
  root.add(makeHemi(0x3a3a42, 0.55, false, r * 0.88, h * 0.88, 24, 14));
  root.add(makeHemi(0x4a4a52, 0.32, false, r * 0.72, h * 0.72, 20, 12));

  const surface = createSmokeSurfaceVfx(root, r, h);

  // Textured shell layers + UV scroll (async; piggybacks surface tick)
  type TexShell = {
    mesh: THREE.Mesh;
    map: THREE.Texture;
    spin: number;
    scroll: number;
  };
  const texShells: TexShell[] = [];

  void loadVfxTexture(VFX_PARTICLES.smoke_puff).then((base) => {
    const mkMap = (repU: number, repV: number) => {
      const c = base.clone();
      c.wrapS = c.wrapT = THREE.RepeatWrapping;
      c.colorSpace = THREE.SRGBColorSpace;
      c.repeat.set(repU, repV);
      c.offset.set(Math.random(), Math.random());
      c.needsUpdate = true;
      return c;
    };

    const add = (
      scaleR: number,
      scaleH: number,
      color: number,
      opacity: number,
      rep: number,
      spin: number,
      scroll: number
    ) => {
      const map = mkMap(rep, rep * 0.65);
      const mesh = makeHemi(color, opacity, false, scaleR, scaleH, 24, 14, map);
      mesh.name = 'smokeDomeTexShell';
      root.add(mesh);
      texShells.push({ mesh, map, spin, scroll });
    };

    // Same plate, different generative UV/tint/radius = bulk cloud mass
    add(r * 1.02, h * 1.0, 0x6a6a72, 0.4, 2.4, 0.07, 0.04);
    add(r * 1.1, h * 1.06, 0x55555e, 0.28, 1.6, -0.05, 0.03);
    add(r * 1.18, h * 1.12, 0x787880, 0.16, 3.1, 0.04, 0.055);
    add(r * 0.8, h * 0.8, 0x4a4a52, 0.3, 2.0, -0.08, 0.025);
  });

  root.userData.smokeSurface = {
    tick(dt: number) {
      surface.tick(dt);
      for (const s of texShells) {
        s.map.offset.x = (s.map.offset.x + s.scroll * dt) % 1;
        s.map.offset.y = (s.map.offset.y + s.scroll * 0.62 * dt) % 1;
        s.mesh.rotation.y += s.spin * dt;
      }
    },
    dispose() {
      surface.dispose();
      for (const s of texShells) {
        root.remove(s.mesh);
        s.mesh.geometry.dispose();
        (s.mesh.material as THREE.Material).dispose();
        s.map.dispose();
      }
      texShells.length = 0;
    },
  } satisfies SmokeSurfaceVfx;

  punchyBurst(rt.root, {
    x: air.pos.x,
    y: air.pos.y + h * 0.15,
    z: air.pos.z,
    radius: r * 0.9,
    plume: 'smoke_puff',
    fleck: 'ember',
    plumeColor: 0x777780,
    fleckColor: 0xff6622,
    power: 2.2,
    lift: h * 0.35,
    plumeN: 14,
    fleckN: 8,
    ring: false,
    flash: false,
  });
  rt.cbs?.toast('Smoke screen!');

  return {
    kind: 'smoke',
    pos: air.pos.clone(),
    radius: r,
    columnHeight: h,
    ttl: INTERPLAY.smokeDomeTtl,
    mesh: root,
    smokePhase: 'dome',
    smokeUpT: 0,
    solidRim: false,
  };
}
