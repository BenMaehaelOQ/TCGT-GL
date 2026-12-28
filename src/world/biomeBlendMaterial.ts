/**
 * Floor material: MeshLambert (scene lights + tone map) with optional 3-chunk
 * world-XZ splat via onBeforeCompile. Custom raw ShaderMaterial was invisible
 * under ACES/outputColorSpace — never again.
 *
 * Restraint: every face paints at least readable grey. Never bind an unloaded
 * map (empty image samples black under ACES).
 */
import * as THREE from 'three';

/** Hard floor — always readable when albedo missing / not ready. */
export const VISIBLE_FLOOR_GREY = 0x9a9a92;
/** Shell / cliff / wall grey floor when rock map missing. */
export const VISIBLE_SHELL_GREY = 0x8a8880;
/** Min channel sum before we force grey (r+g+b in 0..3). */
const MIN_COLOR_SUM = 0.45;
const MIN_EMISSIVE_SUM = 0.18;

export interface BiomeBlendMaps {
  mapA: THREE.Texture | null;
  mapB: THREE.Texture | null;
  mapC: THREE.Texture | null;
  scaleA?: number;
  scaleB?: number;
  scaleC?: number;
  tint?: THREE.ColorRepresentation;
  emissive?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
}

function prepTex(t: THREE.Texture | null): THREE.Texture | null {
  if (!t) return null;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/** True when texture has real pixel data (not a pending TextureLoader stub). */
export function textureImageReady(t: THREE.Texture | null | undefined): boolean {
  if (!t) return false;
  const img = t.image as
    | { width?: number; height?: number; data?: ArrayLike<number> }
    | undefined;
  if (!img) return false;
  if (typeof img.width === 'number' && img.width > 0) return true;
  if (img.data && img.data.length > 0) return true;
  return false;
}

type TexReadyWaiter = () => void;

/** Notify materials waiting on this TextureLoader stub (from loadAlbedo onLoad). */
export function notifyTextureReady(tex: THREE.Texture): void {
  const waiters = tex.userData.readyWaiters as TexReadyWaiter[] | undefined;
  if (!waiters?.length) return;
  tex.userData.readyWaiters = [];
  for (const w of waiters) {
    try {
      w();
    } catch {
      /* ignore */
    }
  }
}

/**
 * Bind albedo only when pixels exist. Until then paint solid grey so every face
 * stays visible (unloaded maps sample black and wipe floors under ACES).
 * Ready path: loadAlbedo → notifyTextureReady.
 */
export function bindMapOrGrey(
  mat: THREE.MeshLambertMaterial,
  tex: THREE.Texture | null | undefined,
  opts?: { grey?: number; readyColor?: THREE.ColorRepresentation }
): void {
  const grey = opts?.grey ?? VISIBLE_FLOOR_GREY;
  const readyCol = opts?.readyColor ?? 0xffffff;
  if (!tex) {
    mat.map = null;
    mat.color.setHex(grey);
    mat.emissive.setHex(0x454540);
    mat.emissiveIntensity = Math.max(mat.emissiveIntensity, 0.42);
    mat.needsUpdate = true;
    return;
  }
  let applied = false;
  const applyReady = () => {
    if (applied || !textureImageReady(tex)) return;
    applied = true;
    mat.map = tex;
    mat.color.set(readyCol);
    if (readyCol === 0xffffff) mat.color.setRGB(1.28, 1.28, 1.28);
    mat.needsUpdate = true;
  };
  if (textureImageReady(tex)) {
    applyReady();
    return;
  }
  mat.map = null;
  mat.color.setHex(grey);
  mat.emissive.setHex(0x454540);
  mat.emissiveIntensity = Math.max(mat.emissiveIntensity, 0.42);
  mat.needsUpdate = true;
  const list =
    (tex.userData.readyWaiters as TexReadyWaiter[] | undefined) ?? [];
  list.push(applyReady);
  tex.userData.readyWaiters = list;
}

/**
 * Every arena face: DoubleSide, never pure black, min emissive.
 * Call after material construction / on every root mesh.
 */
export function ensureVisibleMaterial(mat: THREE.Material): THREE.Material {
  const m = mat as THREE.MeshLambertMaterial;
  if (!m || !('color' in m) || !m.color) return mat;
  // Skip pure basic sprites without color path
  const type = m.type ?? '';
  if (
    type !== 'MeshLambertMaterial' &&
    type !== 'MeshStandardMaterial' &&
    type !== 'MeshPhongMaterial' &&
    !m.isMeshLambertMaterial
  ) {
    // Still force side on anything mesh-like with color
    if ('side' in m) (m as THREE.Material).side = THREE.DoubleSide;
  }

  m.side = THREE.DoubleSide;
  const c = m.color;
  if (c.r + c.g + c.b < MIN_COLOR_SUM) {
    c.setHex(VISIBLE_FLOOR_GREY);
  }
  if (m.emissive) {
    const e = m.emissive;
    if (e.r + e.g + e.b < MIN_EMISSIVE_SUM) {
      e.setHex(0x404040);
    }
    m.emissiveIntensity = Math.max(m.emissiveIntensity ?? 0, 0.35);
  }
  // Bound map that never loaded → black; grey paint until ready
  if (m.map && !textureImageReady(m.map)) {
    bindMapOrGrey(m, m.map);
  }
  return mat;
}

/** Traverse group and force visible paint on every mesh material. */
export function ensureVisibleMeshes(root: THREE.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = mesh.material;
    if (Array.isArray(mat)) {
      for (const m of mat) ensureVisibleMaterial(m);
    } else if (mat) {
      ensureVisibleMaterial(mat);
    }
  });
}

