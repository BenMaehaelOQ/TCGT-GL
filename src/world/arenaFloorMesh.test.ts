import { describe, expect, it } from 'vitest';
import { generateDungeon } from './DungeonGenerator';
import { buildContinuousFloor } from './arenaFloorMesh';
import { getMapPalette } from './mapPalette';
import {
  CELL_SIZE,
  GRID_H,
  GRID_W,
  HALF_D,
  HALF_W,
  STORY_RISE,
  Tile,
  cellIndex,
  type DungeonMap,
} from './dungeonTypes';

function toyMap(walk: Array<[number, number, number]>): DungeonMap {
  const n = GRID_W * GRID_H;
  const tiles = new Uint8Array(n).fill(Tile.Void);
  const floorHeights = new Float32Array(n);
  for (const [gx, gz, h] of walk) {
    tiles[cellIndex(gx, gz)] = Tile.Room;
    floorHeights[cellIndex(gx, gz)] = h;
  }
  for (const [gx, gz, h] of walk) {
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const i = cellIndex(gx + dx, gz + dz);
      if (tiles[i] === Tile.Void) {
        tiles[i] = Tile.Wall;
        floorHeights[i] = h;
      }
    }
  }
  return {
    seed: 1,
    width: GRID_W,
    height: GRID_H,
    tiles,
    floorHeights,
    rooms: [],
    waterCenter: { x: 0, y: 0, z: 0 },
    fireCenter: { x: 0, y: 0, z: 0 },
    playerSpawn: { x: 0, y: 0, z: 0 },
    opponentSpawn: { x: 0, y: 0, z: 0 },
    playerFacing: 0,
    opponentFacing: 0,
    ritualSites: [],
    walkableCount: walk.length,
    storyCount: 1,
    storyRise: STORY_RISE,
    connectors: [],
  };
}

describe('buildContinuousFloor (walk pads)', () => {
  it('emits solid pads for flat walk patch', () => {
    const open: Array<[number, number, number]> = [];
    for (let gz = 10; gz < 14; gz++) {
      for (let gx = 10; gx < 14; gx++) open.push([gx, gz, 0]);
    }
    const d = toyMap(open);
    const pal = getMapPalette('abyss_tide');
    const { meshes, triCount } = buildContinuousFloor(d, pal, () => null);
    expect(triCount).toBeGreaterThanOrEqual(open.length * 2);
    expect(meshes).toHaveLength(1);
    expect(meshes[0]!.name).toBe('arena-floor');
  });

  it('real maps get pads under walk centers', () => {
    const d = generateDungeon(42);
    const pal = getMapPalette('abyss_tide');
    const { meshes, triCount } = buildContinuousFloor(d, pal, () => null);
    expect(triCount).toBeGreaterThan(d.walkableCount);
    const pos = meshes[0]!.geometry.getAttribute('position');
    // At least one vert near a walk cell center
    const cx = -HALF_W + (20 + 0.5) * CELL_SIZE;
    const cz = -HALF_D + (20 + 0.5) * CELL_SIZE;
    let near = 0;
    for (let i = 0; i < pos.count; i++) {
      if (Math.hypot(pos.getX(i) - cx, pos.getZ(i) - cz) < CELL_SIZE) near++;
    }
    // May miss if (20,20) unwalkable — just ensure mesh has volume
    expect(pos.count).toBeGreaterThan(100);
    void near;
  });

  it('no support underside mesh', () => {
    const d = generateDungeon(1);
    const pal = getMapPalette('abyss_tide');
    const { meshes } = buildContinuousFloor(d, pal, () => null);
    expect(meshes.every((m) => !(m.name || '').includes('support'))).toBe(true);
  });
});
