/**
 * Freeform plan outlines for hybrid clearings + corridor ribbons.
 * No rect boxes — ellipse / circle / blob / diamond only.
 *
 * Rim polylines are arc-length resampled at RIM_SAMPLE_STEP so floor edges,
 * wall extrudes, and 5u join melds share identical segment vertices.
 */
import {
  FLOOR_WALL_JOIN,
  JOIN_PARABOLA_SEGMENTS,
  RIM_SAMPLE_STEP,
} from './config';
import type { RoomShape } from '../world/mapGen/roomShapes';
import type { Pt, Pt3 } from './types';

/**
 * Arc-length resample a polyline.
 * step defaults to RIM_SAMPLE_STEP = FLOOR_WALL_JOIN / 5
 * (5 segments over each joint-meld distance).
 *
 * Closed rings: first point is NOT duplicated at the end.
 * Open paths: includes both endpoints.
 */
export function resampleByArcLength(
  pts: readonly Pt[],
  step: number = RIM_SAMPLE_STEP,
  closed = false
): Pt[] {
  const s = Math.max(1e-4, step);
  if (pts.length < 2) return pts.map((p) => ({ x: p.x, z: p.z }));

  let ring = pts.map((p) => ({ x: p.x, z: p.z }));
  if (closed && ring.length > 2) {
    const a = ring[0]!;
    const b = ring[ring.length - 1]!;
    if (Math.hypot(a.x - b.x, a.z - b.z) < 1e-6) ring = ring.slice(0, -1);
  }
  if (ring.length < 2) return ring;

  // Build cumulative arc length along path (and wrap for closed)
  const n = ring.length;
  const segCount = closed ? n : n - 1;
  const segLens: number[] = [];
  let total = 0;
  for (let i = 0; i < segCount; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % n]!;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    segLens.push(len);
    total += len;
  }
  if (total < s * 0.5) {
    return closed && ring.length >= 3 ? ring : ring;
  }

  // Number of equal steps that tile the path; closed paths close the loop
  const steps = Math.max(
    closed ? 3 : 1,
    Math.round(total / s)
  );
  const exactStep = total / steps;

  const out: Pt[] = [];
  // Always include start
  out.push({ x: ring[0]!.x, z: ring[0]!.z });

  let target = exactStep;
  let si = 0;
  let acc = 0;
  for (let k = 1; k < steps; k++) {
    while (si < segCount && acc + segLens[si]! < target - 1e-12) {
      acc += segLens[si]!;
      si++;
    }
    if (si >= segCount) break;
    const a = ring[si]!;
    const b = ring[(si + 1) % n]!;
    const local = target - acc;
    const len = segLens[si]! || 1;
    const t = Math.max(0, Math.min(1, local / len));
    out.push({
      x: a.x + (b.x - a.x) * t,
      z: a.z + (b.z - a.z) * t,
    });
    target += exactStep;
  }

  if (!closed) {
    // Ensure exact end point
    const last = ring[ring.length - 1]!;
    const prev = out[out.length - 1]!;
    if (Math.hypot(last.x - prev.x, last.z - prev.z) > 1e-5) {
      out.push({ x: last.x, z: last.z });
    }
  }

  // Closed: need ≥3 verts; open: ≥2
  if (closed && out.length < 3) {
    // Fall back to denser sample
    return resampleByArcLength(pts, s * 0.5, closed);
  }
  return out;
}

/**
 * Resample a math-curve outline at join-meld cadence:
 * JOIN_PARABOLA_SEGMENTS segments per FLOOR_WALL_JOIN meters.
 */
export function resampleRimForJoins(
  pts: readonly Pt[],
  closed = true
): Pt[] {
  void FLOOR_WALL_JOIN;
  void JOIN_PARABOLA_SEGMENTS;
  return resampleByArcLength(pts, RIM_SAMPLE_STEP, closed);
}

/**
 * Floor rim densified at wall/bevel rate.
 * Every floor outline must pass through this before ExtrudeGeometry so
 * wall panels + 5u joins can share the exact same edge verts.
 */
