/**
 * Wall columns + freefall-aligned dig roots.
 *
 * Playable free-plan walls: floor → A (1×1 skirt) → WALL_HEIGHT vertical face.
 * Dig under elevated walls uses freefall dual-easement rings matching cliffs.
 */
import {
  CELL_SIZE,
  SLOPE_STEP_MAX,
  STORY_RISE,
  WALL_HEIGHT,
} from './dungeonTypes';
import { JOIN_RISE } from './shellJoin';
import {
  buildFreefallFace,
  isCliffSection,
  type ShellColumn,
} from './shellExtrude';
import { CLIFF_FACE_BAND_STEP } from './shellMesh';

/** Plan radius: wall within this of freefall inherits cliff low roots. */
export const WALL_ROOT_NEAR_CLIFF = CELL_SIZE * 2.6;

const MIN_ROOT = SLOPE_STEP_MAX * 0.35;

export function wallHasDig(c: Pick<ShellColumn, 'oYLow' | 'oYHigh'>): boolean {
  return c.oYHigh - c.oYLow > 0.12;
}

/**
 * Dual-easement freefall face for dig — same ring Y as cliffs (0.5m bands).
 * Face spans full oYLow→oYHigh; joinLow/high = interior A peaks for aprons.
 * No sky tower above high pad.
 */
export function wallRootFreefallRings(
  oYLow: number,
  oYHigh: number,
  ringN?: number
): { ys: number[]; vs: number[]; joinLowRing: number; joinHighRing: number } {
  const rise = Math.max(1e-3, oYHigh - oYLow);
  const n =
    ringN ??
    Math.max(3, Math.ceil(rise / CLIFF_FACE_BAND_STEP) + 1);
  return buildFreefallFace(oYLow, oYHigh, n);
}

/**
 * Free-plan wall face: floor O → A (apron attach) → WALL_HEIGHT top.
 * Vertical extrusion along freeform samples — readable from floor ramps.
 * Apron still leaves at A (oY + JOIN_RISE); top is the visible wall face.
 */
export function wallFlatFaceRings(
  oY: number,
  wallH = WALL_HEIGHT
): { ys: number[]; vs: number[]; joinA: number } {
  const y0 = oY;
  const yA = oY + JOIN_RISE;
  const yTop = oY + Math.max(wallH, JOIN_RISE + 0.5);
  const ys = [y0, yA, yTop];
  const span = Math.max(1e-3, yTop - y0);
  return {
    ys,
    vs: ys.map((y) => (y - y0) / span),
    joinA: 1,
  };
}

/** Flat wall forced to ringN: floor → A → wall top. */
export function wallFlatFaceRingsN(
  oY: number,
  ringN: number,
  wallH = WALL_HEIGHT
): { ys: number[]; vs: number[]; joinA: number } {
  const n = Math.max(3, ringN | 0);
  const y0 = oY;
  const yA = oY + JOIN_RISE;
  const yTop = oY + Math.max(wallH, JOIN_RISE + 0.5);
  // Put A near JOIN_RISE fraction of total height
  const joinA = Math.max(
    1,
    Math.min(n - 2, Math.round((JOIN_RISE / Math.max(1e-3, yTop - y0)) * (n - 1)))
  );
  const ys: number[] = new Array(n);
  for (let r = 0; r < n; r++) {
    if (r === 0) ys[r] = y0;
    else if (r === joinA) ys[r] = yA;
    else if (r >= n - 1) ys[r] = yTop;
    else if (r < joinA) ys[r] = y0 + (yA - y0) * (r / joinA);
    else {
      ys[r] =
        yA + (yTop - yA) * ((r - joinA) / Math.max(1, n - 1 - joinA));
    }
  }
  ys[0] = y0;
  ys[joinA] = yA;
  ys[n - 1] = yTop;
  const span = Math.max(1e-3, yTop - y0);
  return { ys, vs: ys.map((y) => (y - y0) / span), joinA };
}

/**
 * Wall column rings: dig → freefall dual-easement; flat → floor→A→wall top.
 */
export function buildWallColumnRings(
  oYLow: number,
  oYHigh: number,
  ringN?: number
): {
  ys: number[];
  vs: number[];
  joinLowRing: number;
  joinHighRing: number;
  oYLow: number;
  oYHigh: number;
} {
  if (oYHigh - oYLow >= MIN_ROOT) {
    const wr = wallRootFreefallRings(oYLow, oYHigh, ringN);
    return {
      ys: wr.ys,
      vs: wr.vs,
      joinLowRing: wr.joinLowRing,
      joinHighRing: wr.joinHighRing,
      oYLow,
      oYHigh,
    };
  }
  const flat = ringN
    ? wallFlatFaceRingsN(oYHigh, ringN)
    : wallFlatFaceRings(oYHigh);
  return {
    ys: flat.ys,
    vs: flat.vs,
    joinLowRing: flat.joinA,
    joinHighRing: flat.joinA,
    oYLow: oYHigh,
    oYHigh,
  };
}

