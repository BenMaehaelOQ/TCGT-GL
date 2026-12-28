/**
 * fal-generated VFX assets:
 * - plates: full-scene attempts (debug only)
 * - particles: sprite ingredients for PunchyVfx / BoilVfx / crow flock
 */
import * as THREE from 'three';

const loader = new THREE.TextureLoader();
const cache = new Map<string, THREE.Texture>();

export const VFX_PLATES = {
  boil_pool: '/vfx/cross/boil_pool/boil_pool.png',
  /** Water+Death bog ground decals (fal). */
  bog_surface: '/vfx/cross/bog/bog_surface.png',
  bog_scum: '/vfx/cross/bog/bog_scum.png',
  /** Water+Void sealed shaft waterfall curtain (fal). */
  void_waterfall: '/vfx/cross/void_waterfall/waterfall.png',
  /** Fire+Death smolder ground (fal). */
  smolder_ground: '/vfx/cross/smolder/smolder_ground.png',
  smolder_ember_ring: '/vfx/cross/smolder/smolder_ember_ring.png',
  /** Charred flaming gravestone face (fal) — applied while stone is on fire. */
  smolder_tombstone: '/vfx/cross/smolder/smolder_tombstone.png',
  /** Electric+Death shocked-dead aura ring (fal). */
  shock_aura: '/vfx/cross/shocked_dead/shock_aura.png',
  /** Struck gravestone face (fal). */
  shock_gravestone: '/vfx/cross/shocked_dead/shock_gravestone.png',
  /** Micro-stun ground field disc (fal) — water-pool radius. */
  shock_field: '/vfx/cross/shocked_dead/shock_field.png',
  /** Death+Void black hole accretion disc (fal). */
  black_hole_disc: '/vfx/cross/black_hole/black_hole_disc.png',
  /** Event-horizon / photon ring plate (fal). */
  black_hole_ring: '/vfx/cross/black_hole/black_hole_ring.png',
  /** Vertical lensing / distortion card (fal). */
  black_hole_lens: '/vfx/cross/black_hole/black_hole_lens.png',
  /** Whirling cosmos spiral on black-hole funnel (fal). */
  black_hole_cosmos: '/vfx/cross/black_hole/black_hole_cosmos.png',
} as const;

/** Soft sprites on black — Points/Sprite maps (additive / normal). */
export const VFX_PARTICLES = {
  steam_puff: '/vfx/particles/steam_puff.png',
  bubble: '/vfx/particles/bubble.png',
  heat_glow: '/vfx/particles/heat_glow.png',
  spark: '/vfx/particles/spark.png',
  miasma: '/vfx/particles/miasma.png',
  void_swirl: '/vfx/particles/void_swirl.png',
  wind_ribbon: '/vfx/particles/wind_ribbon.png',
  smoke_puff: '/vfx/particles/smoke_puff.png',
  ember: '/vfx/particles/ember.png',
  curse_mote: '/vfx/particles/curse_mote.png',
  /** Electric+Death cursed lightning fleck (fal). */
  shock_arc: '/vfx/particles/shock_arc.png',
  /** Death+Void black hole accretion fleck (fal). */
  accretion_spark: '/vfx/particles/accretion_spark.png',
  /** Cosmic star fleck for black-hole funnel whirl (fal). */
  star_mote: '/vfx/particles/star_mote.png',
  /** Fire-risen tongue flipbook (fal) — frame aliases for single-frame loads. */
  flame_f0: '/vfx/particles/flame_f0.png',
  flame_f1: '/vfx/particles/flame_f1.png',
  flame_f2: '/vfx/particles/flame_f2.png',
  flame_f3: '/vfx/particles/flame_f3.png',
  /** Tileable ash/cinder albedo for phoenix ash mound. */
  ash_static: '/vfx/particles/ash_static.png',
  /** @deprecated use CROW_LOOP_FRAMES — kept as frame 0 alias */
  crow: '/vfx/particles/crow_00.png',
  crow_dive: '/vfx/particles/crow_04.png',
} as const;