/**
 * Readable Lambert floor. Always visible under scene hemi/key.
 * When 2+ maps exist, injects world-XZ multi-scale splat blend.
 */
export function createBiomeBlendMaterial(
  maps: BiomeBlendMaps
): THREE.MeshLambertMaterial {
  const mapA = prepTex(maps.mapA);
  const mapB = prepTex(maps.mapB);
  const mapC = prepTex(maps.mapC);
  const primary = mapA ?? mapB ?? mapC;

  const emis = new THREE.Color(maps.emissive ?? 0x2a2820);
  const emisI = maps.emissiveIntensity ?? 0.35;

  const mat = new THREE.MeshLambertMaterial({
    // Grey base first — maps multiply/lift later; never start black
    color: VISIBLE_FLOOR_GREY,
    emissive: emis,
    emissiveIntensity: Math.max(0.4, emisI),
    vertexColors: true,
    side: THREE.DoubleSide,
    fog: true,
  });
  if (primary) {
    bindMapOrGrey(mat, primary, {
      grey: typeof maps.tint === 'number' ? maps.tint : VISIBLE_FLOOR_GREY,
      readyColor: 0xffffff,
    });
    if (textureImageReady(primary)) {
      mat.color.setRGB(1.28, 1.28, 1.28);
    }
  } else {
    mat.color.set(maps.tint ?? VISIBLE_FLOOR_GREY);
    mat.emissive.set(maps.tint ?? 0x606850);
    mat.emissiveIntensity = 0.55;
  }
  ensureVisibleMaterial(mat);

  // Only multi-map splat when pixels are ready — pending stubs sample black
  const canBlend = !!(
    mapA &&
    mapB &&
    textureImageReady(mapA) &&
    textureImageReady(mapB)
  );
  if (!canBlend) return mat;

  const scaleA = maps.scaleA ?? 0.09;
  const scaleB = maps.scaleB ?? 0.17;
  const scaleC = maps.scaleC ?? 0.31;
  const mapCfinal = mapC ?? mapB;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.mapB = { value: mapB };
    shader.uniforms.mapC = { value: mapCfinal };
    shader.uniforms.uScaleA = { value: scaleA };
    shader.uniforms.uScaleB = { value: scaleB };
    shader.uniforms.uScaleC = { value: scaleC };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
#include <common>
attribute vec3 splat;
varying vec3 vSplat;
varying vec2 vWorldXZ;
`
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
#include <begin_vertex>
vSplat = splat;
vWorldXZ = (modelMatrix * vec4(transformed, 1.0)).xz;
`
      );

    // Replace map sample with 3-chunk world-XZ blend (still goes through map_fragment pipeline)
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
#include <common>
uniform sampler2D mapB;
uniform sampler2D mapC;
uniform float uScaleA;
uniform float uScaleB;
uniform float uScaleC;
varying vec3 vSplat;
varying vec2 vWorldXZ;
`
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
#ifdef USE_MAP
  vec3 sw = max(vSplat, vec3(0.0));
  float ss = sw.x + sw.y + sw.z;
  if (ss < 1e-5) sw = vec3(1.0, 0.0, 0.0);
  else sw /= ss;
  // Slight lift so mid albedos never crush under Lambert*ACES
  vec4 sampledDiffuseColor =
    texture2D(map, vWorldXZ * uScaleA) * sw.x +
    texture2D(mapB, vWorldXZ * uScaleB) * sw.y +
    texture2D(mapC, vWorldXZ * uScaleC) * sw.z;
  sampledDiffuseColor.rgb = max(sampledDiffuseColor.rgb, vec3(0.12));
  sampledDiffuseColor.rgb *= 1.35;
  diffuseColor *= sampledDiffuseColor;
#endif
`
      );
  };

  // Force program rebuild when maps change
  mat.customProgramCacheKey = () =>
    `biome-blend-${scaleA}-${scaleB}-${scaleC}-v3`;

  return mat;
}

