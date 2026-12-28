/**
 * Training room — fixed 100 m cubic box with stepped walls for movement / jump tests.
 *
 * Enter from char-select via the "Training Room" button (seed phrase `training-room`).
 * Nav raster is a centered walk pad on the ship grid; presentation is box mesh +
 * Rapier Trimesh (same plant contract as hy5).
 *
 * Note: ship grid depth is ~98 m, so the Z face sits just inside the raster edge;
 * mesh collision still covers the full 100 m cube.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  CELL_SIZE,
  GRID_H,
  GRID_W,
  STORY_RISE,
  Tile,
  cellIndex,
  gridToWorld,
  type DungeonMap,
  type Room,
  type VerticalConnector,
} from './dungeonTypes';
import {
  createCliffMaterial,
  createFloorShellMaterial,
  ensureVisibleMeshes,
} from './biomeBlendMaterial';
import type { MapPalette } from './mapPalette';
import { parseSeedInput } from './rng';
import { buildMeshCollisionWorld } from './meshCollision';
import {
  buildMeshAuthoritativeCollision,
  setActiveSurfaceCollision,
  tagArenaCollisionSurfaces,
  COLLISION_SURFACE_KEY,
} from './surfaceCollision';
import { ensureDungeonSpawnsClear } from './spawnClear';
import {
  countArenaTris,
  logArenaBudget,
} from './presentationBudget';

/** Interior cube edge length (m). */
export const TRAINING_ROOM_SIZE_M = 100;
/** Outer wall height (m) — full cube. */
export const TRAINING_ROOM_HEIGHT_M = 100;
/** Char-select / URL seed phrase. */
export const TRAINING_ROOM_SEED_PHRASE = 'training-room';
/** Stable u32 for {@link TRAINING_ROOM_SEED_PHRASE}. */
export const TRAINING_ROOM_SEED = parseSeedInput(TRAINING_ROOM_SEED_PHRASE);

const HALF = TRAINING_ROOM_SIZE_M / 2;
const WALL_T = 0.6;

/** Axis-aligned pad on the floor plane (top at `topY`). */
export type TrainingPad = {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  topY: number;
};

export type TrainingRoomMap = DungeonMap & {
  trainingRoom: true;
  pads: TrainingPad[];
};

export function isTrainingRoomSeed(seed: number): boolean {
  return (seed >>> 0) === TRAINING_ROOM_SEED;
}

export function isTrainingRoomMap(d: DungeonMap): d is TrainingRoomMap {
  return !!(d as TrainingRoomMap).trainingRoom;
}

/** Build jump / walk pads inside the 100 m cube. */
export function buildTrainingPads(): TrainingPad[] {
  const pads: TrainingPad[] = [];

  // North (+Z): walk stairs — 0.9 m rise (under MAX_WALK_STEP_UP), 1.2 m tread
  {
    const rise = 0.9;
    const tread = 1.2;
    const steps = 40; // up to ~36 m
    const halfW = 8;
    for (let i = 0; i < steps; i++) {
      const topY = (i + 1) * rise;
      const maxZ = HALF - i * tread;
      const minZ = maxZ - tread;
      pads.push({
        minX: -halfW,
        maxX: halfW,
        minZ,
        maxZ,
        topY,
      });
    }
  }

  // East (+X): jump ledges — 2.6 m rise (needs jump; apex ~4 m)
  {
    const rise = 2.6;
    const depth = 2.2;
    const steps = 20; // up to ~52 m
    for (let i = 0; i < steps; i++) {
      const topY = (i + 1) * rise;
      pads.push({
        minX: HALF - depth,
        maxX: HALF,
        minZ: -35,
        maxZ: 35,
        topY,
      });
    }
  }

  // West (−X): low precision steps — 0.5 m
  {
    const rise = 0.5;
    const depth = 1.2;
    const steps = 24; // up to ~12 m
    for (let i = 0; i < steps; i++) {
      const topY = (i + 1) * rise;
      pads.push({
        minX: -HALF,
        maxX: -HALF + depth,
        minZ: -25,
        maxZ: 25,
        topY,
      });
    }
  }

  // South (−Z): mid platform + high ledge for jump-down
  pads.push({
    minX: -12,
    maxX: 12,
    minZ: -HALF,
    maxZ: -HALF + 3.5,
    topY: 1.5,
  });
  pads.push({
    minX: -6,
    maxX: 6,
    minZ: -HALF,
    maxZ: -HALF + 2.4,
    topY: 4.0,
  });
  pads.push({
    minX: -4,
    maxX: 4,
    minZ: -HALF,
    maxZ: -HALF + 2.0,
    topY: 8.0,
  });

  // Corner parkour islands (NE / NW)
  for (const sx of [1, -1] as const) {
    pads.push({
      minX: sx * 30 - 4,
      maxX: sx * 30 + 4,
      minZ: 28,
      maxZ: 36,
      topY: 1.2,
    });
    pads.push({
      minX: sx * 30 - 2.5,
      maxX: sx * 30 + 2.5,
      minZ: 29.5,
      maxZ: 34.5,
      topY: 3.5,
    });
    pads.push({
      minX: sx * 30 - 1.5,
      maxX: sx * 30 + 1.5,
      minZ: 30.5,
      maxZ: 33.5,
      topY: 6.5,
    });
  }

  return pads;
}

