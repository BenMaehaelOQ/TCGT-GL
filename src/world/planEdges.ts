/**
 * Shared plan-edge primitives for wall loops and cliff drop chains.
 * One chain/curve language — no forked vkey/corner/dist copies.
 */
import { CELL_SIZE, HALF_D, HALF_W } from './dungeonTypes';

export type PlanPt = { x: number; z: number };

/** Grid corner → world XZ. */
export function planCorner(cx: number, cz: number): PlanPt {
  return {
    x: -HALF_W + cx * CELL_SIZE,
    z: -HALF_D + cz * CELL_SIZE,
  };
}

export function planDist(a: PlanPt, b: PlanPt): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

export function planVkey(p: PlanPt): string {
  const q = CELL_SIZE * 0.001;
  return `${(Math.round(p.x / q) * q).toFixed(4)},${(Math.round(p.z / q) * q).toFixed(4)}`;
}

export function planDistToSeg(p: PlanPt, a: PlanPt, b: PlanPt): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const L2 = dx * dx + dz * dz;
  if (L2 < 1e-12) return planDist(p, a);
  let t = ((p.x - a.x) * dx + (p.z - a.z) * dz) / L2;
  t = Math.max(0, Math.min(1, t));
  return planDist(p, { x: a.x + t * dx, z: a.z + t * dz });
}

/** Minimal chainable edge (walls + cliffs). */
export type PlanEdge = {
  a: PlanPt;
  b: PlanPt;
  /**
   * Optional unit normal. When set, chaining prefers edges with matching
   * orientation (cliff face bands). Walls omit this.
   */
  nx?: number;
  nz?: number;
};

export type PlanChain = {
  pts: PlanPt[];
  /** Mean edge normal when edges carried normals; else 0,0. */
  nx: number;
  nz: number;
};

/**
 * Chain edges into polylines by shared endpoints.
 * Prefers straightest continuation; optional minNormalDot for oriented faces.
 */
export function chainPlanEdges(
  edges: readonly PlanEdge[],
  opts: { minNormalDot?: number } = {}
): PlanChain[] {
  const minN = opts.minNormalDot;
  type E = PlanEdge & { used: boolean };
  const list: E[] = edges.map((e) => ({ ...e, used: false }));
  const at = new Map<string, number[]>();
  const add = (p: PlanPt, i: number) => {
    const k = planVkey(p);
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

  const out: PlanChain[] = [];
  for (let s = 0; s < list.length; s++) {
    if (list[s]!.used) continue;
    list[s]!.used = true;
    const seed = list[s]!;
    const pts: PlanPt[] = [{ ...seed.a }, { ...seed.b }];
    let ox = seed.nx ?? 0;
    let oz = seed.nz ?? 0;
    let nN = seed.nx != null || seed.nz != null ? 1 : 0;

    const grow = (atEnd: boolean) => {
      let guard = 0;
      while (guard++ < 8000) {
        const tip = atEnd ? pts[pts.length - 1]! : pts[0]!;
        const prev = atEnd ? pts[pts.length - 2]! : pts[1]!;
        const cand = at.get(planVkey(tip)) ?? [];
        let best = -1;
        let bestDot = -2;
        const inx = tip.x - prev.x;
        const inz = tip.z - prev.z;
        const il = Math.hypot(inx, inz) || 1;
        for (const ei of cand) {
          const e = list[ei]!;
          if (e.used) continue;
          if (minN != null && nN > 0 && e.nx != null && e.nz != null) {
            const dotN = e.nx * ox + e.nz * oz;
            if (dotN < minN) continue;
          }
          let other: PlanPt | null = null;
          if (planVkey(e.a) === planVkey(tip)) other = e.b;
          else if (planVkey(e.b) === planVkey(tip)) other = e.a;
          if (!other) continue;
          const wx = other.x - tip.x;
          const wz = other.z - tip.z;
          const wl = Math.hypot(wx, wz) || 1;
          const dot = (inx / il) * (wx / wl) + (inz / il) * (wz / wl);
          if (dot > bestDot) {
            bestDot = dot;
            best = ei;
          }
        }
        if (best < 0) break;
        const e = list[best]!;
        e.used = true;
        const other = planVkey(e.a) === planVkey(tip) ? e.b : e.a;
        if (atEnd) pts.push({ ...other });
        else pts.unshift({ ...other });
        if (e.nx != null && e.nz != null) {
          ox = (ox * nN + e.nx) / (nN + 1);
          oz = (oz * nN + e.nz) / (nN + 1);
          nN++;
          const nl = Math.hypot(ox, oz) || 1;
          ox /= nl;
          oz /= nl;
        }
      }
    };
    grow(true);
    grow(false);
    if (pts.length >= 2) out.push({ pts, nx: ox, nz: oz });
  }
  return out;
}