export function ensureWallRateRim(
  pts: readonly Pt[],
  closed = true
): Pt[] {
  if (pts.length < (closed ? 3 : 2)) {
    return pts.map((p) => ({ x: p.x, z: p.z }));
  }
  // Already dense enough? Still re-sample so step is uniform (exact wall rate).
  return resampleRimForJoins(pts, closed);
}

/** Max edge length on a densified rim (for tests / validation). */
export function maxRimEdgeLength(
  pts: readonly Pt[],
  closed = true
): number {
  if (pts.length < 2) return 0;
  let max = 0;
  const n = pts.length;
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    max = Math.max(max, Math.hypot(b.x - a.x, b.z - a.z));
  }
  return max;
}

/** Ramer–Douglas–Peucker simplify — faceted freeform, not dense cylinder rings. */
export function simplifyPathRdp(
  pts: readonly Pt[],
  eps: number,
  closed = false
): Pt[] {
  if (pts.length < 3) return pts.map((p) => ({ x: p.x, z: p.z }));
  let ring = pts.map((p) => ({ x: p.x, z: p.z }));
  if (closed && ring.length > 2) {
    const a = ring[0]!;
    const b = ring[ring.length - 1]!;
    if (Math.hypot(a.x - b.x, a.z - b.z) < 1e-6) ring = ring.slice(0, -1);
  }
  if (ring.length < 3) return ring;

  const eps2 = Math.max(1e-8, eps * eps);

  function dist2PointSeg(p: Pt, a: Pt, b: Pt): number {
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const apx = p.x - a.x;
    const apz = p.z - a.z;
    const ab2 = abx * abx + abz * abz;
    if (ab2 < 1e-12) return apx * apx + apz * apz;
    let t = (apx * abx + apz * abz) / ab2;
    t = Math.max(0, Math.min(1, t));
    const dx = p.x - (a.x + abx * t);
    const dz = p.z - (a.z + abz * t);
    return dx * dx + dz * dz;
  }

  function rdp(poly: Pt[], i0: number, i1: number, keep: boolean[]): void {
    if (i1 <= i0 + 1) return;
    let maxD = 0;
    let maxI = i0 + 1;
    const a = poly[i0]!;
    const b = poly[i1]!;
    for (let i = i0 + 1; i < i1; i++) {
      const d = dist2PointSeg(poly[i]!, a, b);
      if (d > maxD) {
        maxD = d;
        maxI = i;
      }
    }
    if (maxD > eps2) {
      keep[maxI] = true;
      rdp(poly, i0, maxI, keep);
      rdp(poly, maxI, i1, keep);
    }
  }

  if (closed) {
    // Open the ring with a synthetic close, RDP, drop the last duplicate.
    const open = ring.concat([{ x: ring[0]!.x, z: ring[0]!.z }]);
    const keep = open.map((_, i) => i === 0 || i === open.length - 1);
    rdp(open, 0, open.length - 1, keep);
    const out: Pt[] = [];
    for (let i = 0; i < ring.length; i++) {
      if (!keep[i]) continue;
      out.push({ x: ring[i]!.x, z: ring[i]!.z });
    }
    // Need ≥3 verts for a closed wall ring
    if (out.length >= 3) return out;
    // Fallback: uniform subsample
    const step = Math.max(1, Math.floor(ring.length / 10));
    const fb: Pt[] = [];
    for (let i = 0; i < ring.length; i += step) fb.push(ring[i]!);
    return fb.length >= 3 ? fb : ring;
  }

  const keep = ring.map((_, i) => i === 0 || i === ring.length - 1);
  rdp(ring, 0, ring.length - 1, keep);
  return ring.filter((_, i) => keep[i]);
}

/**
 * Smooth world-space quadratic Bezier polyline (no grid dig stair-steps).
 */
export function smoothBezierPolyline(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  ctrlX: number,
  ctrlZ: number,
  samples: number
): Pt[] {
  const n = Math.max(4, samples | 0);
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const o = 1 - t;
    out.push({
      x: o * o * ax + 2 * o * t * ctrlX + t * t * bx,
      z: o * o * az + 2 * o * t * ctrlZ + t * t * bz,
    });
  }
  return out;
}

