import { MAX_WALK_SLOPE_TAN } from '../../dungeonHy4/slope';
import type { Pt } from '../types';
import type { PathStation } from './types';

/**
 * Single rise-over-run: flat at yA until freeRim (g0), linear grade on free run,
 * flat at yB after freeRim (g1). Y depends only on s — never on width.
 */
export function floorTopAtT(
  yA: number,
  yB: number,
  s: number,
  g0: number,
  g1: number
): number {
  if (s <= g0 + 1e-9) return yA;
  if (s >= g1 - 1e-9) return yB;
  const u = (s - g0) / Math.max(1e-9, g1 - g0);
  return yA + (yB - yA) * u;
}

/** Arc-length fraction s of densified spine closest to a world plan point. */
export function arcSClosest(
  spine: readonly Pt[],
  cum: readonly number[],
  total: number,
  target: Pt
): number {
  let bestI = 0;
  let bestD = Infinity;
  for (let i = 0; i < spine.length; i++) {
    const d = Math.hypot(spine[i]!.x - target.x, spine[i]!.z - target.z);
    if (d < bestD) {
      bestD = d;
      bestI = i;
    }
  }
  return (cum[bestI] ?? 0) / Math.max(total, 1e-9);
}

/**
 * FreeRim grade band — freeRim plan points define g0/g1 and are sacred.
 *
 * NEVER expand g0/g1 past freeRim into pad tails to buy pitch run
 * (that put rising Y over pad plan and broke void-neighbor mouths).
 * If freeRim→freeRim run is too short for ≤45°: keep freeRim fixed;
 * pitch repair flattens/reshapes free-run *between* freeRims only.
 * Short spans may still exceed pitch — IR must supply more free-run plan later.
 *
 * @param tanCCap unused when freeRims lock the band (kept for call-site stability).
 */
export function freeRimGradeBand(
  spine: readonly Pt[],
  cum: readonly number[],
  centerRun: number,
  g0In: number,
  g1In: number,
  frA: Pt | null,
  frB: Pt | null,
  _rise: number,
  _tanCCap: number = MAX_WALK_SLOPE_TAN
): { g0: number; g1: number } {
  let g0 = g0In;
  let g1 = g1In;
  if (frA && frB) {
    // Lock grade to freeRim arc fractions — no pad expansion.
    g0 = arcSClosest(spine, cum, centerRun, frA);
    g1 = arcSClosest(spine, cum, centerRun, frB);
    if (g1 < g0) {
      const t = g0;
      g0 = g1;
      g1 = t;
    }
    return { g0, g1 };
  }
  // No freeRim points: keep IR band; only enforce a tiny positive span.
  if (g1 < g0 + 0.04) g1 = Math.min(1, g0 + 0.04);
  return { g0, g1 };
}

/** Max plan-edge pitch (deg) on free-run L/R rails — the loft walk surface edges. */
export function maxFreeRunEdgePitchDeg(
  stations: readonly PathStation[],
  g0: number,
  g1: number
): number {
  let maxDeg = 0;
  for (let i = 1; i < stations.length; i++) {
    const a = stations[i - 1]!;
    const b = stations[i]!;
    const sm = (a.s + b.s) * 0.5;
    if (sm + 1e-9 < g0 || sm - 1e-9 > g1) continue;
    const dy = Math.abs(b.y - a.y);
    if (dy < 1e-9) continue;
    for (const side of ['L', 'R'] as const) {
      const A = side === 'L' ? a.L : a.R;
      const B = side === 'L' ? b.L : b.R;
      const ds = Math.hypot(B.x - A.x, B.z - A.z);
      if (ds < 1e-6) {
        // Collapsed rail + rise = vertical
        maxDeg = Math.max(maxDeg, 90);
        continue;
      }
      maxDeg = Math.max(maxDeg, (Math.atan2(dy, ds) * 180) / Math.PI);
    }
  }
  return maxDeg;
}