/** 7-frame wing cycle (loop). fal gens + alpha-keyed solid body. */
export const CROW_LOOP_FRAMES: readonly string[] = [
  '/vfx/particles/crow_00.png',
  '/vfx/particles/crow_01.png',
  '/vfx/particles/crow_02.png',
  '/vfx/particles/crow_03.png',
  '/vfx/particles/crow_04.png',
  '/vfx/particles/crow_05.png',
  '/vfx/particles/crow_06.png',
] as const;

export const CROW_LOOP_FPS = 12;

/** 4-frame soft flame tongue cycle (fal) for fire-risen body cloak. */
export const FLAME_LOOP_FRAMES: readonly string[] = [
  '/vfx/particles/flame_f0.png',
  '/vfx/particles/flame_f1.png',
  '/vfx/particles/flame_f2.png',
  '/vfx/particles/flame_f3.png',
] as const;

export const FLAME_LOOP_FPS = 10;

export function loadFlameLoopTextures(): Promise<THREE.Texture[]> {
  return Promise.all(FLAME_LOOP_FRAMES.map((u) => loadVfxTexture(u)));
}

export type VfxPlateId = keyof typeof VFX_PLATES;
export type VfxParticleId = keyof typeof VFX_PARTICLES;

export function loadVfxTexture(url: string): Promise<THREE.Texture> {
  const hit = cache.get(url);
  if (hit) return Promise.resolve(hit);
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.needsUpdate = true;
        cache.set(url, tex);
        resolve(tex);
      },
      undefined,
      (err) => reject(err)
    );
  });
}

/** Load all crow loop frames (shared cache). */
export function loadCrowLoopTextures(): Promise<THREE.Texture[]> {
  return Promise.all(CROW_LOOP_FRAMES.map((u) => loadVfxTexture(u)));
}

export async function makeVfxPlateDisc(
  plateId: VfxPlateId,
  radius: number,
  opts?: { opacity?: number; y?: number; additive?: boolean }
): Promise<THREE.Mesh> {
  const url = VFX_PLATES[plateId];
  const tex = await loadVfxTexture(url);
  const opacity = opts?.opacity ?? 0.85;
  const additive = opts?.additive ?? true;
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 48), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = opts?.y ?? 0.06;
  mesh.name = `vfx-plate-${plateId}`;
  mesh.renderOrder = 2;
  return mesh;
}

/**
 * Sync-spawn disc with fal plate map loaded async (no hitch on fuse).
 * Starts with a tinted fallback color until the texture arrives.
 */
export function makeTexturedDecalDisc(
  plateId: VfxPlateId,
  radius: number,
  opts?: {
    opacity?: number;
    y?: number;
    fallbackColor?: number;
    /** Multiplies the map after load (default white = true color). */
    tint?: number;
    additive?: boolean;
    segments?: number;
    /** Write depth so the ground underneath doesn’t show through. */
    depthWrite?: boolean;
  }
): THREE.Mesh {
  const opacity = opts?.opacity ?? 1;
  const additive = opts?.additive ?? false;
  const depthWrite = opts?.depthWrite ?? true;
  const mapTint = opts?.tint ?? 0xffffff;
  const mat = new THREE.MeshBasicMaterial({
    color: opts?.fallbackColor ?? 0x3a4a28,
    // Opaque path until map loads (and for fully opaque discs)
    transparent: opacity < 0.999,
    opacity: Math.min(1, opacity),
    depthWrite,
    depthTest: true,
    side: THREE.DoubleSide,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const mesh = new THREE.Mesh(
    new THREE.CircleGeometry(radius, opts?.segments ?? 48),
    mat
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = opts?.y ?? 0.03;
  mesh.name = `vfx-decal-${plateId}`;
  mesh.renderOrder = 2;

  void loadVfxTexture(VFX_PLATES[plateId])
    .then((tex) => {
      mat.map = tex;
      mat.color.setHex(mapTint);
      mat.opacity = Math.min(1, opacity);
      // Texture has its own alpha edge feather; keep transparent only for that rim
      mat.transparent = true;
      mat.alphaTest = 0.02;
      mat.depthWrite = depthWrite;
      mat.needsUpdate = true;
    })
    .catch(() => {
      /* keep solid fallback tint */
    });

  return mesh;
}
