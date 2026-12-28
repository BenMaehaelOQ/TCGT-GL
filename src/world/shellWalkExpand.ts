/**
 * Free-plan walls can bow over void/wall tiles — no walk pad exists there, so
 * the skirt lip floats with a chunk-shaped floor gap.
 *
 * After shell extrude (skirtB catalog), paint every cell under the plotted lip
 * and the bridge back to existing walk as walkable so floor pads can meet B.
 * Closed free-plan interiors are flood-filled walkable (interior of walls).
 */
import {
  CELL_SIZE,
  GRID_H,
  GRID_W,
  HALF_D,
  HALF_W,
  cellIndex,
  isWalkableTile,
  type DungeonMap,
  type TileId,
  Tile,
} from './dungeonTypes';
import { JOIN_RUN } from './shellJoin';
import type { ShellBucket } from './shellMesh';
import { buildWallFreePlanPaths } from './shellLayout';
import {
  getLastShellLipBake,
  type FloorBRing,
} from './shellFloorLips';
import { isClosedPlanPath } from './freePlanPath';
import type { PlanPt } from './freePlanPath';

function isMapBorder(gx: number, gz: number): boolean {
  return gx <= 0 || gz <= 0 || gx >= GRID_W - 1 || gz >= GRID_H - 1;
}

function worldToCell(x: number, z: number): { gx: number; gz: number } {
  return {
    gx: Math.floor((x + HALF_W) / CELL_SIZE),
    gz: Math.floor((z + HALF_D) / CELL_SIZE),
  };
}

function recountWalkable(dungeon: DungeonMap): number {
  let n = 0;
  for (let i = 0; i < dungeon.tiles.length; i++) {
    if (isWalkableTile(dungeon.tiles[i] as TileId)) n++;
  }
  return n;
}

/**
 * Paint one interior cell walkable at height y. Skips map border + pillars.
 * Returns true if a non-walkable cell was converted.
 */
export function paintInteriorWalkable(
  dungeon: DungeonMap,
  gx: number,
  gz: number,
  y: number
): boolean {
  if (isMapBorder(gx, gz)) return false;
  if (gx < 0 || gz < 0 || gx >= dungeon.width || gz >= dungeon.height) {
    return false;
  }
  const i = cellIndex(gx, gz);
  const t = dungeon.tiles[i] as TileId;
  if (t === Tile.Pillar) return false;
  if (isWalkableTile(t)) {
    // Keep existing walk; soft-sync height if wildly unset
    return false;
  }
  // Void / Wall → hall (walkable interior under lip)
  dungeon.tiles[i] = Tile.Hall;
  const yy = Number.isFinite(y) ? y : 0;
  dungeon.floorHeights[i] = yy;
  if (dungeon.supportHeights) {
    const s = dungeon.supportHeights[i]!;
    dungeon.supportHeights[i] =
      Number.isFinite(s) && s < yy - 0.01 ? s : yy;
  }
  return true;
}

function paintWorld(
  dungeon: DungeonMap,
  x: number,
  z: number,
  y: number
): boolean {
  const { gx, gz } = worldToCell(x, z);
  return paintInteriorWalkable(dungeon, gx, gz, y);
}

/** Point-in-polygon (XZ), ray cast. */
function pointInPoly(
  px: number,
  pz: number,
  poly: readonly PlanPt[]
): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i]!.x,
      zi = poly[i]!.z;
    const xj = poly[j]!.x,
      zj = poly[j]!.z;
    const hit =
      zi > pz !== zj > pz &&
      px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-18) + xi;
    if (hit) inside = !inside;
  }
  return inside;
}

/**
 * Closed free-plan loop → every cell whose center is inside becomes walkable.
 */
