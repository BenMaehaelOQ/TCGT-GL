import { describe, expect, it } from 'vitest';
import { generateDungeon, shipOk } from './DungeonGenerator';
import {
  STORY_RISE,
  Tile,
  isWalkableTile,
  type Room,
  type TileId,
  worldToGrid,
} from './dungeonTypes';
import { generateLayout } from './dungeonLayout';
import {
  HEIGHT_OUTLIER_DELTA,
  SLOPE_STEP_MAX,
} from './dungeonTypes';
import {
  applyHeightOutliers,
  assignStories,
  buildVertical,
  carveStair,
  fillHallHeights,
  findWalkPath,
  paintRoomHeights,
  paintStoryHeights,
  walkConnected,
} from './dungeonVertical';
import { canStep, sampleFloorHeight, slideMove } from './walkable';
import { mulberry32 } from './rng';

function makeRooms(n: number): Room[] {
  const rooms: Room[] = [];
  for (let i = 0; i < n; i++) {
    rooms.push({
      id: i,
      x: 2 + i * 5,
      z: 5,
      w: 4,
      h: 4,
      cx: 4 + i * 5,
      cz: 7,
      kind: i === Math.floor(n / 2) ? 'hall' : 'chamber',
      story: 0,
    });
  }
  return rooms;
}

describe('slope / stair path continuity (mapGen ship)', () => {
  it('every consecutive connector path cell canStep across seeds', () => {
    let saw = 0;
    for (const seed of [1, 42, 123, 777, 999, 2024]) {
      const d = generateDungeon(seed);
      for (const c of d.connectors) {
        if (c.kind !== 'stair' && c.kind !== 'slope') continue;
        const path = c.path;
        if (!path || path.length < 2) continue;
        saw++;
        for (let k = 0; k < path.length - 1; k++) {
          const a = path[k]!;
          const b = path[k + 1]!;
          // Paths are densified to 4-connected neighbors
          expect(Math.abs(a.gx - b.gx) + Math.abs(a.gz - b.gz)).toBe(1);
          const ya = d.floorHeights[a.gz * d.width + a.gx]!;
          const yb = d.floorHeights[b.gz * d.width + b.gx]!;
          expect(canStep(ya, yb)).toBe(true);
        }
      }
    }
    expect(saw).toBeGreaterThan(0);
  });
});

describe('applyHeightOutliers', () => {
  it('HEIGHT_OUTLIER_DELTA sits above SLOPE_STEP_MAX (continuity outlier)', () => {
    expect(HEIGHT_OUTLIER_DELTA).toBeGreaterThan(SLOPE_STEP_MAX);
  });

  it('raises or lowers room cells by the outlier delta', () => {
    const rooms: Room[] = [
      {
        id: 0,
        x: 5,
        z: 5,
        w: 5,
        h: 5,
        cx: 7,
        cz: 7,
        kind: 'chamber',
        story: 0,
      },
      {
        id: 1,
        x: 15,
        z: 5,
        w: 5,
        h: 5,
        cx: 17,
        cz: 7,
        kind: 'vault',
        story: 0,
      },
    ];
    const n = 52 * 41;
    const tiles = new Uint8Array(n).fill(Tile.Wall);
    const floorHeights = new Float32Array(n);
    for (const r of rooms) {
      for (let dz = 0; dz < r.h; dz++) {
        for (let dx = 0; dx < r.w; dx++) {
          const i = (r.z + dz) * 52 + (r.x + dx);
          tiles[i] = Tile.Room;
          floorHeights[i] = 2;
        }
      }
    }
    const { plateaus, valleys } = applyHeightOutliers(
      tiles,
      floorHeights,
      rooms,
      new Set(),
      () => 0.1
    );
    expect(plateaus + valleys).toBeGreaterThan(0);
    const heights = new Set<number>();
    for (let i = 0; i < n; i++) {
      if (tiles[i] === Tile.Room) heights.add(floorHeights[i]!);
    }
    // At least one cell moved off the base 2.0 by ~delta
    const moved = [...heights].some(
      (h) => Math.abs(h - 2) > SLOPE_STEP_MAX * 0.5
    );
    expect(moved).toBe(true);
  });
});

describe('assignStories', () => {
  it('returns 1 when multi chance fails', () => {
    const rooms = makeRooms(3);
    const count = assignStories(rooms, () => 0.99, { multiChance: 0.7 });
    expect(count).toBe(1);
  });

  it('assigns 2 stories when third chance is 0', () => {
    const rooms = makeRooms(9);
    const count = assignStories(rooms, () => 0.1, {
      multiChance: 1,
      thirdStoryChance: 0,
    });
    expect(count).toBe(2);
    expect(new Set(rooms.map((r) => r.story)).has(0)).toBe(true);
    expect(new Set(rooms.map((r) => r.story)).has(1)).toBe(true);
  });

  it('can assign 3 stories', () => {
    const rooms = makeRooms(12);
    const count = assignStories(rooms, () => 0.1, {
      multiChance: 1,
      thirdStoryChance: 0.5,
      maxStories: 3,
    });
    expect(count).toBe(3);
    expect(new Set(rooms.map((r) => r.story)).has(2)).toBe(true);
  });

  it('forceStoryCount overrides chance rolls', () => {
    expect(assignStories(makeRooms(9), () => 0.99, { forceStoryCount: 3 })).toBe(
      3
    );
  });
});

