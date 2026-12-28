import { describe, expect, it } from 'vitest';
import {
  DROP_MIN,
  MAX_WALK_STEP_UP,
  Tile,
} from './dungeonTypes';
import {
  canStep,
  canTraverseHeight,
  classifyEdge,
  sampleFloorHeight,
  slideMove,
} from './walkable';

describe('canStep / classifyEdge', () => {
  it('accepts equal and small steps', () => {
    expect(canStep(0, 0)).toBe(true);
    expect(canStep(0, MAX_WALK_STEP_UP)).toBe(true);
    expect(canStep(1, 1 - MAX_WALK_STEP_UP)).toBe(true);
  });

  it('rejects beyond max step', () => {
    expect(canStep(0, MAX_WALK_STEP_UP + 0.01)).toBe(false);
    expect(canStep(3, 0)).toBe(false);
  });

  it('classifies walk / drop / climb / half / blocked', () => {
    expect(classifyEdge(0, 0.5, true)).toBe('walk');
    expect(classifyEdge(3, 0, true)).toBe('drop');
    expect(classifyEdge(0, 3, true)).toBe('climb');
    const halfDy = (MAX_WALK_STEP_UP + DROP_MIN) / 2;
    expect(halfDy).toBeGreaterThan(MAX_WALK_STEP_UP);
    expect(halfDy).toBeLessThan(DROP_MIN);
    expect(classifyEdge(0, -halfDy, true)).toBe('half');
    expect(classifyEdge(0, null, false)).toBe('blocked');
  });

  it('airborne allows fall, grounded edge-stops', () => {
    expect(canTraverseHeight(3, 0, { grounded: true })).toBe(false);
    expect(canTraverseHeight(3, 0, { grounded: false })).toBe(true);
    expect(canTraverseHeight(0, 3, { grounded: false })).toBe(false);
  });
});

describe('slideMove height gate', () => {
  // 3x3 walkable flat center with a cliff to the right
  // World mapping: cell (gx,gz) center at (-HALF not used) — walkable uses worldToGrid
  // which depends on GRID constants. Use sampleFloorHeight on real dungeon coords
  // is hard in unit tests. Instead test via a full generateDungeon or mock with
  // positions that map into our mini grid.
  //
  // worldToGrid: gx = floor((x + HALF_W) / CELL_SIZE)
  // For tests we construct heights at known grid cells by using generateDungeon
  // for cliff behavior, and pure canTraverseHeight tables above for logic.

  it('grounded blocks large step-down between adjacent samples', () => {
    const { CELL_SIZE, HALF_W, HALF_D, GRID_W, GRID_H } = requireGrid();
    const tiles = new Uint8Array(GRID_W * GRID_H);
    const floorHeights = new Float32Array(GRID_W * GRID_H);
    tiles.fill(Tile.Void);
    const g1 = { gx: 10, gz: 10 };
    const g2 = { gx: 11, gz: 10 };
    tiles[g1.gz * GRID_W + g1.gx] = Tile.Room;
    tiles[g2.gz * GRID_W + g2.gx] = Tile.Room;
    floorHeights[g1.gz * GRID_W + g1.gx] = 3;
    floorHeights[g2.gz * GRID_W + g2.gx] = 0;
    const d = { width: GRID_W, height: GRID_H, tiles, floorHeights };

    const x1 = -HALF_W + (g1.gx + 0.5) * CELL_SIZE;
    const z1 = -HALF_D + (g1.gz + 0.5) * CELL_SIZE;
    const x2 = -HALF_W + (g2.gx + 0.5) * CELL_SIZE;

    expect(sampleFloorHeight(d, x1, z1)).toBe(3);
    expect(sampleFloorHeight(d, x2, z1)).toBe(0);

    // Grounded: cannot walk center onto lower cell
    const blocked = slideMove(d, x1, z1, CELL_SIZE, 0, {
      grounded: true,
      bodyY: 3,
      radius: 0.2,
    });
    expect(blocked.x).toBeCloseTo(x1, 5);

    // Airborne: can move over lower cell (jump-down)
    const air = slideMove(d, x1, z1, CELL_SIZE, 0, {
      grounded: false,
      bodyY: 3.5,
      radius: 0.2,
    });
    expect(air.x).toBeGreaterThan(x1 + CELL_SIZE * 0.4);
  });

  it('does not freeze near a drop edge (radius probe on lower story)', () => {
    const { CELL_SIZE, HALF_W, HALF_D, GRID_W, GRID_H } = requireGrid();
    const tiles = new Uint8Array(GRID_W * GRID_H);
    const floorHeights = new Float32Array(GRID_W * GRID_H);
    tiles.fill(Tile.Void);
    for (const gx of [10, 11, 12, 13]) {
      tiles[10 * GRID_W + gx] = Tile.Room;
      floorHeights[10 * GRID_W + gx] = gx === 10 ? 0 : 3;
    }
    const d = { width: GRID_W, height: GRID_H, tiles, floorHeights };

    const edgeX = -HALF_W + 11 * CELL_SIZE + 0.2;
    const z = -HALF_D + (10 + 0.5) * CELL_SIZE;
    expect(sampleFloorHeight(d, edgeX, z)).toBe(3);

    const deeper = slideMove(d, edgeX, z, 0.4, 0, {
      grounded: true,
      bodyY: 3,
      radius: 0.35,
    });
    expect(deeper.x).toBeGreaterThan(edgeX + 0.2);

    const along = slideMove(d, edgeX, z, 0, 0.4, {
      grounded: true,
      bodyY: 3,
      radius: 0.35,
    });
    expect(Math.abs(along.z - z)).toBeGreaterThan(0.15);

    const off = slideMove(d, edgeX, z, -CELL_SIZE, 0, {
      grounded: true,
      bodyY: 3,
      radius: 0.35,
    });
    expect(sampleFloorHeight(d, off.x, off.z)).toBe(3);
  });

  it('allows radius overhang over void on thin balconies', () => {
    const { CELL_SIZE, HALF_W, HALF_D, GRID_W, GRID_H } = requireGrid();
    const tiles = new Uint8Array(GRID_W * GRID_H);
    const floorHeights = new Float32Array(GRID_W * GRID_H);
    tiles.fill(Tile.Void);
    // Single elevated cell with void neighbors
    tiles[10 * GRID_W + 10] = Tile.Room;
    tiles[10 * GRID_W + 11] = Tile.Room;
    floorHeights[10 * GRID_W + 10] = 3;
    floorHeights[10 * GRID_W + 11] = 3;
    const d = { width: GRID_W, height: GRID_H, tiles, floorHeights };
    const x = -HALF_W + (10 + 0.5) * CELL_SIZE;
    const z = -HALF_D + (10 + 0.5) * CELL_SIZE;
    const moved = slideMove(d, x, z, CELL_SIZE * 0.4, 0, {
      grounded: true,
      bodyY: 3,
      radius: 0.35,
    });
    expect(moved.x).toBeGreaterThan(x);
  });
});

function requireGrid() {
  return {
    CELL_SIZE: 2.4,
    HALF_W: (52 * 2.4) / 2,
    HALF_D: (41 * 2.4) / 2,
    GRID_W: 52,
    GRID_H: 41,
  };
}