function fillClosedPlanInterior(dungeon: DungeonMap, poly: PlanPt[]): number {
  if (poly.length < 4) return 0;
  let minX = Infinity,
    maxX = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity;
  let ySum = 0;
  for (const p of poly) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
    ySum +=
      dungeon.floorHeights[
        cellIndex(
          Math.max(0, Math.min(GRID_W - 1, Math.floor((p.x + HALF_W) / CELL_SIZE))),
          Math.max(0, Math.min(GRID_H - 1, Math.floor((p.z + HALF_D) / CELL_SIZE)))
        )
      ] ?? 0;
  }
  const yAvg = ySum / poly.length;
  const gx0 = Math.max(1, Math.floor((minX + HALF_W) / CELL_SIZE) - 1);
  const gx1 = Math.min(GRID_W - 2, Math.ceil((maxX + HALF_W) / CELL_SIZE) + 1);
  const gz0 = Math.max(1, Math.floor((minZ + HALF_D) / CELL_SIZE) - 1);
  const gz1 = Math.min(GRID_H - 2, Math.ceil((maxZ + HALF_D) / CELL_SIZE) + 1);

  let n = 0;
  for (let gz = gz0; gz <= gz1; gz++) {
    for (let gx = gx0; gx <= gx1; gx++) {
      const cx = -HALF_W + (gx + 0.5) * CELL_SIZE;
      const cz = -HALF_D + (gz + 0.5) * CELL_SIZE;
      if (!pointInPoly(cx, cz, poly)) continue;
      // Height from nearest walk neighbor if any, else path average
      let y = yAvg;
      for (const [dx, dz] of [
        [0, 0],
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nx = gx + dx;
        const nz = gz + dz;
        if (nx < 0 || nz < 0 || nx >= GRID_W || nz >= GRID_H) continue;
        const ni = cellIndex(nx, nz);
        if (isWalkableTile(dungeon.tiles[ni] as TileId)) {
          y = dungeon.floorHeights[ni]!;
          break;
        }
      }
      if (paintInteriorWalkable(dungeon, gx, gz, y)) n++;
    }
  }
  return n;
}

function nearestWalkCell(
  dungeon: DungeonMap,
  x: number,
  z: number,
  y: number
): { gx: number; gz: number; cx: number; cz: number; cy: number } | null {
  const { gx: gx0, gz: gz0 } = worldToCell(x, z);
  let best: {
    gx: number;
    gz: number;
    cx: number;
    cz: number;
    cy: number;
    d: number;
  } | null = null;
  const ring = Math.ceil((JOIN_RUN + CELL_SIZE * 2) / CELL_SIZE) + 2;
  for (let dz = -ring; dz <= ring; dz++) {
    for (let dx = -ring; dx <= ring; dx++) {
      const gx = gx0 + dx;
      const gz = gz0 + dz;
      if (gx < 0 || gz < 0 || gx >= GRID_W || gz >= GRID_H) continue;
      const i = cellIndex(gx, gz);
      if (!isWalkableTile(dungeon.tiles[i] as TileId)) continue;
      const cy = dungeon.floorHeights[i]!;
      if (Math.abs(cy - y) > SLOPE_BUDGET) continue;
      const cx = -HALF_W + (gx + 0.5) * CELL_SIZE;
      const cz = -HALF_D + (gz + 0.5) * CELL_SIZE;
      const d = Math.hypot(cx - x, cz - z);
      if (!best || d < best.d) best = { gx, gz, cx, cz, cy, d };
    }
  }
  return best;
}

// Same-story budget for nearest walk (match floor pads)
const SLOPE_BUDGET = 2.5;

/**
 * Paint under a world point and the bridge back to nearest walk cell.
 */
function paintPointAndBridge(
  dungeon: DungeonMap,
  x: number,
  y: number,
  z: number
): number {
  let n = 0;
  if (paintWorld(dungeon, x, z, y)) n++;
  // Also paint the cell and 4-neighbors under the point (lip straddles cells)
  const { gx, gz } = worldToCell(x, z);
  for (const [dx, dz] of [
    [0, 0],
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    if (paintInteriorWalkable(dungeon, gx + dx, gz + dz, y)) n++;
  }

  const walk = nearestWalkCell(dungeon, x, z, y);
  if (!walk) return n;
  // Bridge lip → walk so no void strip remains
  const steps = Math.max(
    2,
    Math.ceil(Math.hypot(walk.cx - x, walk.cz - z) / (CELL_SIZE * 0.35))
  );
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const px = x + (walk.cx - x) * t;
    const pz = z + (walk.cz - z) * t;
    const py = y + (walk.cy - y) * t;
    if (paintWorld(dungeon, px, pz, py)) n++;
  }
  return n;
}

