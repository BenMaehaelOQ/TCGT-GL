import { describe, it, expect } from 'vitest';
import { generateDungeon } from './DungeonGenerator';
import {
  GRID_H,
  GRID_W,
  SLOPE_STEP_MAX,
  Tile,
  cellIndex,
  isWalkableTile,
  type DungeonMap,
} from './dungeonTypes';
import {
  cellTopSurface,
  cornerHeight,
  meshCornerY,
  sampleHeightField,
} from './floorHeightField';
import { CELL_SIZE, HALF_D, HALF_W } from './dungeonTypes';

function toyHeights(
  cells: Array<[number, number, number]>
): DungeonMap {
  const n = GRID_W * GRID_H;
  const tiles = new Uint8Array(n).fill(Tile.Wall);
  const floorHeights = new Float32Array(n);
  for (const [gx, gz, h] of cells) {
    tiles[cellIndex(gx, gz)] = Tile.Room;
    floorHeights[cellIndex(gx, gz)] = h;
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
    walkableCount: cells.length,
    storyCount: 1,
    storyRise: 3,
    connectors: [],
  };
}

describe('floorHeightField shared corners', () => {
  it('continuous neighbors emit identical shared edge Y (welded verts)', () => {
    let mismatch = 0;
    let checked = 0;
    for (const seed of [1, 7, 42, 99]) {
      const d = generateDungeon(seed);
      for (let gz = 1; gz < d.height - 1; gz++) {
        for (let gx = 1; gx < d.width - 1; gx++) {
          if (!isWalkableTile(d.tiles[gz * d.width + gx] as never)) continue;
          const s = cellTopSurface(d, gx, gz);
          if (!s || s.flat) continue;
          const sR = cellTopSurface(d, gx + 1, gz);
          if (
            sR &&
            !sR.flat &&
            isWalkableTile(d.tiles[gz * d.width + gx + 1] as never)
          ) {
            checked += 2;
            if (Math.abs(s.y10 - sR.y00) > 1e-4) mismatch++;
            if (Math.abs(s.y11 - sR.y01) > 1e-4) mismatch++;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(100);
    expect(mismatch).toBe(0);
  });

  it('walk and bordering wall share corner Y when continuous (welded for skirts)', () => {
    // Walk cell + wall neighbor at same height — shared edge corners must match
    const n = GRID_W * GRID_H;
    const tiles = new Uint8Array(n).fill(Tile.Void);
    const floorHeights = new Float32Array(n);
    tiles[cellIndex(10, 10)] = Tile.Room;
    floorHeights[cellIndex(10, 10)] = 1.0;
    tiles[cellIndex(11, 10)] = Tile.Wall;
    floorHeights[cellIndex(11, 10)] = 1.0;
    const d: DungeonMap = {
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
      walkableCount: 1,
      storyCount: 1,
      storyRise: 3,
      connectors: [],
    };
    const walk = cellTopSurface(d, 10, 10);
    const wall = cellTopSurface(d, 11, 10);
    expect(walk).not.toBeNull();
    expect(wall).not.toBeNull();
    // Shared edge at cx=11 between walk (gx=10) and wall (gx=11)
    expect(walk!.y10).toBeCloseTo(wall!.y00, 5);
    expect(walk!.y11).toBeCloseTo(wall!.y01, 5);
  });

  it('drops lone full-step corner outlier (no 45° single-corner pyramid)', () => {
    // 2×2 pad at 0; one diagonal neighbor at full continuous step
    // Corner (11,11) touches cells (10,10)=0, (11,10)=0, (10,11)=0, (11,11)=step
    const step = SLOPE_STEP_MAX * 0.9;
    const d = toyHeights([
      [10, 10, 0],
      [11, 10, 0],
      [10, 11, 0],
      [11, 11, step],
    ]);
    const y = cornerHeight(d, 11, 11);
    expect(y).not.toBeNull();
    // Without pin, average ≈ step/4; with pin of lone high cell, closer to 0
    expect(y!).toBeLessThan(step * 0.35);
  });

  it('meshCornerY: continuous slope corners match sampleHeightField (one surface)', () => {
    const step = SLOPE_STEP_MAX * 0.4;
    const cells: Array<[number, number, number]> = [];
    for (let i = 0; i < 5; i++) {
      cells.push([10 + i, 12, i * step]);
      cells.push([10 + i, 13, i * step + step * 0.2]);
    }
    const d = toyHeights(cells);
    for (let i = 0; i < 4; i++) {
      const gx = 10 + i;
      const surf = cellTopSurface(d, gx, 12);
      expect(surf).not.toBeNull();
      expect(surf!.flat).toBe(false);
      const x0 = -HALF_W + gx * CELL_SIZE;
      const z0 = -HALF_D + 12 * CELL_SIZE;
      // SW corner of cell
      const h = sampleHeightField(d, x0, z0);
      expect(h).toBeCloseTo(surf!.y00, 5);
      expect(surf!.y00).toBeCloseTo(
        meshCornerY(d, gx, 12, surf!.cellH),
        5
      );
    }
  });
});
