/**
 * Floor curtain B rings + clip lips (review #8 split).
 *
 * Prefer finalized shell columns (bake) so B matches extruded apron faces.
 * Free-plan rebuild is fallback only when no bake is active.
 */
import type { DungeonMap } from './dungeonTypes';
import {
  FACE_INSET,
  PLAN_B_MIN_SEG,
  PLAN_PANEL_LEN,
  isClosedPlanPath,
  type PlanPt,
} from './freePlanPath';
import { FLOOR_SHELL_CLIP, JOIN_RUN } from './shellJoin';
import type { FloorClipLip } from './shellFloorClip';
import {
  buildWallFreePlanPaths,
  collectWallRawEdges,
  nearestPlacementEdge,
  type ShellPlacementEdge,
} from './shellLayout';
import { isCliffSection, type ShellColumn } from './shellExtrude';

export type FloorBRingPt = {
  x: number;
  z: number;
  /** Unit into walk / pad. */
  nx: number;
  nz: number;
};

export type FloorBRing = {
  pts: FloorBRingPt[];
  closed: boolean;
};

/** Active bake for lips / walk-expand (set by bakeShellWallColumns). */
export type ShellLipBakeRef = {
  seed: number;
  pathCols: ShellColumn[][];
  pathClosed: boolean[];
  bRings: FloorBRing[];
};

let lastLipBake: ShellLipBakeRef | null = null;

export function setLastShellLipBake(bake: ShellLipBakeRef | null): void {
  lastLipBake = bake;
}

export function getLastShellLipBake(): ShellLipBakeRef | null {
  return lastLipBake;
}

function densifyPlanPolyline(
  pts: readonly PlanPt[],
  maxSeg: number,
  closed: boolean
): PlanPt[] {
  if (pts.length < 2) return pts.map((p) => ({ ...p }));
  // Clamp densify so we never emit sub-min B segments
  const seg = Math.max(maxSeg, PLAN_B_MIN_SEG);
  const out: PlanPt[] = [];
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    out.push({ x: a.x, z: a.z });
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len <= seg + 1e-9) continue;
    const steps = Math.ceil(len / seg);
    for (let k = 1; k < steps; k++) {
      const t = k / steps;
      out.push({
        x: a.x + (b.x - a.x) * t,
        z: a.z + (b.z - a.z) * t,
      });
    }
  }
  if (!closed) out.push({ ...pts[pts.length - 1]! });
  return decimatePlanPolyline(out, PLAN_B_MIN_SEG, closed);
}

export function decimatePlanPolyline(
  pts: readonly PlanPt[],
  minSeg: number,
  closed: boolean
): PlanPt[] {
  if (pts.length < 3) return pts.map((p) => ({ ...p }));
  const out: PlanPt[] = [{ x: pts[0]!.x, z: pts[0]!.z }];
  for (let i = 1; i < pts.length - (closed ? 0 : 1); i++) {
    const p = pts[i]!;
    const last = out[out.length - 1]!;
    if (Math.hypot(p.x - last.x, p.z - last.z) >= minSeg - 1e-9) {
      out.push({ x: p.x, z: p.z });
    }
  }
  if (!closed) {
    const last = pts[pts.length - 1]!;
    const prev = out[out.length - 1]!;
    if (Math.hypot(last.x - prev.x, last.z - prev.z) < 1e-9) {
      /* already */
    } else if (Math.hypot(last.x - prev.x, last.z - prev.z) < minSeg * 0.5 && out.length > 1) {
      out[out.length - 1] = { x: last.x, z: last.z };
    } else {
      out.push({ x: last.x, z: last.z });
    }
  } else if (out.length >= 3) {
    // Ensure first↔last also ≥ minSeg
    const first = out[0]!;
    const last = out[out.length - 1]!;
    if (Math.hypot(first.x - last.x, first.z - last.z) < minSeg - 1e-9 && out.length > 3) {
      out.pop();
    }
  }
  return out.length >= 2 ? out : pts.map((p) => ({ ...p }));
}

export type FloorLipOpts = {
  /**
   * Emit raw walk-edge B segments for 100% stop/coverage queries.
   * Default true. Floor loft mesh uses false (free-plan ribbon only).
   */
  rawFill?: boolean;
  /**
   * Coarser free-plan densify for loft mesh (fewer B segments → no hair bands).
   */
  loftCoarse?: boolean;
};

