/**
 * Shell floor easement — 1m rise / 1m run / u^JOIN_POW (default 5).
 *
 *   O = shell × floor-mesh intersection
 *   A = O + JOIN_RISE on vertical face
 *   B = JOIN_RUN into walk; Y = sampleHeightField at B
 *   A→B: plan linear; height = floor + JOIN_RISE * u^JOIN_POW
 *
 * Used by shellExtrude to connect floor shells to wall shells.
 */
import { CELL_SIZE, SLOPE_STEP_MAX, type DungeonMap } from './dungeonTypes';
import { sampleHeightField } from './floorHeightField';
import {
  SHELL_WELD_EPS,
  shellPushTri,
  recordSkirtBSeg,
  shellPushVert,
  type ShellBucket,
} from './shellMesh';

/** @see shellContract.ts + vault/Project/shell-contract-v0.20.md */
export {
  FLOOR_SHELL_CLIP,
  JOIN_FILL_RUN,
  JOIN_POW,
  JOIN_RISE,
  JOIN_RUN,
  assertShellContract,
} from './shellContract';
import {
  JOIN_FILL_RUN,
  JOIN_POW,
  JOIN_RISE,
  JOIN_RUN,
} from './shellContract';

/**
 * Cross-section samples along A→B for the u^JOIN_POW (parabolic-family) cove.
 * ≥6 so the wall–floor curve is visible; B still snaps exact to floor.
 */
export const JOIN_CROSS_SAMPLES = 8;
/** Freefall / cliff apron — denser near dual-easement ends. */
export const JOIN_CROSS_SAMPLES_AGGRESSIVE = 10;
/** Concave free-plan peaks — slight densify for fill at bends. */
export const JOIN_CROSS_SAMPLES_CONCAVE = 12;
/**
 * @deprecated B seats exactly on floor Y — dig offset removed (caused float skirts).
 */
export const JOIN_CONTACT_DIG = 0;
const JOIN_GAP_MIN = JOIN_RUN * 0.06;
/**
 * Apron must stay within this of floorY + rise*u^pow (stick to heightfield).
 * Weld-scale only — larger values read as wall–floor ledges at the lip.
 */
export const JOIN_FLOOR_STICK_EPS = SHELL_WELD_EPS;
/**
 * Extra plan slop for apron hyperextension mask. Keep tiny so skirts don't
 * float past the plotted floor curtain.
 */
export const JOIN_PLAN_SLOP = SHELL_WELD_EPS;

export type JoinPt = { x: number; y: number; z: number };
export type PlanPt = { x: number; z: number };

function floorMeshY(
  dungeon: DungeonMap,
  x: number,
  z: number,
  fallback: number
): number {
  const h = sampleHeightField(dungeon, x, z);
  return h != null && Number.isFinite(h) ? h : fallback;
}

export function wallFloorMeshIntersectionY(
  dungeon: DungeonMap,
  wallX: number,
  wallZ: number,
  nx: number,
  nz: number,
  fallback: number
): number {
  // Zero-tol face sample first — do not walk into the pad and pick a different
  // story height (that was the wall–floor ledge at freeform lips).
  const atFace = sampleHeightField(dungeon, wallX, wallZ);
  if (atFace != null && Number.isFinite(atFace)) return atFace;

  // Face over void: only then probe into walk along n
  const nl = Math.hypot(nx, nz) || 1;
  const ux = nx / nl;
  const uz = nz / nl;
  for (const d of [
    CELL_SIZE * 0.08,
    CELL_SIZE * 0.2,
    CELL_SIZE * 0.4,
  ]) {
    const h = sampleHeightField(dungeon, wallX + ux * d, wallZ + uz * d);
    if (h != null && Number.isFinite(h)) return h;
  }
  return fallback;
}