/** Build Pt3 centerline from plan polyline + height function. */
export function withHeights(
  plan: readonly Pt[],
  yAt: (t: number, i: number) => number
): Pt3[] {
  const n = plan.length;
  if (n === 0) return [];
  return plan.map((p, i) => ({
    x: p.x,
    y: yAt(n <= 1 ? 0 : i / (n - 1), i),
    z: p.z,
  }));
}

export type WorldXZ = {
  worldX: (gx: number) => number;
  worldZ: (gz: number) => number;
};

/** Polar radius (cell units) of a room shape at angle θ. */
export function radiusAtAngle(
  theta: number,
  rx: number,
  rz: number,
  shape: RoomShape,
  seed = 0
): { lx: number; lz: number } {
  const rxx = Math.max(0.5, rx);
  const rzz = Math.max(0.5, rz);
  const c = Math.cos(theta);
  const s = Math.sin(theta);

  switch (shape) {
    case 'circle': {
      const r = Math.min(rxx, rzz);
      return { lx: r * c, lz: r * s };
    }
    case 'ellipse':
    case 'rect': // treat as ellipse — hybrid never places rect pads
      return { lx: rxx * c, lz: rzz * s };
    case 'diamond': {
      // |x|/rx + |z|/rz = 1 in direction (c,s)
      const den = Math.abs(c) / rxx + Math.abs(s) / rzz;
      const t = den > 1e-9 ? 1 / den : Math.min(rxx, rzz);
      return { lx: t * c, lz: t * s };
    }
    case 'blob': {
      // Strong multi-harmonic rim so pads read as irregular blobs, not soft ovals
      const wobble =
        0.22 * Math.sin(theta * 3 + seed * 1.7) +
        0.15 * Math.cos(theta * 5 - seed * 0.9) +
        0.1 * Math.sin(theta * 2 + seed * 2.4) +
        0.06 * Math.cos(theta * 7 + seed * 0.4);
      const scale = Math.max(0.72, 1 + wobble);
      return { lx: rxx * scale * c, lz: rzz * scale * s };
    }
    case 'cross': {
      // Soften to ellipse — hybrid bans cross pads
      return { lx: rxx * c, lz: rzz * s };
    }
    default:
      return { lx: rxx * c, lz: rzz * s };
  }
}

/**
 * Closed organic outline in world XZ from grid-space room params.
 * Dense angular sample of the math curve (CCW). First point is NOT duplicated.
 * Prefer `denseFloorOutline` so the rim matches wall extrude step.
 */
export function outlineForShape(
  cx: number,
  cz: number,
  rx: number,
  rz: number,
  shape: RoomShape,
  seed: number,
  samples: number,
  worldX: (gx: number) => number,
  worldZ: (gz: number) => number
): Pt[] {
  const n = Math.max(8, samples | 0);
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const theta = (i / n) * Math.PI * 2;
    const { lx, lz } = radiusAtAngle(theta, rx, rz, shape, seed);
    out.push({
      x: worldX(cx + lx),
      z: worldZ(cz + lz),
    });
  }
  return out;
}

/**
 * Dense floor curve: sample the math footprint fine enough that after
 * arc-length resampling at RIM_SAMPLE_STEP the outline is a true dense
 * curve — the same polyline walls extrude from.
 *
 * @param cellSize world meters per grid cell (for perimeter estimate)
 */
export function denseFloorOutline(
  cx: number,
  cz: number,
  rx: number,
  rz: number,
  shape: RoomShape,
  seed: number,
  worldX: (gx: number) => number,
  worldZ: (gz: number) => number,
  cellSize: number,
  oversample = 4
): Pt[] {
  return denseRoomOutline(
    cx,
    cz,
    rx,
    rz,
    shape,
    seed,
    worldX,
    worldZ,
    cellSize,
    oversample,
    0
  );
}

/**
 * Dense organic room rim with optional plan tilt (radians).
 * Local ellipse/blob is stretched (rx, rz) then rotated by `rot` around center.
 */
export function denseRoomOutline(
  cx: number,
  cz: number,
  rx: number,
  rz: number,
  shape: RoomShape,
  seed: number,
  worldX: (gx: number) => number,
  worldZ: (gz: number) => number,
  cellSize: number,
  oversample = 4,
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
    const { lx, lz } = radiusAtAngle(theta, rx, rz, shape, seed);
    // Rotate local footprint, then to world
    const gx = cx + lx * cos - lz * sin;
    const gz = cz + lx * sin + lz * cos;
    raw.push({ x: worldX(gx), z: worldZ(gz) });
  }
  return resampleRimForJoins(raw, true);
}

