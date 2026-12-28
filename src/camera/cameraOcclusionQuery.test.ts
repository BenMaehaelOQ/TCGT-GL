import { describe, expect, it } from 'vitest';
import {
  CELL_SIZE,
  GRID_H,
  GRID_W,
  HALF_D,
  HALF_W,
  Tile,
  WALL_HEIGHT,
  cellIndex,
  type DungeonMap,
} from '../world/dungeonTypes';
import {
  GHOST_FLOOR,
  dilateOccluders,
  findPrimaryOccluders,
  fadeWeightForDist,
  floorOccluderAabb,
  occluderAabb,
  queryCameraOccluders,
  segmentIntersectsAabb,
  targetOpacityForWeight,
} from './cameraOcclusionQuery';

function emptyMap(overrides?: Partial<DungeonMap>): DungeonMap {
  const n = GRID_W * GRID_H;
  const tiles = new Uint8Array(n);
  tiles.fill(Tile.Room);
  const floorHeights = new Float32Array(n);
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
    walkableCount: n,
    storyCount: 1,
    storyRise: 3,
    connectors: [],
    ...overrides,
  };
}

function worldCenter(gx: number, gz: number, y = 0) {
  return {
    x: -HALF_W + (gx + 0.5) * CELL_SIZE,
    y,
    z: -HALF_D + (gz + 0.5) * CELL_SIZE,
  };
}

describe('targetOpacityForWeight', () => {
  it('maps weight 1 → ghost floor, 0 → opaque', () => {
    expect(targetOpacityForWeight(1, 0.18)).toBeCloseTo(0.18);
    expect(targetOpacityForWeight(0, 0.18)).toBeCloseTo(1);
    expect(targetOpacityForWeight(0.75, 0.18)).toBeCloseTo(1 + (0.18 - 1) * 0.75);
    expect(targetOpacityForWeight(0.5, 0.18)).toBeCloseTo(1 + (0.18 - 1) * 0.5);
  });

  it('is monotonic: higher weight → lower residual opacity', () => {
    const o0 = targetOpacityForWeight(1, GHOST_FLOOR);
    const o1 = targetOpacityForWeight(0.75, GHOST_FLOOR);
    const o2 = targetOpacityForWeight(0.5, GHOST_FLOOR);
    expect(o0).toBeLessThan(o1);
    expect(o1).toBeLessThan(o2);
    expect(o2).toBeLessThan(1);
  });
});

describe('fadeWeightForDist', () => {
  it('uses 100/75/50 table', () => {
    expect(fadeWeightForDist(0)).toBe(1);
    expect(fadeWeightForDist(1)).toBe(0.75);
    expect(fadeWeightForDist(2)).toBe(0.5);
    expect(fadeWeightForDist(3)).toBe(0);
  });
});

describe('segmentIntersectsAabb', () => {
  it('hits a unit box mid-segment', () => {
    expect(
      segmentIntersectsAabb(0, 0.5, -2, 0, 0.5, 2, -0.5, 0, -0.5, 0.5, 1, 0.5)
    ).toBe(true);
  });

  it('misses above the box', () => {
    expect(
      segmentIntersectsAabb(0, 5, -2, 0, 5, 2, -0.5, 0, -0.5, 0.5, 1, 0.5)
    ).toBe(false);
  });
});

