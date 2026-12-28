/**
 * Ship entry — hy5 is the only map generator.
 * mapGen is legacy / offline tests only.
 */
import type { DungeonMap } from '../world/dungeonTypes';
import { generateHy5Dungeon, type GenOpts } from './generate';
import { hy5ToDungeonMap } from './toDungeonMap';
import type { Hy5Dungeon } from './types';

/** Ship map: nav raster + continuous IR for present. */
export type Hy5ShipMap = DungeonMap & { hy5: Hy5Dungeon };

export function isHy5ShipMap(d: DungeonMap): d is Hy5ShipMap {
  return !!(d as Hy5ShipMap).hy5?.rooms;
}

/**
 * Official ship generator.
 * IR generate → nav raster → attach `hy5` for continuous mesh present.
 */
export function generateHy5ShipDungeon(
  seed: number,
  opts?: GenOpts
): Hy5ShipMap {
  const s = seed >>> 0 || 1;
  const hy5 = generateHy5Dungeon(s, opts ?? { levels: 3 });
  const map = hy5ToDungeonMap(hy5);
  return Object.assign(map, { hy5 });
}