/**
 * Room-style width scale along a corridor parameter t ∈ [0,1].
 * Gentle — hard pinches on bends self-intersect the offset polygon.
 */
export function corridorWidthScale(t: number, seed: number): number {
  const ang = t * Math.PI * 2;
  const wobble =
    0.05 * Math.sin(ang * 1.5 + seed * 1.7) +
    0.03 * Math.cos(ang * 2.5 - seed * 0.9);
  const midSwell = 1 + 0.04 * Math.sin(t * Math.PI);
  return Math.max(0.9, Math.min(1.12, (1 + wobble) * midSwell));
}

/**
 * Ensure closed ring is CCW (positive shoelace in XZ) — same winding pure rooms use.
 */
export function ensureCcw(outline: readonly Pt[]): Pt[] {
  const ring = outline.map((p) => ({ x: p.x, z: p.z }));
  if (ring.length < 3) return ring;
  if (signedArea(ring) < 0) ring.reverse();
  return ring;
}



/**
 * Parallel-transport unit left normal along a polyline (no 180° flips).
 * Returns one normal per point.
 */
export function parallelTransportNormals(
  spine: readonly Pt[]
): { nx: number; nz: number; tx: number; tz: number; ds: number }[] {
  const n = spine.length;
  const out: { nx: number; nz: number; tx: number; tz: number; ds: number }[] =
    [];
  if (n < 2) return out;

  // Tangents
  const tang: { tx: number; tz: number; ds: number }[] = [];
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
    tang.push({ tx: tx / ds, tz: tz / ds, ds });
  }

  // Seed left normal
  let nx = -tang[0]!.tz;
  let nz = tang[0]!.tx;
  const n0 = Math.hypot(nx, nz) || 1;
  nx /= n0;
  nz /= n0;

  for (let i = 0; i < n; i++) {
    const t = tang[i]!;
    // Project previous normal into plane ⊥ tangent, renorm (parallel transport)
    const dot = nx * t.tx + nz * t.tz;
    let lx = nx - t.tx * dot;
    let lz = nz - t.tz * dot;
    let L = Math.hypot(lx, lz);
    if (L < 1e-8) {
      // Degenerate — rebuild left of tangent
      lx = -t.tz;
      lz = t.tx;
      L = Math.hypot(lx, lz) || 1;
    }
    nx = lx / L;
    nz = lz / L;
    // Keep left-of-travel: nx should match (-tz, tx)
    const leftX = -t.tz;
    const leftZ = t.tx;
    if (nx * leftX + nz * leftZ < 0) {
      nx = -nx;
      nz = -nz;
    }
    out.push({ nx, nz, tx: t.tx, tz: t.tz, ds: t.ds });
  }
  return out;
}

/**
 * Exterior endcap from `from` → `to` around tip.
 * Arc midpoint is forced toward `away` (out of the corridor body).
 */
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
  // Mid of candidate arc must point outward (away from body)
  const mid0 = a0 + d * 0.5;
  if (Math.cos(mid0) * awayX + Math.sin(mid0) * awayZ < 0) {
    // Take the long way so the arc goes exterior
    if (d > 0) d -= Math.PI * 2;
    else d += Math.PI * 2;
  }
  const rMid = (r0 + r1) * 0.5;
  const arcLen = Math.abs(d) * rMid;
  const capSegs = Math.max(6, Math.ceil(arcLen / Math.max(1e-4, step)));
  const out: Pt[] = [];
  for (let k = 1; k < capSegs; k++) {
    const u = k / capSegs;
    const ang = a0 + d * u;
    const r = r0 + (r1 - r0) * u;
    out.push({
      x: tip.x + Math.cos(ang) * r,
      z: tip.z + Math.sin(ang) * r,
    });
  }
  return out;
}

/**
 * Corridor rails: spine + left/right wall lines (parallel-transport offset).
 * Floor loft uses these as wall-to-wall cross edges at each station.
 * Outline densify uses the same rails + endcaps.
 */
