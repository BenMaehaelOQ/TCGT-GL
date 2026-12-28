/**
 * Hard-fail baseline — offline mapGen + free-plan shell only.
 * Ship is hy5 (mapGen not on game path). Soft regressions not allowed.
 */
import { describe, expect, it } from 'vitest';
import { makeShellBucket } from '../shellMesh';
import { extrudeAlongWallFreePlan } from '../shellPaths';
import { appendWalkPadFloorToShell } from '../shellFloorPads';
import { generateMapGenDungeon } from './generate';
import {
  BASELINE,
  BASELINE_SEEDS,
  assertBaselineKnobs,
  assertTopologyBaseline,
  auditTopologyBaseline,
} from './baseline';
import {
  assertPresentationGeometry,
  auditPresentationGeometry,
  countDoubleLayeredWalls,
  countWalkCentersCovered,
} from './geometryAudit';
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
} from '../dungeonTypes';

function toyFlatRoom(): DungeonMap {
  const n = GRID_W * GRID_H;
  const tiles = new Uint8Array(n).fill(Tile.Void);
  const floorHeights = new Float32Array(n);
  for (let gz = 10; gz <= 16; gz++) {
    for (let gx = 10; gx <= 16; gx++) {
      tiles[cellIndex(gx, gz)] = Tile.Room;
      floorHeights[cellIndex(gx, gz)] = 0;
    }
  }
  for (let gz = 9; gz <= 17; gz++) {
    for (let gx = 9; gx <= 17; gx++) {
      const i = cellIndex(gx, gz);
      if (tiles[i] === Tile.Void) {
        tiles[i] = Tile.Wall;
        floorHeights[i] = 0;
      }
    }
  }
  return {
    seed: 0,
    width: GRID_W,
    height: GRID_H,
    tiles,
    floorHeights,
    rooms: [{ id: 0, x: 10, z: 10, w: 7, h: 7, cx: 13, cz: 13, kind: 'clearing', story: 0 }],
    waterCenter: { x: 0, y: 0, z: 0 },
    fireCenter: { x: 0, y: 0, z: 0 },
    playerSpawn: {
      x: -HALF_W + 13.5 * CELL_SIZE,
      y: 0,
      z: -HALF_D + 13.5 * CELL_SIZE,
    },
    opponentSpawn: {
      x: -HALF_W + 14.5 * CELL_SIZE,
      y: 0,
      z: -HALF_D + 14.5 * CELL_SIZE,
    },
    playerFacing: 0,
    opponentFacing: 0,
    ritualSites: [],
    walkableCount: 49,
    storyCount: 1,
    storyRise: STORY_RISE,
    connectors: [],
  };
}

function buildShell(d: DungeonMap) {
  const wall = makeShellBucket();
  const cliff = makeShellBucket();
  extrudeAlongWallFreePlan(d, { wall, cliff });
  appendWalkPadFloorToShell(d, wall);
  return { wall, cliff };
}

describe('mapGen baseline knobs (reverse-engineered freeze)', () => {
  it('story/slope knobs match ship baseline', () => {
    expect(() => assertBaselineKnobs()).not.toThrow();
  });
});

describe('mapGen topology baseline (hard fail)', () => {
  for (const seed of BASELINE_SEEDS) {
    it(`seed ${seed}: topology meets ship floors`, () => {
      const d = generateMapGenDungeon(seed);
      const r = assertTopologyBaseline(d);
      expect(r.walkable).toBeGreaterThanOrEqual(BASELINE.minWalkable);
      expect(r.shipOk).toBe(true);
    });
  }
});

describe('presentation geometry baseline (hard fail)', () => {
  for (const seed of BASELINE_SEEDS) {
    it(
      `seed ${seed}: no missing geometry, no double walls`,
      () => {
        const d = generateMapGenDungeon(seed);
        assertTopologyBaseline(d);
        const { wall, cliff } = buildShell(d);
        const r = assertPresentationGeometry(d, wall, cliff);
        expect(r.walkCenterCoverage).toBeGreaterThanOrEqual(
          BASELINE.minWalkCenterCoverage
        );
        expect(r.doubleWallPairs).toBeLessThanOrEqual(
          BASELINE.maxDoubleWallPairs
        );
        expect(r.wallTris).toBeGreaterThanOrEqual(BASELINE.minWallTris);
      },
      60_000
    );
  }
});

describe('geometry audit sensors (synthetic hard fails)', () => {
  it('detects missing floor pads when walk pads not built', () => {
    const d = toyFlatRoom();
    const wall = makeShellBucket();
    const cliff = makeShellBucket();
    // walls only — no pads
    extrudeAlongWallFreePlan(d, { wall, cliff });
    const cover = countWalkCentersCovered(d, wall);
    expect(cover.covered / Math.max(1, cover.total)).toBeLessThan(0.5);
    const audit = auditPresentationGeometry(d, wall, cliff);
    expect(audit.violations.some((v) => v.includes('missing floor'))).toBe(
      true
    );
    expect(() => assertPresentationGeometry(d, wall, cliff)).toThrow(
      /missing floor|missing wall/
    );
  });

  it('detects double-layered coplanar wall sheets', () => {
    const wall = makeShellBucket();
    // Two identical vertical quads stacked (double wall)
    const pushQuad = (ox: number) => {
      const base = wall.positions.length / 3;
      // unit quad in YZ at x=ox
      wall.positions.push(
        ox,
        0,
        0,
        ox,
        3,
        0,
        ox,
        3,
        2.4,
        ox,
        0,
        2.4
      );
      wall.uvs.push(0, 0, 0, 1, 1, 1, 1, 0);
      wall.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    // Same plan bin, twice
    for (let k = 0; k < 8; k++) pushQuad(0);
    for (let k = 0; k < 8; k++) pushQuad(0.02); // nearly coplanar second sheet
    const dbl = countDoubleLayeredWalls(wall, { planEps: 0.12 });
    expect(dbl.pairs).toBeGreaterThan(0);
  });

  it('auditTopologyBaseline flags single-story toy as shipOk fail', () => {
    const d = toyFlatRoom();
    const r = auditTopologyBaseline(d);
    expect(r.violations.length).toBeGreaterThan(0);
  });
});
