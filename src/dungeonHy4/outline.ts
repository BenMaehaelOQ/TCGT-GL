/**
 * Open blob rims + corridor rails (parallel transport + endcaps) → RIM densify.
 * Ported from hybrid footprint (blob-only opens).
 */
import { OUTLINE_OVERSAMPLE, RIM_SAMPLE_STEP } from './config';
import {
  ensureCcw,
  ensureWallRateRim,
  resampleByArcLength,
} from './densify';
import type { Pt } from './types';

function blobLocal(
  theta: number,
  rx: number,
  rz: number,
  seed: number
): { lx: number; lz: number } {
  const rxx = Math.max(0.5, rx);
  const rzz = Math.max(0.5, rz);
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const wobble =
    0.22 * Math.sin(theta * 3 + seed * 1.7) +
    0.15 * Math.cos(theta * 5 - seed * 0.9) +
    0.1 * Math.sin(theta * 2 + seed * 2.4) +
    0.06 * Math.cos(theta * 7 + seed * 0.4);
  const scale = Math.max(0.72, 1 + wobble);
  return { lx: rxx * scale * c, lz: rzz * scale * s };
}

export function denseOpenOutline(
  cx: number,
  cz: number,
  rx: number,
  rz: number,
  seed: number,
  worldX: (gx: number) => number,
  worldZ: (gz: number) => number,
  cellSize: number,
  oversample = OUTLINE_OVERSAMPLE,
  rot = 0
): Pt[] {
  const a = Math.max(0.5, rx) * cellSize;
  const b = Math.max(0.5, rz) * cellSize;
  const peri =
    Math.PI *
    (3 * (a + b) - Math.sqrt(Math.max(0, (3 * a + b) * (a + 3 * b))));
  const targetVerts = Math.ceil(peri / RIM_SAMPLE_STEP);
  const n = Math.max(64, targetVerts * Math.max(2, oversample | 0));
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const raw: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const theta = (i / n) * Math.PI * 2;
    const { lx, lz } = blobLocal(theta, rx, rz, seed);
    const gx = cx + lx * cos - lz * sin;
    const gz = cz + lx * sin + lz * cos;
    raw.push({ x: worldX(gx), z: worldZ(gz) });
  }
  return ensureCcw(ensureWallRateRim(raw, true));
}

