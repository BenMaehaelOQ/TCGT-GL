/**
 * Shared indexed mesh buffer for wall / cliff shell extrusion.
 */
import { PLAN_B_MIN_SEG } from './freePlanPath';

/**
 * Co-location weld (m). Float noise only — connectors must share **exact** XYZ
 * (floor↔skirt B, floor↔floor). Do not rely on this for 0.05–0.1m “near” joins.
 */
export const SHELL_WELD_EPS = 0.001;

/** Plan-arc U scale (world m → UV) for vertical shells — never world-XZ on pure vertical. */
export const SHELL_U_PLAN = 0.28;

/** Height V scale for vertical shells when using world Y. */
export const SHELL_V_Y = 0.22;

/** Denser plan U on cliff faces (rock reads, not stretched slabs). */
export const CLIFF_U_PLAN = 0.48;

/** Height V scale on cliffs — tiles rock albedo over rise. */
export const CLIFF_V_SCALE = 0.52;

/**
 * Vertical freefall face band spacing (m). Matches side-easement bands —
 * no dense wall towers outside playable freefall span.
 */
export const CLIFF_FACE_BAND_STEP = 0.5;

export type ShellBucket = {
  positions: number[];
  uvs: number[];
  indices: number[];
  /**
   * When set, co-located pushes (within SHELL_WELD_EPS) reuse the index.
   * Skirts that occupy the same space snap instead of stacking double mesh.
   */
  weld?: Map<string, number>;
  /**
   * Exact XYZ of skirt↔floor curtain **B** connectors (flat: x,y,z,x,y,z,…).
   * Floor pads seat only on these — zero variation vs apron ends.
   */
  skirtB?: number[];
  /**
   * Ordered apron lip segments (flat: b0x,b0y,b0z, b1x,b1y,b1z, …).
   * Floor gap-fill bridges each segment as a continuous strip to the pad.
   */
  skirtBSegs?: number[];
};

export function makeShellBucket(opts?: { weld?: boolean }): ShellBucket {
  return {
    positions: [],
    uvs: [],
    indices: [],
    weld: opts?.weld === false ? undefined : new Map(),
    skirtB: [],
    skirtBSegs: [],
  };
}

/** Record an exact skirt B seat (apron floor end). Dedupes by weld eps. */
export function recordSkirtB(
  b: ShellBucket,
  x: number,
  y: number,
  z: number
): void {
  if (!b.skirtB) b.skirtB = [];
  const eps = SHELL_WELD_EPS;
  const inv = 1 / Math.max(1e-9, eps);
  const kx = Math.round(x * inv);
  const ky = Math.round(y * inv);
  const kz = Math.round(z * inv);
  for (let i = 0; i < b.skirtB.length; i += 3) {
    if (
      Math.round(b.skirtB[i]! * inv) === kx &&
      Math.round(b.skirtB[i + 1]! * inv) === ky &&
      Math.round(b.skirtB[i + 2]! * inv) === kz
    ) {
      return;
    }
  }
  b.skirtB.push(x, y, z);
}

/**
 * Record one apron lip edge B0→B1 (exact floor ends of a welded join strip).
 * Dedupes identical undirected segments by weld eps.
 */
export function recordSkirtBSeg(
  b: ShellBucket,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number
): void {
  if (!b.skirtBSegs) b.skirtBSegs = [];
  const eps = SHELL_WELD_EPS;
  const inv = 1 / Math.max(1e-9, eps);
  const ka = `${Math.round(ax * inv)},${Math.round(ay * inv)},${Math.round(az * inv)}`;
  const kb = `${Math.round(bx * inv)},${Math.round(by * inv)},${Math.round(bz * inv)}`;
  if (ka === kb) return;
  for (let i = 0; i < b.skirtBSegs.length; i += 6) {
    const sa = `${Math.round(b.skirtBSegs[i]! * inv)},${Math.round(b.skirtBSegs[i + 1]! * inv)},${Math.round(b.skirtBSegs[i + 2]! * inv)}`;
    const sb = `${Math.round(b.skirtBSegs[i + 3]! * inv)},${Math.round(b.skirtBSegs[i + 4]! * inv)},${Math.round(b.skirtBSegs[i + 5]! * inv)}`;
    if ((sa === ka && sb === kb) || (sa === kb && sb === ka)) return;
  }
  b.skirtBSegs.push(ax, ay, az, bx, by, bz);
  // Points too — seat/gap-fill catalogs stay complete
  recordSkirtB(b, ax, ay, az);
  recordSkirtB(b, bx, by, bz);
}

/** Enable spatial weld on an existing bucket (default on for makeShellBucket). */
export function enableShellWeld(b: ShellBucket): void {
  if (!b.weld) b.weld = new Map();
}

