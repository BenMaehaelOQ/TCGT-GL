import { describe, expect, it } from 'vitest';
import { generateDungeon } from './DungeonGenerator';
import {
  STORY_RISE,
  Tile,
  gridToWorld,
  type DungeonMap,
} from './dungeonTypes';
import {
  advanceWaypointIndex,
  canDirectStep,
  canTraverseEdge,
  pathfindApproach,
  pathfindGrid,
  pathfindSeek,
  pathfindWalk,
  pathfindWalkPrefer,
  sameWalkComponent,
} from './dungeonPath';
import { canStep } from './walkable';

/** Two rooms split by a wall on row z=4, open corridor on z=2. */
function wallSplitRoom(): DungeonMap {
  const w = 14;
  const h = 8;
  const tiles = new Uint8Array(w * h);
  const floorHeights = new Float32Array(w * h);
  tiles.fill(Tile.Void);
  for (let z = 2; z <= 5; z++) {
    for (let x = 1; x <= 11; x++) {
      tiles[z * w + x] = Tile.Room;
      floorHeights[z * w + x] = 0;
    }
  }
  for (const z of [3, 4, 5]) {
    tiles[z * w + 6] = Tile.Wall;
  }
  return blankMeta(w, h, tiles, floorHeights, 1);
}

function miniTwoStory(): DungeonMap {
  const w = 16;
  const h = 10;
  const tiles = new Uint8Array(w * h);
  const floorHeights = new Float32Array(w * h);
  tiles.fill(Tile.Void);
  for (let z = 2; z <= 6; z++) {
    for (let x = 1; x <= 4; x++) {
      tiles[z * w + x] = Tile.Room;
      floorHeights[z * w + x] = 0;
    }
    for (let x = 10; x <= 13; x++) {
      tiles[z * w + x] = Tile.Room;
      floorHeights[z * w + x] = STORY_RISE;
    }
  }
  const steps = [4, 5, 6, 7, 8, 9, 10];
  for (let i = 0; i < steps.length; i++) {
    const x = steps[i]!;
    tiles[4 * w + x] = Tile.Stair;
    floorHeights[4 * w + x] = (STORY_RISE * i) / (steps.length - 1);
  }
  return blankMeta(w, h, tiles, floorHeights, 2);
}

/** Low x=1..5 and high x=6..10 share an edge at x=5|6 — jump only, no stairs. */
function miniCliffAdjacent(): DungeonMap {
  const w = 14;
  const h = 8;
  const tiles = new Uint8Array(w * h);
  const floorHeights = new Float32Array(w * h);
  tiles.fill(Tile.Void);
  for (let z = 2; z <= 5; z++) {
    for (let x = 1; x <= 5; x++) {
      tiles[z * w + x] = Tile.Room;
      floorHeights[z * w + x] = 0;
    }
    for (let x = 6; x <= 10; x++) {
      tiles[z * w + x] = Tile.Room;
      floorHeights[z * w + x] = STORY_RISE;
    }
  }
  return blankMeta(w, h, tiles, floorHeights, 2);
}

function blankMeta(
  w: number,
  h: number,
  tiles: Uint8Array,
  floorHeights: Float32Array,
  storyCount: number
): DungeonMap {
  return {
    seed: 1,
    width: w,
    height: h,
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
    walkableCount: 0,
    storyCount,
    storyRise: STORY_RISE,
    connectors: [],
  };
}