export type CorridorRails = {
  spine: Pt[];
  left: Pt[];
  right: Pt[];
  /** Unit left normal per station. */
  frames: { nx: number; nz: number; tx: number; tz: number }[];
};

/**
 * Catmull-Rom interpolate through grid waypoints (uniform).
 * Endpoints are clamped (duplicate first/last).
 */
export function catmullRomPoint(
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

/** Cubic Bezier P0→C1→C2→P1 in grid cells. */
export function cubicBezierPoint(
  t: number,
  p0: { x: number; z: number },
  c1: { x: number; z: number },
  c2: { x: number; z: number },
  p1: { x: number; z: number }
): { x: number; z: number } {
  const u = 1 - t;
  const uu = u * u;
  const tt = t * t;
  return {
    x:
      uu * u * p0.x +
      3 * uu * t * c1.x +
      3 * u * tt * c2.x +
      tt * t * p1.x,
    z:
      uu * u * p0.z +
      3 * uu * t * c1.z +
      3 * u * tt * c2.z +
      tt * t * p1.z,
  };
}

/**
 * Sample corridor centerline in world XZ.
 * - 4 waypoints → cubic Bezier S-curve (smooth, no Catmull overshoot)
 * - 3 waypoints → quadratic Bezier
 * - 5+ → Catmull-Rom through knots
 * - else legacy quadratic via ctrl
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
  waypoints?: readonly { x: number; z: number }[]
): Pt[] {
  const n = Math.max(8, sampleCount | 0);
  const minStep = RIM_SAMPLE_STEP * 0.35;
  const spineW: Pt[] = [];
  const push = (gx: number, gz: number, force = false) => {
    const p = { x: worldX(gx), z: worldZ(gz) };
    const last = spineW[spineW.length - 1];
    if (
      !force &&
      last &&
      Math.hypot(p.x - last.x, p.z - last.z) < minStep
    ) {
      return;
    }
    spineW.push(p);
  };

  const wps =
    waypoints && waypoints.length >= 2
      ? waypoints.map((p) => ({ x: p.x, z: p.z }))
      : null;

  if (wps && wps.length === 4) {
    // Cubic S-curve — preferred winding spine
    const [p0, c1, c2, p1] = wps as [
      { x: number; z: number },
      { x: number; z: number },
      { x: number; z: number },
      { x: number; z: number },
    ];
    for (let i = 0; i <= n; i++) {
      const g = cubicBezierPoint(i / n, p0, c1, c2, p1);
      push(g.x, g.z, i === 0 || i === n);
    }
  } else if (wps && wps.length === 3) {
    const [p0, c, p1] = wps;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const o = 1 - t;
      push(
        o * o * p0!.x + 2 * o * t * c!.x + t * t * p1!.x,
        o * o * p0!.z + 2 * o * t * c!.z + t * t * p1!.z,
        i === 0 || i === n
      );
    }
  } else if (wps && wps.length >= 5) {
    // Mild multi-knot wind — Catmull-Rom
    const m = wps.length;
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
  } else if (wps && wps.length === 2) {
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      push(
        wps[0]!.x + (wps[1]!.x - wps[0]!.x) * t,
        wps[0]!.z + (wps[1]!.z - wps[0]!.z) * t,
        i === 0 || i === n
      );
    }
  } else {
    // Legacy quadratic Bezier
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

  // Exact ends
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

export function buildCorridorRails(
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
  oversample = 4,
  waypoints?: readonly { x: number; z: number }[]
): CorridorRails {
  const hw0 = Math.max(0.4, halfWidthCells);
  // Arc proxy: chord × bends so dense sampling follows longer winding runs
  const chord = Math.hypot(bx - ax, bz - az) || 1;
  const windN = waypoints && waypoints.length > 2 ? waypoints.length - 1 : 1;
  const pathProxy = chord * (1 + 0.35 * (windN - 1));
  const nSpine = Math.max(
    32,
    Math.ceil(pathProxy * 8 * Math.max(2, oversample | 0))
  );

  const spineW = sampleCorridorCenterline(
    ax,
    az,
    bx,
    bz,
    ctrlX,
    ctrlZ,
    worldX,
    worldZ,
    nSpine,
    waypoints
  );

  const hwBase = hw0 * cellSize;
  const frames = parallelTransportNormals(spineW);
  const left: Pt[] = [];
  const right: Pt[] = [];

  for (let i = 0; i < spineW.length; i++) {
    const p = spineW[i]!;
    const f = frames[i]!;
    const t = spineW.length <= 1 ? 0 : i / (spineW.length - 1);

    // Local curvature κ ≈ |Δθ| / ds from neighboring tangents
    let kappa = 0;
    if (i > 0 && i < spineW.length - 1) {
      const a = frames[i - 1]!;
      const b = frames[i + 1]!;
      const cross = a.tx * b.tz - a.tz * b.tx;
      const dot = Math.max(-1, Math.min(1, a.tx * b.tx + a.tz * b.tz));
      const dAng = Math.atan2(cross, dot);
      const ds =
        0.5 *
        (Math.hypot(spineW[i]!.x - spineW[i - 1]!.x, spineW[i]!.z - spineW[i - 1]!.z) +
          Math.hypot(spineW[i + 1]!.x - spineW[i]!.x, spineW[i + 1]!.z - spineW[i]!.z));
      if (ds > 1e-6) kappa = Math.abs(dAng) / ds;
    }

    // Offset half-width must stay under local curvature radius (no self-cross)
    const maxHwByCurve =
      kappa > 1e-5 ? 0.82 / kappa : hwBase * 4;
    const hw = Math.min(
      hwBase * corridorWidthScale(t, seed),
      maxHwByCurve,
      hwBase * 1.15
    );

    left.push({ x: p.x + f.nx * hw, z: p.z + f.nz * hw });
    right.push({ x: p.x - f.nx * hw, z: p.z - f.nz * hw });
  }

  return {
    spine: spineW,
    left,
    right,
    frames: frames.map((f) => ({
      nx: f.nx,
      nz: f.nz,
      tx: f.tx,
      tz: f.tz,
    })),
  };
}

/**
 * One corridor-room rim — same densify contract as denseRoomOutline.
 *
 * Bezier spine + parallel-transport offset + exterior endcaps → closed CCW
 * poly, then arc-length resampled at RIM_SAMPLE_STEP so floor ExtrudeGeometry,
 * wall panels, and 5u joins share exact edge verts (room meld).
 */
export function denseCorridorRoomOutline(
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
  oversample = 4,
  waypoints?: readonly { x: number; z: number }[]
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
    waypoints
  );
  const { spine: spineW, left, right, frames } = rails;
  const hwBase = Math.max(0.4, halfWidthCells) * cellSize;

  const tipA = spineW[0]!;
  const tipB = spineW[spineW.length - 1]!;
  const f0 = frames[0]!;
  const f1 = frames[frames.length - 1]!;
  // Away from body at each tip (exterior of endcap)
  const awayA = { x: -f0.tx, z: -f0.tz };
  const awayB = { x: f1.tx, z: f1.tz };

  const raw: Pt[] = [
    ...left,
    ...exteriorEndCap(
      tipB,
      left[left.length - 1]!,
      right[right.length - 1]!,
      awayB.x,
      awayB.z,
      RIM_SAMPLE_STEP
    ),
    ...right.slice().reverse(),
    ...exteriorEndCap(
      tipA,
      right[0]!,
      left[0]!,
      awayA.x,
      awayA.z,
      RIM_SAMPLE_STEP
    ),
  ];

  const clean: Pt[] = [];
  for (const p of raw) {
    const prev = clean[clean.length - 1];
    if (prev && Math.hypot(p.x - prev.x, p.z - prev.z) < 1e-4) continue;
    clean.push(p);
  }
  // Ensure closed ring has ≥3 verts (duplicate midpoint if degenerate spine)
  if (clean.length < 3) {
    const p0 = spineW[0]!;
    const p1 = spineW[spineW.length - 1]!;
    const hx = hwBase;
    clean.length = 0;
    clean.push(
      { x: p0.x, z: p0.z - hx },
      { x: p1.x, z: p1.z - hx },
      { x: p1.x, z: p1.z + hx },
      { x: p0.x, z: p0.z + hx }
    );
  }

  // Same densify as open rooms — wall-rate rim for extrude meld
  return ensureCcw(resampleRimForJoins(clean, true));
}

