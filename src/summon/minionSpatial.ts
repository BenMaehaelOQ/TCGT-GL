/**
 * Uniform grid for minion foe queries (D3).
 * Cell size ≈ engage radius; query 3×3 neighborhood.
 */
import { xzDist } from '../util/chaseXZ';
import type { MinionUnitRef } from './minionTypes';

export interface SpatialGrid {
  cellSize: number;
  /** cellKey → units */
  cells: Map<string, MinionUnitRef[]>;
}

function cellKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

export function buildSpatialGrid(
  units: readonly MinionUnitRef[],
  cellSize: number
): SpatialGrid {
  const cells = new Map<string, MinionUnitRef[]>();
  const inv = 1 / Math.max(0.5, cellSize);
  for (const u of units) {
    const cx = Math.floor(u.x * inv);
    const cz = Math.floor(u.z * inv);
    const k = cellKey(cx, cz);
    let bucket = cells.get(k);
    if (!bucket) {
      bucket = [];
      cells.set(k, bucket);
    }
    bucket.push(u);
  }
  return { cellSize, cells };
}

/**
 * Units within radius of (x,z). Uses 3×3 cell neighborhood then distance filter.
 * Falls back to full scan only if grid empty (caller may pass linear list instead).
 */
export function queryNear(
  grid: SpatialGrid,
  x: number,
  z: number,
  radius: number
): MinionUnitRef[] {
  const inv = 1 / grid.cellSize;
  const cx = Math.floor(x * inv);
  const cz = Math.floor(z * inv);
  const out: MinionUnitRef[] = [];
  const r2 = radius * radius;
  // Expand ring with radius
  const ring = Math.max(1, Math.ceil(radius * inv));
  for (let dx = -ring; dx <= ring; dx++) {
    for (let dz = -ring; dz <= ring; dz++) {
      const bucket = grid.cells.get(cellKey(cx + dx, cz + dz));
      if (!bucket) continue;
      for (const u of bucket) {
        const ddx = u.x - x;
        const ddz = u.z - z;
        if (ddx * ddx + ddz * ddz <= r2) out.push(u);
      }
    }
  }
  return out;
}

/** Linear filter (N small or tests). */
export function filterNearLinear(
  units: readonly MinionUnitRef[],
  x: number,
  z: number,
  radius: number
): MinionUnitRef[] {
  return units.filter((u) => xzDist(u.x, u.z, x, z) <= radius);
}
