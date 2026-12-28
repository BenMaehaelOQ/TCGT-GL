/**
 * XYZ seating: floor top = walk; wall seat = top − overlap; 5u join at floor top.
 */
import { FLOOR_H, WALL_FLOOR_OVERLAP } from './config';
import { sampleCorridorCenterline } from './outline';
import type { Pt, Room } from './types';

export function floorMeshMidY(floorTop: number, height = FLOOR_H): number {
  return floorTop - height * 0.5;
}

export function wallSeatY(floorTop: number): number {
  return floorTop - WALL_FLOOR_OVERLAP;
}

export function joinSeatY(floorTop: number): number {
  return floorTop;
}

export function corridorSpinePlan(
  spine: NonNullable<Room['spine']>,
  worldX: (gx: number) => number,
  worldZ: (gz: number) => number,
  samples = 48
): Pt[] {
  return sampleCorridorCenterline(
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
}

export function spineArcParamT(
  spinePlan: readonly Pt[],
  x: number,
  z: number,
  preferT?: number
): number {
  if (spinePlan.length < 2) return 0;
  const cum: number[] = [0];
  for (let i = 1; i < spinePlan.length; i++) {
    const a = spinePlan[i - 1]!;
    const b = spinePlan[i]!;
    cum.push(cum[i - 1]! + Math.hypot(b.x - a.x, b.z - a.z));
  }
  const total = cum[cum.length - 1]!;
  if (total < 1e-9) return 0;

  let bestScore = Infinity;
  let bestS = 0;
  const prefS =
    preferT != null ? Math.max(0, Math.min(1, preferT)) * total : null;
  const window = total * 0.28;

  for (let i = 0; i < spinePlan.length - 1; i++) {
    const a = spinePlan[i]!;
    const b = spinePlan[i + 1]!;
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const ab2 = abx * abx + abz * abz;
    let u = 0;
    if (ab2 > 1e-14) {
      u = Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.z) * abz) / ab2));
    }
    const px = a.x + abx * u;
    const pz = a.z + abz * u;
    const d2 = (px - x) * (px - x) + (pz - z) * (pz - z);
    const s = cum[i]! + u * Math.hypot(abx, abz);
    let score = d2;
    if (prefS != null) {
      const ds = Math.abs(s - prefS);
      score +=
        ((ds * ds) / Math.max(1e-6, window * window)) * (total * total * 0.04);
    }
    if (score < bestScore) {
      bestScore = score;
      bestS = s;
    }
  }
  return Math.max(0, Math.min(1, bestS / total));
}

/**
 * Floor top along a corridor parameter t ∈ [0,1].
 * With gradeT0/gradeT1: flat at y before gradeT0, linear grade between,
 * flat at yEnd after gradeT1 (flat tails center→rim into each pad).
 */
export function floorTopAtT(
  y: number,
  yEnd: number,
  t: number,
  gradeT0 = 0,
  gradeT1 = 1
): number {
  const u = Math.max(0, Math.min(1, t));
  // Always climb from lower to higher so Y never self-bends along s
  const yLo = Math.min(y, yEnd);
  const yHi = Math.max(y, yEnd);
  if (yHi - yLo < 1e-12) return yLo;
  const g0 = Math.max(0, Math.min(1, gradeT0));
  const g1 = Math.max(g0 + 1e-6, Math.min(1, gradeT1));
  if (u <= g0) return yLo;
  if (u >= g1) return yHi;
  const v = (u - g0) / (g1 - g0);
  return yLo + (yHi - yLo) * v;
}

export function floorTopAtStation(
  y: number,
  yEnd: number,
  stationIndex: number,
  stationCount: number,
  /** Prefer arc-length params when rails stamp them (level L/R). */
  stationT?: readonly number[],
  gradeT0 = 0,
  gradeT1 = 1
): number {
  if (stationCount <= 1) return y;
  const t =
    stationT && stationT.length === stationCount
      ? stationT[stationIndex] ?? 0
      : stationIndex / (stationCount - 1);
  return floorTopAtT(y, yEnd, t, gradeT0, gradeT1);
}

/**
 * Per-rim floor tops for a sloped corridor.
 *
 * Prefer stamped spine `t` on rim verts (from rail construction) so left and
 * right rails share elevation — level cross-section, slope only along run.
 * Honors spine.gradeT0/gradeT1 for flat tails.
 */
export function roomFloorTopsOnRim(
  c: Pick<Room, 'y' | 'yEnd' | 'spine' | 'kind'>,
  rim: readonly Pt[],
  wfn: { worldX: (gx: number) => number; worldZ: (gz: number) => number }
): number[] {
  if (c.yEnd == null || !c.spine || c.kind !== 'corridor') {
    return rim.map(() => c.y);
  }

  const g0 = c.spine.gradeT0 ?? 0;
  const g1 = c.spine.gradeT1 ?? 1;

  const stamped = rim.filter((p) => p.t != null).length;
  if (stamped >= rim.length * 0.85) {
    return rim.map((p) =>
      floorTopAtT(c.y, c.yEnd!, Math.max(0, Math.min(1, p.t ?? 0)), g0, g1)
    );
  }

  // Fallback (open densify lost t): project to spine — may bank; avoid when possible
  const plan = corridorSpinePlan(c.spine, wfn.worldX, wfn.worldZ, 96);
  const raw: number[] = [];
  let prevT = spineArcParamT(plan, rim[0]!.x, rim[0]!.z);
  raw.push(prevT);
  for (let i = 1; i < rim.length; i++) {
    const t = spineArcParamT(plan, rim[i]!.x, rim[i]!.z, prevT);
    raw.push(t);
    prevT = t;
  }
  return raw.map((t) =>
    floorTopAtT(c.y, c.yEnd!, Math.max(0, Math.min(1, t)), g0, g1)
  );
}
