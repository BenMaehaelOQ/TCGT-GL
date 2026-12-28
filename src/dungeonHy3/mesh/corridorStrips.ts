/**
 * Corridor surface (inter-story slopes and flat halls):
 *
 *   P(s, w) = C(s) + n(s) · w
 *   Y       = y(s)              // only s — not w  → level floor across
 *   w       ∈ [-hw(s), +hw(s)]  // width may vary along the path
 *
 * C(s)  — centerline (XZ meander / any curve)
 * n(s)  — unit left normal (parallel transport in XZ)
 * y(s)  — floor height; for slopes y = yA + (yB−yA)·s (constant centerline grade)
 * hw(s) — half-width; on slopes capped by curvature so |κ|·hw stays modest
 *         (outer edge keeps grade; inner doesn't cliff)
 *
 * L and R are w = +hw(s) and w = −hw(s). Same y. Edge lengths need not match.
 */
import {
  MIN_SLOPE_WIDTH_M,
  RIM_SAMPLE_STEP,
  SLOPE_KAPPA_HW_SLACK,
} from '../config';
import {
  buildCorridorRails,
  resampleOpenEven,
  sampleCorridorCenterline,
  type CorridorRails,
} from '../outline';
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
  /** Base half-width (meters); stations may vary around this. */
  hw: number;
  centerRun: number;
  rails: CorridorRails;
};

/**
 * Keep |κ|·hw ≤ SLACK. Never go below min half-width on slopes.
 * If κ is too high for min width, caller must smooth C(s) further.
 */
export function halfWidthAtKappa(
  hwBase: number,
  kappa: number,
  hwFloor = 0.3
): number {
  if (kappa < 1e-6) return Math.max(hwFloor, hwBase);
  const byK = SLOPE_KAPPA_HW_SLACK / kappa;
  return Math.min(Math.max(hwFloor, hwBase), Math.max(hwFloor, byK));
}

/** Max centerline curvature allowed for a given half-width. */
export function maxKappaForHalfWidth(hw: number): number {
  return SLOPE_KAPPA_HW_SLACK / Math.max(hw, 1e-6);
}