/** @deprecated alias — one corridor room outline only */
export function denseCurvedCorridorOutline(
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
  oversample = 4
): Pt[] {
  return denseCorridorRoomOutline(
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
    oversample
  );
}

/** @deprecated use denseCorridorRoomOutline */
export function denseCurvedCorridorParts(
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
  oversample = 4
): { outline: Pt[]; leftRail: Pt[]; rightRail: Pt[] } {
  const outline = denseCorridorRoomOutline(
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
    oversample
  );
  return { outline, leftRail: [], rightRail: [] };
}

/** Signed area of a closed polygon (shoelace). Positive = CCW in XZ. */
export function signedArea(outline: readonly Pt[]): number {
  if (outline.length < 3) return 0;
  let a = 0;
  for (let i = 0; i < outline.length; i++) {
    const p = outline[i]!;
    const q = outline[(i + 1) % outline.length]!;
    a += p.x * q.z - q.x * p.z;
  }
  return a * 0.5;
}

export function outlineHasArea(outline: readonly Pt[]): boolean {
  return Math.abs(signedArea(outline)) > 1e-4;
}

export function centroid(outline: readonly Pt[]): Pt {
  if (!outline.length) return { x: 0, z: 0 };
  let cx = 0;
  let cz = 0;
  for (const p of outline) {
    cx += p.x;
    cz += p.z;
  }
  const inv = 1 / outline.length;
  return { x: cx * inv, z: cz * inv };
}