function applyWallRootsFromCliffs(
  walls: ShellColumn[],
  cliffs: readonly ShellColumn[]
): void {
  const freefalls: ShellColumn[] = [];
  for (const c of cliffs) {
    if (!isCliffSection(c.section)) continue;
    if (c.oYHigh - c.oYLow < MIN_ROOT) continue;
    freefalls.push(c);
  }
  if (!freefalls.length) return;

  for (let i = 0; i < walls.length; i++) {
    const c = walls[i]!;
    if (isCliffSection(c.section) || c.section === 'rim') continue;

    let rootLow = c.oYLow;
    let hit = false;
    for (const cl of freefalls) {
      const d = Math.hypot(cl.x - c.x, cl.z - c.z);
      if (d > WALL_ROOT_NEAR_CLIFF) continue;
      if (c.oYHigh + 0.35 < cl.oYLow) continue;
      const highAlign =
        Math.abs(cl.oYHigh - c.oYHigh) < STORY_RISE * 1.15 + 0.75;
      const wallOnHighPad = c.oYHigh >= cl.oYLow + MIN_ROOT * 0.5;
      const nearHighLip = Math.abs(c.oYHigh - cl.oYHigh) < 1.25;
      if (!highAlign && !wallOnHighPad && !nearHighLip) continue;
      if (cl.oYLow < rootLow - 0.02) {
        rootLow = cl.oYLow;
        hit = true;
      }
    }
    if (!hit) continue;
    if (c.oYHigh - rootLow < MIN_ROOT) continue;
    if (
      Math.abs(rootLow - c.oYLow) < 0.04 &&
      c.joinLowRing === 0 &&
      c.joinHighRing === c.ys.length - 1 &&
      c.ys.length >= 3
    ) {
      continue;
    }

    const wr = wallRootFreefallRings(rootLow, c.oYHigh);
    walls[i] = {
      ...c,
      oYLow: rootLow,
      oYHigh: c.oYHigh,
      ys: wr.ys,
      vs: wr.vs,
      joinLowRing: wr.joinLowRing,
      joinHighRing: wr.joinHighRing,
      section: 'wall',
    };
  }
}

export function rootWallsBesideCliffs(
  cols: readonly ShellColumn[]
): ShellColumn[] {
  if (cols.length < 2) {
    return cols.map((c) => ({ ...c, ys: c.ys.slice(), vs: c.vs.slice() }));
  }
  const out = cols.map((c) => ({ ...c, ys: c.ys.slice(), vs: c.vs.slice() }));
  applyWallRootsFromCliffs(out, out);
  return out;
}

export function rootWallsBesideCliffsGlobal(paths: ShellColumn[][]): void {
  const all: ShellColumn[] = [];
  for (const p of paths) {
    for (const c of p) all.push(c);
  }
  if (all.length < 2) return;
  for (const p of paths) {
    applyWallRootsFromCliffs(p, all);
  }
}

/**
 * Shared ringN: freefall dig uses dual-easement bands; flat walls stay floor+A.
 */
export function unifyPathRingCounts(cols: readonly ShellColumn[]): ShellColumn[] {
  if (cols.length < 2) {
    return cols.map((c) => ({ ...c, ys: c.ys.slice(), vs: c.vs.slice() }));
  }
  let hasCliff = false;
  let maxCliff = 0;
  let maxWall = 0;
  let maxDig = 0;
  for (const c of cols) {
    if (isCliffSection(c.section)) {
      hasCliff = true;
      maxCliff = Math.max(maxCliff, c.ys.length);
      maxDig = Math.max(maxDig, c.oYHigh - c.oYLow);
    } else if (wallHasDig(c)) {
      maxCliff = Math.max(maxCliff, c.ys.length);
      maxDig = Math.max(maxDig, c.oYHigh - c.oYLow);
    } else {
      maxWall = Math.max(maxWall, c.ys.length);
    }
  }
  // Freefall dig: 0.5m bands. Flat walls keep their own WALL_HEIGHT topology
  // unless forced to share ringN with freefall (then remap carefully).
  const digBands =
    maxDig > 0.12
      ? Math.max(3, Math.ceil(maxDig / CLIFF_FACE_BAND_STEP) + 1)
      : 0;
  const ringN =
    hasCliff || digBands > 0
      ? Math.max(4, digBands, maxCliff, maxWall)
      : Math.max(3, maxWall);

  return cols.map((c) => {
    if (isCliffSection(c.section)) {
      const face = buildFreefallFace(c.oYLow, c.oYHigh, ringN);
      return {
        ...c,
        section: 'cliff' as const,
        ys: face.ys,
        vs: face.vs,
        joinLowRing: face.joinLowRing,
        joinHighRing: face.joinHighRing,
      };
    }
    if (wallHasDig(c)) {
      const wr = wallRootFreefallRings(c.oYLow, c.oYHigh, ringN);
      return {
        ...c,
        section: c.section === 'rim' ? ('rim' as const) : ('wall' as const),
        ys: wr.ys,
        vs: wr.vs,
        joinLowRing: wr.joinLowRing,
        joinHighRing: wr.joinHighRing,
      };
    }
    // Solid playable wall: floor → A → WALL_HEIGHT (restore walls in rooms)
    if (c.ys.length === ringN && !hasCliff) {
      return { ...c, ys: c.ys.slice(), vs: c.vs.slice() };
    }
    const flat = wallFlatFaceRingsN(c.oYHigh, hasCliff ? ringN : Math.max(3, c.ys.length));
    return {
      ...c,
      section: c.section === 'rim' ? ('rim' as const) : ('wall' as const),
      ys: flat.ys,
      vs: flat.vs,
      oYLow: c.oYHigh,
      oYHigh: c.oYHigh,
      joinLowRing: flat.joinA,
      joinHighRing: flat.joinA,
    };
  });
}
