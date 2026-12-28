/**
 * Ship arena present — pure hy5 continuous mesh.
 *
 * Visual: floor grass/dirt + wall rock (split meshes).
 * Collision: Rapier Trimesh (floors + walls) — matches playable surface.
 * Clutter: seed-stable flora + structure props.
 * Skybox/fog/lights: DungeonSession → applyMapPaletteToScene.
 */
import * as THREE from 'three';
import { buildUnifiedHy5Mesh } from '../dungeonHy5/mesh/build';
import type { THREE_NS } from '../dungeonHy5/mesh/three';
import type { Hy5ShipMap } from '../dungeonHy5/ship';
import type { DungeonMap } from './dungeonTypes';
import { Tile } from './dungeonTypes';
import {
  createCliffMaterial,
  createFloorShellMaterial,
  ensureVisibleMeshes,
} from './biomeBlendMaterial';
import type { MapPalette } from './mapPalette';
import { placeStructures } from './placeStructures';
import {
  countArenaTris,
  logArenaBudget,
} from './presentationBudget';
import { buildMeshCollisionWorld } from './meshCollision';
import { ensureDungeonSpawnsClear } from './spawnClear';
import {
  buildMeshAuthoritativeCollision,
  setActiveSurfaceCollision,
  tagArenaCollisionSurfaces,
  COLLISION_SURFACE_KEY,
} from './surfaceCollision';

export type Hy5ArenaDeps = {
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
  scatterFlora: (
    root: THREE.Group,
    dungeon: DungeonMap,
    pal: MapPalette
  ) => void;
};

function paintShellMesh(
  mesh: THREE.Mesh,
  mat: THREE.Material,
  name: string,
  receiveShadow: boolean
): void {
  const oldMat = mesh.material;
  if (oldMat && !Array.isArray(oldMat)) (oldMat as THREE.Material).dispose?.();
  mesh.material = mat;
  mesh.name = name;
  mesh.castShadow = false;
  mesh.receiveShadow = receiveShadow;
  // Cull when off-screen (was false = full shell every frame → GPU tax)
  mesh.frustumCulled = true;
  mesh.userData.hy5Unified = true;
  mesh.userData.losShell = true;
  mesh.userData.collidable = false;
  const geo = mesh.geometry as THREE.BufferGeometry;
  if (geo && !geo.boundingSphere) geo.computeBoundingSphere();
}

export function buildHy5Arena(
  dungeon: Hy5ShipMap,
  pal: MapPalette,
  deps: Hy5ArenaDeps
): THREE.Group | null {
  const result = buildUnifiedHy5Mesh(
    dungeon.hy5,
    THREE as unknown as THREE_NS
  );
  if (
    !result?.floorMesh ||
    !result?.wallMesh ||
    !result.collisionFloorMesh ||
    !result.collisionWallMesh
  ) {
    return null;
  }

  const root = new THREE.Group();
  root.name = 'arena';
  root.userData.mapPaletteId = pal.id;
  root.userData.worldMode = 'hy5';
  root.userData.hy5Present = true;
  root.userData.hy5CollisionTriCount = result.collisionTriCount;
  root.userData.hy5VisualTriCount = result.triCount;

  const floorMesh = result.floorMesh as unknown as THREE.Mesh;
  const wallMesh = result.wallMesh as unknown as THREE.Mesh;
  const collFloors = result.collisionFloorMesh as unknown as THREE.Mesh;
  const collWalls = result.collisionWallMesh as unknown as THREE.Mesh;
  const collMesh = result.collisionMesh as unknown as THREE.Mesh;

  if (typeof document !== 'undefined') {
    const floorMat = createFloorShellMaterial(deps.loadAlbedo, pal, Tile);
    floorMat.side = THREE.DoubleSide;
    floorMat.polygonOffset = true;
    floorMat.polygonOffsetFactor = 1;
    floorMat.polygonOffsetUnits = 1;

    const wallMat = createCliffMaterial(deps.loadAlbedo, pal, {
      preferWall: true,
    });
    wallMat.side = THREE.DoubleSide;
    wallMat.polygonOffset = true;
    wallMat.polygonOffsetFactor = 1;
    wallMat.polygonOffsetUnits = 1;

    paintShellMesh(floorMesh, floorMat, 'hy5-arena-floor', true);
    paintShellMesh(wallMesh, wallMat, 'hy5-arena', true);
  } else {
    paintShellMesh(
      floorMesh,
      new THREE.MeshLambertMaterial({
        color: 0x7a8a70,
        emissive: 0x2a3828,
        emissiveIntensity: 0.48,
        side: THREE.DoubleSide,
      }),
      'hy5-arena-floor',
      true
    );
    paintShellMesh(
      wallMesh,
      new THREE.MeshLambertMaterial({
        color: 0x8a8070,
        emissive: 0x3a342c,
        emissiveIntensity: 0.45,
        side: THREE.DoubleSide,
      }),
      'hy5-arena',
      true
    );
  }
  root.add(floorMesh);
  root.add(wallMesh);

  // Collision twins: NOT in the scene graph. Plant = floors, lateral = walls.
  for (const m of [collFloors, collWalls, collMesh]) {
    m.visible = false;
    m.castShadow = false;
    m.receiveShadow = false;
    m.frustumCulled = false;
    m.userData.collidable = true;
    m.userData[COLLISION_SURFACE_KEY] = 'shell';
    m.userData.hy5Collision = true;
  }
  collFloors.name = 'hy5-collision-floor';
  collWalls.name = 'hy5-collision-wall';
  collMesh.name = 'hy5-collision';
  root.userData.hy5CollisionMesh = collMesh;
  root.userData.hy5CollisionFloorMesh = collFloors;
  root.userData.hy5CollisionWallMesh = collWalls;

  // Collision first so spawns can clear wall thickness / endcap plugs.
  tagArenaCollisionSurfaces(root);
  const meshWorld = buildMeshCollisionWorld(collFloors, collWalls);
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

  // Seed-stable floor clutter (props do not cast shadows — fighters only)
  deps.scatterFlora(root, dungeon, pal);
  placeStructures(root, dungeon, pal);
  ensureVisibleMeshes(root);

  logArenaBudget(countArenaTris(root), {
    seed: dungeon.seed,
    paletteId: pal.id,
  });
  return root;
}