function catmullRomPoint(
  p0: { x: number; z: number },
  p1: { x: number; z: number },
  p2: { x: number; z: number },
  p3: { x: number; z: number },
  t: number
): { x: number; z: number } {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x:
      0.5 *
      (2 * p1.x +
        (-p0.x + p2.x) * t +
        (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
        (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    z:
      0.5 *
      (2 * p1.z +
        (-p0.z + p2.z) * t +
        (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 +
        (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3),
  };
}

/**
 * Densify control polyline in world XZ.
 *
 * Modes:
 * - `linear`: every leg straight (legacy).
 * - `smooth`: Catmull-Rom through every control (wind mids ON the path).
 * - `tailsLinear`: center→freeRim **curved** tails (Hermite G1 into free-run)
 *   + Catmull freeRim…freeRim. Y still flat on tails via gradeT0/T1 — only plan bends.
 */
export type SpineDensifyMode = 'linear' | 'smooth' | 'tailsLinear';

function pushCatmullWorld(
  wps: readonly { x: number; z: number }[],
  n: number,
  _worldX: (gx: number) => number,
  _worldZ: (gz: number) => number,
  push: (gx: number, gz: number, force?: boolean) => void
): void {
  const m = wps.length;
  if (m < 2) return;
  if (m === 2) {
    const per = Math.max(4, n);
    for (let i = 0; i <= per; i++) {
      const t = i / per;
      push(
        wps[0]!.x + (wps[1]!.x - wps[0]!.x) * t,
        wps[0]!.z + (wps[1]!.z - wps[0]!.z) * t,
        i === 0 || i === per
      );
    }
    return;
  }
  const segs = m - 1;
  const perSeg = Math.max(4, Math.ceil(n / segs));
  for (let s = 0; s < segs; s++) {
    const p0 = wps[Math.max(0, s - 1)]!;
    const p1 = wps[s]!;
    const p2 = wps[s + 1]!;
    const p3 = wps[Math.min(m - 1, s + 2)]!;
    for (let i = 0; i < perSeg; i++) {
      const g = catmullRomPoint(p0, p1, p2, p3, i / perSeg);
      push(g.x, g.z, s === 0 && i === 0);
    }
  }
  push(wps[m - 1]!.x, wps[m - 1]!.z, true);
}

function pushLinearWorld(
  a: { x: number; z: number },
  b: { x: number; z: number },
  perSeg: number,
  push: (gx: number, gz: number, force?: boolean) => void,
  forceFirst: boolean
): void {
  for (let i = 0; i < perSeg; i++) {
    const t = i / perSeg;
    push(
      a.x + (b.x - a.x) * t,
      a.z + (b.z - a.z) * t,
      forceFirst && i === 0
    );
  }
}

/**
 * Cubic Hermite plan curve P0→P1 with end tangents T0, T1 (same units as points).
 * Used for curved flat-Y tails that G1-match free-run at freeRim.
 */
function pushHermiteWorld(
  p0: { x: number; z: number },
  p1: { x: number; z: number },
  t0: { x: number; z: number },
  t1: { x: number; z: number },
  perSeg: number,
  push: (gx: number, gz: number, force?: boolean) => void,
  forceFirst: boolean
): void {
  const n = Math.max(4, perSeg);
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const t2 = t * t;
    const t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    push(
      h00 * p0.x + h10 * t0.x + h01 * p1.x + h11 * t1.x,
      h00 * p0.z + h10 * t0.z + h01 * p1.z + h11 * t1.z,
      forceFirst && i === 0
    );
  }
}

/**
 * Sample corridor centerline in world XZ.
 * @param linearWaypoints true → full linear; false → smooth (Catmull).
 *   Prefer `mode` when tails need to stay straight.
 */
export function sampleCorridorCenterline(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  ctrlX: number,
  ctrlZ: number,
  worldX: (gx: number) => number,
  worldZ: (gz: number) => number,
  sampleCount: number,
  waypoints?: readonly { x: number; z: number }[],
  linearWaypoints: boolean | SpineDensifyMode = false
): Pt[] {
  const mode: SpineDensifyMode =
    linearWaypoints === true
      ? 'linear'
      : linearWaypoints === false
        ? 'smooth'
        : linearWaypoints;
  const n = Math.max(8, sampleCount | 0);
  const minStep = RIM_SAMPLE_STEP * 0.35;
  const spineW: Pt[] = [];
  const push = (gx: number, gz: number, force = false) => {
    const p = { x: worldX(gx), z: worldZ(gz) };
    const last = spineW[spineW.length - 1];
    if (!force && last && Math.hypot(p.x - last.x, p.z - last.z) < minStep) {
      return;
    }
    spineW.push(p);
  };

  const wps =
    waypoints && waypoints.length >= 2
      ? waypoints.map((p) => ({ x: p.x, z: p.z }))
      : null;

  if (wps && mode === 'linear') {
    const segs = wps.length - 1;
    const perSeg = Math.max(4, Math.ceil(n / segs));
    for (let s = 0; s < segs; s++) {
      pushLinearWorld(wps[s]!, wps[s + 1]!, perSeg, push, s === 0);
    }
    push(wps[wps.length - 1]!.x, wps[wps.length - 1]!.z, true);
  } else if (wps && mode === 'tailsLinear' && wps.length >= 4) {
    // Curved tails (Hermite G1 into free-run) · Catmull freeRim…freeRim.
    // Plan bends with corridor wind; Y stays flat on tails via gradeT0/T1.
    const grade = wps.slice(1, -1); // freeRimA … freeRimB
    const perTail = Math.max(8, Math.ceil(n * 0.14));
    const perGrade = Math.max(20, Math.ceil(n * 0.72));
    const centerA = wps[0]!;
    const freeA = wps[1]!;
    const freeB = wps[wps.length - 2]!;
    const centerB = wps[wps.length - 1]!;
    // Free-run first/last legs give exit/entry tangents at freeRims
    const windAfterA = grade.length >= 2 ? grade[1]! : freeB;
    const windBeforeB =
      grade.length >= 2 ? grade[grade.length - 2]! : freeA;
    const lenTailA =
      Math.hypot(freeA.x - centerA.x, freeA.z - centerA.z) || 1;
    const lenTailB =
      Math.hypot(centerB.x - freeB.x, centerB.z - freeB.z) || 1;
    const lenWindA =
      Math.hypot(windAfterA.x - freeA.x, windAfterA.z - freeA.z) || 1;
    const lenWindB =
      Math.hypot(freeB.x - windBeforeB.x, freeB.z - windBeforeB.z) || 1;
    // Start tangent: leave pad center along chord; end: match free-run leave
    const t0A = {
      x: (freeA.x - centerA.x) * 1.0,
      z: (freeA.z - centerA.z) * 1.0,
    };
    const t1A = {
      x: ((windAfterA.x - freeA.x) / lenWindA) * lenTailA,
      z: ((windAfterA.z - freeA.z) / lenWindA) * lenTailA,
    };
    // Arrive freeRimB matching free-run approach; leave toward center B
    const t0B = {
      x: ((freeB.x - windBeforeB.x) / lenWindB) * lenTailB,
      z: ((freeB.z - windBeforeB.z) / lenWindB) * lenTailB,
    };
    const t1B = {
      x: (centerB.x - freeB.x) * 1.0,
      z: (centerB.z - freeB.z) * 1.0,
    };
    pushHermiteWorld(centerA, freeA, t0A, t1A, perTail, push, true);
    push(freeA.x, freeA.z, true);
    pushCatmullWorld(grade, perGrade, worldX, worldZ, push);
    push(freeB.x, freeB.z, true);
    pushHermiteWorld(freeB, centerB, t0B, t1B, perTail, push, false);
    push(centerB.x, centerB.z, true);
  } else if (wps && wps.length >= 2) {
    // Smooth: Catmull through all controls (wind mids on-path, not Bezier handles)
    pushCatmullWorld(wps, n, worldX, worldZ, push);
  } else {
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const o = 1 - t;
      push(
        o * o * ax + 2 * o * t * ctrlX + t * t * bx,
        o * o * az + 2 * o * t * ctrlZ + t * t * bz,
        i === 0 || i === n
      );
    }
  }

  const endP = { x: worldX(bx), z: worldZ(bz) };
  const last = spineW[spineW.length - 1];
  if (!last || Math.hypot(endP.x - last.x, endP.z - last.z) > 1e-6) {
    spineW.push(endP);
  }
  if (spineW.length < 2) {
    spineW.length = 0;
    spineW.push(
      { x: worldX(ax), z: worldZ(az) },
      { x: worldX(bx), z: worldZ(bz) }
    );
  }
  return spineW;
}

function parallelTransportNormals(
  spine: readonly Pt[]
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
    let L = Math.hypot(lx, lz);
    if (L < 1e-8) {
      lx = -t.tz;
      lz = t.tx;
      L = Math.hypot(lx, lz) || 1;
    }
    nx = lx / L;
    nz = lz / L;
    const leftX = -t.tz;
    const leftZ = t.tx;
    if (nx * leftX + nz * leftZ < 0) {
      nx = -nx;
      nz = -nz;
    }
    out.push({ nx, nz, tx: t.tx, tz: t.tz });
  }
  return out;
}

function exteriorEndCap(
  tip: Pt,
  from: Pt,
  to: Pt,
  awayX: number,
  awayZ: number,
  step: number
): Pt[] {
  const r0 = Math.hypot(from.x - tip.x, from.z - tip.z);
  const r1 = Math.hypot(to.x - tip.x, to.z - tip.z);
  if (r0 < 1e-6 || r1 < 1e-6) return [];
  const a0 = Math.atan2(from.z - tip.z, from.x - tip.x);
  const a1 = Math.atan2(to.z - tip.z, to.x - tip.x);
  let d = a1 - a0;
  while (d <= -Math.PI) d += Math.PI * 2;
  while (d > Math.PI) d -= Math.PI * 2;
  const mid0 = a0 + d * 0.5;
  if (Math.cos(mid0) * awayX + Math.sin(mid0) * awayZ < 0) {
    d = d > 0 ? d - Math.PI * 2 : d + Math.PI * 2;
  }
  const r = (r0 + r1) * 0.5;
  const arcLen = Math.abs(d) * r;
  const n = Math.max(2, Math.ceil(arcLen / Math.max(step, 1e-4)));
  const out: Pt[] = [];
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const ang = a0 + d * t;
    out.push({
      x: tip.x + Math.cos(ang) * r,
      z: tip.z + Math.sin(ang) * r,
    });
  }
  return out;
}