export function collectFloorClipLips(
  dungeon: DungeonMap,
  opts: FloorLipOpts = {}
): FloorClipLip[] {
  const bake = lastLipBake;
  if (bake && bake.seed === dungeon.seed && bake.bRings.length > 0) {
    return floorClipLipsFromBRings(bake.bRings, opts, dungeon);
  }
  return collectFloorClipLipsFromFreePlan(dungeon, opts);
}

function collectFloorClipLipsFromFreePlan(
  dungeon: DungeonMap,
  opts: FloorLipOpts = {}
): FloorClipLip[] {
  const rawFill = opts.rawFill !== false;
  const loftCoarse = opts.loftCoarse === true;
  const { raw } = collectWallRawEdges(dungeon);
  const paths = buildWallFreePlanPaths(dungeon);
  if (!paths.length && !raw.length) return [];

  const lips: FloorClipLip[] = [];
  const facePull = Math.max(FACE_INSET, FLOOR_SHELL_CLIP * 0.08);
  const maxSeg = loftCoarse
    ? Math.max(1.1, PLAN_PANEL_LEN * 1.35)
    : Math.max(0.35, PLAN_PANEL_LEN * 0.55);

  for (const path of paths) {
    if (path.panels.length < 2) continue;
    const closed = isClosedPlanPath(path.panels);
    const panels = densifyPlanPolyline(path.panels, maxSeg, closed);
    const segN = closed ? panels.length : panels.length - 1;

    const intoN: Array<{ nx: number; nz: number }> = [];
    for (let i = 0; i < panels.length; i++) {
      const p = panels[i]!;
      const edge = nearestPlacementEdge(raw, p.x, p.z);
      let intoX = edge?.sampleNx ?? path.hintNx;
      let intoZ = edge?.sampleNz ?? path.hintNz;
      const i0 = closed
        ? (i - 1 + panels.length) % panels.length
        : Math.max(0, i - 1);
      const i1 = closed
        ? (i + 1) % panels.length
        : Math.min(panels.length - 1, i + 1);
      const a = panels[i0]!;
      const c = panels[i1]!;
      let tx = c.x - a.x;
      let tz = c.z - a.z;
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl;
      tz /= tl;
      let lnx = -tz;
      let lnz = tx;
      if (lnx * intoX + lnz * intoZ < 0) {
        lnx = -lnx;
        lnz = -lnz;
      }
      let nx = lnx * 0.65 + intoX * 0.35;
      let nz = lnz * 0.65 + intoZ * 0.35;
      const nl = Math.hypot(nx, nz) || 1;
      intoN.push({ nx: nx / nl, nz: nz / nl });
    }

    for (let i = 0; i < segN; i++) {
      const p0 = panels[i]!;
      const p1 = panels[(i + 1) % panels.length]!;
      const n0 = intoN[i]!;
      const n1 = intoN[(i + 1) % panels.length]!;
      const ax = p0.x - n0.nx * facePull + n0.nx * JOIN_RUN;
      const az = p0.z - n0.nz * facePull + n0.nz * JOIN_RUN;
      const bx = p1.x - n1.nx * facePull + n1.nx * JOIN_RUN;
      const bz = p1.z - n1.nz * facePull + n1.nz * JOIN_RUN;
      let nx = n0.nx + n1.nx;
      let nz = n0.nz + n1.nz;
      const nl = Math.hypot(nx, nz) || 1;
      nx /= nl;
      nz /= nl;
      if (Math.hypot(bx - ax, bz - az) < 1e-5) continue;
      lips.push({ ax, az, bx, bz, nx, nz });
    }
  }

  if (rawFill) fillRawEdgeBLips(raw, lips, facePull);
  return lips;
}

export function collectFloorLoftLips(dungeon: DungeonMap): FloorClipLip[] {
  return collectFloorClipLips(dungeon, { rawFill: false, loftCoarse: true });
}

/** Into-walk for apron B from a finalized column (matches shellJoin pointB). */
export function intoWalkFromColumn(c: ShellColumn): { nx: number; nz: number } {
  // Walls: nx already into walk. Cliffs: nx outward toward low → flip for high pad.
  let nx = c.nx;
  let nz = c.nz;
  if (isCliffSection(c.section)) {
    nx = -nx;
    nz = -nz;
  }
  const nl = Math.hypot(nx, nz) || 1;
  return { nx: nx / nl, nz: nz / nl };
}

