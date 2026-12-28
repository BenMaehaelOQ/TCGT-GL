/**
 * Wall silhouettes: continuous curved faces (no min/max straight spacing).
 *
 * Anything that isn't an opening (gap) is a smooth curved wall path —
 * Chaikin on the boundary chain, dense resample, no octilinear sticks,
 * no 8-cell wavelength gate.
 */
import { CELL_SIZE } from './dungeonTypes';

export type Pt = { x: number; z: number };

/** Chaikin iterations for curved faces. */
export const CHAIKIN_ITERS = 4;

/** Sample spacing along curved wall (world m). */
export const WALL_SAMPLE_SPACING = CELL_SIZE * 0.32;

/**
 * Wall mass thickness into solid (protrusion).
 */
export const WALL_PROTRUSION = CELL_SIZE * 0.45;

/** Light RDP only — strip pure collinear noise, keep bends. */
export const RDP_EPS = CELL_SIZE * 0.28;

function dist(a: Pt, b: Pt): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function distToSeg(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const L2 = dx * dx + dz * dz;
  if (L2 < 1e-12) return dist(p, a);
  let t = ((p.x - a.x) * dx + (p.z - a.z) * dz) / L2;
  t = Math.max(0, Math.min(1, t));
  return dist(p, { x: a.x + t * dx, z: a.z + t * dz });
}

export function ramerDouglasPeucker(pts: Pt[], eps: number): Pt[] {
  if (pts.length <= 2) return pts.slice();
  let maxD = 0;
  let maxI = 0;
  const a = pts[0]!;
  const b = pts[pts.length - 1]!;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = distToSeg(pts[i]!, a, b);
    if (d > maxD) {
      maxD = d;
      maxI = i;
    }
  }
  if (maxD <= eps) return [a, b];
  const left = ramerDouglasPeucker(pts.slice(0, maxI + 1), eps);
  const right = ramerDouglasPeucker(pts.slice(maxI), eps);
  return left.slice(0, -1).concat(right);
}

/** Chaikin corner cutting → continuous curved face. */
export function chaikinSmooth(pts: Pt[], iters = CHAIKIN_ITERS): Pt[] {
  if (pts.length < 3) return pts.slice();
  let cur = pts.slice();
  for (let k = 0; k < iters; k++) {
    const next: Pt[] = [{ ...cur[0]! }];
    for (let i = 0; i < cur.length - 1; i++) {
      const a = cur[i]!;
      const b = cur[i + 1]!;
      next.push({
        x: 0.75 * a.x + 0.25 * b.x,
        z: 0.75 * a.z + 0.25 * b.z,
      });
      next.push({
        x: 0.25 * a.x + 0.75 * b.x,
        z: 0.25 * a.z + 0.75 * b.z,
      });
    }
    next.push({ ...cur[cur.length - 1]! });
    cur = next;
  }
  return cur;
}

function polyLen(pts: Pt[]): number {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += dist(pts[i - 1]!, pts[i]!);
  return L;
}

export function resamplePolyline(pts: Pt[], spacing: number): Pt[] {
  if (pts.length < 2) return pts.slice();
  const L = polyLen(pts);
  if (L < spacing * 0.5) return [pts[0]!, pts[pts.length - 1]!];
  const n = Math.max(2, Math.ceil(L / spacing));
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const target = (i / n) * L;
    let acc = 0;
    for (let j = 1; j < pts.length; j++) {
      const a = pts[j - 1]!;
      const b = pts[j]!;
      const seg = dist(a, b);
      if (acc + seg >= target || j === pts.length - 1) {
        const u = seg > 1e-8 ? (target - acc) / seg : 0;
        const uu = Math.max(0, Math.min(1, u));
        out.push({
          x: a.x + (b.x - a.x) * uu,
          z: a.z + (b.z - a.z) * uu,
        });
        break;
      }
      acc += seg;
    }
  }
  return out;
}

/**
 * Continuous curved wall face — no min/max straight spacing.
 * Light RDP → Chaikin → dense samples.
 */
export function smoothWallSilhouette(pts: Pt[]): Pt[] {
  if (pts.length < 2) return pts.slice();
  const dedup: Pt[] = [pts[0]!];
  for (let i = 1; i < pts.length; i++) {
    if (dist(dedup[dedup.length - 1]!, pts[i]!) > 1e-4) dedup.push(pts[i]!);
  }
  let p = dedup;
  if (p.length < 2) return p;

  p = ramerDouglasPeucker(p, RDP_EPS);
  if (p.length < 2) return p;

  // Always curve the face (openings are gaps — no wall edges there)
  p = chaikinSmooth(p, CHAIKIN_ITERS);
  return resamplePolyline(p, WALL_SAMPLE_SPACING);
}

export function leftNormal(a: Pt, b: Pt): Pt {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const L = Math.hypot(dx, dz) || 1;
  return { x: -dz / L, z: dx / L };
}

export function walkFacingNormal(
  a: Pt,
  b: Pt,
  sampleNx: number,
  sampleNz: number
): Pt {
  const n = leftNormal(a, b);
  if (n.x * sampleNx + n.z * sampleNz < 0) return { x: -n.x, z: -n.z };
  return n;
}

export function chainEdgesToPolylines(
  edges: { a: Pt; b: Pt }[]
): Pt[][] {
  if (!edges.length) return [];
  const key = (p: Pt) => `${p.x.toFixed(3)},${p.z.toFixed(3)}`;
  type E = { a: Pt; b: Pt; used: boolean };
  const list: E[] = edges.map((e) => ({ a: e.a, b: e.b, used: false }));

  const at = new Map<string, number[]>();
  const add = (p: Pt, i: number) => {
    const k = key(p);
    let arr = at.get(k);
    if (!arr) {
      arr = [];
      at.set(k, arr);
    }
    arr.push(i);
  };
  for (let i = 0; i < list.length; i++) {
    add(list[i]!.a, i);
    add(list[i]!.b, i);
  }

  const polylines: Pt[][] = [];

  for (let start = 0; start < list.length; start++) {
    if (list[start]!.used) continue;
    list[start]!.used = true;
    const pts: Pt[] = [{ ...list[start]!.a }, { ...list[start]!.b }];

    const grow = (atEnd: boolean) => {
      let guard = 0;
      while (guard++ < 4000) {
        const tip = atEnd ? pts[pts.length - 1]! : pts[0]!;
        const prev = atEnd ? pts[pts.length - 2]! : pts[1]!;
        const cand = at.get(key(tip)) ?? [];
        let bestI = -1;
        let bestDot = -2;
        const inx = tip.x - prev.x;
        const inz = tip.z - prev.z;
        const il = Math.hypot(inx, inz) || 1;
        for (const ei of cand) {
          const e = list[ei]!;
          if (e.used) continue;
          let other: Pt;
          if (key(e.a) === key(tip)) other = e.b;
          else if (key(e.b) === key(tip)) other = e.a;
          else continue;
          const ox = other.x - tip.x;
          const oz = other.z - tip.z;
          const ol = Math.hypot(ox, oz) || 1;
          const dot = (inx / il) * (ox / ol) + (inz / il) * (oz / ol);
          if (dot > bestDot) {
            bestDot = dot;
            bestI = ei;
          }
        }
        if (bestI < 0) break;
        const e = list[bestI]!;
        e.used = true;
        const other = key(e.a) === key(tip) ? e.b : e.a;
        if (atEnd) pts.push({ ...other });
        else pts.unshift({ ...other });
      }
    };

    grow(true);
    grow(false);
    if (pts.length >= 2) polylines.push(pts);
  }
  return polylines;
}
