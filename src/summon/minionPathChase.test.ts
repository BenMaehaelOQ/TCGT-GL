import { describe, expect, it } from 'vitest';
import {
  emptyMinionPathState,
  goalKeyOf,
  shouldCommitMinionJump,
  stepMinionPathChase,
} from './minionPathChase';
import { Tile, type DungeonMap } from '../world/dungeonTypes';
import { MAX_WALK_STEP_UP } from '../world/dungeonTypes';
import { jumpApexHeight } from '../world/heightJump';

function openDungeon(w = 16, h = 16): DungeonMap {
  const n = w * h;
  const tiles = new Uint8Array(n);
  const floorHeights = new Float32Array(n);
  tiles.fill(Tile.Room);
  return {
    seed: 1,
    width: w,
    height: h,
    tiles,
    floorHeights,
    rooms: [],
    waterCenter: { x: 0, y: 0, z: 0 },
    fireCenter: { x: 0, y: 0, z: 0 },
    playerSpawn: { x: 1, y: 0, z: 1 },
    enemySpawn: { x: 10, y: 0, z: 10 },
    storyCount: 1,
    connectors: [],
  } as unknown as DungeonMap;
}

describe('minionPathChase', () => {
  it('beesline without dungeon', () => {
    const path = emptyMinionPathState();
    const r = stepMinionPathChase({
      x: 0,
      z: 0,
      y: 0,
      goalX: 10,
      goalZ: 0,
      moveSpeed: 5,
      stopRadius: 1.5,
      dt: 0.2,
      dungeon: null,
      path,
    });
    expect(r.x).toBeGreaterThan(0);
    expect(r.usedPath).toBe(false);
    expect(r.moving).toBe(true);
  });

  it('arrives inside stop radius', () => {
    const path = emptyMinionPathState();
    const r = stepMinionPathChase({
      x: 0,
      z: 0,
      y: 0,
      goalX: 0.5,
      goalZ: 0,
      moveSpeed: 5,
      stopRadius: 1.5,
      dt: 0.2,
      dungeon: null,
      path,
    });
    expect(r.arrived).toBe(true);
    expect(r.moving).toBe(false);
  });

  it('repath CD blocks goal hop (no pathfind mash)', () => {
    const d = openDungeon();
    const path = emptyMinionPathState();
    // Seed as if we already pathfinded for goal (30,2)
    const key0 = goalKeyOf(30, 2);
    const wps = [
      { x: 5, y: 0, z: 2, gx: 2, gz: 1 },
      { x: 10, y: 0, z: 2, gx: 4, gz: 1 },
      { x: 20, y: 0, z: 2, gx: 8, gz: 1 },
    ];
    path.waypoints = wps;
    path.goalKey = key0;
    path.repathCd = 0.85;
    path.index = 0;

    const newGoalX = 30 + 12;
    expect(goalKeyOf(newGoalX, 2)).not.toBe(key0);

    stepMinionPathChase({
      x: 4,
      z: 2,
      y: 0,
      goalX: newGoalX,
      goalZ: 2,
      moveSpeed: 4,
      stopRadius: 1,
      dt: 0.05,
      dungeon: d,
      path,
    });
    // CD hot → keep last pathfind key + same waypoints ref
    expect(path.goalKey).toBe(key0);
    expect(path.waypoints).toBe(wps);
    expect(path.repathCd).toBeGreaterThan(0);
  });

  it('repaths after CD when goal moved', () => {
    const d = openDungeon();
    const path = emptyMinionPathState();
    path.waypoints = [{ x: 5, y: 0, z: 2, gx: 2, gz: 1 }];
    path.goalKey = goalKeyOf(20, 2);
    path.repathCd = 0;
    path.stuckT = 0;

    const newGoalX = 20 + 15;
    stepMinionPathChase({
      x: 3,
      z: 2,
      y: 0,
      goalX: newGoalX,
      goalZ: 2,
      moveSpeed: 4,
      stopRadius: 1,
      dt: 0.05,
      dungeon: d,
      path,
    });
    expect(path.goalKey).toBe(goalKeyOf(newGoalX, 2));
    expect(path.repathCd).toBeGreaterThan(0);
  });

  it('shouldCommitMinionJump for height edges', () => {
    expect(shouldCommitMinionJump(0, MAX_WALK_STEP_UP * 0.5)).toBe(false);
    const up = MAX_WALK_STEP_UP + 0.5;
    if (up <= jumpApexHeight() + 0.08) {
      expect(shouldCommitMinionJump(0, up)).toBe(true);
    }
    expect(shouldCommitMinionJump(3, 0)).toBe(true); // drop
  });

  it('does not repath while airborne', () => {
    const d = openDungeon();
    const path = emptyMinionPathState();
    path.airborne = true;
    path.vy = 5;
    path.goalKey = 'old';
    path.waypoints = [
      { x: 4, y: 0, z: 2, gx: 1, gz: 1 },
      { x: 8, y: 0, z: 2, gx: 2, gz: 1 },
    ];
    path.repathCd = 0;
    stepMinionPathChase({
      x: 3,
      z: 2,
      y: 1,
      goalX: 40,
      goalZ: 2,
      moveSpeed: 5,
      stopRadius: 1,
      dt: 0.1,
      dungeon: d,
      path,
    });
    expect(path.goalKey).toBe('old');
    expect(path.waypoints?.length).toBe(2);
  });
});