describe('edge-owned heights', () => {
  it('paintRoomHeights does not flood halls', () => {
    const w = 20;
    const h = 12;
    const tiles = new Uint8Array(w * h);
    tiles.fill(Tile.Void);
    const floorHeights = new Float32Array(w * h);
    const marked = new Uint8Array(w * h);
    const rooms: Room[] = [
      {
        id: 0,
        x: 2,
        z: 2,
        w: 4,
        h: 4,
        cx: 4,
        cz: 4,
        kind: 'chamber',
        story: 0,
      },
      {
        id: 1,
        x: 10,
        z: 2,
        w: 4,
        h: 4,
        cx: 12,
        cz: 4,
        kind: 'chamber',
        story: 1,
      },
    ];
    for (const r of rooms) {
      for (let dz = 0; dz < r.h; dz++) {
        for (let dx = 0; dx < r.w; dx++) {
          tiles[(r.z + dz) * w + (r.x + dx)] = Tile.Room;
        }
      }
    }
    for (let x = 6; x < 10; x++) tiles[4 * w + x] = Tile.Hall;

    paintRoomHeights(tiles, floorHeights, rooms, STORY_RISE, marked, w, h);
    // Hall cell unmarked / zero until stair or fill
    expect(marked[4 * w + 7]).toBe(0);
    expect(floorHeights[4 * w + 4]).toBeCloseTo(0, 5);
    expect(floorHeights[4 * w + 12]).toBeCloseTo(STORY_RISE, 5);
  });

  it('full-path stair makes walkable steps low→high', () => {
    const w = 20;
    const h = 12;
    const tiles = new Uint8Array(w * h);
    tiles.fill(Tile.Void);
    const floorHeights = new Float32Array(w * h);
    const marked = new Uint8Array(w * h);
    for (let z = 2; z < 6; z++) {
      for (let x = 2; x < 6; x++) tiles[z * w + x] = Tile.Room;
      for (let x = 10; x < 14; x++) tiles[z * w + x] = Tile.Room;
    }
    for (let x = 6; x < 10; x++) tiles[4 * w + x] = Tile.Hall;

    const rooms: Room[] = [
      {
        id: 0,
        x: 2,
        z: 2,
        w: 4,
        h: 4,
        cx: 4,
        cz: 4,
        kind: 'chamber',
        story: 0,
      },
      {
        id: 1,
        x: 10,
        z: 2,
        w: 4,
        h: 4,
        cx: 12,
        cz: 4,
        kind: 'chamber',
        story: 1,
      },
    ];
    paintRoomHeights(tiles, floorHeights, rooms, STORY_RISE, marked, w, h);
    const carved = carveStair(
      tiles,
      floorHeights,
      marked,
      { gx: 4, gz: 4, story: 0 },
      { gx: 12, gz: 4, story: 1 },
      STORY_RISE,
      w,
      h
    );
    expect(carved).not.toBeNull();
    const path = carved!.cells;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]!;
      const b = path[i]!;
      expect(
        canStep(
          floorHeights[a.gz * w + a.gx]!,
          floorHeights[b.gz * w + b.gx]!
        )
      ).toBe(true);
    }
    fillHallHeights(tiles, floorHeights, marked, w, h);
    const reached = walkConnected(tiles, floorHeights, 4, 4, w, h);
    expect(reached.has(4 * w + 12)).toBe(true);
  });

  it('buildVertical on fixed layout is multi + has stair', () => {
    const rng = mulberry32(99);
    const layout = generateLayout(rng);
    assignStories(layout.rooms, rng, { forceStoryCount: 2 });
    const tiles = new Uint8Array(layout.tiles);
    const v = buildVertical({
      tiles,
      rooms: layout.rooms,
      mstEdges: layout.mstEdges,
      storyCount: 2,
      rng,
      ensureLinks: true,
    });
    expect(v.storyCount).toBe(2);
    expect(v.hasStair).toBe(true);
    expect(v.stairCount).toBeGreaterThanOrEqual(1);
  });
});