function padTopAt(pads: readonly TrainingPad[], x: number, z: number): number {
  let y = 0;
  for (const p of pads) {
    if (x >= p.minX && x <= p.maxX && z >= p.minZ && z <= p.maxZ) {
      if (p.topY > y) y = p.topY;
    }
  }
  return y;
}

function insideFloor(x: number, z: number, margin = 0): boolean {
  const m = HALF - margin;
  return x >= -m && x <= m && z >= -m && z <= m;
}

/**
 * Seeded training map. Seed is fixed for the phrase; value is still stored
 * so rebuild / URL parity stays consistent.
 */
export function generateTrainingRoom(
  seed: number = TRAINING_ROOM_SEED
): TrainingRoomMap {
  const s = seed >>> 0 || TRAINING_ROOM_SEED;
  const pads = buildTrainingPads();
  const n = GRID_W * GRID_H;
  const tiles = new Uint8Array(n);
  const floorHeights = new Float32Array(n);
  const supportHeights = new Float32Array(n);
  tiles.fill(Tile.Wall);

  let walkableCount = 0;
  let maxY = 0;

  for (let gz = 0; gz < GRID_H; gz++) {
    for (let gx = 0; gx < GRID_W; gx++) {
      const i = cellIndex(gx, gz);
      const w = gridToWorld(gx, gz, 0);
      if (!insideFloor(w.x, w.z, 0.05)) continue;
      const y = padTopAt(pads, w.x, w.z);
      tiles[i] = Tile.Room;
      floorHeights[i] = y;
      supportHeights[i] = 0;
      walkableCount++;
      if (y > maxY) maxY = y;
    }
  }

  // Spawns on open center floor (not on pads)
  const playerSpawn = { x: -12, y: 0, z: 0 };
  const opponentSpawn = { x: 12, y: 0, z: 0 };
  // Snap Y to pad top (should be 0)
  playerSpawn.y = padTopAt(pads, playerSpawn.x, playerSpawn.z);
  opponentSpawn.y = padTopAt(pads, opponentSpawn.x, opponentSpawn.z);

  const waterCenter = { x: -30, y: 0, z: -30 };
  const fireCenter = { x: 30, y: 0, z: 30 };
  waterCenter.y = padTopAt(pads, waterCenter.x, waterCenter.z);
  fireCenter.y = padTopAt(pads, fireCenter.x, fireCenter.z);

  const rooms: Room[] = [
    {
      id: 0,
      x: Math.floor(GRID_W / 2 - 4),
      z: Math.floor(GRID_H / 2 - 4),
      w: 9,
      h: 9,
      cx: GRID_W / 2,
      cz: GRID_H / 2,
      kind: 'chamber',
      story: 0,
    },
  ];

  const storyCount = Math.max(1, Math.ceil(maxY / STORY_RISE) + 1);
  const connectors: VerticalConnector[] = [];

  return {
    seed: s,
    width: GRID_W,
    height: GRID_H,
    tiles,
    floorHeights,
    supportHeights,
    rooms,
    waterCenter,
    fireCenter,
    playerSpawn,
    opponentSpawn,
    // facing 0 → −Z; −π/2 → +X (toward rival), π/2 → −X
    playerFacing: -Math.PI / 2,
    opponentFacing: Math.PI / 2,
    ritualSites: [waterCenter, fireCenter],
    walkableCount,
    storyCount,
    storyRise: STORY_RISE,
    connectors,
    hasBasement: false,
    trainingRoom: true,
    pads,
  };
}

