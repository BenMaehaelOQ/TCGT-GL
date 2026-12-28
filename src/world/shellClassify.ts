/**
 * Pure free-plan lip classification — single policy for wall vs freefall cliff.
 *
 * No solid-face-steal probe (that invented wall rings outside playable dig).
 * Callers sample heights; this decides section + final oY span.
 */
import {
  DROP_MIN,
  GRID_H,
  GRID_W,
  SLOPE_STEP_MAX,
} from './dungeonTypes';
import { JOIN_RISE } from './shellJoin';

export type LipKind = 'cliff' | 'wall' | 'rim';

export type LipSample = {
  /** Map-border OOB lip → always wall (or rim). */
  onMapEdge: boolean;
  /** Solid wall/pillar placement (wallCell ≥ 0, no drop heights). */
  solidWallLip: boolean;
  /** walk→lower walk with dy past slope budget. */
  pathwayDrop: boolean;
  oYHigh: number;
  oYLow: number;
  /** Min freefall span for dual A peaks (2·JOIN_RISE + slop). */
  minShell: number;
  /** Outer void silhouette only. */
  rim?: boolean;
};

export type LipClass = {
  kind: LipKind;
  oYHigh: number;
  oYLow: number;
  freefall: boolean;
};

/** Min vertical span for dual-easement freefall (shared with shellPaths). */
export function minDualRise(slop = 0.2): number {
  return 2 * JOIN_RISE + slop;
}

/**
 * Classify one free-plan sample.
 *
 * 1. rim → rim
 * 2. map edge → wall (never freefall)
 * 3. pathway drop → always cliff
 * 4. solid wall lip (no drop heights) → wall, dig collapsed
 * 5. dig past slope budget → cliff
 * 6. else wall
 *
 * No "solid face closer than drop" demotion — that spawned extra wall rings
 * outside playable freefall.
 */
export function classifyLip(s: LipSample): LipClass {
  let oYHigh = s.oYHigh;
  let oYLow = s.oYLow;
  if (oYLow > oYHigh) {
    const t = oYLow;
    oYLow = oYHigh;
    oYHigh = t;
  }
  let rise = oYHigh - oYLow;

  if (s.rim) {
    return { kind: 'rim', oYHigh, oYLow: oYHigh, freefall: false };
  }

  if (s.onMapEdge) {
    return { kind: 'wall', oYHigh, oYLow: oYHigh, freefall: false };
  }

  if (s.pathwayDrop) {
    if (rise < s.minShell - 1e-3) {
      oYLow = oYHigh - s.minShell;
      rise = s.minShell;
    }
    return { kind: 'cliff', oYHigh, oYLow, freefall: true };
  }

  if (s.solidWallLip) {
    return { kind: 'wall', oYHigh, oYLow: oYHigh, freefall: false };
  }

  // Elevated dig / void freefall — heights decide, not wall-edge proximity
  const digCliff =
    rise >= SLOPE_STEP_MAX + 1e-4 || rise >= DROP_MIN - 1e-3;
  if (digCliff && rise < s.minShell - 1e-3) {
    oYLow = oYHigh - s.minShell;
    rise = s.minShell;
  }

  if (digCliff && rise >= s.minShell - 1e-3) {
    return { kind: 'cliff', oYHigh, oYLow, freefall: true };
  }
  return { kind: 'wall', oYHigh, oYLow: oYHigh, freefall: false };
}

/** Grid cell on outer border. */
export function isMapEdgeCell(gx: number, gz: number): boolean {
  return gx <= 0 || gz <= 0 || gx >= GRID_W - 1 || gz >= GRID_H - 1;
}

/** Pathway drop heights present and span past slope budget. */
export function isPathwayDropHeights(
  yHi: number | null | undefined,
  yLo: number | null | undefined
): boolean {
  return (
    yHi != null &&
    yLo != null &&
    yHi - yLo >= SLOPE_STEP_MAX + 1e-4
  );
}