export type CorridorRails = {
  spine: Pt[];
  left: Pt[];
  right: Pt[];
  /** Arc-length parameter t∈[0,1] per station (shared by left[i] and right[i]). */
  stationT: number[];
  frames: { nx: number; nz: number; tx: number; tz: number }[];
};

/**
 * Open polyline → even arc-length samples (world meters).
 * Both corridor rails are offsets of this — same count, same Δs on the spine,
 * so left[i] pairs with right[i] along the wind.
 */
export function resampleOpenEven(
  pts: readonly Pt[],
  step: number
): Pt[] {
  const s = Math.max(1e-4, step);
  if (pts.length < 2) return pts.map((p) => ({ x: p.x, z: p.z }));

  const ring = pts.map((p) => ({ x: p.x, z: p.z }));
  const segLens: number[] = [];
  let total = 0;
  for (let i = 1; i < ring.length; i++) {
    const len = Math.hypot(
      ring[i]!.x - ring[i - 1]!.x,
      ring[i]!.z - ring[i - 1]!.z
    );
    segLens.push(len);
    total += len;
  }
  if (total < s * 0.5) {
    return [
      { x: ring[0]!.x, z: ring[0]!.z },
      { x: ring[ring.length - 1]!.x, z: ring[ring.length - 1]!.z },
    ];
  }

  // Exact equal steps along the full run (include both endpoints)
  const steps = Math.max(1, Math.round(total / s));
  const exactStep = total / steps;
  const out: Pt[] = [{ x: ring[0]!.x, z: ring[0]!.z }];

  let target = exactStep;
  let si = 0;
  let acc = 0;
  const segCount = segLens.length;
  for (let k = 1; k < steps; k++) {
    while (si < segCount && acc + segLens[si]! < target - 1e-12) {
      acc += segLens[si]!;
      si++;
    }
    if (si >= segCount) break;
    const a = ring[si]!;
    const b = ring[si + 1]!;
    const local = target - acc;
    const len = segLens[si]! || 1;
    const u = Math.max(0, Math.min(1, local / len));
    out.push({
      x: a.x + (b.x - a.x) * u,
      z: a.z + (b.z - a.z) * u,
    });
    target += exactStep;
  }
  const end = ring[ring.length - 1]!;
  const prev = out[out.length - 1]!;
  if (Math.hypot(end.x - prev.x, end.z - prev.z) > 1e-6) {
    out.push({ x: end.x, z: end.z });
  } else {
    out[out.length - 1] = { x: end.x, z: end.z };
  }
  return out;
}

