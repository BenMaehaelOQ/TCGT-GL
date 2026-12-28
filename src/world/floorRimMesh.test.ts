import { describe, expect, it } from 'vitest';
import {
  FLOOR_RIM_INSET,
  FLOOR_PAD_CAP_MAX_LEN,
  buildFloorRimStrips,
} from './floorRimMesh';
import { PLAN_TAPER_LEN, pathTaperWeight } from './freePlanPath';
import {
  buildCliffPlanPaths,
  buildVerticalFloorContext,
  cliffMinRise,
} from './shellVertical';
import { buildContinuousFloor } from './arenaFloorMesh';
import {
  CELL_SIZE,
  GRID_H,
  GRID_W,
  HALF_D,
  HALF_W,
  STORY_RISE,
  Tile,
  cellIndex,
} from './dungeonTypes';
import type { DungeonMap } from './dungeonTypes';
import { getMapPalette } from './mapPalette';
import { JOIN_RUN } from './shellJoin';
import { PLAN_PANEL_LEN } from './freePlanPath';

function toyMap(opts: {
  walk: Array<[number, number, number]>;
}): DungeonMap {
  const n = GRID_W * GRID_H;
  const tiles = new Uint8Array(n).fill(Tile.Wall);
  const floorHeights = new Float32Array(n);
  for (const [gx, gz, h] of opts.walk) {
    const i = cellIndex(gx, gz);
    tiles[i] = Tile.Room;
    floorHeights[i] = h;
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
    walkableCount: opts.walk.length,
    storyCount: 1,
    storyRise: 3,
    connectors: [],
  };
}

function stairPadMap(): DungeonMap {
  const walk: Array<[number, number, number]> = [];
  const h = Math.max(STORY_RISE, cliffMinRise() + 0.5);
  for (let gz = 8; gz <= 16; gz++) {
    for (let gx = 8; gx <= 16; gx++) {
      walk.push([gx, gz, 0]);
    }
  }
  for (let gz = 11; gz <= 14; gz++) {
    for (let gx = 10 + (gz - 11); gx <= 14; gx++) {
      const idx = walk.findIndex(([x, z]) => x === gx && z === gz);
      if (idx >= 0) walk[idx] = [gx, gz, h];
      else walk.push([gx, gz, h]);
    }
  }
  return toyMap({ walk });
}