/**
 * Floor-extension shell material — same floor albedos as walk tops, not cliff/wall rock.
 * World-XZ sampling so vertical curls + aprons read as continuous floor texture.
 * No vertexColors / splat attrs (shell bucket has neither).
 */
export function createFloorShellMaterial(
  loadAlbedo: (url: string | undefined) => THREE.Texture | null,
  pal: {
    chunks?: Array<{ url: string; role: string; uvScale?: number }>;
    textures?: {
      grass?: string;
      dirt?: string;
      sand?: string;
      water?: string;
      wall?: string;
      hall?: string;
      room?: string;
    };
    surfaceBias: string;
  },
  TileEnum: {
    Room: number;
    Hall: number;
    Water: number;
    Fire: number;
    Ritual: number;
    Slope: number;
    Stair: number;
    Wall: number;
  }
): THREE.MeshLambertMaterial {
  const maps = resolveBlendMapsForTile(pal, TileEnum.Room, loadAlbedo, TileEnum);
  const mapA = prepTex(maps.mapA);
  const mapB = prepTex(maps.mapB);
  const mapC = prepTex(maps.mapC);
  const primary = mapA ?? mapB ?? mapC;

  const mat = new THREE.MeshLambertMaterial({
    color: VISIBLE_FLOOR_GREY,
    emissive: new THREE.Color(maps.emissive ?? 0x2a3828),
    emissiveIntensity: Math.max(0.4, maps.emissiveIntensity ?? 0.35),
    side: THREE.DoubleSide,
    fog: true,
    vertexColors: false,
  });
  if (primary) {
    bindMapOrGrey(mat, primary, {
      grey: VISIBLE_FLOOR_GREY,
      readyColor: 0xffffff,
    });
    if (textureImageReady(primary)) mat.color.setRGB(1.28, 1.28, 1.28);
  } else {
    mat.color.set(maps.tint ?? VISIBLE_FLOOR_GREY);
    mat.emissive.set(maps.tint ?? 0x606850);
    mat.emissiveIntensity = 0.55;
  }
  ensureVisibleMaterial(mat);

  const canBlend = !!(
    mapA &&
    mapB &&
    textureImageReady(mapA) &&
    textureImageReady(mapB)
  );
  if (!canBlend) return mat;

  const scaleA = maps.scaleA ?? 0.09;
  const scaleB = maps.scaleB ?? 0.17;
  const scaleC = maps.scaleC ?? 0.31;
  const mapCfinal = mapC ?? mapB;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.mapB = { value: mapB };
    shader.uniforms.mapC = { value: mapCfinal };
    shader.uniforms.uScaleA = { value: scaleA };
    shader.uniforms.uScaleB = { value: scaleB };
    shader.uniforms.uScaleC = { value: scaleC };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
#include <common>
varying vec2 vWorldXZ;
`
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
#include <begin_vertex>
vWorldXZ = (modelMatrix * vec4(transformed, 1.0)).xz;
`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
#include <common>
uniform sampler2D mapB;
uniform sampler2D mapC;
uniform float uScaleA;
uniform float uScaleB;
uniform float uScaleC;
varying vec2 vWorldXZ;
`
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
#ifdef USE_MAP
  // Floor extension: fixed organic-biased weights (no splat attribute on shell).
  vec3 sw = vec3(0.55, 0.25, 0.2);
  vec4 sampledDiffuseColor =
    texture2D(map, vWorldXZ * uScaleA) * sw.x +
    texture2D(mapB, vWorldXZ * uScaleB) * sw.y +
    texture2D(mapC, vWorldXZ * uScaleC) * sw.z;
  sampledDiffuseColor.rgb = max(sampledDiffuseColor.rgb, vec3(0.12));
  sampledDiffuseColor.rgb *= 1.35;
  diffuseColor *= sampledDiffuseColor;
#endif
`
      );
  };
  mat.customProgramCacheKey = () =>
    `floor-shell-${scaleA}-${scaleB}-${scaleC}-v1`;
  return mat;
}

