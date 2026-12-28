/**
 * Walk grade + slope clearance for hy4 corridors.
 *
 * Clearance (user-specified):
 * - XZ: ≥ SLOPE_CLEARANCE_M (3m) between non-local centerline samples
 *   (“between any two sides of a curve”)
 * - Y: if two non-local samples are within 3m in XZ, |ΔY| ≥ 3m
 *   (“height between any Y intersection”)
 *
 * R_min = max(W / slack, CLEARANCE) from full width W.
 */
import {
  CELL_SIZE,
  MAX_WALK_SLOPE_DEG,
  SLOPE_CLEARANCE_M,
  SLOPE_HALF_WIDTH_M,
  SLOPE_KAPPA_HW_SLACK,
  SLOPE_WIDTH_M,
} from './config';
import { sampleCorridorCenterline } from './outline';
import type { Room } from './types';

export {
  MAX_WALK_SLOPE_DEG,
  SLOPE_CLEARANCE_M,
  SLOPE_WIDTH_M,
  SLOPE_HALF_WIDTH_M,
};

export const MAX_WALK_SLOPE_RAD = (MAX_WALK_SLOPE_DEG * Math.PI) / 180;
export const MAX_WALK_SLOPE_TAN = Math.tan(MAX_WALK_SLOPE_RAD);

/**
 * Min centerline plan separation so a ribbon of full width W cannot
 * self-touch (non-local samples must stay ≥ W apart).
 */
export function ribbonSelfClearMeters(
  fullWidthMeters: number = SLOPE_WIDTH_M
): number {
  return Math.max(fullWidthMeters, SLOPE_CLEARANCE_M);
}

/**
 * Min centerline turn radius (meters).
 * Large enough that a winding path of this width cannot fold onto its own floor:
 *   R ≥ W / κ_slack  and  R ≥ W  (U-turn legs stay ≥ W apart on centerline).
 */
export function minTurnRadiusMeters(
  fullWidthMeters: number = SLOPE_WIDTH_M
): number {
  const W = Math.max(fullWidthMeters, 1e-6);
  const byKappa = W / SLOPE_KAPPA_HW_SLACK;
  return Math.max(byKappa, W, SLOPE_CLEARANCE_M);
}

export function minTurnRadiusCells(fullWidthCells?: number): number {
  const wM =
    fullWidthCells != null
      ? fullWidthCells * CELL_SIZE
      : SLOPE_WIDTH_M;
  return minTurnRadiusMeters(wM) / CELL_SIZE;
}

export function maxKappaForFullWidthMeters(
  fullWidthMeters: number = SLOPE_WIDTH_M
): number {
  return 1 / minTurnRadiusMeters(fullWidthMeters);
}

/** @deprecated use maxKappaForFullWidthMeters */
export function maxKappaForHalfWidthMeters(
  halfWidthMeters: number = SLOPE_HALF_WIDTH_M
): number {
  return maxKappaForFullWidthMeters(2 * halfWidthMeters);
}

export function densifyPolylineMeters(
  pts: readonly { x: number; z: number }[],
  stepMeters: number
): { x: number; z: number }[] {
  if (pts.length < 2) return pts.map((p) => ({ x: p.x, z: p.z }));
  const step = Math.max(0.05, stepMeters);
  const out: { x: number; z: number }[] = [{ x: pts[0]!.x, z: pts[0]!.z }];
  for (let s = 0; s < pts.length - 1; s++) {
    const a = pts[s]!;
    const b = pts[s + 1]!;
    const L = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.ceil(L / step));
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      out.push({
        x: a.x + (b.x - a.x) * t,
        z: a.z + (b.z - a.z) * t,
      });
    }
  }
  return out;
}

/**
 * Along-path skip before two samples count as "non-local".
 *
 * Must be **> clear**: on any smooth curve, chord < arc, so skip==clear
 * rejects every bend (gentle wind, free-rim mouth elbows) as a false
 * self-touch. 2× clear still catches real hairpins / figure‑8 folds
 * while allowing ribbon-safe meanders and center→rim→grade joins.
 */
export function pathNonLocalSkipMeters(
  clearMeters: number = SLOPE_CLEARANCE_M
): number {
  return Math.max(clearMeters * 2, clearMeters + 1e-6);
}