function pointA(
  dungeon: DungeonMap,
  wallX: number,
  wallZ: number,
  nx: number,
  nz: number,
  fallback: number
): { a: JoinPt; oY: number } {
  const oY = wallFloorMeshIntersectionY(
    dungeon,
    wallX,
    wallZ,
    nx,
    nz,
    fallback
  );
  return { oY, a: { x: wallX, y: oY + JOIN_RISE, z: wallZ } };
}

function pointB(
  dungeon: DungeonMap,
  wallX: number,
  wallZ: number,
  nx: number,
  nz: number,
  oY: number
): JoinPt {
  const nl = Math.hypot(nx, nz) || 1;
  const bx = wallX + (nx / nl) * JOIN_RUN;
  const bz = wallZ + (nz / nl) * JOIN_RUN;
  return { x: bx, y: floorMeshY(dungeon, bx, bz, oY), z: bz };
}

/** u^JOIN_POW falloff (u in [0,1]). */
export function coveFalloff(u: number, pow = JOIN_POW): number {
  const uu = Math.max(0, Math.min(1, u));
  return Math.pow(uu, pow);
}

/**
 * Arc A→B: plan linear; height = floorY(xz) + JOIN_RISE * u^JOIN_POW.
 * Pass dungeon for exact sampleHeightField under each ring (no multi-probe).
 * Without dungeon (unit tests): floorY lerps O→B.y so flat case is pure u^pow.
 */
export function wallFloorJoinArc(
  a: JoinPt,
  b: JoinPt,
  samples = JOIN_CROSS_SAMPLES,
  dungeon?: DungeonMap
): JoinPt[] {
  if (dungeon != null) {
    return joinArcStickToFloor(
      a,
      b,
      samples,
      dungeon,
      JOIN_RISE,
      JOIN_RUN,
      JOIN_POW
    );
  }
  // Unit tests / no heightfield: pure cove on flat floor at y=0 under A.
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const plan = Math.hypot(dx, dz) || JOIN_RUN;
  const floorAtA = a.y - JOIN_RISE;
  const segs = Math.max(1, samples | 0);
  const out: JoinPt[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs; // 0 at A, 1 at B
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    const u = plan > 1e-9 ? (plan * (1 - t)) / JOIN_RUN : 1 - t;
    const fallback = floorAtA * (1 - t) + b.y * t;
    out.push({
      x: px,
      y: fallback + coveFalloff(u) * JOIN_RISE,
      z: pz,
    });
  }
  out[0] = { ...a };
  out[out.length - 1] = { ...b };
  return out;
}

/**
 * Apron arc A→B with **parabolic-family cove** y = floor + rise · u^pow.
 *
 * Samples densify the curve (JOIN_CROSS_SAMPLES ≥ 6). Dual-ended t packs
 * tris near face and floor so the wall–floor connection reads as a smooth cove.
 *
 * B snaps exact to same-story floor at curtain B (no dig float).
 */
export function joinArcStickToFloor(
  a: JoinPt,
  b: JoinPt,
  samples: number,
  dungeon: DungeonMap,
  rise: number,
  run: number,
  pow: number,
  floorHint?: number
): JoinPt[] {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const plan = Math.hypot(dx, dz) || run;
  const plane = floorHint ?? a.y - rise;

  /**
   * Same-story floor Y — reject freefall story jumps only.
   * Old rise*0.45 pin lifted/sunk B on continuous slopes (black lip slits).
   */
  const floorAt = (x: number, z: number): number => {
    const raw = floorMeshY(dungeon, x, z, plane);
    if (!Number.isFinite(raw)) return plane;
    if (Math.abs(raw - plane) > SLOPE_STEP_MAX + 1e-4) return plane;
    return raw;
  };

  const floorB = floorAt(b.x, b.z);
  // ≥2 segments so mid-cove verts exist (visible u^pow curve)
  const segs = Math.max(2, samples | 0);
  const out: JoinPt[] = [];
  for (let i = 0; i <= segs; i++) {
    // Dual-ended t: denser near A and B for a clean parabolic-family fill
    const t = joinSampleT(i, segs);
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    // u = remaining plan fraction of JOIN_RUN (1 at A, 0 at B)
    const u = plan > 1e-9 ? (plan * (1 - t)) / run : 1 - t;
    const floorY = floorAt(px, pz);
    out.push({
      x: px,
      y: floorY + coveFalloff(u, pow) * rise,
      z: pz,
    });
  }
  // Exact pins: A = plane+rise, B = floor
  out[0] = { x: a.x, y: plane + rise, z: a.z };
  out[out.length - 1] = { x: b.x, y: floorB, z: b.z };
  return out;
}