function collectLipPoints(
  dungeon: DungeonMap,
  buckets: ShellBucket[]
): Array<{ x: number; y: number; z: number }> {
  const out: Array<{ x: number; y: number; z: number }> = [];
  const seen = new Set<string>();
  const add = (x: number, y: number, z: number) => {
    const k = `${Math.round(x * 100)},${Math.round(y * 100)},${Math.round(z * 100)}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ x, y, z });
  };

  for (const b of buckets) {
    if (b.skirtB) {
      for (let i = 0; i < b.skirtB.length; i += 3) {
        add(b.skirtB[i]!, b.skirtB[i + 1]!, b.skirtB[i + 2]!);
      }
    }
    if (b.skirtBSegs) {
      for (let i = 0; i < b.skirtBSegs.length; i += 6) {
        const x0 = b.skirtBSegs[i]!,
          y0 = b.skirtBSegs[i + 1]!,
          z0 = b.skirtBSegs[i + 2]!;
        const x1 = b.skirtBSegs[i + 3]!,
          y1 = b.skirtBSegs[i + 4]!,
          z1 = b.skirtBSegs[i + 5]!;
        add(x0, y0, z0);
        add(x1, y1, z1);
        // Mid chord — freeform gap between samples
        add((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5);
        add(
          x0 + (x1 - x0) * 0.25,
          y0 + (y1 - y0) * 0.25,
          z0 + (z1 - z0) * 0.25
        );
        add(
          x0 + (x1 - x0) * 0.75,
          y0 + (y1 - y0) * 0.75,
          z0 + (z1 - z0) * 0.75
        );
      }
    }
  }

  // Fallback: bake B rings (finalized columns) — not a free-plan re-sample
  if (out.length === 0) {
    const yAt = (x: number, z: number) => {
      const { gx, gz } = worldToCell(x, z);
      const gxx = Math.max(0, Math.min(GRID_W - 1, gx));
      const gzz = Math.max(0, Math.min(GRID_H - 1, gz));
      return dungeon.floorHeights[cellIndex(gxx, gzz)] ?? 0;
    };
    const bake = getLastShellLipBake();
    let rings: FloorBRing[] = [];
    if (bake && bake.seed === dungeon.seed && bake.bRings.length) {
      rings = bake.bRings;
    }
    for (const ring of rings) {
      for (const p of ring.pts) {
        add(p.x, yAt(p.x, p.z), p.z);
      }
    }
    // Last resort: free-plan B (pre-bake / empty shell)
    if (out.length === 0) {
      const paths = buildWallFreePlanPaths(dungeon);
      for (const path of paths) {
        const panels = path.panels;
        for (let i = 0; i < panels.length; i++) {
          const p = panels[i]!;
          const q = panels[Math.min(panels.length - 1, i + 1)]!;
          let nx = path.hintNx;
          let nz = path.hintNz;
          const nl = Math.hypot(nx, nz) || 1;
          nx /= nl;
          nz /= nl;
          const bx = p.x + nx * JOIN_RUN;
          const bz = p.z + nz * JOIN_RUN;
          add(bx, yAt(bx, bz), bz);
          const mx = (p.x + q.x) * 0.5 + nx * JOIN_RUN;
          const mz = (p.z + q.z) * 0.5 + nz * JOIN_RUN;
          add(mx, yAt(mx, mz), mz);
        }
      }
    }
  }

  return out;
}

/**
 * Ensure walkable tiles under free-plan / skirt lips and inside closed wall
 * loops. Call after extrude (skirtB available) and before floor pads.
 *
 * @returns number of cells converted to walkable
 */
export function ensureWalkableUnderShellLips(
  dungeon: DungeonMap,
  ...buckets: ShellBucket[]
): number {
  let painted = 0;

  // 1) Closed face interiors — prefer finalized bake columns (review #8)
  const bake = getLastShellLipBake();
  if (bake && bake.seed === dungeon.seed) {
    for (let pi = 0; pi < bake.pathCols.length; pi++) {
      if (!bake.pathClosed[pi]) continue;
      const cols = bake.pathCols[pi]!;
      if (cols.length < 3) continue;
      const panels: PlanPt[] = cols.map((c) => ({ x: c.x, z: c.z }));
      painted += fillClosedPlanInterior(dungeon, panels);
    }
  } else {
    const paths = buildWallFreePlanPaths(dungeon);
    for (const path of paths) {
      if (!isClosedPlanPath(path.panels)) continue;
      painted += fillClosedPlanInterior(dungeon, path.panels);
    }
  }

  // 2) Every plotted lip B + bridge back to walk
  const lips = collectLipPoints(dungeon, buckets);
  for (const p of lips) {
    painted += paintPointAndBridge(dungeon, p.x, p.y, p.z);
  }

  if (painted > 0) {
    dungeon.walkableCount = recountWalkable(dungeon);
  }
  return painted;
}
