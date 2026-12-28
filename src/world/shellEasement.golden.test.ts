/**
 * Contract goldens — vault/Project/shell-contract-v0.22.md
 * Keep short. Fail the build if knobs or pipelines drift.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { generateDungeon } from './DungeonGenerator';
import { buildContinuousFloor } from './arenaFloorMesh';
import { buildWallLoopMesh } from './shellPaths';
import {
  FLOOR_SHELL_CLIP,
  JOIN_FILL_RUN,
  JOIN_POW,
  JOIN_RISE,
  JOIN_RUN,
  assertShellContract,
} from './shellContract';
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
import { getMapPalette } from './mapPalette';

function toyMap(
  walk: Array<[number, number, number]>,
  digSupport = false
): DungeonMap {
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
    walkableCount: walk.length,
    storyCount: 1,
    storyRise: STORY_RISE,
    connectors: [],
  };
  if (digSupport) d.supportHeights = new Float32Array(n);
  return d;
}

function collectVerts(geo: THREE.BufferGeometry) {
  const pos = geo.getAttribute('position');
  const out: Array<{ x: number; y: number; z: number }> = [];
  for (let i = 0; i < pos.count; i++) {
    out.push({ x: pos.getX(i), y: pos.getY(i), z: pos.getZ(i) });
  }
  return out;
}

describe('shell contract v0.22', () => {
  it('knobs: 1×1×u^5 freeze', () => {
    assertShellContract();
    expect(JOIN_RISE).toBe(1);
    expect(JOIN_RUN).toBe(1);
    expect(JOIN_POW).toBe(5);
    expect(JOIN_FILL_RUN).toBe(JOIN_RUN);
    expect(FLOOR_SHELL_CLIP).toBe(JOIN_RUN);
  });

  it('wall path emits 1×1 floor skirt + vertical face to WALL_HEIGHT', () => {
    const walk: Array<[number, number, number]> = [];
    for (let gz = 8; gz <= 14; gz++) {
      for (let gx = 8; gx <= 14; gx++) walk.push([gx, gz, 0]);
    }
    const d = toyMap(walk);
    const { geometry } = buildWallLoopMesh(d, new THREE.MeshLambertMaterial());
    expect(geometry).not.toBeNull();
    const verts = collectVerts(geometry!);
    let atA = 0;
    let nearB = 0;
    let atWallTop = 0;
    for (const v of verts) {
      if (Math.abs(v.y - JOIN_RISE) < 0.08) atA++;
      if (v.y <= 0.05 && v.y >= -0.02) nearB++;
      if (v.y > 3.0) atWallTop++; // WALL_HEIGHT ≈ 3.6
    }
    expect(atA).toBeGreaterThan(8);
    expect(nearB).toBeGreaterThan(8);
    expect(atWallTop).toBeGreaterThan(8);
  });

  it('cliff path emits dual A + freefall face', () => {
    const d = toyMap(
      [
        [10, 10, 0],
        [11, 10, 0],
        [12, 10, 0],
        [10, 11, STORY_RISE],
        [11, 11, STORY_RISE],
        [12, 11, STORY_RISE],
        [10, 12, STORY_RISE],
        [11, 12, STORY_RISE],
        [12, 12, STORY_RISE],
      ],
      true
    );
    const { geometry } = buildWallLoopMesh(d, new THREE.MeshLambertMaterial());
    expect(geometry).not.toBeNull();
    const verts = collectVerts(geometry!);
    let lowA = 0;
    let highA = 0;
    let midFace = 0;
    for (const v of verts) {
      if (Math.abs(v.y - JOIN_RISE) < 0.12) lowA++;
      if (Math.abs(v.y - (STORY_RISE - JOIN_RISE)) < 0.12) highA++;
      if (v.y > JOIN_RISE + 0.15 && v.y < STORY_RISE - JOIN_RISE - 0.15) {
        midFace++;
      }
    }
    expect(lowA).toBeGreaterThan(6);
    expect(highA).toBeGreaterThan(6);
    expect(midFace).toBeGreaterThan(10);
  });

  it('floor: walk pads reach room centers', () => {
    const walk: Array<[number, number, number]> = [];
    for (let gz = 8; gz <= 14; gz++) {
      for (let gx = 8; gx <= 14; gx++) walk.push([gx, gz, 0]);
    }
    const d = toyMap(walk);
    const pal = getMapPalette('abyss_tide');
    const { meshes, triCount } = buildContinuousFloor(d, pal, () => null);
    expect(triCount).toBeGreaterThan(20);
    const cx = -HALF_W + (11 + 0.5) * CELL_SIZE;
    const cz = -HALF_D + (11 + 0.5) * CELL_SIZE;
    let near = 0;
    for (const m of meshes) {
      const pos = m.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        // Pad corners sit ~PAD_HALF·√2 from center (~1.63m); use cell radius
        if (Math.hypot(pos.getX(i) - cx, pos.getZ(i) - cz) < CELL_SIZE) near++;
      }
    }
    expect(near).toBeGreaterThan(0);
  });

  it(
    'gen seeds: shell + walk pads without empty arena',
    () => {
      for (const seed of [1, 42]) {
        const d = generateDungeon(seed);
        const { geometry } = buildWallLoopMesh(
          d,
          new THREE.MeshLambertMaterial()
        );
        expect(geometry, `seed ${seed} shell`).not.toBeNull();
        expect(geometry!.getAttribute('position').count).toBeGreaterThan(50);
        const pal = getMapPalette('abyss_tide');
        const { triCount } = buildContinuousFloor(d, pal, () => null);
        expect(triCount, `seed ${seed} floor`).toBeGreaterThan(20);
      }
    },
    60_000
  );
});