describe('floorRimMesh free-plan rims', () => {
  it('FLOOR_RIM_INSET tracks join run budget', () => {
    expect(FLOOR_RIM_INSET).toBeLessThanOrEqual(JOIN_RUN * 1.4 + 1e-9);
    expect(FLOOR_RIM_INSET).toBeGreaterThan(CELL_SIZE * 0.2);
  });

  it('pathTaperWeight pins open ends and full-width mid', () => {
    const L = 20;
    const T = PLAN_TAPER_LEN;
    expect(pathTaperWeight(0, L, T, false)).toBeCloseTo(0, 5);
    expect(pathTaperWeight(L, L, T, false)).toBeCloseTo(0, 5);
    expect(pathTaperWeight(L * 0.5, L, T, false)).toBeCloseTo(1, 5);
    expect(pathTaperWeight(0, L, T, true)).toBe(1); // closed
  });

  it('pad cap max length is pad-scale not room-scale', () => {
    expect(FLOOR_PAD_CAP_MAX_LEN).toBeGreaterThan(CELL_SIZE * 8);
    expect(FLOOR_PAD_CAP_MAX_LEN).toBeLessThan(CELL_SIZE * 40);
  });

  it('emits rim strips on stair-step high pad', () => {
    const d = stairPadMap();
    const pal = getMapPalette('abyss_tide');
    const ctx = buildVerticalFloorContext(d);
    expect(ctx.paths.length).toBeGreaterThan(0);
    const { meshes, triCount } = buildFloorRimStrips(d, pal, () => null, ctx);
    expect(meshes.length).toBeGreaterThan(0);
    expect(meshes[0]!.name).toBe('arena-floor-rim');
    expect(triCount).toBeGreaterThan(20);
  });

  it('does not paint floor rims on the backside of pure wall lips', () => {
    // Flat room — wall free-plan only, no freefall. Rims may fill INTO walk,
    // but must not dump floor onto void/wall exterior (outward side).
    const walk: Array<[number, number, number]> = [];
    for (let gz = 10; gz <= 14; gz++) {
      for (let gx = 10; gx <= 16; gx++) walk.push([gx, gz, 0]);
    }
    const d = toyMap({ walk });
    // Surround with explicit walls + void outside (toyMap already walls rest)
    const pal = getMapPalette('abyss_tide');
    const { meshes } = buildFloorRimStrips(d, pal, () => null);
    for (const m of meshes) {
      const pos = m.geometry.getAttribute('position');
      let outside = 0;
      let inside = 0;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        const gx = Math.floor((x + HALF_W) / CELL_SIZE);
        const gz = Math.floor((z + HALF_D) / CELL_SIZE);
        if (gx < 0 || gz < 0 || gx >= GRID_W || gz >= GRID_H) {
          outside++;
          continue;
        }
        const t = d.tiles[cellIndex(gx, gz)];
        // Floor rim verts should sit on walk cells, not deep void
        if (t === Tile.Room || t === Tile.Hall) inside++;
        else if (t === Tile.Void) outside++;
      }
      // Allow a few edge verts on wall cells; void backside is the goof
      expect(outside).toBeLessThan(inside * 0.25 + 4);
    }
  });

  it('rim verts leave cell edges (free-plan interior)', () => {
    const d = stairPadMap();
    const pal = getMapPalette('abyss_tide');
    const { meshes } = buildFloorRimStrips(d, pal, () => null);
    expect(meshes.length).toBeGreaterThan(0);
    let freeish = 0;
    let onEdge = 0;
    for (const m of meshes) {
      const pos = m.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        const gx = (pos.getX(i) + HALF_W) / CELL_SIZE;
        const gz = (pos.getZ(i) + HALF_D) / CELL_SIZE;
        const nearV = Math.abs(gx - Math.round(gx)) < 0.08;
        const nearH = Math.abs(gz - Math.round(gz)) < 0.08;
        if (nearV || nearH) onEdge++;
        else freeish++;
      }
    }
    expect(freeish + onEdge).toBeGreaterThan(20);
    expect(freeish).toBeGreaterThan(onEdge * 0.15);
  });

  it('shares path with cliff free-plan panels (midpoints near rim verts)', () => {
    const d = stairPadMap();
    const pal = getMapPalette('abyss_tide');
    const ctx = buildVerticalFloorContext(d);
    const paths = buildCliffPlanPaths(d);
    const { meshes } = buildFloorRimStrips(d, pal, () => null, ctx);
    expect(meshes.length).toBeGreaterThan(0);
    const rimPts: Array<{ x: number; z: number }> = [];
    for (const m of meshes) {
      const pos = m.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        rimPts.push({ x: pos.getX(i), z: pos.getZ(i) });
      }
    }
    let near = 0;
    let total = 0;
    for (const path of paths) {
      for (let i = 0; i < path.panels.length; i++) {
        const p = path.panels[i]!;
        total++;
        let best = Infinity;
        for (const r of rimPts) {
          const d2 = Math.hypot(r.x - p.x, r.z - p.z);
          if (d2 < best) best = d2;
        }
        if (best < PLAN_PANEL_LEN * 1.5) near++;
      }
    }
    expect(total).toBeGreaterThan(8);
    expect(near / total).toBeGreaterThan(0.5);
  });

  it('walk pads emit; freefall cells may skip (cliff owns drop)', () => {
    const d = toyMap({
      walk: [
        [10, 10, 0],
        [11, 10, STORY_RISE],
      ],
    });
    const pal = getMapPalette('abyss_tide');
    const { meshes, triCount } = buildContinuousFloor(d, pal, () => null);
    // At least the flat pads exist (drop cells may be skipped)
    expect(triCount).toBeGreaterThan(0);
    expect(meshes.find((m) => m.name === 'arena-floor')).toBeTruthy();
    void HALF_W;
    void HALF_D;
    void CELL_SIZE;
  });
});
