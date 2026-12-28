/**
 * Mesh texturing invariants — fail tests when vertical shells look untextured.
 */
import * as THREE from 'three';

export type UvStats = {
  count: number;
  uMin: number;
  uMax: number;
  vMin: number;
  vMax: number;
  uRange: number;
  vRange: number;
};

/** Per-tri vertical-face UV health (catches local world-XZ collapse). */
export type VerticalUvCollapseStats = {
  /** Tris tall in Y and short in plan XZ (vertical-ish panels). */
  verticalTris: number;
  /** Vertical tris with almost no U spread (texture crush). */
  collapsedU: number;
  /** collapsedU / verticalTris (0 if no vertical tris). */
  fraction: number;
};

/** UV ranges from a BufferGeometry `uv` attribute. */
export function geometryUvStats(geo: THREE.BufferGeometry): UvStats | null {
  const uv = geo.getAttribute('uv');
  if (!uv || uv.count < 2) return null;
  let uMin = Infinity;
  let uMax = -Infinity;
  let vMin = Infinity;
  let vMax = -Infinity;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i);
    const v = uv.getY(i);
    if (!Number.isFinite(u) || !Number.isFinite(v)) return null;
    uMin = Math.min(uMin, u);
    uMax = Math.max(uMax, u);
    vMin = Math.min(vMin, v);
    vMax = Math.max(vMax, v);
  }
  return {
    count: uv.count,
    uMin,
    uMax,
    vMin,
    vMax,
    uRange: uMax - uMin,
    vRange: vMax - vMin,
  };
}

/**
 * Vertical shells need spread in both U (plan arc) and V (height).
 * Collapsed U (world-XZ on a flat face) is the classic “untextured cliff” bug.
 * Global-only — use geometryVerticalUvCollapse for local face health.
 */
export function geometryHasUsableShellUvs(
  geo: THREE.BufferGeometry,
  opts: { minURange?: number; minVRange?: number; minVerts?: number } = {}
): boolean {
  const minU = opts.minURange ?? 0.05;
  const minV = opts.minVRange ?? 0.05;
  const minVerts = opts.minVerts ?? 6;
  const s = geometryUvStats(geo);
  if (!s || s.count < minVerts) return false;
  return s.uRange >= minU && s.vRange >= minV;
}

/**
 * Count vertical-ish tris whose U barely spans the panel.
 * Global UV range can pass while pure-vertical faces still look untextured.
 */
export function geometryVerticalUvCollapse(
  geo: THREE.BufferGeometry,
  opts: {
    /** Min world-Y span to count as vertical face. */
    minDy?: number;
    /** Max plan (XZ) span for a vertical panel. */
    maxPlan?: number;
    /** U delta below this on a vertical tri = collapsed. */
    maxDu?: number;
  } = {}
): VerticalUvCollapseStats {
  const minDy = opts.minDy ?? 1.2;
  const maxPlan = opts.maxPlan ?? 1.4;
  const maxDu = opts.maxDu ?? 0.025;

  const pos = geo.getAttribute('position');
  const uv = geo.getAttribute('uv');
  const idx = geo.getIndex();
  if (!pos || !uv || !idx || idx.count < 3) {
    return { verticalTris: 0, collapsedU: 0, fraction: 0 };
  }

  let verticalTris = 0;
  let collapsedU = 0;
  for (let t = 0; t < idx.count; t += 3) {
    const i0 = idx.getX(t)!;
    const i1 = idx.getX(t + 1)!;
    const i2 = idx.getX(t + 2)!;
    const xs = [pos.getX(i0), pos.getX(i1), pos.getX(i2)];
    const ys = [pos.getY(i0), pos.getY(i1), pos.getY(i2)];
    const zs = [pos.getZ(i0), pos.getZ(i1), pos.getZ(i2)];
    const dy = Math.max(...ys) - Math.min(...ys);
    const plan = Math.hypot(
      Math.max(...xs) - Math.min(...xs),
      Math.max(...zs) - Math.min(...zs)
    );
    if (dy < minDy || plan > maxPlan) continue;
    verticalTris++;
    const us = [uv.getX(i0), uv.getX(i1), uv.getX(i2)];
    const du = Math.max(...us) - Math.min(...us);
    if (du < maxDu) collapsedU++;
  }

  return {
    verticalTris,
    collapsedU,
    fraction: verticalTris > 0 ? collapsedU / verticalTris : 0,
  };
}

/**
 * Local shell UV health: vertical faces must not crush U.
 * Passes when there are too few vertical tris to judge.
 */
export function geometryHasLocalShellUvs(
  geo: THREE.BufferGeometry,
  opts: {
    maxCollapsedFraction?: number;
    minVerticalTris?: number;
    minDy?: number;
    maxPlan?: number;
    maxDu?: number;
  } = {}
): boolean {
  const maxFrac = opts.maxCollapsedFraction ?? 0.02;
  const minVert = opts.minVerticalTris ?? 4;
  const s = geometryVerticalUvCollapse(geo, opts);
  if (s.verticalTris < minVert) return true;
  return s.fraction <= maxFrac;
}

/** Material is textured (has a map) and not crushed by vertexColors without colors. */
export function materialLooksTextured(mat: THREE.Material): boolean {
  const m = mat as THREE.MeshLambertMaterial;
  if (!m || !m.isMeshLambertMaterial) {
    // Accept any material with a map
    const any = mat as THREE.MeshBasicMaterial;
    return !!(any.map && any.map.isTexture);
  }
  if (m.vertexColors) return false; // shell meshes have no color attr
  return !!(m.map && m.map.isTexture);
}

/** Synthetic albedo for unit tests (avoids filesystem). */
export function makeTestAlbedo(
  color = 0xc8b090
): THREE.DataTexture {
  const data = new Uint8Array([
    (color >> 16) & 255,
    (color >> 8) & 255,
    color & 255,
    255,
  ]);
  const t = new THREE.DataTexture(data, 1, 1);
  t.needsUpdate = true;
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
