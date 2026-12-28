import { describe, expect, it } from 'vitest';
import { generateDungeon, shipOk } from './DungeonGenerator';
import { parseSeedInput } from './rng';
import {
  TRAINING_ROOM_HEIGHT_M,
  TRAINING_ROOM_SEED,
  TRAINING_ROOM_SEED_PHRASE,
  TRAINING_ROOM_SIZE_M,
  generateTrainingRoom,
  isTrainingRoomMap,
  isTrainingRoomSeed,
} from './trainingRoom';
import {
  CELL_SIZE,
  isWalkableTile,
  worldToGrid,
  type TileId,
} from './dungeonTypes';

describe('training room', () => {
  it('seed phrase hashes to stable TRAINING_ROOM_SEED', () => {
    expect(parseSeedInput(TRAINING_ROOM_SEED_PHRASE)).toBe(TRAINING_ROOM_SEED);
    expect(isTrainingRoomSeed(TRAINING_ROOM_SEED)).toBe(true);
    expect(isTrainingRoomSeed(42)).toBe(false);
  });

  it('generateDungeon routes training seed to training map', () => {
    const d = generateDungeon(TRAINING_ROOM_SEED);
    expect(isTrainingRoomMap(d)).toBe(true);
    expect(d.seed).toBe(TRAINING_ROOM_SEED);
    expect(shipOk(d)).toBe(true);
  });

  it('phrase seed via generateDungeon works the same', () => {
    const d = generateDungeon(parseSeedInput(TRAINING_ROOM_SEED_PHRASE));
    expect(isTrainingRoomMap(d)).toBe(true);
  });

  it('is a ~100 m walkable box with elevated pads', () => {
    const d = generateTrainingRoom();
    expect(isTrainingRoomMap(d)).toBe(true);
    expect(d.pads.length).toBeGreaterThan(5);
    expect(TRAINING_ROOM_SIZE_M).toBe(100);
    expect(TRAINING_ROOM_HEIGHT_M).toBe(100);

    // Spawns on open floor inside the box
    for (const p of [d.playerSpawn, d.opponentSpawn]) {
      expect(Math.abs(p.x)).toBeLessThanOrEqual(TRAINING_ROOM_SIZE_M / 2);
      expect(Math.abs(p.z)).toBeLessThanOrEqual(TRAINING_ROOM_SIZE_M / 2);
      const g = worldToGrid(p.x, p.z);
      const t = d.tiles[g.gz * d.width + g.gx] as TileId;
      expect(isWalkableTile(t)).toBe(true);
    }

    // Some cells are elevated (steps)
    let maxY = 0;
    for (let i = 0; i < d.floorHeights.length; i++) {
      const y = d.floorHeights[i]!;
      if (y > maxY) maxY = y;
    }
    expect(maxY).toBeGreaterThan(2);

    // Walkable footprint spans roughly 100 m (grid depth ~98 m, so Z is slightly short)
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let gz = 0; gz < d.height; gz++) {
      for (let gx = 0; gx < d.width; gx++) {
        const i = gz * d.width + gx;
        if (!isWalkableTile(d.tiles[i] as TileId)) continue;
        const x = -((d.width * CELL_SIZE) / 2) + (gx + 0.5) * CELL_SIZE;
        const z = -((d.height * CELL_SIZE) / 2) + (gz + 0.5) * CELL_SIZE;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
    }
    const spanX = maxX - minX;
    const spanZ = maxZ - minZ;
    expect(spanX).toBeGreaterThan(90);
    expect(spanX).toBeLessThan(105);
    expect(spanZ).toBeGreaterThan(90);
    expect(spanZ).toBeLessThan(105);
  });

  it('east wall pads need a jump (rise > walk step budget)', () => {
    const d = generateTrainingRoom();
    // East wall stack only (minX ≈ 47.8); exclude corner islands
    const east = d.pads
      .filter((p) => p.minX > 40)
      .map((p) => p.topY)
      .sort((a, b) => a - b);
    expect(east.length).toBeGreaterThanOrEqual(2);
    const rise = east[1]! - east[0]!;
    expect(rise).toBeGreaterThan(2.4);
  });
});