describe('pathfindGrid / pathfindWalk', () => {
  it('finds low→high path via stairs with canStep edges', () => {
    const d = miniTwoStory();
    const path = pathfindGrid(d, 2, 4, 12, 4);
    expect(path).not.toBeNull();
    expect(path!.length).toBeGreaterThan(5);
    for (let i = 1; i < path!.length; i++) {
      const a = path![i - 1]!;
      const b = path![i]!;
      const ya = d.floorHeights[a.gz * d.width + a.gx]!;
      const yb = d.floorHeights[b.gz * d.width + b.gx]!;
      expect(canStep(ya, yb)).toBe(true);
    }
  });

  it('walk-only returns null when cliff has no stair', () => {
    const d = miniTwoStory();
    for (const x of [5, 6, 7, 8, 9]) {
      d.tiles[4 * d.width + x] = Tile.Void;
    }
    expect(pathfindGrid(d, 2, 4, 12, 4)).toBeNull();
  });

  it('jump-enabled pathfind crosses adjacent story cliff', () => {
    const d = miniCliffAdjacent();
    expect(pathfindGrid(d, 3, 3, 8, 3, { allowJump: false })).toBeNull();
    const jumpPath = pathfindGrid(d, 3, 3, 8, 3, { allowJump: true });
    expect(jumpPath).not.toBeNull();
    expect(jumpPath!.length).toBeGreaterThan(2);
  });

  it('canTraverseEdge allows story jump', () => {
    expect(canTraverseEdge(0, STORY_RISE)).toBe(true);
    expect(canTraverseEdge(STORY_RISE, 0)).toBe(true);
    expect(canTraverseEdge(0, 0.5)).toBe(true);
  });

  it('pathfindWalk returns world waypoints', () => {
    const d = miniTwoStory();
    const lo = gridToWorld(2, 4, 0);
    const hi = gridToWorld(12, 4, STORY_RISE);
    const wps = pathfindWalk(d, lo.x, lo.z, hi.x, hi.z);
    expect(wps).not.toBeNull();
    expect(wps![0]!.gx).toBe(2);
    expect(wps![wps!.length - 1]!.gx).toBe(12);
  });

  it('sameWalkComponent true when connected via stairs on real maps', () => {
    const d = generateDungeon(42);
    expect(
      sameWalkComponent(
        d,
        d.playerSpawn.x,
        d.playerSpawn.z,
        d.opponentSpawn.x,
        d.opponentSpawn.z
      )
    ).toBe(true);
  });

  it('canDirectStep false across story rise without adjacency', () => {
    const d = miniTwoStory();
    const lo = gridToWorld(2, 4, 0);
    const hi = gridToWorld(12, 4, STORY_RISE);
    expect(canDirectStep(d, lo.x, lo.z, hi.x, hi.z)).toBe(false);
  });

  it('canDirectStep false for multi-cell same-height (no wall-greedy)', () => {
    const d = miniTwoStory();
    const a = gridToWorld(1, 4, 0);
    const b = gridToWorld(4, 4, 0);
    expect(canDirectStep(d, a.x, a.z, b.x, b.z)).toBe(false);
    const c = gridToWorld(2, 4, 0);
    expect(canDirectStep(d, a.x, a.z, c.x, c.z)).toBe(true);
  });

  it('pathfindSeek routes around a wall with reachedGoal', () => {
    const d = wallSplitRoom();
    const left = gridToWorld(2, 4, 0);
    const right = gridToWorld(10, 4, 0);
    const seek = pathfindSeek(d, left.x, left.z, right.x, right.z);
    expect(seek).not.toBeNull();
    expect(seek!.reachedGoal).toBe(true);
    expect(seek!.path.length).toBeGreaterThan(4);
    const mid = seek!.path[Math.floor(seek!.path.length / 2)]!;
    expect(mid.gz).not.toBe(4);
  });

  it('pathfindSeek uses jump cliff when stairs missing', () => {
    const d = miniCliffAdjacent();
    const lo = gridToWorld(3, 3, 0);
    const hi = gridToWorld(8, 3, STORY_RISE);
    expect(pathfindWalk(d, lo.x, lo.z, hi.x, hi.z)).toBeNull();
    const seek = pathfindSeek(d, lo.x, lo.z, hi.x, hi.z);
    expect(seek).not.toBeNull();
    expect(seek!.reachedGoal).toBe(true);
  });

  it('pathfindSeek approach when fully disconnected', () => {
    const d = miniTwoStory();
    for (const x of [5, 6, 7, 8, 9]) {
      d.tiles[4 * d.width + x] = Tile.Void;
    }
    // Also isolate high from low (no adjacency)
    const lo = gridToWorld(2, 4, 0);
    const hi = gridToWorld(12, 4, STORY_RISE);
    expect(pathfindWalk(d, lo.x, lo.z, hi.x, hi.z)).toBeNull();
    const seek = pathfindSeek(d, lo.x, lo.z, hi.x, hi.z);
    expect(seek).not.toBeNull();
    expect(seek!.reachedGoal).toBe(false);
    const end = seek!.path[seek!.path.length - 1]!;
    expect(end.y).toBeLessThan(STORY_RISE * 0.5);
  });

  it('pathfindWalkPrefer / approach compat wrappers', () => {
    const d = wallSplitRoom();
    const left = gridToWorld(2, 4, 0);
    const right = gridToWorld(10, 4, 0);
    expect(pathfindWalkPrefer(d, left.x, left.z, right.x, right.z)).not.toBeNull();
    expect(pathfindApproach(d, left.x, left.z, right.x, right.z)).not.toBeNull();
  });

  it('advanceWaypointIndex walks the path', () => {
    const wps = [
      { x: 0, y: 0, z: 0, gx: 0, gz: 0 },
      { x: 2, y: 0, z: 0, gx: 1, gz: 0 },
      { x: 4, y: 0, z: 0, gx: 2, gz: 0 },
    ];
    expect(advanceWaypointIndex(wps, 0, 0, 0, 0.6)).toBe(1);
    expect(advanceWaypointIndex(wps, 1.0, 0, 1, 0.6)).toBe(1);
    expect(advanceWaypointIndex(wps, 2.1, 0, 1, 0.6)).toBe(2);
  });
});
