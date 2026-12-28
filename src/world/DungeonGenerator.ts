/**
 * Seeded dungeon orchestrator — **hy5** ship maps + fixed training room.
 *
 *   hy5 IR → nav raster → DungeonMap + hy5 present
 *   seed `training-room` → 100 m cubic box with stepped walls
 */
import {
  CELL_SIZE,
  GRID_H,
  GRID_W,
  type DungeonMap,
  worldToGrid,
} from './dungeonTypes';
import { canStep, walkConnected } from './walkable';
import { generateHy5ShipDungeon } from '../dungeonHy5/ship';
import {
  generateTrainingRoom,
  isTrainingRoomMap,
  isTrainingRoomSeed,
} from './trainingRoom';

/**
 * Ship generator: hy5, or the fixed training room for seed `training-room`.
 */
export function generateDungeon(seed: number): DungeonMap {
  const s = seed >>> 0 || 1;
  if (isTrainingRoomSeed(s)) return generateTrainingRoom(s);
  return generateHy5ShipDungeon(s);
}

/**
 * Ship gate:
 * - multi-level (storyCount ≥ 2 or cave layer)
 * - player↔opponent canStep-connected
 * - slope connectors fully canStep when present
 * - reachable walk spans ≥ ~0.45 story
 */
export function shipOk(map: DungeonMap): boolean {
  // Training room is a deliberate flat/stepped box — not multi-story ship gen.
  if (isTrainingRoomMap(map)) return true;
  if (map.storyCount < 2 && !map.hasBasement) return false;

  const pg = worldToGrid(map.playerSpawn.x, map.playerSpawn.z);
  const og = worldToGrid(map.opponentSpawn.x, map.opponentSpawn.z);
  if (
    pg.gx < 0 ||
    pg.gz < 0 ||
    og.gx < 0 ||
    og.gz < 0 ||
    pg.gx >= map.width ||
    pg.gz >= map.height ||
    og.gx >= map.width ||
    og.gz >= map.height
  ) {
    return false;
  }

  const reached = walkConnected(
    map.tiles,
    map.floorHeights,
    pg.gx,
    pg.gz,
    map.width,
    map.height
  );
  if (!reached.has(og.gz * map.width + og.gx)) return false;

  for (const c of map.connectors) {
    if (c.kind !== 'slope' && c.kind !== 'stair') continue;
    const path = c.path;
    if (!path || path.length < 2) return false;
    for (let k = 0; k < path.length - 1; k++) {
      const a = path[k]!;
      const b = path[k + 1]!;
      if (Math.abs(a.gx - b.gx) + Math.abs(a.gz - b.gz) !== 1) return false;
      const ya = map.floorHeights[a.gz * map.width + a.gx]!;
      const yb = map.floorHeights[b.gz * map.width + b.gx]!;
      if (!canStep(ya, yb)) return false;
    }
  }

  let minY = Infinity;
  let maxY = -Infinity;
  for (const i of reached) {
    const y = map.floorHeights[i]!;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return maxY - minY >= map.storyRise * 0.45;
}

export function dungeonFootprintMeters(): { w: number; d: number } {
  return { w: GRID_W * CELL_SIZE, d: GRID_H * CELL_SIZE };
}
