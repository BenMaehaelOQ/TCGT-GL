/**
 * Corridor surface (inter-story slopes and flat halls):
 *
 *   P(s, w) = C(s) + n(s) · w
 *   Y       = y(s)              // only s — not w  → level floor across
 *   w       ∈ [-hw, +hw]        // FIXED on slopes (constant half-width)
 *
 * C(s)  — centerline (XZ meander / any curve)
 * n(s)  — unit left normal (parallel transport in XZ)
 * y(s)  — floor height; for slopes y = yA + (yB−yA)·s (constant centerline grade)
 * hw    — fixed half-width on slopes (= SLOPE_WIDTH_M/2).
 *         R_min = W / SLOPE_KAPPA_HW_SLACK (full width W=2·hw); C(s) smoothed to κ_max.
 *
 * L and R are w = +hw and w = −hw. Same y. Edge lengths need not match.
 */
import {
  RIM_SAMPLE_STEP,
  SLOPE_CLEARANCE_M,
  SLOPE_HALF_WIDTH_M,
  SLOPE_KAPPA_HW_SLACK,
} from '../config';
import {
  buildCorridorRails,
  resampleOpenEven,
  sampleCorridorCenterline,
  type CorridorRails,
} from '../outline';
import { floorTopAtT } from '../seating';
import type { Room } from '../types';

export type Vec2 = { x: number; z: number };

export type CorridorStation = {
  i: number;
  /** C(s) — centerline in XZ. */
  c: Vec2;
  /** P(s, +hw) */
  L: Vec2;
  /** P(s, −hw) */
  R: Vec2;
  /** n(s) left unit normal in XZ. */
  nx: number;
  nz: number;
  tx: number;
  tz: number;
  /** Arc fraction s ∈ [0,1]. */
  s: number;
  /** y(s) — shared by all w at this station. */
  y: number;
  /** hw(s) — half-width at this station (meters). */
  hw: number;
};

export type SmoothCorridor = {
  stations: CorridorStation[];
  /** Half-width (meters). Constant on slopes. */
  hw: number;
  centerRun: number;
  rails: CorridorRails;
};

/**
 * @deprecated Slopes use fixed width — do not pinch hw for κ.
 * Kept for callers; returns hwBase (never shrinks).
 */
export function halfWidthAtKappa(
  hwBase: number,
  _kappa: number,
  hwFloor = 0.3
): number {
  return Math.max(hwFloor, hwBase);
}

/**
 * Max centerline curvature (1/m) for fixed slope half-width.
 * R_min = max(W/slack, clearance); κ_max = 1/R_min.
 */
export function maxKappaForHalfWidth(hw: number): number {
  return 1 / minTurnRadiusForHalfWidth(hw);
}

/** Min centerline turn radius (m): full width W=2·hw + 3m clearance floor. */
export function minTurnRadiusForHalfWidth(hw: number): number {
  const fullW = Math.max(2 * hw, 1e-6);
  return Math.max(fullW / SLOPE_KAPPA_HW_SLACK, SLOPE_CLEARANCE_M);
}

function parallelTransportOnEvenSpine(
  spine: readonly Vec2[]
): { nx: number; nz: number; tx: number; tz: number }[] {
  const n = spine.length;
  const out: { nx: number; nz: number; tx: number; tz: number }[] = [];
  if (n < 2) return out;

  const tang: { tx: number; tz: number }[] = [];
  for (let i = 0; i < n; i++) {
    let tx: number;
    let tz: number;
    if (i === 0) {
      tx = spine[1]!.x - spine[0]!.x;
      tz = spine[1]!.z - spine[0]!.z;
    } else if (i === n - 1) {
      tx = spine[n - 1]!.x - spine[n - 2]!.x;
      tz = spine[n - 1]!.z - spine[n - 2]!.z;
    } else {
      tx = spine[i + 1]!.x - spine[i - 1]!.x;
      tz = spine[i + 1]!.z - spine[i - 1]!.z;
    }
    const ds = Math.hypot(tx, tz) || 1;
    tang.push({ tx: tx / ds, tz: tz / ds });
  }

  let nx = -tang[0]!.tz;
  let nz = tang[0]!.tx;
  const n0 = Math.hypot(nx, nz) || 1;
  nx /= n0;
  nz /= n0;

  for (let i = 0; i < n; i++) {
    const t = tang[i]!;
    const dot = nx * t.tx + nz * t.tz;
    let lx = nx - t.tx * dot;
    let lz = nz - t.tz * dot;
    let Llen = Math.hypot(lx, lz);
    if (Llen < 1e-8) {
      lx = -t.tz;
      lz = t.tx;
      Llen = Math.hypot(lx, lz) || 1;
    }
    nx = lx / Llen;
    nz = lz / Llen;
    if (nx * -t.tz + nz * t.tx < 0) {
      nx = -nx;
      nz = -nz;
    }
    out.push({ nx, nz, tx: t.tx, tz: t.tz });
  }
  return out;
}