export function buildCorridorRails(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  ctrlX: number,
  ctrlZ: number,
  halfWidthCells: number,
  _seed: number,
  worldX: (gx: number) => number,
  worldZ: (gz: number) => number,
  cellSize: number,
  oversample = OUTLINE_OVERSAMPLE,
  waypoints?: readonly { x: number; z: number }[],
  /** linear | smooth | tailsLinear (slope center tails + smooth grade). */
  linearWaypoints: boolean | SpineDensifyMode = false
): CorridorRails {
  const hw0 = Math.max(0.4, halfWidthCells);
  const chord = Math.hypot(bx - ax, bz - az) || 1;
  const windN = waypoints && waypoints.length > 2 ? waypoints.length - 1 : 1;
  const pathProxy = chord * (1 + 0.35 * (windN - 1));
  // Dense math sample first, then even arc-length stations (pairing source of truth)
  const nDense = Math.max(
    64,
    Math.ceil(pathProxy * 12 * Math.max(2, oversample | 0))
  );
  const rawSpine = sampleCorridorCenterline(
    ax,
    az,
    bx,
    bz,
    ctrlX,
    ctrlZ,
    worldX,
    worldZ,
    nDense,
    waypoints,
    linearWaypoints
  );
  // Even Δs along centerline — L/R offsets share these stations 1:1
  const spineW = resampleOpenEven(rawSpine, RIM_SAMPLE_STEP);
  const m = spineW.length;
  const stationT: number[] = [];
  for (let i = 0; i < m; i++) {
    stationT.push(m <= 1 ? 0 : i / (m - 1));
  }

  // Constant half-width — no wobble, no curvature pinch
  const hw = hw0 * cellSize;
  const frames = parallelTransportNormals(spineW);
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i < m; i++) {
    const p = spineW[i]!;
    const f = frames[i]!;
    const t = stationT[i]!;
    left.push({ x: p.x + f.nx * hw, z: p.z + f.nz * hw, t });
    right.push({ x: p.x - f.nx * hw, z: p.z - f.nz * hw, t });
  }
  return {
    spine: spineW,
    left,
    right,
    stationT,
    frames: frames.map((f) => ({ nx: f.nx, nz: f.nz, tx: f.tx, tz: f.tz })),
  };
}

