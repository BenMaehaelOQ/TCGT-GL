/**
 * EXPERIMENTAL — not used by live hy5 walls/floors (deck void path).
 * Per-story plan union via occupancy grid. Kept for lab/experiments only;
 * do not re-export from dungeonHy5/index.
 */
import { UNION_CELL_M } from '../config';
import type { Pt } from '../types';

export type OccGrid = {
  originX: number;
  originZ: number;
  cell: number;
  w: number;
  h: number;
  /** 1 = floor present */
  occ: Uint8Array;
};

export type BoundaryEdge = {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  /** Into walkable (union interior). */
  intoX: number;
  intoZ: number;
};

function pointInPoly(x: number, z: number, poly: readonly Pt[]): boolean {
  let inside = false;
  const n = poly.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i]!.x;
    const zi = poly[i]!.z;
    const xj = poly[j]!.x;
    const zj = poly[j]!.z;
    const hit =
      zi > z !== zj > z &&
      x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-30) + xi;
    if (hit) inside = !inside;
  }
  return inside;
}

function polyBBox(poly: readonly Pt[]): {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of poly) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  return { minX, maxX, minZ, maxZ };
}

/** Build empty grid covering all polys (+ pad). */
export function makeGrid(
  polys: readonly (readonly Pt[])[],
  cell = UNION_CELL_M,
  pad = 1.2
): OccGrid {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const poly of polys) {
    if (poly.length < 3) continue;
    const b = polyBBox(poly);
    minX = Math.min(minX, b.minX);
    maxX = Math.max(maxX, b.maxX);
    minZ = Math.min(minZ, b.minZ);
    maxZ = Math.max(maxZ, b.maxZ);
  }
  if (!Number.isFinite(minX)) {
    return {
      originX: 0,
      originZ: 0,
      cell,
      w: 1,
      h: 1,
      occ: new Uint8Array(1),
    };
  }
  minX -= pad;
  maxX += pad;
  minZ -= pad;
  maxZ += pad;
  const w = Math.max(1, Math.ceil((maxX - minX) / cell));
  const h = Math.max(1, Math.ceil((maxZ - minZ) / cell));
  return {
    originX: minX,
    originZ: minZ,
    cell,
    w,
    h,
    occ: new Uint8Array(w * h),
  };
}

export function paintPoly(grid: OccGrid, poly: readonly Pt[]): void {
  if (poly.length < 3) return;
  const b = polyBBox(poly);
  const { originX, originZ, cell, w, h, occ } = grid;
  const i0 = Math.max(0, Math.floor((b.minX - originX) / cell) - 1);
  const i1 = Math.min(w - 1, Math.ceil((b.maxX - originX) / cell) + 1);
  const j0 = Math.max(0, Math.floor((b.minZ - originZ) / cell) - 1);
  const j1 = Math.min(h - 1, Math.ceil((b.maxZ - originZ) / cell) + 1);
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const x = originX + (i + 0.5) * cell;
      const z = originZ + (j + 0.5) * cell;
      if (pointInPoly(x, z, poly)) {
        occ[j * w + i] = 1;
      }
    }
  }
}

export function paintPolys(grid: OccGrid, polys: readonly (readonly Pt[])[]): void {
  for (const p of polys) paintPoly(grid, p);
}

export function cellOccupied(grid: OccGrid, x: number, z: number): boolean {
  const i = Math.floor((x - grid.originX) / grid.cell);
  const j = Math.floor((z - grid.originZ) / grid.cell);
  if (i < 0 || j < 0 || i >= grid.w || j >= grid.h) return false;
  return grid.occ[j * grid.w + i] === 1;
}

/**
 * Exterior boundary of occupied cells as world-space edges.
 * into points toward occupied (walkable).
 */
export function extractBoundaryEdges(grid: OccGrid): BoundaryEdge[] {
  const { originX, originZ, cell, w, h, occ } = grid;
  const edges: BoundaryEdge[] = [];
  const at = (i: number, j: number) =>
    i >= 0 && j >= 0 && i < w && j < h && occ[j * w + i] === 1;

  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      if (!at(i, j)) continue;
      const x0 = originX + i * cell;
      const z0 = originZ + j * cell;
      const x1 = x0 + cell;
      const z1 = z0 + cell;
      // left neighbor empty → west edge, into = +X
      if (!at(i - 1, j)) {
        edges.push({
          ax: x0,
          az: z0,
          bx: x0,
          bz: z1,
          intoX: 1,
          intoZ: 0,
        });
      }
      // right
      if (!at(i + 1, j)) {
        edges.push({
          ax: x1,
          az: z1,
          bx: x1,
          bz: z0,
          intoX: -1,
          intoZ: 0,
        });
      }
      // bottom ( −Z )
      if (!at(i, j - 1)) {
        edges.push({
          ax: x1,
          az: z0,
          bx: x0,
          bz: z0,
          intoX: 0,
          intoZ: 1,
        });
      }
      // top ( +Z )
      if (!at(i, j + 1)) {
        edges.push({
          ax: x0,
          az: z1,
          bx: x1,
          bz: z1,
          intoX: 0,
          intoZ: -1,
        });
      }
    }
  }
  return edges;
}

/**
 * Coalesce collinear grid edges into longer runs (fewer wall segs).
 */
export function mergeCollinearEdges(
  edges: readonly BoundaryEdge[],
  eps = 1e-4
): BoundaryEdge[] {
  type E = BoundaryEdge & { used?: boolean };
  const list: E[] = edges.map((e) => ({ ...e }));
  const out: BoundaryEdge[] = [];

  const sameDir = (a: BoundaryEdge, b: BoundaryEdge) =>
    Math.abs(a.intoX - b.intoX) < 1e-6 && Math.abs(a.intoZ - b.intoZ) < 1e-6;

  const canJoin = (a: BoundaryEdge, b: BoundaryEdge) => {
    if (!sameDir(a, b)) return false;
    // a.b → b.a
    if (Math.hypot(a.bx - b.ax, a.bz - b.az) < eps) {
      // collinear: shared axis
      const ax = a.bx - a.ax;
      const az = a.bz - a.az;
      const bx = b.bx - b.ax;
      const bz = b.bz - b.az;
      const cross = ax * bz - az * bx;
      return Math.abs(cross) < eps * 10;
    }
    return false;
  };

  for (let i = 0; i < list.length; i++) {
    if (list[i]!.used) continue;
    let cur = { ...list[i]! };
    list[i]!.used = true;
    let grew = true;
    while (grew) {
      grew = false;
      for (let j = 0; j < list.length; j++) {
        const e = list[j]!;
        if (e.used) continue;
        if (canJoin(cur, e)) {
          cur = {
            ax: cur.ax,
            az: cur.az,
            bx: e.bx,
            bz: e.bz,
            intoX: cur.intoX,
            intoZ: cur.intoZ,
          };
          e.used = true;
          grew = true;
        } else if (canJoin(e, cur)) {
          cur = {
            ax: e.ax,
            az: e.az,
            bx: cur.bx,
            bz: cur.bz,
            intoX: cur.intoX,
            intoZ: cur.intoZ,
          };
          e.used = true;
          grew = true;
        }
      }
    }
    out.push(cur);
  }
  return out;
}

export function buildStoryUnion(
  polys: readonly (readonly Pt[])[],
  cell = UNION_CELL_M
): { grid: OccGrid; edges: BoundaryEdge[] } {
  const grid = makeGrid(polys, cell);
  paintPolys(grid, polys);
  const raw = extractBoundaryEdges(grid);
  const edges = mergeCollinearEdges(raw, cell * 0.15);
  return { grid, edges };
}
