import { SEGMENT_M } from '../config';
import type { Pt } from '../types';
import type { PathStation } from './types';

/** Deep clone — c/L/R must not share refs (applyHy5WorldScale mutates pts). */
function cloneStation(S: PathStation): PathStation {
  return {
    ...S,
    c: { x: S.c.x, z: S.c.z },
    L: { x: S.L.x, z: S.L.z },
    R: { x: S.R.x, z: S.R.z },
  };
}

/** Stations with s in [g0, g1], inclusive, at least 2 samples. */
export function sliceGradeStations(
  stations: readonly PathStation[],
  g0: number,
  g1: number
): PathStation[] {
  const lo = Math.min(g0, g1);
  const hi = Math.max(g0, g1);
  const mid = stations.filter((S) => S.s + 1e-9 >= lo && S.s - 1e-9 <= hi);
  // Deep clone: shallow { ...S } shared c/L/R → scale applied twice (s² drift)
  if (mid.length >= 2) return mid.map(cloneStation);
  if (stations.length < 2) return stations.map(cloneStation);
  let a = stations[0]!;
  let b = stations[stations.length - 1]!;
  for (const S of stations) {
    if (Math.abs(S.s - lo) < Math.abs(a.s - lo)) a = S;
    if (Math.abs(S.s - hi) < Math.abs(b.s - hi)) b = S;
  }
  if (a === b) return stations.map(cloneStation);
  const i0 = stations.indexOf(a);
  const i1 = stations.indexOf(b);
  const iLo = Math.min(i0, i1);
  const iHi = Math.max(i0, i1);
  return stations.slice(iLo, iHi + 1).map(cloneStation);
}

/** Closed plan ring from stations: L chain + reverse R. */
export function outlineFromStations(st: readonly PathStation[]): Pt[] {
  if (st.length < 2) return [];
  const left = st.map((S) => ({ x: S.L.x, z: S.L.z }));
  const right = st.map((S) => ({ x: S.R.x, z: S.R.z })).reverse();
  return [...left, ...right];
}

export function parallelTransport(
  spine: readonly Pt[]
): { nx: number; nz: number; tx: number; tz: number }[] {
  const n = spine.length;
  const out: { nx: number; nz: number; tx: number; tz: number }[] = [];
  if (n < 2) return out;
  let px = 0;
  let pz = 1;
  for (let i = 0; i < n; i++) {
    const a = spine[Math.max(0, i - 1)]!;
    const b = spine[Math.min(n - 1, i + 1)]!;
    let tx = b.x - a.x;
    let tz = b.z - a.z;
    const tL = Math.hypot(tx, tz) || 1;
    tx /= tL;
    tz /= tL;
    let nx = -tz;
    let nz = tx;
    if (i > 0 && nx * px + nz * pz < 0) {
      nx = -nx;
      nz = -nz;
    }
    px = nx;
    pz = nz;
    out.push({ nx, nz, tx, tz });
  }
  return out;
}

export function resampleEven(pts: readonly Pt[], step: number): Pt[] {
  if (pts.length < 2) return pts.map((p) => ({ x: p.x, z: p.z }));
  const seg: number[] = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const L = Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.z - pts[i - 1]!.z);
    seg.push(L);
    total += L;
  }
  if (total < 1e-9) return [{ x: pts[0]!.x, z: pts[0]!.z }];
  const n = Math.max(2, Math.ceil(total / Math.max(0.05, step)));
  const out: Pt[] = [];
  for (let k = 0; k <= n; k++) {
    const target = (k / n) * total;
    let acc = 0;
    let si = 0;
    while (si < seg.length && acc + seg[si]! < target - 1e-12) {
      acc += seg[si]!;
      si++;
    }
    if (si >= seg.length) {
      out.push({ x: pts[pts.length - 1]!.x, z: pts[pts.length - 1]!.z });
      continue;
    }
    const a = pts[si]!;
    const b = pts[si + 1]!;
    const u = (target - acc) / (seg[si]! || 1);
    out.push({ x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u });
  }
  return out;
}

/** Insert plan points into an open polyline if not already present. */
export function injectPlanPoints(
  spine: readonly Pt[],
  pts: readonly Pt[],
  eps = SEGMENT_M * 0.35
): Pt[] {
  let out = spine.map((p) => ({ x: p.x, z: p.z }));
  for (const t of pts) {
    let bestI = 0;
    let bestD = Infinity;
    for (let i = 0; i < out.length; i++) {
      const d = Math.hypot(out[i]!.x - t.x, out[i]!.z - t.z);
      if (d < bestD) {
        bestD = d;
        bestI = i;
      }
    }
    if (bestD <= eps) {
      out[bestI] = { x: t.x, z: t.z };
      continue;
    }
    // Insert after bestI along the chain (nearest segment)
    let ins = bestI;
    if (bestI + 1 < out.length) {
      const a = out[bestI]!;
      const b = out[bestI + 1]!;
      const ab = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const at = ((t.x - a.x) * (b.x - a.x) + (t.z - a.z) * (b.z - a.z)) / (ab * ab);
      if (at > 0.5) ins = bestI + 1;
    }
    out = [...out.slice(0, ins + 1), { x: t.x, z: t.z }, ...out.slice(ins + 1)];
  }
  return out;
}