/**
 * Vertical cliff / freefall rock — plan-arc U + height V (never world-XZ on verticals).
 * Prefer cliff role chunks; walls second. Readable under ACES/hemi.
 */
export function createCliffMaterial(
  loadAlbedo: (url: string | undefined) => THREE.Texture | null,
  pal: {
    chunks?: Array<{ url: string; role: string }>;
    textures?: { wall?: string; dirt?: string; hall?: string };
  },
  opts?: { preferWall?: boolean }
): THREE.MeshLambertMaterial {
  const cliffs =
    pal.chunks?.filter((c) => c.role === 'cliff').map((c) => c.url) ?? [];
  const walls =
    pal.chunks?.filter((c) => c.role === 'wall').map((c) => c.url) ?? [];
  const url = opts?.preferWall
    ? walls[0] ?? walls[1] ?? cliffs[0] ?? pal.textures?.wall ?? pal.textures?.dirt
    : cliffs[0] ??
      cliffs[1] ??
      walls[0] ??
      walls[1] ??
      pal.textures?.wall ??
      pal.textures?.dirt ??
      pal.textures?.hall;
  const map = prepTex(loadAlbedo(url));
  if (map) {
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 4;
  }
  const mat = new THREE.MeshLambertMaterial({
    color: VISIBLE_SHELL_GREY,
    emissive: opts?.preferWall ? 0x3a342c : 0x3d3428,
    emissiveIntensity: opts?.preferWall ? 0.38 : 0.42,
    // Free-plan lips viewed from high/low and both corridor sides
    side: THREE.DoubleSide,
    fog: true,
    vertexColors: false,
  });
  if (map) {
    bindMapOrGrey(mat, map, {
      grey: opts?.preferWall ? 0x8a8070 : VISIBLE_SHELL_GREY,
      readyColor: 0xffffff,
    });
    if (textureImageReady(map)) {
      // Warm rock lift so freefall faces don't crush under ACES
      mat.color.setRGB(1.42, 1.36, 1.28);
    }
  } else {
    mat.color.setHex(opts?.preferWall ? 0x8a8070 : 0x9a8a72);
    mat.emissive.setHex(0x3a342c);
    mat.emissiveIntensity = 0.52;
  }
  ensureVisibleMaterial(mat);
  return mat;
}

/**
 * Resolve three blend maps for a tile bucket from palette textures / chunks.
 */