function loftArcs(arc0: JoinPt[], arc1: JoinPt[]): JoinPt[][] {
  if (arc0.length !== arc1.length || arc0.length < 2) return [];
  const tris: JoinPt[][] = [];
  for (let i = 0; i < arc0.length - 1; i++) {
    const p = arc0[i]!;
    const q = arc1[i]!;
    const r = arc1[i + 1]!;
    const s = arc0[i + 1]!;
    tris.push([p, q, r], [p, r, s]);
  }
  return tris;
}

/** One panel ribbon (tests / fallback). Prefer welded chain builder in mesh path. */
export function joinRibbonTris(
  dungeon: DungeonMap,
  seg: {
    x0: number;
    z0: number;
    x1: number;
    z1: number;
    nx: number;
    nz: number;
  },
  fallbackY0: number,
  fallbackY1: number
): JoinPt[][] {
  const { x0, z0, x1, z1, nx, nz } = seg;
  const { a: a0, oY: o0 } = pointA(dungeon, x0, z0, nx, nz, fallbackY0);
  const { a: a1, oY: o1 } = pointA(dungeon, x1, z1, nx, nz, fallbackY1);
  const b0 = pointB(dungeon, x0, z0, nx, nz, o0);
  const b1 = pointB(dungeon, x1, z1, nx, nz, o1);
  return loftArcs(
    wallFloorJoinArc(a0, b0, JOIN_CROSS_SAMPLES, dungeon),
    wallFloorJoinArc(a1, b1, JOIN_CROSS_SAMPLES, dungeon)
  );
}

/**
 * Per wall-column data for welded mesh build.
 * `a` is the single shared attach vertex for wall bands + apron.
 */
export type WeldColumn = {
  x: number;
  z: number;
  /** Floor-mesh intersection at wall (O). */
  oY: number;
  /** Wall base Y (foundation dig applied by caller if needed). */
  baseY: number;
  /** Point A — shared weld ring. */
  aY: number;
  /** Wall top Y. */
  topY: number;
  /** Vertex normal into walk (for B and face bias). */
  nx: number;
  nz: number;
  /** Point B plan+Y for averaged column normal. */
  b: JoinPt;
};

/**
 * Build welded columns for a wall chain.
 * baseYFn(i, oY) → wall dig base; topYFn(i, oY) → wall top.
 */
export function buildWeldColumns(
  dungeon: DungeonMap,
  wallFace: readonly PlanPt[],
  edgeNx: readonly number[],
  edgeNz: readonly number[],
  fallbackYs: readonly number[],
  baseYFn: (i: number, oY: number) => number,
  topYFn: (i: number, oY: number) => number
): WeldColumn[] {
  const n = wallFace.length;
  if (n < 2) return [];
  const cols: WeldColumn[] = [];
  for (let i = 0; i < n; i++) {
    const w = wallFace[i]!;
    let sx = 0;
    let sz = 0;
    if (i > 0) {
      sx += edgeNx[i - 1]!;
      sz += edgeNz[i - 1]!;
    }
    if (i < n - 1) {
      sx += edgeNx[i]!;
      sz += edgeNz[i]!;
    }
    const L = Math.hypot(sx, sz) || 1;
    const nx = sx / L;
    const nz = sz / L;
    const fb = fallbackYs[i] ?? 0;
    const { a, oY } = pointA(dungeon, w.x, w.z, nx, nz, fb);
    const b = pointB(dungeon, w.x, w.z, nx, nz, oY);
    cols.push({
      x: w.x,
      z: w.z,
      oY,
      baseY: baseYFn(i, oY),
      aY: a.y,
      topY: topYFn(i, oY),
      nx,
      nz,
      b,
    });
  }
  return cols;
}