export function denseCorridorOutline(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  ctrlX: number,
  ctrlZ: number,
  halfWidthCells: number,
  seed: number,
  worldX: (gx: number) => number,
  worldZ: (gz: number) => number,
  cellSize: number,
  oversample = OUTLINE_OVERSAMPLE,
  waypoints?: readonly { x: number; z: number }[],
  linearWaypoints: boolean | SpineDensifyMode = false
): Pt[] {
  const rails = buildCorridorRails(
    ax,
    az,
    bx,
    bz,
    ctrlX,
    ctrlZ,
    halfWidthCells,
    seed,
    worldX,
    worldZ,
    cellSize,
    oversample,
    waypoints,
    linearWaypoints
  );
  const { spine: spineW, left, right, frames } = rails;
  const hwBase = Math.max(0.4, halfWidthCells) * cellSize;
  const tipA = spineW[0]!;
  const tipB = spineW[spineW.length - 1]!;
  const f0 = frames[0]!;
  const f1 = frames[frames.length - 1]!;

  // Endcaps: constant spine t (mouth A t=0, mouth B t=1) — no L/R bank
  const capB = exteriorEndCap(
    tipB,
    left[left.length - 1]!,
    right[right.length - 1]!,
    f1.tx,
    f1.tz,
    RIM_SAMPLE_STEP
  ).map((p) => ({ ...p, t: 1 }));
  const capA = exteriorEndCap(
    tipA,
    right[0]!,
    left[0]!,
    -f0.tx,
    -f0.tz,
    RIM_SAMPLE_STEP
  ).map((p) => ({ ...p, t: 0 }));

  const raw: Pt[] = [
    ...left,
    ...capB,
    ...right.slice().reverse(),
    ...capA,
  ];
  const clean: Pt[] = [];
  for (const p of raw) {
    const prev = clean[clean.length - 1];
    if (prev && Math.hypot(p.x - prev.x, p.z - prev.z) < 1e-4) continue;
    clean.push(p);
  }
  if (clean.length < 3) {
    const p0 = spineW[0]!;
    const p1 = spineW[spineW.length - 1]!;
    const hx = hwBase;
    clean.length = 0;
    clean.push(
      { x: p0.x, z: p0.z - hx, t: 0 },
      { x: p1.x, z: p1.z - hx, t: 1 },
      { x: p1.x, z: p1.z + hx, t: 1 },
      { x: p0.x, z: p0.z + hx, t: 0 }
    );
  }
  return ensureCcw(resampleByArcLength(clean, RIM_SAMPLE_STEP, true));
}