/**
 * XZ clearance: non-local samples stay ≥ clear apart in plan
 * (ribbon / corridor floor cannot fold onto another part of itself).
 */
export function pathXzClearsMeters(
  pts: readonly { x: number; z: number }[],
  clearMeters: number = SLOPE_CLEARANCE_M
): boolean {
  const dense = densifyPolylineMeters(pts, Math.min(0.4, clearMeters * 0.25));
  if (dense.length < 4) return true;
  const skip = pathNonLocalSkipMeters(clearMeters);
  const n = dense.length;
  const cum: number[] = [0];
  for (let i = 1; i < n; i++) {
    cum.push(
      cum[i - 1]! +
        Math.hypot(
          dense[i]!.x - dense[i - 1]!.x,
          dense[i]!.z - dense[i - 1]!.z
        )
    );
  }
  const c2 = clearMeters * clearMeters;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (cum[j]! - cum[i]! < skip) continue;
      const dx = dense[i]!.x - dense[j]!.x;
      const dz = dense[i]!.z - dense[j]!.z;
      if (dx * dx + dz * dz < c2) return false;
    }
  }
  return true;
}

/**
 * Combined clearance: if two non-local samples are within clearMeters in XZ,
 * they must differ by ≥ clearMeters in Y (height between Y-intersections).
 * pts: {x,z,y?} in meters. If y missing, only XZ check applies.
 */
export function pathClears3m(
  pts: readonly { x: number; z: number; y?: number }[],
  clearMeters: number = SLOPE_CLEARANCE_M
): boolean {
  const dense = densifyPolylineMeters(pts, Math.min(0.4, clearMeters * 0.25));
  // Attach Y by arc param if provided on originals
  const hasY = pts.some((p) => p.y != null);
  let ys: number[] | null = null;
  if (hasY && pts.length >= 2) {
    // Linear Y along densified path from endpoint Y
    const y0 = pts[0]!.y ?? 0;
    const y1 = pts[pts.length - 1]!.y ?? y0;
    const n = dense.length;
    ys = dense.map((_, i) => y0 + (y1 - y0) * (i / Math.max(1, n - 1)));
  }

  if (dense.length < 4) return true;
  const skip = pathNonLocalSkipMeters(clearMeters);
  const n = dense.length;
  const cum: number[] = [0];
  for (let i = 1; i < n; i++) {
    cum.push(
      cum[i - 1]! +
        Math.hypot(
          dense[i]!.x - dense[i - 1]!.x,
          dense[i]!.z - dense[i - 1]!.z
        )
    );
  }
  const c2 = clearMeters * clearMeters;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (cum[j]! - cum[i]! < skip) continue;
      const dx = dense[i]!.x - dense[j]!.x;
      const dz = dense[i]!.z - dense[j]!.z;
      const d2 = dx * dx + dz * dz;
      if (d2 >= c2) continue; // XZ clear enough
      // XZ intersection-ish: need 3m Y between them
      if (!ys) return false;
      if (Math.abs(ys[i]! - ys[j]!) < clearMeters - 1e-6) return false;
    }
  }
  return true;
}

export function pathXzClearsCells(
  pts: readonly { x: number; z: number }[],
  clearMeters: number = SLOPE_CLEARANCE_M
): boolean {
  return pathXzClearsMeters(
    pts.map((p) => ({ x: p.x * CELL_SIZE, z: p.z * CELL_SIZE })),
    clearMeters
  );
}

/** @deprecated alias — XZ-only clear at 3m */
export function pathSelfClearsMeters(
  pts: readonly { x: number; z: number }[],
  sepMeters: number = SLOPE_CLEARANCE_M
): boolean {
  return pathXzClearsMeters(pts, sepMeters);
}

export function pathSelfClearsCells(
  pts: readonly { x: number; z: number }[],
  sepMeters: number = SLOPE_CLEARANCE_M
): boolean {
  return pathXzClearsCells(pts, sepMeters);
}

export function ribbonSelfSepMeters(): number {
  // User: 3m XZ between curve sides — not W+clearance (that forced Z-hacks)
  return SLOPE_CLEARANCE_M;
}

export function arcLengthForChordMeters(R: number, S: number): number {
  const r = Math.max(R, S * 0.5 + 1e-9);
  const x = Math.min(1 - 1e-12, S / (2 * r));
  return 2 * r * Math.asin(x);
}

