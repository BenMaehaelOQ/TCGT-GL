/**
 * Shared XYZ seating for hybrid floors, walls, passages, and 5u joins.
 *
 * Contract (world meters):
 *   storyY[band] / clearing.y  = floor TOP surface (walk Y)
 *   floor slab mid             = floorTop − FLOOR_H/2
 *   wall yBot                  = floorTop − WALL_FLOOR_OVERLAP
 *   corridor centerline Y      = floor top (matches room tops at mouths)
 *   sloped corridor            = Y from arc-length along spine only
 *                                (left rail Y ≡ right rail Y at same station)
 *   5u join seat Y             = floorTop (dihedral edge at wall×floor)
 */
import { FLOOR_H, WALL_FLOOR_OVERLAP } from './config';
import { sampleCorridorCenterline } from './footprint';
import type { HybridClearing, Pt } from './types';

/** Mesh place Y for a floor slab whose top face is at floorTop. */
export function floorMeshMidY(floorTop: number, height = FLOOR_H): number {
  return floorTop - height * 0.5;
}

/** Wall bottom Y: seats on floor top, slight sink for bevel interpenetration. */
export function wallSeatY(floorTop: number): number {
  return floorTop - WALL_FLOOR_OVERLAP;
}

type WorldXZ = {
  worldX: (gx: number) => number;
  worldZ: (gz: number) => number;
};

/**
 * World-space spine samples for a corridor (plan only).
 * Uses winding waypoints when present; else quadratic Bezier.
 * Dense enough that left/right project to the same station.
 */
export function corridorSpinePlan(
  spine: NonNullable<HybridClearing['spine']>,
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

/**
 * Continuous arc-length t∈[0,1] of the closest point on the spine polyline.
 * Same foot for left/right at a station → same Y (level cross-section).
 * Continuous (not discrete samples) so wall edges get smooth grade, not stair jumps.
 *
 * When `preferT` is set, bias toward that arc param so sequential rim verts
 * on winding S-curves don't snap to a distant fold of the path.
 */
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
  // Soft window: prefer feet within ~25% of path length of previous
  const window = total * 0.28;

  for (let i = 0; i < spinePlan.length - 1; i++) {
    const a = spinePlan[i]!;
    const b = spinePlan[i + 1]!;
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const ab2 = abx * abx + abz * abz;
    let u = 0;
    if (ab2 > 1e-14) {
      u = Math.max(
        0,
        Math.min(1, ((x - a.x) * abx + (z - a.z) * abz) / ab2)
      );
    }
    const px = a.x + abx * u;
    const pz = a.z + abz * u;
    const d2 = (px - x) * (px - x) + (pz - z) * (pz - z);
    const s = cum[i]! + u * Math.hypot(abx, abz);
    // Distance cost + mild continuity cost (keeps winding rim grade smooth)
    let score = d2;
    if (prefS != null) {
      const ds = Math.abs(s - prefS);
      // Strongly prefer local foot; still allow true nearest if far closer
      score += (ds * ds) / Math.max(1e-6, window * window) * (total * total * 0.04);
    }
    if (score < bestScore) {
      bestScore = score;
      bestS = s;
    }
  }

  return Math.max(0, Math.min(1, bestS / total));
}

/** Floor-top Y at normalized run t∈[0,1] (linear y → yEnd). */
export function floorTopAtT(y: number, yEnd: number, t: number): number {
  const u = Math.max(0, Math.min(1, t));
  return y + (yEnd - y) * u;
}

/** Floor-top Y at loft station i (linear along run). */
export function floorTopAtStation(
  y: number,
  yEnd: number,
  stationIndex: number,
  stationCount: number
): number {
  if (stationCount <= 1) return y;
  return floorTopAtT(y, yEnd, stationIndex / (stationCount - 1));
}

/**
 * Floor-top Y on a room at world XZ.
 * Flat rooms → y.
 * Sloped corridors → continuous spine arc-length (level left↔right at same t).
 */
export function roomFloorTopY(
  c: Pick<HybridClearing, 'y' | 'yEnd' | 'spine' | 'kind'>,
  x: number,
  z: number,
  worldX: (gx: number) => number,
  worldZ: (gz: number) => number,
  spinePlanCache?: readonly Pt[]
): number {
  if (c.yEnd == null || !c.spine || c.kind !== 'corridor') return c.y;
  const plan =
    spinePlanCache ?? corridorSpinePlan(c.spine, worldX, worldZ, 64);
  const t = spineArcParamT(plan, x, z);
  return floorTopAtT(c.y, c.yEnd, t);
}

/**
 * Per-rim floor tops for a sloped corridor (continuous grade along spine).
 * Shared spine plan → L/R at same station share Y.
 */
export function roomFloorTopsOnRim(
  c: Pick<HybridClearing, 'y' | 'yEnd' | 'spine' | 'kind'>,
  rim: readonly Pt[],
  wfn: WorldXZ
): number[] {
  if (c.yEnd == null || !c.spine || c.kind !== 'corridor') {
    return rim.map(() => c.y);
  }
  // Dense spine so short wall edges get smooth ΔY (no stair jumps)
  const plan = corridorSpinePlan(c.spine, wfn.worldX, wfn.worldZ, 96);
  // Sequential nearest-with-bias, then clamp |Δt| so a winding fold can't
  // dump a full story of rise on one densified rim edge.
  const raw: number[] = [];
  let prevT = spineArcParamT(plan, rim[0]!.x, rim[0]!.z);
  raw.push(prevT);
  for (let i = 1; i < rim.length; i++) {
    const t = spineArcParamT(plan, rim[i]!.x, rim[i]!.z, prevT);
    raw.push(t);
    prevT = t;
  }
  // Arc-length of densified rim ≈ perimeter; one step ≈ RIM rate ≪ path
  const maxDt = 0.06;
  const ts = raw.slice();
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 1; i < ts.length; i++) {
      const d = ts[i]! - ts[i - 1]!;
      if (d > maxDt) ts[i] = ts[i - 1]! + maxDt;
      else if (d < -maxDt) ts[i] = ts[i - 1]! - maxDt;
    }
    // Closed ring: smooth wrap last→first once
    if (ts.length >= 2) {
      const d = ts[0]! - ts[ts.length - 1]!;
      if (d > maxDt) ts[0] = ts[ts.length - 1]! + maxDt;
      else if (d < -maxDt) ts[0] = ts[ts.length - 1]! - maxDt;
    }
  }
  return ts.map((t) =>
    floorTopAtT(c.y, c.yEnd!, Math.max(0, Math.min(1, t)))
  );
}

/** 5u join origin Y at the floor×wall dihedral (floor top). */
export function joinSeatY(floorTop: number): number {
  return floorTop;
}

/** Floor top recovered from a wall seat Y. */
export function floorTopFromWallSeat(yBot: number): number {
  return yBot + WALL_FLOOR_OVERLAP;
}

/** Wall extrude height from seat → top. */
export function wallExtrudeHeight(yBot: number, yTop: number): number {
  return Math.max(0.2, yTop - yBot);
}