/**
 * Curtain B polylines from finalized shell columns (same stations as mesh faces).
 * B = face + intoWalk · JOIN_RUN — no free-plan re-sample.
 */
export function floorBRingsFromColumnPaths(
  pathCols: readonly (readonly ShellColumn[])[],
  pathClosed: readonly boolean[]
): FloorBRing[] {
  const out: FloorBRing[] = [];
  for (let pi = 0; pi < pathCols.length; pi++) {
    const cols = pathCols[pi]!;
    if (cols.length < 2) continue;
    const closed = pathClosed[pi] ?? false;
    const pts: FloorBRingPt[] = [];
    for (const c of cols) {
      const { nx, nz } = intoWalkFromColumn(c);
      pts.push({
        x: c.x + nx * JOIN_RUN,
        z: c.z + nz * JOIN_RUN,
        nx,
        nz,
      });
    }
    const decimated = decimateBRingPts(pts, PLAN_B_MIN_SEG, closed);
    if (decimated.length >= 2) out.push({ pts: decimated, closed });
  }
  return out;
}

/** Clip lips as consecutive B ring segments (+ optional raw fill). */
export function floorClipLipsFromBRings(
  rings: readonly FloorBRing[],
  opts: FloorLipOpts = {},
  dungeon?: DungeonMap
): FloorClipLip[] {
  const rawFill = opts.rawFill !== false;
  const loftCoarse = opts.loftCoarse === true;
  const minSeg = loftCoarse
    ? Math.max(1.1, PLAN_PANEL_LEN * 1.35)
    : Math.max(0.35, PLAN_PANEL_LEN * 0.55);
  const facePull = Math.max(FACE_INSET, FLOOR_SHELL_CLIP * 0.08);
  const lips: FloorClipLip[] = [];

  for (const ring of rings) {
    const pts = ring.pts;
    if (pts.length < 2) continue;
    // Optional along-ring spacing for loft
    const spaced: FloorBRingPt[] = [{ ...pts[0]! }];
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i]!;
      const last = spaced[spaced.length - 1]!;
      const d = Math.hypot(p.x - last.x, p.z - last.z);
      if (d >= minSeg * 0.85 || i === pts.length - 1) spaced.push({ ...p });
    }
    if (spaced.length < 2) continue;
    const closed = ring.closed;
    const segN = closed ? spaced.length : spaced.length - 1;
    for (let i = 0; i < segN; i++) {
      const a = spaced[i]!;
      const b = spaced[(i + 1) % spaced.length]!;
      if (Math.hypot(b.x - a.x, b.z - a.z) < 1e-5) continue;
      let nx = a.nx + b.nx;
      let nz = a.nz + b.nz;
      const nl = Math.hypot(nx, nz) || 1;
      lips.push({
        ax: a.x,
        az: a.z,
        bx: b.x,
        bz: b.z,
        nx: nx / nl,
        nz: nz / nl,
      });
    }
  }

  if (rawFill && dungeon) {
    const { raw } = collectWallRawEdges(dungeon);
    fillRawEdgeBLips(raw, lips, facePull);
  }
  return lips;
}

export function collectFloorBRings(dungeon: DungeonMap): FloorBRing[] {
  const bake = lastLipBake;
  if (bake && bake.seed === dungeon.seed && bake.bRings.length > 0) {
    return bake.bRings.map((r) => ({
      closed: r.closed,
      pts: r.pts.map((p) => ({ ...p })),
    }));
  }
  return collectFloorBRingsFromFreePlan(dungeon);
}