function weldKey(x: number, y: number, z: number, eps: number): string {
  const inv = 1 / Math.max(1e-9, eps);
  return `${Math.round(x * inv)},${Math.round(y * inv)},${Math.round(z * inv)}`;
}

/**
 * Push vert. Prefer explicit U (plan arc) + V (height) for vertical faces —
 * world-XZ U collapses on pure vertical cliffs and reads as untextured.
 * With `b.weld`, co-located verts snap (zero-tol skirt/face weld).
 */
export function shellPushVert(
  b: ShellBucket,
  x: number,
  y: number,
  z: number,
  v: number,
  uScaleOrU: number = 0.12,
  /** When true, `uScaleOrU` is absolute U (not world-XZ scale). */
  explicitU = false
): number {
  if (b.weld) {
    const k = weldKey(x, y, z, SHELL_WELD_EPS);
    const hit = b.weld.get(k);
    if (hit != null) return hit;
    const i = b.positions.length / 3;
    b.positions.push(x, y, z);
    const u = explicitU ? uScaleOrU : x * uScaleOrU + z * 0.07;
    b.uvs.push(u, v);
    b.weld.set(k, i);
    return i;
  }
  const i = b.positions.length / 3;
  b.positions.push(x, y, z);
  const u = explicitU ? uScaleOrU : x * uScaleOrU + z * 0.07;
  b.uvs.push(u, v);
  return i;
}

/**
 * Indexed tri; flip winding so geometric normal leans toward prefer.
 * preferNy > 0 biases floor-facing aprons (horizontal-ish) upward.
 */
export function shellPushTri(
  b: ShellBucket,
  i0: number,
  i1: number,
  i2: number,
  preferNx = 0,
  preferNz = 1,
  preferNy = 0
): void {
  const ax = b.positions[i0 * 3]!;
  const ay = b.positions[i0 * 3 + 1]!;
  const az = b.positions[i0 * 3 + 2]!;
  const bx = b.positions[i1 * 3]!;
  const by = b.positions[i1 * 3 + 1]!;
  const bz = b.positions[i1 * 3 + 2]!;
  const cx = b.positions[i2 * 3]!;
  const cy = b.positions[i2 * 3 + 1]!;
  const cz = b.positions[i2 * 3 + 2]!;
  const e1x = bx - ax;
  const e1y = by - ay;
  const e1z = bz - az;
  const e2x = cx - ax;
  const e2y = cy - ay;
  const e2z = cz - az;
  let nx = e1y * e2z - e1z * e2y;
  let ny = e1z * e2x - e1x * e2z;
  let nz = e1x * e2y - e1y * e2x;
  if (nx * nx + ny * ny + nz * nz < 1e-16) return;
  if (nx * preferNx + ny * preferNy + nz * preferNz < 0) {
    b.indices.push(i0, i2, i1);
  } else {
    b.indices.push(i0, i1, i2);
  }
}

/** Face strip between two columns with N shared height rings. */
export function shellFaceBands(
  b: ShellBucket,
  leftIdx: readonly number[],
  rightIdx: readonly number[],
  preferNx: number,
  preferNz: number
): void {
  const n = Math.min(leftIdx.length, rightIdx.length);
  const pos = b.positions;
  for (let r = 0; r < n - 1; r++) {
    const L0 = leftIdx[r]!;
    const L1 = leftIdx[r + 1]!;
    const R0 = rightIdx[r]!;
    const R1 = rightIdx[r + 1]!;
    // Reject needle stretch: full freefall on near-zero plan (vertical fin)
    const xs = [
      pos[L0 * 3]!,
      pos[L1 * 3]!,
      pos[R0 * 3]!,
      pos[R1 * 3]!,
    ];
    const ys = [
      pos[L0 * 3 + 1]!,
      pos[L1 * 3 + 1]!,
      pos[R0 * 3 + 1]!,
      pos[R1 * 3 + 1]!,
    ];
    const zs = [
      pos[L0 * 3 + 2]!,
      pos[L1 * 3 + 2]!,
      pos[R0 * 3 + 2]!,
      pos[R1 * 3 + 2]!,
    ];
    const plan =
      Math.hypot(
        Math.max(...xs) - Math.min(...xs),
        Math.max(...zs) - Math.min(...zs)
      ) || 0;
    const dy = Math.max(...ys) - Math.min(...ys);
    // Only reject true zero-plan needles — freeform-legal panels (≥ PLAN_B_MIN_SEG)
    // may be steep freefall shell faces (Option A). Hard 0.36 killed 0.2m dig faces.
    if (dy > 2.5 && plan < PLAN_B_MIN_SEG * 0.5) continue;
    shellPushTri(b, L0, R0, R1, preferNx, preferNz);
    shellPushTri(b, L0, R1, L1, preferNx, preferNz);
  }
}
