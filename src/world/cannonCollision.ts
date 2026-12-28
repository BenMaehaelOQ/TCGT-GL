/**
 * @deprecated Re-exports from meshCollision (Rapier backend).
 * Prefer importing from `./meshCollision` directly.
 */
export {
  MESH_GROUP_FLOOR as CANNON_GROUP_FLOOR,
  MESH_GROUP_WALL as CANNON_GROUP_WALL,
  initMeshCollision,
  isMeshCollisionReady,
  buildMeshCollisionWorld as buildCannonMeshWorld,
  disposeMeshCollisionWorld,
  meshRaycast as cannonRaycast,
  meshSampleFloorY as cannonSampleFloorY,
  meshCanOccupy as cannonCanOccupy,
  meshLateralBlocked as cannonLateralBlocked,
  meshResolveLateral as cannonResolveLateral,
  meshSampleCeilingY as cannonSampleCeilingY,
  meshSlideMove as cannonSlideMove,
  canLandOnWallTop,
  wallPlantCastUseful,
  type MeshCollisionWorld as CannonMeshWorld,
  type PlantSampleOpts,
} from './meshCollision';

export {
  meshSampleFloorYDisk,
  meshSupportWithinStep,
  resolveFeetAndHead,
  snapYToward,
  MESH_HEAD_HEIGHT,
  MESH_FEET_DISK_R,
  MESH_STEP_BUDGET,
  MESH_GROUND_STICK,
  MESH_MAX_Y_SNAP,
  MESH_AIR_LAND_BAND,
} from './meshVertical';