/** Free-plan fallback — tests / pre-bake queries only. */
export function collectFloorBRingsFromFreePlan(
  dungeon: DungeonMap
): FloorBRing[] {
  const { raw } = collectWallRawEdges(dungeon);
  const paths = buildWallFreePlanPaths(dungeon);
  if (!paths.length) return [];

  const facePull = Math.max(FACE_INSET, FLOOR_SHELL_CLIP * 0.08);
  const maxSeg = Math.max(PLAN_B_MIN_SEG, PLAN_PANEL_LEN);
  const out: FloorBRing[] = [];

  for (const path of paths) {
    if (path.panels.length < 2) continue;
    const closed = isClosedPlanPath(path.panels);
    const panels = densifyPlanPolyline(path.panels, maxSeg, closed);
    if (panels.length < 2) continue;

    const pts: FloorBRingPt[] = [];
    for (let i = 0; i < panels.length; i++) {
      const p = panels[i]!;
      const edge = nearestPlacementEdge(raw, p.x, p.z);
      let intoX = edge?.sampleNx ?? path.hintNx;
      let intoZ = edge?.sampleNz ?? path.hintNz;
      const i0 = closed
        ? (i - 1 + panels.length) % panels.length
        : Math.max(0, i - 1);
      const i1 = closed
        ? (i + 1) % panels.length
        : Math.min(panels.length - 1, i + 1);
      const a = panels[i0]!;
      const c = panels[i1]!;
      let tx = c.x - a.x;
      let tz = c.z - a.z;
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl;
      tz /= tl;
      let lnx = -tz;
      let lnz = tx;
      if (lnx * intoX + lnz * intoZ < 0) {
        lnx = -lnx;
        lnz = -lnz;
      }
      let nx = lnx * 0.65 + intoX * 0.35;
      let nz = lnz * 0.65 + intoZ * 0.35;
      const nl = Math.hypot(nx, nz) || 1;
      nx /= nl;
      nz /= nl;
      void facePull;
      const bx = p.x + nx * JOIN_RUN;
      const bz = p.z + nz * JOIN_RUN;
      pts.push({ x: bx, z: bz, nx, nz });
    }

    const decimated = decimateBRingPts(pts, PLAN_B_MIN_SEG, closed);
    if (decimated.length >= 2) out.push({ pts: decimated, closed });
  }
  return out;
}

function decimateBRingPts(
  pts: readonly FloorBRingPt[],
  minSeg: number,
  closed: boolean
): FloorBRingPt[] {
  if (pts.length < 3) return pts.map((p) => ({ ...p }));
  const out: FloorBRingPt[] = [{ ...pts[0]! }];
  for (let i = 1; i < pts.length - (closed ? 0 : 1); i++) {
    const p = pts[i]!;
    const last = out[out.length - 1]!;
    if (Math.hypot(p.x - last.x, p.z - last.z) >= minSeg - 1e-9) {
      out.push({ ...p });
    }
  }
  if (!closed) {
    const last = pts[pts.length - 1]!;
    const prev = out[out.length - 1]!;
    if (Math.hypot(last.x - prev.x, last.z - prev.z) > 1e-9) {
      if (
        Math.hypot(last.x - prev.x, last.z - prev.z) < minSeg * 0.5 &&
        out.length > 1
      ) {
        out[out.length - 1] = { ...last };
      } else {
        out.push({ ...last });
      }
    }
  } else if (out.length >= 3) {
    const first = out[0]!;
    const last = out[out.length - 1]!;
    if (
      Math.hypot(first.x - last.x, first.z - last.z) < minSeg - 1e-9 &&
      out.length > 3
    ) {
      out.pop();
    }
  }
  return out.length >= 2 ? out : pts.map((p) => ({ ...p }));
}

function fillRawEdgeBLips(
  raw: readonly ShellPlacementEdge[],
  lips: FloorClipLip[],
  facePull: number
): void {
  const run = JOIN_RUN - facePull;
  for (const e of raw) {
    const nx = e.sampleNx;
    const nz = e.sampleNz;
    const ax = e.a.x + nx * run;
    const az = e.a.z + nz * run;
    const bx = e.b.x + nx * run;
    const bz = e.b.z + nz * run;
    if (Math.hypot(bx - ax, bz - az) < 1e-5) continue;
    // Skip only exact duplicate of an already-emitted raw/free-plan segment
    if (lipExactDup(lips, ax, az, bx, bz)) continue;
    lips.push({ ax, az, bx, bz, nx, nz });
  }
}

function lipExactDup(
  lips: readonly FloorClipLip[],
  ax: number,
  az: number,
  bx: number,
  bz: number,
  eps = 1e-3
): boolean {
  for (const L of lips) {
    const same =
      (Math.hypot(L.ax - ax, L.az - az) < eps &&
        Math.hypot(L.bx - bx, L.bz - bz) < eps) ||
      (Math.hypot(L.ax - bx, L.az - bz) < eps &&
        Math.hypot(L.bx - ax, L.bz - az) < eps);
    if (same) return true;
  }
  return false;
}