/**
 * Closed strip polygon around a centerline polyline.
 * Left offsets first (path order), then right offsets reversed.
 */
export function ribbonOutline(
  centerline: readonly Pt[],
  halfWidthM: number
): Pt[] {
  const hw = Math.max(0.05, halfWidthM);
  if (centerline.length < 2) {
    if (!centerline.length) return [];
    const p = centerline[0]!;
    // Tiny diamond fallback
    return [
      { x: p.x + hw, z: p.z },
      { x: p.x, z: p.z + hw },
      { x: p.x - hw, z: p.z },
      { x: p.x, z: p.z - hw },
    ];
  }

  const left: Pt[] = [];
  const right: Pt[] = [];

  for (let i = 0; i < centerline.length; i++) {
    const p = centerline[i]!;
    let tx: number;
    let tz: number;
    if (i === 0) {
      const n = centerline[1]!;
      tx = n.x - p.x;
      tz = n.z - p.z;
    } else if (i === centerline.length - 1) {
      const prev = centerline[i - 1]!;
      tx = p.x - prev.x;
      tz = p.z - prev.z;
    } else {
      const prev = centerline[i - 1]!;
      const next = centerline[i + 1]!;
      tx = next.x - prev.x;
      tz = next.z - prev.z;
    }
    const len = Math.hypot(tx, tz) || 1;
    // Left normal in XZ (CCW from tangent)
    const nx = -tz / len;
    const nz = tx / len;
    left.push({ x: p.x + nx * hw, z: p.z + nz * hw });
    right.push({ x: p.x - nx * hw, z: p.z - nz * hw });
  }

  const out = left.concat(right.reverse());
  // Drop near-duplicates at join
  const clean: Pt[] = [];
  for (const p of out) {
    const last = clean[clean.length - 1];
    if (last && Math.hypot(p.x - last.x, p.z - last.z) < 1e-4) continue;
    clean.push(p);
  }
  return clean;
}

/**
 * Smaller organic outline nested inside a parent clearing.
 * Radii are already pocket-sized; uses parent's seed blend for wobble.
 */
export function pillarPocketOutline(
  cx: number,
  cz: number,
  rx: number,
  rz: number,
  shape: RoomShape,
  seed: number,
  samples: number,
  worldX: (gx: number) => number,
  worldZ: (gz: number) => number
): Pt[] {
  return outlineForShape(
    cx,
    cz,
    rx,
    rz,
    shape === 'rect' || shape === 'cross' ? 'blob' : shape,
    seed * 1.37 + 11,
    Math.max(12, Math.floor(samples * 0.75)),
    worldX,
    worldZ
  );
}