/**
 * Edge-normal Point B at a wall plan using a specific edge normal
 * (for panel ribbons / convex gaps — not the averaged column normal).
 */
export function edgePointB(
  dungeon: DungeonMap,
  wallX: number,
  wallZ: number,
  nx: number,
  nz: number,
  oY: number
): JoinPt {
  return pointB(dungeon, wallX, wallZ, nx, nz, oY);
}

export function isConvexGap(
  wallX: number,
  wallZ: number,
  b0: JoinPt,
  b1: JoinPt,
  nx0: number,
  nz0: number,
  nx1: number,
  nz1: number
): boolean {
  const gap = Math.hypot(b1.x - b0.x, b1.z - b0.z);
  if (gap < JOIN_GAP_MIN) return false;
  const mx = (b0.x + b1.x) * 0.5;
  const mz = (b0.z + b1.z) * 0.5;
  let anx = nx0 + nx1;
  let anz = nz0 + nz1;
  const al = Math.hypot(anx, anz) || 1;
  anx /= al;
  anz /= al;
  return (mx - wallX) * anx + (mz - wallZ) * anz >= JOIN_RUN * 0.2;
}

/** Legacy chain tris (non-welded) — tests / fallback. */
export function joinChainRibbonTris(
  dungeon: DungeonMap,
  wallFacePts: readonly PlanPt[],
  edgeNx: readonly number[],
  edgeNz: readonly number[],
  fallbackYs: readonly number[]
): JoinPt[][] {
  const n = wallFacePts.length;
  if (n < 2 || edgeNx.length < n - 1) return [];
  const tris: JoinPt[][] = [];
  for (let i = 0; i < n - 1; i++) {
    const w0 = wallFacePts[i]!;
    const w1 = wallFacePts[i + 1]!;
    tris.push(
      ...joinRibbonTris(
        dungeon,
        {
          x0: w0.x,
          z0: w0.z,
          x1: w1.x,
          z1: w1.z,
          nx: edgeNx[i]!,
          nz: edgeNz[i]!,
        },
        fallbackYs[i] ?? 0,
        fallbackYs[i + 1] ?? fallbackYs[i] ?? 0
      )
    );
  }
  for (let i = 1; i < n - 1; i++) {
    const w = wallFacePts[i]!;
    const nx0 = edgeNx[i - 1]!;
    const nz0 = edgeNz[i - 1]!;
    const nx1 = edgeNx[i]!;
    const nz1 = edgeNz[i]!;
    const { a, oY } = pointA(
      dungeon,
      w.x,
      w.z,
      (nx0 + nx1) * 0.5,
      (nz0 + nz1) * 0.5,
      fallbackYs[i] ?? 0
    );
    const b0 = pointB(dungeon, w.x, w.z, nx0, nz0, oY);
    const b1 = pointB(dungeon, w.x, w.z, nx1, nz1, oY);
    if (!isConvexGap(w.x, w.z, b0, b1, nx0, nz0, nx1, nz1)) continue;
    tris.push(
      ...loftArcs(
        wallFloorJoinArc(a, b0, JOIN_CROSS_SAMPLES, dungeon),
        wallFloorJoinArc(a, b1, JOIN_CROSS_SAMPLES, dungeon)
      )
    );
  }
  return tris;
}

/**
 * Hyperextension mask for apron samples off a face seam.
 * Plan run must stay within JOIN_RUN; Y must stay in the easement band.
 */