export function prefixArc(spine: readonly Pt[]): number[] {
  const cum: number[] = [0];
  for (let i = 1; i < spine.length; i++) {
    cum.push(
      cum[i - 1]! +
        Math.hypot(
          spine[i]!.x - spine[i - 1]!.x,
          spine[i]!.z - spine[i - 1]!.z
        )
    );
  }
  return cum;
}

export function indexAtS(
  cum: readonly number[],
  total: number,
  s: number
): number {
  const target = Math.max(0, Math.min(1, s)) * total;
  let best = 0;
  for (let i = 0; i < cum.length; i++) {
    if (Math.abs(cum[i]! - target) < Math.abs(cum[best]! - target)) best = i;
  }
  return best;
}

/**
 * Rebuild free-run so heading change per step ≤ ds / rMin (circular arc budget).
 * Keeps endpoints; steers intermediate points within the turn-rate cone.
 */
export function limitHeadingRate(
  spine: readonly Pt[],
  rMin: number,
  i0: number,
  i1: number
): Pt[] {
  const out = spine.map((p) => ({ x: p.x, z: p.z }));
  if (out.length < 3 || rMin < 1e-6) return out;
  const lo = Math.max(0, Math.min(i0, i1));
  const hi = Math.min(out.length - 1, Math.max(i0, i1));
  if (hi - lo < 2) return out;

  // Forward pass: limit turn from previous heading
  let ptx = out[lo + 1]!.x - out[lo]!.x;
  let ptz = out[lo + 1]!.z - out[lo]!.z;
  let pL = Math.hypot(ptx, ptz) || 1;
  ptx /= pL;
  ptz /= pL;
  for (let i = lo + 1; i < hi; i++) {
    const prev = out[i - 1]!;
    const cur = out[i]!;
    const next = out[i + 1]!;
    // desired step from cur toward original next, but place cur from prev
    let dx = cur.x - prev.x;
    let dz = cur.z - prev.z;
    let ds = Math.hypot(dx, dz);
    if (ds < 1e-9) {
      dx = next.x - prev.x;
      dz = next.z - prev.z;
      ds = Math.hypot(dx, dz) || SEGMENT_M;
    }
    dx /= ds;
    dz /= ds;
    // max heading delta for this step length
    const maxD = Math.min(Math.PI * 0.45, ds / rMin);
    const cross = ptx * dz - ptz * dx;
    const dot = ptx * dx + ptz * dz;
    let dHead = Math.atan2(cross, dot);
    if (dHead > maxD) dHead = maxD;
    if (dHead < -maxD) dHead = -maxD;
    const cos = Math.cos(dHead);
    const sin = Math.sin(dHead);
    const nx = ptx * cos - ptz * sin;
    const nz = ptx * sin + ptz * cos;
    // Keep step length; blend toward original cur (don't drift off path entirely)
    const ideal = { x: prev.x + nx * ds, z: prev.z + nz * ds };
    out[i] = {
      x: cur.x * 0.35 + ideal.x * 0.65,
      z: cur.z * 0.35 + ideal.z * 0.65,
    };
    ptx = nx;
    ptz = nz;
  }
  return out;
}

/**
 * Flatten free-run vertices whose local turn radius is below rMin.
 * Pulls the corner toward the chord so R↑ — wide enough for inner-rail pitch.
 */
export function flattenSharpTurns(
  spine: readonly Pt[],
  rMin: number,
  i0: number,
  i1: number,
  passes: number
): Pt[] {
  const out = spine.map((p) => ({ x: p.x, z: p.z }));
  if (out.length < 3 || rMin < 1e-6) return out;
  const lo = Math.max(1, Math.min(i0, i1));
  const hi = Math.min(out.length - 2, Math.max(i0, i1));
  for (let pass = 0; pass < passes; pass++) {
    let any = false;
    for (let i = lo; i <= hi; i++) {
      const a = out[i - 1]!;
      const b = out[i]!;
      const c = out[i + 1]!;
      const l1 = Math.hypot(b.x - a.x, b.z - a.z);
      const l2 = Math.hypot(c.x - b.x, c.z - b.z);
      if (l1 < 1e-9 || l2 < 1e-9) continue;
      const tx1 = (b.x - a.x) / l1;
      const tz1 = (b.z - a.z) / l1;
      const tx2 = (c.x - b.x) / l2;
      const tz2 = (c.z - b.z) / l2;
      const cross = tx1 * tz2 - tz1 * tx2;
      const dot = tx1 * tx2 + tz1 * tz2;
      const phi = Math.atan2(Math.abs(cross), dot); // turn amount 0..π
      if (phi < 1e-4) continue;
      const R = (0.5 * (l1 + l2)) / phi;
      if (R + 1e-9 >= rMin) continue;
      // Blend toward chord; aggressive when far under budget (inner-rail pitch)
      const t = Math.min(0.82, 0.2 + ((rMin - R) / rMin) * 0.75);
      const mx = (a.x + c.x) * 0.5;
      const mz = (a.z + c.z) * 0.5;
      out[i] = {
        x: b.x + (mx - b.x) * t,
        z: b.z + (mz - b.z) * t,
      };
      any = true;
    }
    if (!any) break;
  }
  return out;
}