describe('generateDungeon vertical (hy5 ship)', () => {
  it('is still deterministic', () => {
    const a = generateDungeon(42);
    const b = generateDungeon(42);
    expect(a.storyCount).toBe(b.storyCount);
    expect(a.floorHeights).toEqual(b.floorHeights);
    expect(a.connectors).toEqual(b.connectors);
    expect(a.playerSpawn).toEqual(b.playerSpawn);
  });

  it('always ships multi-level with halls (no tunnels)', () => {
    const d = generateDungeon(42);
    expect(d.storyCount).toBeGreaterThanOrEqual(2);
    expect(d.rooms.some((r) => r.kind === 'hallway')).toBe(true);
    expect(d.rooms.every((r) => r.kind !== 'tunnel')).toBe(true);
    expect(shipOk(d)).toBe(true);
  });

  it('every seed is multi-level and spawn-connected', () => {
    let multi = 0;
    for (let s = 1; s < 50; s++) {
      const d = generateDungeon(s);
      expect(d.storyCount).toBeGreaterThanOrEqual(2);
      if (d.storyCount >= 2) multi++;
      const pg = worldToGrid(d.playerSpawn.x, d.playerSpawn.z);
      const og = worldToGrid(d.opponentSpawn.x, d.opponentSpawn.z);
      const reached = walkConnected(
        d.tiles,
        d.floorHeights,
        pg.gx,
        pg.gz,
        d.width,
        d.height
      );
      expect(reached.has(og.gz * d.width + og.gx)).toBe(true);
    }
    expect(multi).toBe(49);
  }, 60_000);

  it('grounded slideMove cannot walk off a story drop', () => {
    let d: ReturnType<typeof generateDungeon> | null = null;
    for (let s = 1; s < 200; s++) {
      const cand = generateDungeon(s);
      if (cand.connectors.some((c) => c.kind === 'drop')) {
        d = cand;
        break;
      }
    }
    expect(d).not.toBeNull();
    const drop = d!.connectors.find((c) => c.kind === 'drop')!;
    const edge = drop.dropEdge!;
    const CELL = 2.4;
    const HALF_W = (d!.width * CELL) / 2;
    const HALF_D = (d!.height * CELL) / 2;
    const x = -HALF_W + (edge.fromGx + 0.5) * CELL;
    const z = -HALF_D + (edge.fromGz + 0.5) * CELL;
    const dx = (edge.toGx - edge.fromGx) * CELL;
    const dz = (edge.toGz - edge.fromGz) * CELL;
    const fromY = d!.floorHeights[edge.fromGz * d!.width + edge.fromGx]!;
    const out = slideMove(d!, x, z, dx * 0.6, dz * 0.6, {
      grounded: true,
      bodyY: fromY,
      radius: 0.2,
    });
    const midX = x + dx * 0.5;
    const midZ = z + dz * 0.5;
    const movedFar =
      Math.hypot(out.x - x, out.z - z) > Math.hypot(dx, dz) * 0.45;
    if (movedFar) {
      const h = sampleFloorHeight(d!, out.x, out.z);
      expect(h).not.toBeNull();
      expect(Math.abs((h ?? 0) - fromY)).toBeLessThan(1.1);
    } else {
      expect(Math.hypot(out.x - midX, out.z - midZ)).toBeGreaterThan(0.1);
    }
  }, 60_000);

  it('walkable tiles include Stair', () => {
    expect(isWalkableTile(Tile.Stair as TileId)).toBe(true);
    expect(isWalkableTile(Tile.Slope as TileId)).toBe(true);
  });
});

describe('findWalkPath / paintStoryHeights compat', () => {
  it('finds path on simple open rect', () => {
    const w = 10;
    const h = 10;
    const tiles = new Uint8Array(w * h);
    tiles.fill(Tile.Room);
    for (let x = 0; x < w; x++) {
      tiles[x] = Tile.Wall;
      tiles[(h - 1) * w + x] = Tile.Wall;
    }
    for (let z = 0; z < h; z++) {
      tiles[z * w] = Tile.Wall;
      tiles[z * w + w - 1] = Tile.Wall;
    }
    const path = findWalkPath(tiles, 2, 2, 7, 7, w, h);
    expect(path).not.toBeNull();
    expect(path![0]).toEqual({ gx: 2, gz: 2 });
  });

  it('paintStoryHeights still fills halls for legacy callers', () => {
    const w = 20;
    const h = 12;
    const tiles = new Uint8Array(w * h);
    tiles.fill(Tile.Void);
    const floorHeights = new Float32Array(w * h);
    const rooms: Room[] = [
      {
        id: 0,
        x: 2,
        z: 2,
        w: 4,
        h: 4,
        cx: 4,
        cz: 4,
        kind: 'chamber',
        story: 0,
      },
      {
        id: 1,
        x: 10,
        z: 2,
        w: 4,
        h: 4,
        cx: 12,
        cz: 4,
        kind: 'chamber',
        story: 1,
      },
    ];
    for (const r of rooms) {
      for (let dz = 0; dz < r.h; dz++) {
        for (let dx = 0; dx < r.w; dx++) {
          tiles[(r.z + dz) * w + (r.x + dx)] = Tile.Room;
        }
      }
    }
    for (let x = 6; x < 10; x++) tiles[4 * w + x] = Tile.Hall;
    paintStoryHeights(tiles, floorHeights, rooms, STORY_RISE, w, h);
    expect(floorHeights[4 * w + 4]).toBeCloseTo(0, 5);
    expect(floorHeights[4 * w + 12]).toBeCloseTo(STORY_RISE, 5);
  });
});