export function isApronSampleInBand(
  faceX: number,
  faceZ: number,
  px: number,
  py: number,
  pz: number,
  floorY: number,
  rise: number,
  run: number,
  opts?: { yPadMax?: number; planSlop?: number; ySlop?: number }
): boolean {
  const planSlop = opts?.planSlop ?? JOIN_PLAN_SLOP;
  const ySlop = opts?.ySlop ?? JOIN_FLOOR_STICK_EPS * 2;
  const plan = Math.hypot(px - faceX, pz - faceZ);
  if (plan > run + planSlop) return false;
  const yLo = floorY - ySlop;
  const yHi =
    opts?.yPadMax != null
      ? opts.yPadMax + ySlop
      : floorY + rise + ySlop;
  return py >= yLo && py <= yHi;
}

/**
 * Non-uniform sample t in [0,1] — dual-ended curves + long straight center:
 * dense near face (t=0, u^5 peak) and floor/pad (t=1), long linear mid.
 * Same shape language as freefall face rings (not pure linear slabs).
 */
export function joinSampleT(i: number, n: number, _aggression = 1.75): number {
  if (n <= 0) return 0;
  if (i <= 0) return 0;
  if (i >= n) return 1;
  const u = i / n;
  // easeFrac slightly higher so skirt fill packs both ends
  return dualEndedStraightCenterParamLocal(u, 0.24);
}

/** Local copy of dual-ended param (avoid shellExtrude ↔ shellJoin cycle). */
function dualEndedStraightCenterParamLocal(
  t: number,
  easeFrac = 0.22
): number {
  const e = Math.max(0.1, Math.min(0.34, easeFrac));
  const u = Math.max(0, Math.min(1, t));
  if (u <= 1e-12) return 0;
  if (u >= 1 - 1e-12) return 1;
  const smooth = (x: number) => {
    const v = Math.max(0, Math.min(1, x));
    return v * v * v * (v * (v * 6 - 15) + 10);
  };
  if (u <= e) {
    const x = u / e;
    const sm = Math.max(0, Math.min(1, smooth(x)));
    return e * Math.pow(sm, 1.25);
  }
  if (u >= 1 - e) {
    const x = (u - (1 - e)) / e;
    const sm = Math.max(0, Math.min(1, smooth(x)));
    return (1 - e) + e * (1 - Math.pow(1 - sm, 1.25));
  }
  return u;
}

/**
 * Welded A→B apron strip — floor↔vertical easement.
 *
 * B offsets use **per-column free-plan normals** so adjacent panels share the
 * same B at a shared column (one continuous freeform lip). Optional seamNx/Nz
 * forces a shared bisector — avoid at curves (that stacks disconnected skirts).
 */