function boxGeo(
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  d: number
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(cx, cy, cz);
  return g;
}

function mergeOrEmpty(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (!geos.length) {
    const empty = new THREE.BufferGeometry();
    empty.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(new Float32Array(9), 3)
    );
    empty.setIndex([0, 1, 2]);
    return empty;
  }
  const merged = mergeGeometries(geos, false);
  for (const g of geos) g.dispose();
  if (!merged) {
    throw new Error('trainingRoom: mergeGeometries failed');
  }
  merged.computeVertexNormals();
  merged.computeBoundingSphere();
  return merged;
}

function paintMesh(
  mesh: THREE.Mesh,
  mat: THREE.Material,
  name: string,
  receiveShadow: boolean
): void {
  mesh.material = mat;
  mesh.name = name;
  mesh.castShadow = false;
  mesh.receiveShadow = receiveShadow;
  mesh.frustumCulled = true;
  mesh.userData.collidable = false;
  mesh.userData.trainingRoom = true;
  mesh.userData.losShell = true;
}

export type TrainingArenaDeps = {
  loadAlbedo: (url: string | undefined) => THREE.Texture | null;
  addShrineBeacon: (
    root: THREE.Group,
    pos: { x: number; y: number; z: number },
    color: number,
    kind: 'water' | 'fire'
  ) => void;
  addSpawnRing: (
    root: THREE.Group,
    pos: { x: number; y: number; z: number },
    color: number
  ) => void;
};

/**
 * Box floor + outer walls + solid pads. Mesh-authoritative collision.
 */