describe('findPrimaryOccluders', () => {
  it('open LOS returns empty', () => {
    const d = emptyMap();
    // two open room cells far apart
    const cam = worldCenter(10, 10, 2);
    const model = worldCenter(14, 10, 1.55);
    expect(findPrimaryOccluders(cam, model, d)).toEqual([]);
  });

  it('hits floor slab when cam is below deck and player above', () => {
    const d = emptyMap();
    const fgx = 16;
    const fgz = 12;
    const terrace = 3.75;
    d.tiles[cellIndex(fgx, fgz)] = Tile.Hall;
    d.floorHeights[cellIndex(fgx, fgz)] = terrace;
    // Cam under the deck, model standing on it (torso above floor)
    const cam = {
      x: -HALF_W + (fgx + 0.5) * CELL_SIZE,
      y: terrace - 1.5,
      z: -HALF_D + (fgz + 0.5) * CELL_SIZE,
    };
    const model = {
      x: cam.x,
      y: terrace + 1.55,
      z: cam.z,
    };
    const box = floorOccluderAabb(d, fgx, fgz)!;
    expect(box.maxY).toBeGreaterThan(terrace - 0.01);
    const hits = findPrimaryOccluders(cam, model, d);
    expect(hits.some((h) => h.gx === fgx && h.gz === fgz)).toBe(true);
  });

  it('same-level floor does not occlude horizontal LOS above the deck', () => {
    const d = emptyMap();
    const fgx = 16;
    const fgz = 12;
    d.tiles[cellIndex(fgx, fgz)] = Tile.Hall;
    d.floorHeights[cellIndex(fgx, fgz)] = 0;
    // Horizontal LOS well above the slab
    const cam = {
      x: -HALF_W + (fgx - 1 + 0.5) * CELL_SIZE,
      y: 2,
      z: -HALF_D + (fgz + 0.5) * CELL_SIZE,
    };
    const model = {
      x: -HALF_W + (fgx + 1 + 0.5) * CELL_SIZE,
      y: 1.55,
      z: -HALF_D + (fgz + 0.5) * CELL_SIZE,
    };
    // Segment may pass over this cell XZ but stays above deck — no floor hit
    // (only this cell raised? all rooms at 0 — none of the open-LOS floors hit either)
    const floorHits = findPrimaryOccluders(cam, model, d).filter((h) => {
      const t = d.tiles[h.cellIndex];
      return t === Tile.Hall || t === Tile.Room;
    });
    expect(floorHits.length).toBe(0);
  });

  it('hits wall between camera and player model point', () => {
    const d = emptyMap();
    const wgx = 20;
    const wgz = 15;
    d.tiles[cellIndex(wgx, wgz)] = Tile.Wall;
    // camera west of wall, player east
    const cam = {
      x: -HALF_W + (wgx - 2 + 0.5) * CELL_SIZE,
      y: 2,
      z: -HALF_D + (wgz + 0.5) * CELL_SIZE,
    };
    const model = {
      x: -HALF_W + (wgx + 2 + 0.5) * CELL_SIZE,
      y: 1.55,
      z: -HALF_D + (wgz + 0.5) * CELL_SIZE,
    };
    const hits = findPrimaryOccluders(cam, model, d);
    expect(hits.some((h) => h.gx === wgx && h.gz === wgz)).toBe(true);
  });

  it('hits pillar between points', () => {
    const d = emptyMap();
    const pgx = 22;
    const pgz = 18;
    d.tiles[cellIndex(pgx, pgz)] = Tile.Pillar;
    const cam = {
      x: -HALF_W + (pgx - 2 + 0.5) * CELL_SIZE,
      y: 2,
      z: -HALF_D + (pgz + 0.5) * CELL_SIZE,
    };
    const model = {
      x: -HALF_W + (pgx + 2 + 0.5) * CELL_SIZE,
      y: 1.55,
      z: -HALF_D + (pgz + 0.5) * CELL_SIZE,
    };
    const hits = findPrimaryOccluders(cam, model, d);
    expect(hits.some((h) => h.gx === pgx && h.gz === pgz)).toBe(true);
  });

  it('misses when segment is above wall top', () => {
    const d = emptyMap();
    const wgx = 20;
    const wgz = 15;
    d.tiles[cellIndex(wgx, wgz)] = Tile.Wall;
    d.floorHeights[cellIndex(wgx, wgz)] = 0;
    // neighbors at 0 so wall top ≈ WALL_HEIGHT
    const y = WALL_HEIGHT + 2;
    const cam = {
      x: -HALF_W + (wgx - 2 + 0.5) * CELL_SIZE,
      y,
      z: -HALF_D + (wgz + 0.5) * CELL_SIZE,
    };
    const model = {
      x: -HALF_W + (wgx + 2 + 0.5) * CELL_SIZE,
      y,
      z: -HALF_D + (wgz + 0.5) * CELL_SIZE,
    };
    expect(findPrimaryOccluders(cam, model, d)).toEqual([]);
  });

  it('reports segment ending inside wall', () => {
    const d = emptyMap();
    const wgx = 25;
    const wgz = 20;
    d.tiles[cellIndex(wgx, wgz)] = Tile.Wall;
    const box = occluderAabb(d, wgx, wgz)!;
    const cam = {
      x: box.minX - 2,
      y: (box.minY + box.maxY) * 0.5,
      z: (box.minZ + box.maxZ) * 0.5,
    };
    const model = {
      x: (box.minX + box.maxX) * 0.5,
      y: (box.minY + box.maxY) * 0.5,
      z: (box.minZ + box.maxZ) * 0.5,
    };
    const hits = findPrimaryOccluders(cam, model, d);
    expect(hits.some((h) => h.gx === wgx && h.gz === wgz)).toBe(true);
  });

  it('multi-story wall uses raised floor height', () => {
    const d = emptyMap();
    const wgx = 20;
    const wgz = 15;
    d.tiles[cellIndex(wgx, wgz)] = Tile.Wall;
    d.floorHeights[cellIndex(wgx, wgz)] = 6;
    // All 4 neighbors raised — ArenaMesh mins base over adjacent floors
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      d.tiles[cellIndex(wgx + dx, wgz + dz)] = Tile.Room;
      d.floorHeights[cellIndex(wgx + dx, wgz + dz)] = 6;
    }

    const box = occluderAabb(d, wgx, wgz)!;
    expect(box.minY).toBeGreaterThanOrEqual(5.9);
    expect(box.maxY).toBeGreaterThan(9);

    // Segment at y=7 should hit raised wall
    const cam = {
      x: -HALF_W + (wgx - 2 + 0.5) * CELL_SIZE,
      y: 7,
      z: -HALF_D + (wgz + 0.5) * CELL_SIZE,
    };
    const model = {
      x: -HALF_W + (wgx + 2 + 0.5) * CELL_SIZE,
      y: 7,
      z: -HALF_D + (wgz + 0.5) * CELL_SIZE,
    };
    expect(findPrimaryOccluders(cam, model, d).length).toBeGreaterThan(0);

    // Segment at y=1 (below raised wall base) should miss
    cam.y = 1;
    model.y = 1;
    expect(findPrimaryOccluders(cam, model, d)).toEqual([]);
  });
});