export function appendWeldedJoinApron(
  dungeon: DungeonMap,
  bucket: ShellBucket,
  col0: {
    x: number;
    z: number;
    aY: number;
    aIdx: number;
    nx: number;
    nz: number;
    oY: number;
  },
  col1: {
    x: number;
    z: number;
    aY: number;
    aIdx: number;
    nx: number;
    nz: number;
    oY: number;
  },
  samples = JOIN_CROSS_SAMPLES,
  opts: {
    run?: number;
    rise?: number;
    pow?: number;
    preferNy?: number;
    u0?: number;
    u1?: number;
    /** Force shared bisector for both columns (legacy — gaps freeform at bends). */
    seamNx?: number;
    seamNz?: number;
    /** Drop verts/faces past JOIN_RUN or outside floor+rise band (default true). */
    maskHyperext?: boolean;
  } = {}
): void {
  // Canonical 1m A→B u^pow cove (parabolic-family) + exact floor B
  const run = opts.run ?? JOIN_FILL_RUN;
  const rise = opts.rise ?? JOIN_RISE;
  const pow = opts.pow ?? JOIN_POW;
  const preferNy = opts.preferNy ?? 1;
  const mask = opts.maskHyperext !== false;
  const floorO0 = col0.oY;
  const floorO1 = col1.oY;
  const a0: JoinPt = { x: col0.x, y: floorO0 + rise, z: col0.z };
  const a1: JoinPt = { x: col1.x, y: floorO1 + rise, z: col1.z };
  const nx0 = opts.seamNx ?? col0.nx;
  const nz0 = opts.seamNz ?? col0.nz;
  const nx1 = opts.seamNx ?? col1.nx;
  const nz1 = opts.seamNz ?? col1.nz;
  const nl0 = Math.hypot(nx0, nz0) || 1;
  const nl1 = Math.hypot(nx1, nz1) || 1;
  const ux0 = nx0 / nl0;
  const uz0 = nz0 / nl0;
  const ux1 = nx1 / nl1;
  const uz1 = nz1 / nl1;

  const exactFloorB = (x: number, z: number, plane: number): number => {
    const raw = floorMeshY(dungeon, x, z, plane);
    // Stick to continuous slope floor; freefall only falls back to face plane
    if (!Number.isFinite(raw) || Math.abs(raw - plane) > SLOPE_STEP_MAX + 1e-4) {
      return plane;
    }
    return raw;
  };

  const b0: JoinPt = {
    x: col0.x + ux0 * run,
    z: col0.z + uz0 * run,
    y: 0,
  };
  const b1: JoinPt = {
    x: col1.x + ux1 * run,
    z: col1.z + uz1 * run,
    y: 0,
  };
  b0.y = exactFloorB(b0.x, b0.z, floorO0);
  b1.y = exactFloorB(b1.x, b1.z, floorO1);
  // Canonical skirt B catalog + lip segment for continuous floor strip fill
  recordSkirtBSeg(bucket, b0.x, b0.y, b0.z, b1.x, b1.y, b1.z);

  // Dense enough for visible u^pow curve (never collapse to A–B line)
  const segs = Math.max(JOIN_CROSS_SAMPLES, samples | 0, 6);
  const arc0 = joinArcStickToFloor(
    a0,
    b0,
    segs,
    dungeon,
    rise,
    run,
    pow,
    floorO0
  );
  const arc1 = joinArcStickToFloor(
    a1,
    b1,
    segs,
    dungeon,
    rise,
    run,
    pow,
    floorO1
  );
  if (arc0.length < 2 || arc1.length !== arc0.length) return;

  /**
   * Full A→B ribbon always. Mid-sample nulls (old face-plane Y band) punched
   * black slits on continuous slopes — cove Y sits on local floor, not face O.
   * Plan hyperext still skipped so skirts don't run past JOIN_RUN.
   */
  const share0 =
    Math.abs(col0.aY - a0.y) <= JOIN_FLOOR_STICK_EPS * 2;
  const share1 =
    Math.abs(col1.aY - a1.y) <= JOIN_FLOOR_STICK_EPS * 2;
  const u0 = opts.u0;
  const u1 = opts.u1;
  const idx0: number[] = [
    share0
      ? col0.aIdx
      : shellPushVert(bucket, a0.x, a0.y, a0.z, 1, u0 ?? 0, u0 != null),
  ];
  const idx1: number[] = [
    share1
      ? col1.aIdx
      : shellPushVert(bucket, a1.x, a1.y, a1.z, 1, u1 ?? 0, u1 != null),
  ];
  for (let s = 1; s < arc0.length; s++) {
    const p0 = arc0[s]!;
    const p1 = arc1[s]!;
    if (mask) {
      const plan0 = Math.hypot(p0.x - col0.x, p0.z - col0.z);
      const plan1 = Math.hypot(p1.x - col1.x, p1.z - col1.z);
      // Keep face + B rings; only drop absurd hyperext mid
      if (
        s < arc0.length - 1 &&
        s > 0 &&
        plan0 > run + JOIN_PLAN_SLOP * 8 &&
        plan1 > run + JOIN_PLAN_SLOP * 8
      ) {
        // Clamp plan back onto the A→B segment instead of nulling a hole
        const t = s / (arc0.length - 1);
        p0.x = a0.x + (b0.x - a0.x) * t;
        p0.z = a0.z + (b0.z - a0.z) * t;
        p1.x = a1.x + (b1.x - a1.x) * t;
        p1.z = a1.z + (b1.z - a1.z) * t;
      }
    }
    const v =
      1 + (s / (arc0.length - 1)) * (run / Math.max(rise, 1e-3));
    if (u0 != null && u1 != null) {
      idx0.push(shellPushVert(bucket, p0.x, p0.y, p0.z, v, u0, true));
      idx1.push(shellPushVert(bucket, p1.x, p1.y, p1.z, v, u1, true));
    } else {
      idx0.push(shellPushVert(bucket, p0.x, p0.y, p0.z, v));
      idx1.push(shellPushVert(bucket, p1.x, p1.y, p1.z, v));
    }
  }

  const pnx = ux0 + ux1;
  const pnz = uz0 + uz1;
  for (let s = 0; s < idx0.length - 1; s++) {
    const a = idx0[s]!;
    const b = idx1[s]!;
    const c = idx1[s + 1]!;
    const d = idx0[s + 1]!;
    shellPushTri(bucket, a, b, c, pnx, pnz, preferNy);
    shellPushTri(bucket, a, c, d, pnx, pnz, preferNy);
  }
}