export function buildTrainingRoomArena(
  dungeon: TrainingRoomMap,
  pal: MapPalette,
  deps: TrainingArenaDeps
): THREE.Group {
  const floorGeos: THREE.BufferGeometry[] = [];
  const wallGeos: THREE.BufferGeometry[] = [];

  // Floor slab (slight thickness under y=0 so plant has a real face)
  const floorThick = 0.35;
  floorGeos.push(
    boxGeo(0, -floorThick / 2, 0, TRAINING_ROOM_SIZE_M, floorThick, TRAINING_ROOM_SIZE_M)
  );

  // Outer walls — full cube height, outside the walk pad
  const H = TRAINING_ROOM_HEIGHT_M;
  const wallCy = H / 2;
  const outer = TRAINING_ROOM_SIZE_M + WALL_T;
  // +Z / −Z
  wallGeos.push(boxGeo(0, wallCy, HALF + WALL_T / 2, outer, H, WALL_T));
  wallGeos.push(boxGeo(0, wallCy, -(HALF + WALL_T / 2), outer, H, WALL_T));
  // +X / −X
  wallGeos.push(boxGeo(HALF + WALL_T / 2, wallCy, 0, WALL_T, H, TRAINING_ROOM_SIZE_M));
  wallGeos.push(boxGeo(-(HALF + WALL_T / 2), wallCy, 0, WALL_T, H, TRAINING_ROOM_SIZE_M));

  // Solid pads (plant on tops; sides block via floor group + lateral FLOOR|WALL)
  for (const p of dungeon.pads) {
    const w = p.maxX - p.minX;
    const d = p.maxZ - p.minZ;
    if (!(w > 1e-3) || !(d > 1e-3) || !(p.topY > 1e-3)) continue;
    const cx = (p.minX + p.maxX) / 2;
    const cz = (p.minZ + p.maxZ) / 2;
    floorGeos.push(boxGeo(cx, p.topY / 2, cz, w, p.topY, d));
  }

  const floorGeo = mergeOrEmpty(floorGeos);
  const wallGeo = mergeOrEmpty(wallGeos);

  const root = new THREE.Group();
  root.name = 'arena';
  root.userData.mapPaletteId = pal.id;
  root.userData.worldMode = 'training';
  root.userData.trainingRoom = true;

  let floorMat: THREE.Material;
  let wallMat: THREE.Material;
  if (typeof document !== 'undefined') {
    floorMat = createFloorShellMaterial(deps.loadAlbedo, pal, Tile);
    floorMat.side = THREE.DoubleSide;
    wallMat = createCliffMaterial(deps.loadAlbedo, pal, { preferWall: true });
    wallMat.side = THREE.DoubleSide;
  } else {
    floorMat = new THREE.MeshLambertMaterial({
      color: 0x7a8a70,
      emissive: 0x2a3828,
      emissiveIntensity: 0.48,
      side: THREE.DoubleSide,
    });
    wallMat = new THREE.MeshLambertMaterial({
      color: 0x8a8070,
      emissive: 0x3a342c,
      emissiveIntensity: 0.45,
      side: THREE.DoubleSide,
    });
  }

  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  const wallMesh = new THREE.Mesh(wallGeo, wallMat);
  paintMesh(floorMesh, floorMat, 'training-arena-floor', true);
  paintMesh(wallMesh, wallMat, 'training-arena-wall', true);
  root.add(floorMesh);
  root.add(wallMesh);

  // Collision twins (not in scene graph) — clone geos so dispose is independent
  const collFloor = new THREE.Mesh(floorGeo.clone(), floorMat);
  const collWall = new THREE.Mesh(wallGeo.clone(), wallMat);
  for (const m of [collFloor, collWall]) {
    m.visible = false;
    m.castShadow = false;
    m.receiveShadow = false;
    m.frustumCulled = false;
    m.userData.collidable = true;
    m.userData[COLLISION_SURFACE_KEY] = 'shell';
    m.userData.trainingCollision = true;
  }
  collFloor.name = 'training-collision-floor';
  collWall.name = 'training-collision-wall';
  root.userData.trainingCollisionFloorMesh = collFloor;
  root.userData.trainingCollisionWallMesh = collWall;
  // Reuse hy5 dispose keys so shellBuild.disposeArenaMesh frees twins
  root.userData.hy5CollisionFloorMesh = collFloor;
  root.userData.hy5CollisionWallMesh = collWall;

  tagArenaCollisionSurfaces(root);
  // Also tag training visual names
  floorMesh.userData[COLLISION_SURFACE_KEY] = 'floor';
  wallMesh.userData[COLLISION_SURFACE_KEY] = 'wall';

  const meshWorld = buildMeshCollisionWorld(collFloor, collWall);
  setActiveSurfaceCollision(buildMeshAuthoritativeCollision(meshWorld));
  ensureDungeonSpawnsClear(dungeon, meshWorld);

  deps.addShrineBeacon(
    root,
    dungeon.waterCenter,
    pal.accents.shrineWater,
    'water'
  );
  deps.addShrineBeacon(
    root,
    dungeon.fireCenter,
    pal.accents.shrineFire,
    'fire'
  );
  deps.addSpawnRing(root, dungeon.playerSpawn, pal.accents.spawnPlayer);
  deps.addSpawnRing(root, dungeon.opponentSpawn, pal.accents.spawnRival);

  ensureVisibleMeshes(root);
  logArenaBudget(countArenaTris(root), {
    seed: dungeon.seed,
    paletteId: pal.id,
  });

  return root;
}

/** Grid span used by the 20 m pad (cells). */
export function trainingRoomCellSpan(): number {
  return Math.ceil(TRAINING_ROOM_SIZE_M / CELL_SIZE);
}