/**
 * Stations for floor + walls.
 * Inter-story: curved C(s) + y(s) grade + level w-cross-section.
 */
export function buildSmoothCorridor(
  c: Room,
  cellSize: number,
  wfn: { worldX: (gx: number) => number; worldZ: (gz: number) => number },
  stepMeters?: number
): SmoothCorridor | null {
  if (!c.spine) return null;
  const sp = c.spine;
  const sloped = c.yEnd != null && Math.abs(c.yEnd - c.y) > 1e-9;
  // Finer along-run sample on slopes → less faceted strip look
  const step =
    stepMeters ??
    (sloped ? RIM_SAMPLE_STEP * 0.35 : RIM_SAMPLE_STEP * 0.5);

  const chord = Math.hypot(sp.bx - sp.ax, sp.bz - sp.az) || 1;
  const windN =
    sp.waypoints && sp.waypoints.length > 2 ? sp.waypoints.length - 1 : 1;
  const pathProxy = chord * (1 + 0.35 * (windN - 1));
  const nDense = Math.max(96, Math.ceil(pathProxy * 16));
  // Same densify as hy5: tailsLinear for center tails + free-rim wind.
  const mode =
    sp.waypoints && sp.waypoints.length >= 4
      ? ('tailsLinear' as const)
      : false;
  const raw = sampleCorridorCenterline(
    sp.ax,
    sp.az,
    sp.bx,
    sp.bz,
    sp.cx,
    sp.cz,
    wfn.worldX,
    wfn.worldZ,
    nDense,
    sp.waypoints,
    mode
  );
  // Path is legal at gen — mesh only densifies + seats Y. No κ/path repair.
  const spine = resampleOpenEven(raw, Math.max(0.025, step));
  const gradeT0 = sloped ? (sp.gradeT0 ?? 0) : 0;
  const gradeT1 = sloped ? (sp.gradeT1 ?? 1) : 1;
  if (spine.length < 2) return null;

  let centerRun = 0;
  for (let i = 1; i < spine.length; i++) {
    centerRun += Math.hypot(
      spine[i]!.x - spine[i - 1]!.x,
      spine[i]!.z - spine[i - 1]!.z
    );
  }
  if (centerRun < 1e-9) centerRun = 1;

  // Slopes: FIXED full width. Flat halls use spine halfW.
  const hwBase = sloped
    ? SLOPE_HALF_WIDTH_M
    : Math.max(0.5, sp.halfW * cellSize);
  const yA = c.y;
  const yB = c.yEnd ?? c.y;

  const frames = parallelTransportOnEvenSpine(spine);
  const nn = frames.length;

  // Constant half-width at every station (fixed on slopes)
  const hw = hwBase;

  const stations: CorridorStation[] = [];
  let cum = 0;
  for (let i = 0; i < nn; i++) {
    if (i > 0) {
      cum += Math.hypot(
        spine[i]!.x - spine[i - 1]!.x,
        spine[i]!.z - spine[i - 1]!.z
      );
    }
    const s = cum / centerRun;
    // Flat tails + grade between gradeT0..gradeT1 (never depends on w)
    const y = floorTopAtT(yA, yB, s, gradeT0, gradeT1);
    const p = spine[i]!;
    const f = frames[i]!;
    // P(s, w) = C(s) + n(s)·w  with fixed hw
    stations.push({
      i,
      c: { x: p.x, z: p.z },
      L: { x: p.x + f.nx * hw, z: p.z + f.nz * hw },
      R: { x: p.x - f.nx * hw, z: p.z - f.nz * hw },
      nx: f.nx,
      nz: f.nz,
      tx: f.tx,
      tz: f.tz,
      s,
      y,
      hw,
    });
  }

  // Outline rails use same fixed halfW on slopes
  const railHalfWCells = sloped ? hwBase / cellSize : sp.halfW;
  const rails = buildCorridorRails(
    sp.ax,
    sp.az,
    sp.bx,
    sp.bz,
    sp.cx,
    sp.cz,
    railHalfWCells,
    c.id,
    wfn.worldX,
    wfn.worldZ,
    cellSize,
    4,
    sp.waypoints
  );

  return { stations, hw: hwBase, centerRun, rails };
}