/**
 * High-pad easement — **same knobs as wall apron** (JOIN_RUN / JOIN_RISE / JOIN_POW),
 * inverted onto the pad: face attach at padY−rise, B run into pad on floor.
 *
 *   y = padFloor(xz) − rise * u^pow + rise
 *     = padFloor + rise * (1 − u^pow)
 *   u = 1 at face → 0 at B  ⇒  face y ≈ pad−rise, B y ≈ pad.
 *
 * Face top ring must be at padY − rise (weld).
 */
export function clampPadFilletR(R: number): number {
  // High face offset = easement rise (not a separate radius family)
  return Math.max(0.35, Math.min(R, JOIN_RISE));
}

/** Face top + rise ≈ pad Y (high easement weld). */
export function padFilletWeldOk(
  faceTopY: number,
  padY: number,
  R: number = JOIN_RISE,
  eps = 0.05
): boolean {
  const r = clampPadFilletR(R);
  return Math.abs(faceTopY + r - padY) <= eps;
}

/**
 * High pad strip (inward curved cliff top): welded to freefall high-A face,
 * runs JOIN_RUN into pad, **B plotted on real floor Y at B xz** (wherever
 * the pad floor is — heightfield / tile — not frozen to column oYHigh).
 *
 *   u = 1 at face → 0 at B
 *   y = floorB + (faceY − floorB) · u^pow
 *   B.y = exact floor at (bx,bz)
 *
 * Rejects low-side freefall samples (story jump) so B stays on the high pad.
 */
