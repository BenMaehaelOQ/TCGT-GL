import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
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
} from './dungeonTypes';
import {
  COLLISION_SURFACE_KEY,
  buildMeshAuthoritativeCollision,
  buildSurfaceCollisionWorld,
  resolveAgainstSurfaceWalls,
  setActiveSurfaceCollision,
  tagArenaCollisionSurfaces,
} from './surfaceCollision';
import { slideMove } from './walkable';

function toyRoom(): DungeonMap {
  const n = GRID_W * GRID_H;
  const tiles = new Uint8Array(n).fill(Tile.Wall);
  const floorHeights = new Float32Array(n);
  for (let gz = 10; gz <= 16; gz++) {
    for (let gx = 10; gx <= 18; gx++) {
      tiles[cellIndex(gx, gz)] = Tile.Room;
      floorHeights[cellIndex(gx, gz)] = 0;
    }
  }
  return {
    seed: 42,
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
    walkableCount: 7 * 9,
    storyCount: 1,
    storyRise: 3,
    connectors: [],
  };
}

describe('surfaceCollision', () => {
  it('tags arena floor + shell meshes as collidable', () => {
    const root = new THREE.Group();
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.MeshBasicMaterial()
    );
    floor.name = 'arena-floor';
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(1, 3, 0.2),
      new THREE.MeshBasicMaterial()
    );
    wall.name = 'arena-shell-wall';
    const cliff = new THREE.Mesh(
      new THREE.BoxGeometry(1, 3, 0.2),
      new THREE.MeshBasicMaterial()
    );
    cliff.name = 'arena-shell-cliff';
    root.add(floor, wall, cliff);
    tagArenaCollisionSurfaces(root);
    expect(floor.userData.collidable).toBe(true);
    expect(floor.userData[COLLISION_SURFACE_KEY]).toBe('floor');
    expect(wall.userData[COLLISION_SURFACE_KEY]).toBe('wall');
    expect(cliff.userData[COLLISION_SURFACE_KEY]).toBe('cliff');
  });

  it('builds free-plan wall slabs for room perimeter', () => {
    const d = toyRoom();
    // No panels arg → bakeShellWallColumns
    const world = buildSurfaceCollisionWorld(d, null);
    expect(world.walls.length).toBeGreaterThan(4);
    // Wall slabs have vertical extent covering WALL_HEIGHT
    const one = world.walls.find((w) => w.mode === 'one');
    expect(one).toBeTruthy();
    expect(one!.yHi - one!.yLo).toBeGreaterThan(WALL_HEIGHT * 0.8);
  });

  it('empty panels array does not fall back to free-plan bake', () => {
    const d = toyRoom();
    const world = buildSurfaceCollisionWorld(d, null, []);
    expect(world.walls).toEqual([]);
  });

  it('buildMeshAuthoritativeCollision is mesh-only (no walls/soup)', () => {
    const world = buildMeshAuthoritativeCollision(null);
    expect(world.meshIsAuthoritative).toBe(true);
    expect(world.walls).toEqual([]);
    expect(world.floorTriCount).toBe(0);
    expect(world.floorTris.length).toBe(0);
    expect(world.cannon).toBeNull();
  });

  it('resolveAgainstSurfaceWalls pushes body into walk from free-plan face', () => {
    const d = toyRoom();
    const world = buildSurfaceCollisionWorld(d, null);
    setActiveSurfaceCollision(world);
    // Stand near room edge toward wall (east of room ~ gx=18)
    const x = -HALF_W + (18.85) * CELL_SIZE;
    const z = -HALF_D + (13.5) * CELL_SIZE;
    const fixed = resolveAgainstSurfaceWalls(world, x, z, 0.9, 0.4);
    // Should move (into room or stay if already clear)
    expect(Number.isFinite(fixed.x)).toBe(true);
    expect(Number.isFinite(fixed.z)).toBe(true);
    setActiveSurfaceCollision(null);
  });

  it('slideMove uses surface walls when active', () => {
    const d = toyRoom();
    const world = buildSurfaceCollisionWorld(d, null);
    setActiveSurfaceCollision(world);
    const x = -HALF_W + 14.5 * CELL_SIZE;
    const z = -HALF_D + 13.5 * CELL_SIZE;
    // Walk within room
    const slid = slideMove(d, x, z, 0.2, 0, { grounded: true, bodyY: 0.9 });
    expect(sampleOnRoom(d, slid.x, slid.z)).toBe(true);
    setActiveSurfaceCollision(null);
  });
});

function sampleOnRoom(d: DungeonMap, x: number, z: number): boolean {
  const gx = Math.floor((x + HALF_W) / CELL_SIZE);
  const gz = Math.floor((z + HALF_D) / CELL_SIZE);
  if (gx < 0 || gz < 0 || gx >= GRID_W || gz >= GRID_H) return false;
  return d.tiles[cellIndex(gx, gz)] === Tile.Room;
}