describe('dilateOccluders / queryCameraOccluders', () => {
  it('does not invent cells on open neighbors', () => {
    const d = emptyMap();
    const wgx = 20;
    const wgz = 15;
    d.tiles[cellIndex(wgx, wgz)] = Tile.Wall;
    const primary = [{ gx: wgx, gz: wgz, cellIndex: cellIndex(wgx, wgz) }];
    const dilated = dilateOccluders(primary, d, 2);
    expect(dilated.size).toBe(1);
    expect(dilated.get(cellIndex(wgx, wgz))?.dist).toBe(0);
  });

  it('does not mark Hall/Room as occluders', () => {
    const d = emptyMap();
    const wgx = 20;
    const wgz = 15;
    d.tiles[cellIndex(wgx, wgz)] = Tile.Wall;
    d.tiles[cellIndex(wgx + 1, wgz)] = Tile.Hall;
    d.tiles[cellIndex(wgx - 1, wgz)] = Tile.Room;
    const primary = [{ gx: wgx, gz: wgz, cellIndex: cellIndex(wgx, wgz) }];
    const dilated = dilateOccluders(primary, d, 2);
    for (const [ci] of dilated) {
      const t = d.tiles[ci];
      expect(t === Tile.Wall || t === Tile.Pillar).toBe(true);
    }
  });

  it('five-panel wall run: center primary → weights 50/75/100/75/50', () => {
    const d = emptyMap();
    const baseGx = 18;
    const gz = 12;
    // five walls in a row along +x
    for (let i = 0; i < 5; i++) {
      d.tiles[cellIndex(baseGx + i, gz)] = Tile.Wall;
    }
    const centerGx = baseGx + 2;
    // cam south of center, model north of center
    const cam = {
      x: -HALF_W + (centerGx + 0.5) * CELL_SIZE,
      y: 2,
      z: -HALF_D + (gz - 2 + 0.5) * CELL_SIZE,
    };
    const model = {
      x: -HALF_W + (centerGx + 0.5) * CELL_SIZE,
      y: 1.55,
      z: -HALF_D + (gz + 2 + 0.5) * CELL_SIZE,
    };

    const hits = queryCameraOccluders({
      cameraPos: cam,
      playerModelPoint: model,
      dungeon: d,
    });

    // Extract the five-panel row ordered by gx
    const row = hits
      .filter((h) => h.gz === gz && h.gx >= baseGx && h.gx < baseGx + 5)
      .sort((a, b) => a.gx - b.gx);

    expect(row.map((h) => h.gx)).toEqual([
      baseGx,
      baseGx + 1,
      baseGx + 2,
      baseGx + 3,
      baseGx + 4,
    ]);
    expect(row.map((h) => h.weight)).toEqual([0.5, 0.75, 1, 0.75, 0.5]);
    expect(row.map((h) => h.dist)).toEqual([2, 1, 0, 1, 2]);

    // Center most transparent
    expect(row[2]!.targetOpacity).toBeLessThan(row[1]!.targetOpacity);
    expect(row[1]!.targetOpacity).toBeLessThan(row[0]!.targetOpacity);
  });

  it('double-thick wall: ray hits one → both thickness cells in set', () => {
    const d = emptyMap();
    const gz = 14;
    // two walls stacked in +x (thickness)
    d.tiles[cellIndex(20, gz)] = Tile.Wall;
    d.tiles[cellIndex(21, gz)] = Tile.Wall;
    const cam = {
      x: -HALF_W + (19 + 0.5) * CELL_SIZE,
      y: 2,
      z: -HALF_D + (gz + 0.5) * CELL_SIZE,
    };
    const model = {
      x: -HALF_W + (22 + 0.5) * CELL_SIZE,
      y: 1.55,
      z: -HALF_D + (gz + 0.5) * CELL_SIZE,
    };
    const hits = queryCameraOccluders({
      cameraPos: cam,
      playerModelPoint: model,
      dungeon: d,
    });
    const gxs = new Set(hits.map((h) => h.gx));
    expect(gxs.has(20)).toBe(true);
    expect(gxs.has(21)).toBe(true);
  });

  it('max weight wins when two primaries overlap rings', () => {
    const d = emptyMap();
    const gz = 16;
    // three walls: two primaries possible on ends with middle as ring of both
    for (let gx = 20; gx <= 22; gx++) {
      d.tiles[cellIndex(gx, gz)] = Tile.Wall;
    }
    // Force two primaries by placing cam/model so segment hits both 20 and 22
    // Easier: dilate from two primaries manually
    const primary = [
      { gx: 20, gz, cellIndex: cellIndex(20, gz) },
      { gx: 22, gz, cellIndex: cellIndex(22, gz) },
    ];
    const dilated = dilateOccluders(primary, d, 2);
    // Middle cell is dist 1 from both → dist 1
    expect(dilated.get(cellIndex(21, gz))?.dist).toBe(1);
    // Ends are dist 0
    expect(dilated.get(cellIndex(20, gz))?.dist).toBe(0);
    expect(dilated.get(cellIndex(22, gz))?.dist).toBe(0);
  });

  it('ring-2 only appears when wall tiles exist two steps out', () => {
    const d = emptyMap();
    const gz = 10;
    d.tiles[cellIndex(15, gz)] = Tile.Wall;
    d.tiles[cellIndex(16, gz)] = Tile.Wall; // ring1
    // no cell at 17
    const primary = [{ gx: 15, gz, cellIndex: cellIndex(15, gz) }];
    const dilated = dilateOccluders(primary, d, 2);
    expect(dilated.get(cellIndex(16, gz))?.dist).toBe(1);
    expect(dilated.has(cellIndex(17, gz))).toBe(false);
  });
});