export function appendHighPadEasement(
  dungeon: DungeonMap,
  bucket: ShellBucket,
  col0: {
    x: number;
    z: number;
    yHi: number;
    outNx: number;
    outNz: number;
    faceIdx: number;
    u: number;
  },
  col1: {
    x: number;
    z: number;
    yHi: number;
    outNx: number;
    outNz: number;
    faceIdx: number;
    u: number;
  },
  samples = JOIN_CROSS_SAMPLES,
  opts: {
    run?: number;
    rise?: number;
    pow?: number;
    maskHyperext?: boolean;
  } = {}
): void {
  const run = opts.run ?? JOIN_FILL_RUN;
  const rise = opts.rise ?? JOIN_RISE;
  const pow = opts.pow ?? JOIN_POW;
  const mask = opts.maskHyperext !== false;
  // Dense enough for visible inward u^pow curve on high pad
  const segs = Math.max(JOIN_CROSS_SAMPLES, samples | 0, 6);

  /**
   * Floor under high-pad B: real heightfield when on the high surface,
   * else column pad hint. Never adopt freefall-low story.
   */
  const floorOnPad = (x: number, z: number, padHint: number): number => {
    const raw = floorMeshY(dungeon, x, z, padHint);
    if (!Number.isFinite(raw)) return padHint;
    if (raw < padHint - rise * 0.55) return padHint;
    return raw;
  };

  const intoPad = (outNx: number, outNz: number): { ux: number; uz: number } => {
    const ol = Math.hypot(outNx, outNz) || 1;
    return { ux: -outNx / ol, uz: -outNz / ol };
  };

  const faceHighY = (c: typeof col0): number => {
    const iy = c.faceIdx * 3 + 1;
    if (
      c.faceIdx >= 0 &&
      iy < bucket.positions.length &&
      Number.isFinite(bucket.positions[iy]!)
    ) {
      return bucket.positions[iy]!;
    }
    return c.yHi - rise;
  };

  const arc = (c: typeof col0): JoinPt[] => {
    const faceY = faceHighY(c);
    const { ux, uz } = intoPad(c.outNx, c.outNz);
    const bx = c.x + ux * run;
    const bz = c.z + uz * run;
    const floorB = floorOnPad(bx, bz, c.yHi);
    const a: JoinPt = { x: c.x, y: faceY, z: c.z };
    const b: JoinPt = { x: bx, y: floorB, z: bz };
    const pts: JoinPt[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = joinSampleT(i, segs);
      const u = 1 - t;
      const px = a.x + (b.x - a.x) * t;
      const pz = a.z + (b.z - a.z) * t;
      const floorHere = floorOnPad(px, pz, c.yHi);
      // Inward curved top: face high-A → pad floor (u^pow)
      const y = floorHere + (faceY - floorHere) * coveFalloff(u, pow);
      pts.push({ x: px, y, z: pz });
    }
    pts[0] = { x: a.x, y: faceY, z: a.z };
    pts[pts.length - 1] = { x: b.x, y: floorB, z: b.z };
    return pts;
  };

  const arc0 = arc(col0);
  const arc1 = arc(col1);
  if (arc0.length < 2 || arc0.length !== arc1.length) return;

  // Full high-pad ribbon — no mid nulls (same slope slit fix as wall apron)
  void mask;
  const faceY0 = arc0[0]!.y;
  const faceY1 = arc1[0]!.y;
  const share0 =
    col0.faceIdx >= 0 &&
    Math.abs(bucket.positions[col0.faceIdx * 3 + 1]! - faceY0) <=
      JOIN_FLOOR_STICK_EPS * 2;
  const share1 =
    col1.faceIdx >= 0 &&
    Math.abs(bucket.positions[col1.faceIdx * 3 + 1]! - faceY1) <=
      JOIN_FLOOR_STICK_EPS * 2;

  const idx0: number[] = [
    share0
      ? col0.faceIdx
      : shellPushVert(bucket, col0.x, faceY0, col0.z, 1, col0.u, true),
  ];
  const idx1: number[] = [
    share1
      ? col1.faceIdx
      : shellPushVert(bucket, col1.x, faceY1, col1.z, 1, col1.u, true),
  ];
  for (let s = 1; s < arc0.length; s++) {
    const p0 = arc0[s]!;
    const p1 = arc1[s]!;
    const v = 1 + (s / (arc0.length - 1)) * (run / Math.max(rise, 1e-3));
    idx0.push(shellPushVert(bucket, p0.x, p0.y, p0.z, v, col0.u, true));
    idx1.push(shellPushVert(bucket, p1.x, p1.y, p1.z, v, col1.u, true));
  }

  const ip0 = intoPad(col0.outNx, col0.outNz);
  const ip1 = intoPad(col1.outNx, col1.outNz);
  const pnx = ip0.ux + ip1.ux;
  const pnz = ip0.uz + ip1.uz;
  for (let s = 0; s < idx0.length - 1; s++) {
    const a = idx0[s]!;
    const b = idx1[s]!;
    const c = idx1[s + 1]!;
    const d = idx0[s + 1]!;
    shellPushTri(bucket, a, b, c, pnx, pnz, 1);
    shellPushTri(bucket, a, c, d, pnx, pnz, 1);
  }
}


