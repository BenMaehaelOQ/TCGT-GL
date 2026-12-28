import { describe, expect, it } from 'vitest';
import { generateDungeon } from './DungeonGenerator';
import { Tile, isWalkableTile, type TileId } from './dungeonTypes';
import { sampleFloorHeight, slideMove } from './walkable';

describe('generateDungeon', () => {
  it('is deterministic for a seed', () => {
    const a = generateDungeon(42);
    const b = generateDungeon(42);
    expect(a.walkableCount).toBe(b.walkableCount);
    expect(a.playerSpawn).toEqual(b.playerSpawn);
    expect(a.tiles).toEqual(b.tiles);
  });

  it('differs across seeds', () => {
    const a = generateDungeon(1);
    const b = generateDungeon(2);
    expect(a.playerSpawn).not.toEqual(b.playerSpawn);
  });

  it('has walkable spawns and shrine tiles', () => {
    const d = generateDungeon(12345);
    expect(d.walkableCount).toBeGreaterThan(50);
    expect(sampleFloorHeight(d, d.playerSpawn.x, d.playerSpawn.z)).not.toBeNull();
    expect(sampleFloorHeight(d, d.opponentSpawn.x, d.opponentSpawn.z)).not.toBeNull();

    let water = 0;
    let fire = 0;
    for (let i = 0; i < d.tiles.length; i++) {
      if (d.tiles[i] === Tile.Water) water++;
      if (d.tiles[i] === Tile.Fire) fire++;
    }
    expect(water).toBeGreaterThan(0);
    expect(fire).toBeGreaterThan(0);
  });

  it('slideMove blocks into walls', () => {
    const d = generateDungeon(99);
    const { x, z } = d.playerSpawn;
    // Shove far outward — should not leave walkable
    const out = slideMove(d, x, z, 200, 0);
    expect(sampleFloorHeight(d, out.x, out.z)).not.toBeNull();
  });

  it('outer border is wall or void', () => {
    const d = generateDungeon(7);
    for (let gx = 0; gx < d.width; gx++) {
      const t0 = d.tiles[gx] as TileId;
      const t1 = d.tiles[(d.height - 1) * d.width + gx] as TileId;
      expect(isWalkableTile(t0)).toBe(false);
      expect(isWalkableTile(t1)).toBe(false);
    }
  });
});