export function resolveBlendMapsForTile(
  pal: {
    textures?: {
      grass?: string;
      dirt?: string;
      sand?: string;
      water?: string;
      wall?: string;
      hall?: string;
      room?: string;
    };
    chunks?: Array<{ url: string; role: string; uvScale?: number }>;
    surfaceBias: string;
  },
  tile: number,
  loadAlbedo: (url: string | undefined) => THREE.Texture | null,
  TileEnum: {
    Room: number;
    Hall: number;
    Water: number;
    Fire: number;
    Ritual: number;
    Slope: number;
    Stair: number;
    Wall: number;
  }
): BiomeBlendMaps {
  const chunks = pal.chunks ?? [];
  const byRole = (role: string) =>
    chunks.filter((c) => c.role === role).map((c) => c.url);

  const pick = (...urls: (string | undefined)[]) => {
    for (const u of urls) {
      if (!u) continue;
      const t = loadAlbedo(u);
      if (t) return t;
    }
    return null;
  };

  const organic = byRole('ground');
  const grit = byRole('grit');
  const stone = byRole('stone');
  const wet = byRole('wet');
  const blends = byRole('blend');
  const t = pal.textures;

  const g = t?.grass ?? t?.room;
  const d = t?.dirt ?? t?.hall;
  const s = t?.sand ?? t?.dirt;
  const w = t?.water;
  const hasChunks = organic.length + grit.length + stone.length + wet.length > 0;

  if (tile === TileEnum.Water) {
    return {
      mapA: pick(wet[0], w, d),
      mapB: pick(wet[1], g, s),
      mapC: pick(stone[0], d, s),
      scaleA: 0.07,
      scaleB: 0.14,
      scaleC: 0.22,
      emissive: 0x1a5080,
      emissiveIntensity: 0.4,
      tint: 0x4a90b8,
    };
  }
  if (tile === TileEnum.Fire) {
    return {
      mapA: pick(grit[0], d, s),
      mapB: pick(stone[0], s, d),
      mapC: pick(grit[1], g, s),
      scaleA: 0.11,
      scaleB: 0.19,
      scaleC: 0.29,
      emissive: 0x602010,
      emissiveIntensity: 0.38,
      tint: 0xc06040,
    };
  }
  if (tile === TileEnum.Ritual) {
    return {
      mapA: pick(stone[0], d, g),
      mapB: pick(organic[0], g, d),
      mapC: pick(grit[0], s, d),
      scaleA: 0.1,
      scaleB: 0.18,
      scaleC: 0.27,
      emissive: 0x3a2860,
      emissiveIntensity: 0.35,
      tint: 0x7a68a0,
    };
  }
  if (tile === TileEnum.Slope || tile === TileEnum.Stair) {
    return {
      mapA: pick(grit[0], s, d),
      mapB: pick(blends[1] ?? grit[1], d, s), // grit↔stone blend
      mapC: pick(stone[0], g, s),
      scaleA: 0.12,
      scaleB: 0.21,
      scaleC: 0.33,
      emissive: 0x3a3428,
      emissiveIntensity: 0.32,
      tint: 0xc4b080,
    };
  }
  if (tile === TileEnum.Hall) {
    return {
      mapA: pick(grit[0], d, s),
      mapB: pick(blends[0] ?? stone[0], t?.hall, d), // ground↔grit / grit↔stone
      mapC: pick(blends[1] ?? grit[1], s, g),
      scaleA: 0.1,
      scaleB: 0.16,
      scaleC: 0.28,
      emissive: 0x353028,
      emissiveIntensity: 0.32,
      tint: 0xb8a890,
    };
  }
  if (hasChunks) {
    return {
      mapA: pick(organic[0], g, d),
      mapB: pick(blends[0] ?? organic[1], d, g), // soft into path
      mapC: pick(blends[3] ?? organic[2] ?? grit[0], s, d), // stone↔organic
      scaleA: 0.08,
      scaleB: 0.15,
      scaleC: 0.29,
      emissive: 0x2a3828,
      emissiveIntensity: 0.32,
      tint: 0x7a9a68,
    };
  }
  return {
    mapA: pick(g, d),
    mapB: pick(d, g),
    mapC: pick(s, d),
    scaleA: 0.08,
    scaleB: 0.15,
    scaleC: 0.29,
    emissive: 0x2a3828,
    emissiveIntensity: 0.35,
    tint: 0x7a9a68,
  };
}
