/**
 * Walk grade budget for sloped corridors.
 * Gen must produce plan run ≥ minRun before linear Y is applied.
 */
import { CELL_SIZE, MAX_WALK_SLOPE_DEG } from './config';
import { sampleCorridorCenterline } from './outline';
import type { Room } from './types';

export { MAX_WALK_SLOPE_DEG };

export const MAX_WALK_SLOPE_RAD = (MAX_WALK_SLOPE_DEG * Math.PI) / 180;
export const MAX_WALK_SLOPE_TAN = Math.tan(MAX_WALK_SLOPE_RAD);

/** Minimum horizontal run (meters) for a given rise at max grade. */
export function minRunMeters(riseMeters: number): number {
  const r = Math.abs(riseMeters);
  if (r < 1e-9) return 0;
  return r / MAX_WALK_SLOPE_TAN;
}

/** Minimum path length in grid cells for a world-space rise. */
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

/** Grade in degrees from rise and horizontal run (same units). */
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

/**
 * World-meter plan length of a corridor spine (sampled centerline).
 */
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