export function minChordForArcNeedMeters(R: number, need: number): number {
  const r = Math.max(R, 1e-6);
  const halfAng = Math.min(need / (2 * r), Math.PI * 0.5 - 1e-4);
  return 2 * r * Math.sin(halfAng);
}

/** Single-bulge only: progress along AB never reverses. */
export function pathMonotonicAlongChord(
  pts: readonly { x: number; z: number }[],
  ax: number,
  az: number,
  bx: number,
  bz: number,
  eps = 0.02
): boolean {
  const span = Math.hypot(bx - ax, bz - az) || 1;
  const ux = (bx - ax) / span;
  const uz = (bz - az) / span;
  let prev = -Infinity;
  for (const p of pts) {
    const along = (p.x - ax) * ux + (p.z - az) * uz;
    if (along < prev - eps) return false;
    prev = along;
  }
  return true;
}

/** Single curvature sign (no S / Z reverse bends). */
export function pathSingleCurvatureSign(
  pts: readonly { x: number; z: number }[]
): boolean {
  if (pts.length < 3) return true;
  let sign = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const c = pts[i + 1]!;
    const cross =
      (b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x);
    if (Math.abs(cross) < 1e-8) continue;
    const s = Math.sign(cross);
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

export function maxLateralAmpCells(
  spanCells: number,
  rMinCells: number,
  multiLobeFactor = 1.2
): number {
  const span = Math.max(spanCells, 1e-6);
  const R = Math.max(rMinCells, 1e-6) * multiLobeFactor;
  return (span * span) / (8 * R);
}

export function minRunMeters(riseMeters: number): number {
  const r = Math.abs(riseMeters);
  if (r < 1e-9) return 0;
  return r / MAX_WALK_SLOPE_TAN;
}

/**
 * Min centerline turn radius so a **level-width loft** (Y = y(s) only) keeps
 * the inner rail ≤ max walk pitch.
 *
 * On a curve of radius R, ds_inner ≈ ds_c · (R − hw) / R.
 * Inner pitch tan = tan_c · R / (R − hw). Need tan_inner ≤ tan_max:
 *   R ≥ hw · tan_max / (tan_max − tan_c)
 *
 * At tan_c → tan_max, free-run must be nearly straight (R → ∞).
 */
export function minTurnRadiusForGradeMeters(
  halfWidthM: number,
  centerTan: number,
  maxTan: number = MAX_WALK_SLOPE_TAN
): number {
  const hw = Math.max(halfWidthM, 1e-6);
  const tc = Math.max(0, centerTan);
  const tm = Math.max(maxTan, 1e-6);
  // Always ≥ ~0.9·hw so inner rail never collapses to a cusp
  const floorR = hw * 0.92;
  if (tc < 1e-9) return floorR;
  if (tc >= tm * 0.995) return Math.max(floorR, hw * 80);
  return Math.max(floorR, (hw * tm) / (tm - tc));
}

export function minPathCellsForRise(riseMeters: number): number {
  return minRunMeters(riseMeters) / CELL_SIZE;
}

export function polylineLength(
  pts: readonly { x: number; z: number }[]
): number {
  let L = 0;
  for (let i = 1; i < pts.length; i++) {
    L += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.z - pts[i - 1]!.z);
  }
  return L;
}

export function gradeDegrees(rise: number, run: number): number {
  const r = Math.abs(rise);
  if (r < 1e-9) return 0;
  if (run < 1e-9) return 90;
  return (Math.atan2(r, run) * 180) / Math.PI;
}

export function gradeWithinBudget(
  rise: number,
  run: number,
  maxDeg = MAX_WALK_SLOPE_DEG
): boolean {
  return gradeDegrees(rise, run) <= maxDeg + 1e-3;
}

export function corridorPlanRunMeters(
  spine: NonNullable<Room['spine']>,
  worldX: (gx: number) => number,
  worldZ: (gz: number) => number,
  samples = 64
): number {
  const plan = sampleCorridorCenterline(
    spine.ax,
    spine.az,
    spine.bx,
    spine.bz,
    spine.cx,
    spine.cz,
    worldX,
    worldZ,
    samples,
    spine.waypoints
  );
  return polylineLength(plan);
}