/** Low-pass C(s) so meander can't cusp (cusps → flat outer / cliff inner). */
function smoothOpenPolyline(pts: Vec2[], passes = 4): Vec2[] {
  if (pts.length < 3) return pts.map((p) => ({ x: p.x, z: p.z }));
  let cur = pts.map((p) => ({ x: p.x, z: p.z }));
  for (let p = 0; p < passes; p++) {
    const next = cur.map((q) => ({ x: q.x, z: q.z }));
    for (let i = 1; i < cur.length - 1; i++) {
      next[i] = {
        x: 0.25 * cur[i - 1]!.x + 0.5 * cur[i]!.x + 0.25 * cur[i + 1]!.x,
        z: 0.25 * cur[i - 1]!.z + 0.5 * cur[i]!.z + 0.25 * cur[i + 1]!.z,
      };
    }
    cur = next;
  }
  return cur;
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
    sp.waypoints
  );
  // Even arc samples → s is true centerline arc fraction
  let spine = resampleOpenEven(raw, Math.max(0.025, step));
  // Slopes: smooth C(s) then re-even so grade samples stay uniform
  if (sloped && spine.length > 4) {
    spine = resampleOpenEven(
      smoothOpenPolyline(spine, 6),
      Math.max(0.025, step)
    );
  }
  const n = spine.length;
  if (n < 2) return null;

  let centerRun = 0;
  for (let i = 1; i < n; i++) {
    centerRun += Math.hypot(
      spine[i]!.x - spine[i - 1]!.x,
      spine[i]!.z - spine[i - 1]!.z
    );
  }
  if (centerRun < 1e-9) centerRun = 1;

  // Slopes: full width ≥ MIN_SLOPE_WIDTH_M
  const hwFloor = sloped ? MIN_SLOPE_WIDTH_M * 0.5 : 0.5;
  const hwBase = Math.max(hwFloor, sp.halfW * cellSize);
  const yA = c.y;
  const yB = c.yEnd ?? c.y;
  const rise = yB - yA;

  // If C(s) is still tighter than width allows, keep smoothing until κ·hw OK
  if (sloped) {
    const kMax = maxKappaForHalfWidth(hwBase);
    for (let attempt = 0; attempt < 16; attempt++) {
      let maxK = 0;
      const fr = parallelTransportOnEvenSpine(spine);
      const m = spine.length;
      for (let i = 1; i < m - 1; i++) {
        const a = fr[i - 1]!;
        const b = fr[i + 1]!;
        if (!a || !b) continue;
        const cross = a.tx * b.tz - a.tz * b.tx;
        const dot = Math.max(-1, Math.min(1, a.tx * b.tx + a.tz * b.tz));
        const dAng = Math.atan2(cross, dot);
        const ds =
          0.5 *
          (Math.hypot(
            spine[i]!.x - spine[i - 1]!.x,
            spine[i]!.z - spine[i - 1]!.z
          ) +
            Math.hypot(
              spine[i + 1]!.x - spine[i]!.x,
              spine[i + 1]!.z - spine[i]!.z
            ));
        if (ds > 1e-6) maxK = Math.max(maxK, Math.abs(dAng) / ds);
      }
      if (maxK <= kMax * 1.02) break;
      // Heavier smooth as attempts increase
      spine = resampleOpenEven(
        smoothOpenPolyline(spine, 3 + attempt),
        Math.max(0.025, step)
      );
    }
  }

  if (spine.length < 2) return null;
  // Refresh centerRun after smooth
  centerRun = 0;
  for (let i = 1; i < spine.length; i++) {
    centerRun += Math.hypot(
      spine[i]!.x - spine[i - 1]!.x,
      spine[i]!.z - spine[i - 1]!.z
    );
  }
  if (centerRun < 1e-9) centerRun = 1;

  const frames = parallelTransportOnEvenSpine(spine);
  const nn = frames.length;

  // Curvature → hw(s); never below min slope half-width
  const kappaAt: number[] = new Array(nn).fill(0);
  if (sloped) {
    for (let i = 1; i < nn - 1; i++) {
      const a = frames[i - 1]!;
      const b = frames[i + 1]!;
      const cross = a.tx * b.tz - a.tz * b.tx;
      const dot = Math.max(-1, Math.min(1, a.tx * b.tx + a.tz * b.tz));
      const dAng = Math.atan2(cross, dot);
      const ds =
        0.5 *
        (Math.hypot(
          spine[i]!.x - spine[i - 1]!.x,
          spine[i]!.z - spine[i - 1]!.z
        ) +
          Math.hypot(
            spine[i + 1]!.x - spine[i]!.x,
            spine[i + 1]!.z - spine[i]!.z
          ));
      if (ds > 1e-6) kappaAt[i] = Math.abs(dAng) / ds;
    }
    kappaAt[0] = kappaAt[1] ?? 0;
    kappaAt[nn - 1] = kappaAt[nn - 2] ?? 0;
  }

  const hwSmooth: number[] = [];
  for (let i = 0; i < nn; i++) {
    hwSmooth.push(
      sloped
        ? halfWidthAtKappa(hwBase, kappaAt[i]!, hwFloor)
        : hwBase
    );
  }
  if (sloped) {
    for (let pass = 0; pass < 3; pass++) {
      const prev = hwSmooth.slice();
      for (let i = 1; i < nn - 1; i++) {
        hwSmooth[i] = Math.max(
          hwFloor,
          0.25 * prev[i - 1]! + 0.5 * prev[i]! + 0.25 * prev[i + 1]!
        );
      }
    }
  }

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
    // Y = y(s) only — never depends on w
    const y = yA + rise * s;
    const p = spine[i]!;
    const f = frames[i]!;
    const hw = hwSmooth[i]!;
    // P(s, w) = C(s) + n(s)·w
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

  const rails = buildCorridorRails(
    sp.ax,
    sp.az,
    sp.bx,
    sp.bz,
    sp.cx,
    sp.cz,
    sp.halfW,
    c.id,
    wfn.worldX,
    wfn.worldZ,
    cellSize,
    4,
    sp.waypoints
  );

  return { stations, hw: hwBase, centerRun, rails };
}
