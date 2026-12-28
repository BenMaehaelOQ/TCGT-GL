/**
 * Rapier mesh collision — exact visual floor + wall Trimeshes.
 *
 * Every face is solid:
 * - Plant prefers floors, then nearby wall tops (body-height gate).
 * - Lateral hits walls **and** steep floor rims / free ends (full shell).
 * - Ceiling casts use both groups.
 *
 * Single-mesh callers (unit tests / legacy) register one collider for both roles.
 *
 * Call {@link initMeshCollision} once before building any world (WASM).
 */
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { meshSupportWithinStep } from './meshVertical';

/** Collision filter bit: plant rays / floor group. */
export const MESH_GROUP_FLOOR = 0x0001;
/** Collision filter bit: lateral / wall group. */
export const MESH_GROUP_WALL = 0x0002;

/** Membership bits in high 16, filter bits in low 16. */
function interactionGroups(membership: number, filter: number): number {
  return ((membership & 0xffff) << 16) | (filter & 0xffff);
}

const FLOOR_GROUPS = interactionGroups(MESH_GROUP_FLOOR, MESH_GROUP_FLOOR);
const WALL_GROUPS = interactionGroups(MESH_GROUP_WALL, MESH_GROUP_WALL);
const COMBINED_GROUPS = interactionGroups(
  MESH_GROUP_FLOOR | MESH_GROUP_WALL,
  MESH_GROUP_FLOOR | MESH_GROUP_WALL
);

export type MeshColliderKind = 'floor' | 'wall' | 'combined';

export type MeshCollisionWorld = {
  world: RAPIER.World;
  floorCollider: RAPIER.Collider;
  wallCollider: RAPIER.Collider;
  triCount: number;
  /** Lowest vertex Y on floor mesh — below this is void / fall. */
  lowestFloorY: number;
};

// Module-level scratch — avoid alloc in plant / lateral hot paths.
// Ray constructed after init (WASM); origin/dir are plain objects.
const _rayOrigin = { x: 0, y: 0, z: 0 };
const _rayDir = { x: 0, y: 0, z: 0 };

let rapierReady = false;
let rapierInit: Promise<void> | null = null;

/** Load Rapier WASM. Safe to call multiple times. */
export async function initMeshCollision(): Promise<void> {
  if (rapierReady) return;
  if (!rapierInit) {
    // Zero-arg public API. 0.19.3 still logs one wasm-bindgen deprecation
    // from inside (bare bytes vs { module_or_path }) — package bug, not us.
    rapierInit = RAPIER.init().then(() => {
      rapierReady = true;
    });
  }
  await rapierInit;
}

export function isMeshCollisionReady(): boolean {
  return rapierReady;
}

function assertReady(): void {
  if (!rapierReady) {
    throw new Error(
      'meshCollision: call await initMeshCollision() before building / querying'
    );
  }
}

function meshToTrimeshData(mesh: THREE.Mesh): {
  vertices: Float32Array;
  indices: Uint32Array;
  triCount: number;
  lowestY: number;
} | null {
  const geo = mesh.geometry as THREE.BufferGeometry;
  const pos = geo.getAttribute('position');
  if (!pos || pos.count < 3) return null;

  mesh.updateMatrixWorld(true);
  const mw = mesh.matrixWorld;
  const v = new THREE.Vector3();
  const vertices = new Float32Array(pos.count * 3);
  let lowestY = Infinity;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(mw);
    vertices[i * 3] = v.x;
    vertices[i * 3 + 1] = v.y;
    vertices[i * 3 + 2] = v.z;
    if (v.y < lowestY) lowestY = v.y;
  }
  if (!Number.isFinite(lowestY)) lowestY = 0;

  const idx = geo.getIndex();
  let indices: Uint32Array;
  if (idx && idx.count >= 3) {
    indices = new Uint32Array(idx.count);
    for (let i = 0; i < idx.count; i++) indices[i] = idx.getX(i);
  } else {
    indices = new Uint32Array(pos.count);
    for (let i = 0; i < pos.count; i++) indices[i] = i;
  }

  return {
    vertices,
    indices,
    triCount: (indices.length / 3) | 0,
    lowestY,
  };
}

function addStaticTrimesh(
  world: RAPIER.World,
  vertices: Float32Array,
  indices: Uint32Array,
  groups: number
): RAPIER.Collider {
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  const desc = RAPIER.ColliderDesc.trimesh(vertices, indices)
    .setCollisionGroups(groups)
    .setSolverGroups(groups);
  return world.createCollider(desc, body);
}

/**
 * Build Rapier world from floor mesh (+ optional wall mesh).
 *
 * - One mesh only: both groups (tests / boxes) — every face solid.
 * - Floor + wall: separate filter groups so plant can prefer floors and
 *   gate wall tops; lateral/ceiling cast with FLOOR|WALL so **every** face
 *   still collides.
 */
export function buildMeshCollisionWorld(
  floorOrCombined: THREE.Mesh,
  wallMesh?: THREE.Mesh | null
): MeshCollisionWorld | null {
  assertReady();
  const floorTm = meshToTrimeshData(floorOrCombined);
  if (!floorTm) return null;

  const world = new RAPIER.World({ x: 0, y: -20, z: 0 });

  let floorCollider: RAPIER.Collider;
  let wallCollider: RAPIER.Collider;
  let triCount: number;
  let lowestFloorY: number;

  if (wallMesh) {
    const wallTm = meshToTrimeshData(wallMesh);
    if (!wallTm) {
      world.free();
      return null;
    }
    floorCollider = addStaticTrimesh(
      world,
      floorTm.vertices,
      floorTm.indices,
      FLOOR_GROUPS
    );
    wallCollider = addStaticTrimesh(
      world,
      wallTm.vertices,
      wallTm.indices,
      WALL_GROUPS
    );
    triCount = floorTm.triCount + wallTm.triCount;
    lowestFloorY = floorTm.lowestY;
  } else {
    floorCollider = addStaticTrimesh(
      world,
      floorTm.vertices,
      floorTm.indices,
      COMBINED_GROUPS
    );
    wallCollider = floorCollider;
    triCount = floorTm.triCount;
    lowestFloorY = floorTm.lowestY;
  }

  // Rapier 0.19: broadphase/query tree is empty until the first step.
  // Without this, every castRay misses static Trimeshes.
  world.step();

  return {
    world,
    floorCollider,
    wallCollider,
    triCount,
    lowestFloorY,
  };
}

/** Free Rapier world resources (call when arena is disposed). */
export function disposeMeshCollisionWorld(cw: MeshCollisionWorld | null | undefined): void {
  if (!cw) return;
  try {
    cw.world.free();
  } catch {
    /* already freed */
  }
}

/**
 * Closest hit along a segment. mask selects floor and/or wall colliders.
 */
export function meshRaycast(
  cw: MeshCollisionWorld,
  from: { x: number; y: number; z: number },
  to: { x: number; y: number; z: number },
  groupMask: number = MESH_GROUP_FLOOR | MESH_GROUP_WALL
): {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  /** Hit collider — compare to floorCollider / wallCollider. */
  collider: RAPIER.Collider | null;
} | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-9) return null;

  _rayOrigin.x = from.x;
  _rayOrigin.y = from.y;
  _rayOrigin.z = from.z;
  _rayDir.x = dx / len;
  _rayDir.y = dy / len;
  _rayDir.z = dz / len;
  // Ray reuses origin/dir object refs — construct each cast for safety
  const ray = new RAPIER.Ray(_rayOrigin, _rayDir);

  // Ray membership = all, filter = requested groups
  const filterGroups = interactionGroups(0xffff, groupMask);

  // solid=false: hit surface even from outside; double-sided via no backface cull
  const hit = cw.world.castRayAndGetNormal(
    ray,
    len,
    false,
    undefined,
    filterGroups
  );
  if (!hit) return null;

  const toi = hit.timeOfImpact;
  if (toi < 0 || toi > len + 1e-6) return null;

  const n = hit.normal;
  // Prefer outward normals that face the ray (cannon skipBackfaces:false
  // reported both; |ny| plant path uses abs so flip is fine).
  let nx = n.x;
  let ny = n.y;
  let nz = n.z;
  const facing = nx * _rayDir.x + ny * _rayDir.y + nz * _rayDir.z;
  if (facing > 0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }

  return {
    x: from.x + _rayDir.x * toi,
    y: from.y + _rayDir.y * toi,
    z: from.z + _rayDir.z * toi,
    nx,
    ny,
    nz,
    collider: hit.collider ?? null,
  };
}

/**
 * Support plant — floors first, wall tops only when you're actually on them.
 */
/** ~cos(55°) — walkable slopes; rejects upright wall faces. */
const SUPPORT_NY_MIN = 0.55;
/** Multi-story plant: skip skins above body until real support. */
const PLANT_CHAIN_MAX = 6;
/** Grounded walk: underside skin + one more is enough (no story hunt). */
const PLANT_CHAIN_GROUNDED = 2;
const PLANT_MAX_DROP_DEFAULT = 12;
/**
 * Max (bodyY − ledgeY) to accept a wall-top land.
 * ~1.15m ≈ jump land window; apex 3–5m above crown is rejected.
 */
const WALL_TOP_LAND_ABOVE_M = 1.15;
/**
 * Allow penetration / stand on top when sampling wall-group crowns.
 * Must cover dive overshoot (≥ MESH_AIR_LAND_CATCH_MAX) or plant returns
 * null / lower floor and feet tunnel through the parapet before land catch.
 */
const WALL_TOP_LAND_BELOW_M = 0.95;
/** Wall top must clear floor by this to count as a real ledge when both hit. */
const WALL_TOP_OVER_FLOOR_M = 0.4;
/** Don't plant on a surface more than this above the feet (story snap). */
const PLANT_MAX_ABOVE_BODY_M = WALL_TOP_LAND_ABOVE_M;
/**
 * When body is this close to floorY, wall crowns cannot both beat the floor
 * preference and pass canLandOnWallTop — skip wall group cast (FPS).
 * Decoupled from LAND_BELOW so dive slack does not force wall casts mid-pad.
 */
const WALL_CAST_BODY_ABOVE_FLOOR_M = 0.15;

export type PlantSampleOpts = {
  /** Feet / body Y — gates wall-top acceptance. Defaults from fromY. */
  bodyY?: number;
  /**
   * When true, shorter plant chain + skip wall cast if floor wins for sure.
   * Use for grounded walk / slide plant-gate (FPS). Default false (full).
   */
  grounded?: boolean;
  /**
   * Floor group only (no wall crowns). Slide plant-gate: “any support?”
   * not “which ledge”. Default false.
   */
  floorOnly?: boolean;
};

function sampleSupportY(
  cw: MeshCollisionWorld,
  x: number,
  z: number,
  fromY: number,
  maxDrop: number,
  groupMask: number,
  bodyY?: number,
  chainMax: number = PLANT_CHAIN_MAX,
  /**
   * Grounded contact: only accept support slightly above feet (slope stick).
   * Air / wall-top land: allow PLANT_MAX_ABOVE_BODY_M so crowns work.
   * Using the full 1.15m window while grounded made slope-wall climbs
   * plant onto the face 1m uphill → unground / snap thrash (hold-jump).
   */
  groundedContact = false,
  /**
   * Only reject far-below hits when the caller passed a real bodyY.
   * High casts with no bodyY must still reach lowestFloorY.
   */
  rejectDeep = false
): number | null {
  const bottomY = fromY - maxDrop;
  let castFromY = fromY;
  // Grounded: only slightly above feet (slopes). Air: full wall-top land window.
  const aboveBand = groundedContact ? 0.45 : PLANT_MAX_ABOVE_BODY_M;
  const maxAbove =
    bodyY != null && Number.isFinite(bodyY)
      ? bodyY + aboveBand
      : Infinity;

  /**
   * Prefer the **highest** walkable hit within the above band.
   * Floor prisms have top+bottom skins; max Y keeps the top skin.
   */
  let bestY: number | null = null;

  for (let i = 0; i < chainMax; i++) {
    if (castFromY <= bottomY + 1e-4) break;
    const hit = meshRaycast(
      cw,
      { x, y: castFromY, z },
      { x, y: bottomY, z },
      groupMask
    );
    if (!hit) break;
    if (hit.y < cw.lowestFloorY - 0.05) break;

    const walkable = Math.abs(hit.ny) >= SUPPORT_NY_MIN;
    const nearBody = hit.y <= maxAbove + 1e-4;
    // Reject support far *below* body only for explicit bodyY callers.
    const notDeep =
      !rejectDeep ||
      bodyY == null ||
      !Number.isFinite(bodyY) ||
      hit.y >= bodyY - (groundedContact ? 0.5 : 14);
    if (walkable && nearBody && notDeep) {
      if (bestY == null || hit.y > bestY) bestY = hit.y;
    }

    castFromY = hit.y - 0.02;
  }
  return bestY;
}

/** True when body is close enough to the ledge to land (not mid-apex snap). */
export function canLandOnWallTop(bodyY: number, ledgeY: number): boolean {
  const dy = bodyY - ledgeY;
  // epsilon: trimesh tops sit a hair above nominal Y
  return dy >= -WALL_TOP_LAND_BELOW_M - 1e-3 && dy <= WALL_TOP_LAND_ABOVE_M + 1e-3;
}

/**
 * Whether a wall-group cast can change the plant result after floorY is known.
 * Standing mid-pad: floor always wins → skip wall rays.
 * Near parapet land window: wall cast required.
 */
export function wallPlantCastUseful(
  bodyY: number,
  floorY: number | null
): boolean {
  if (floorY == null) return true;
  return bodyY > floorY + WALL_CAST_BODY_ABOVE_FLOOR_M + 1e-4;
}

export function meshSampleFloorY(
  cw: MeshCollisionWorld,
  x: number,
  z: number,
  fromY: number,
  maxDrop = PLANT_MAX_DROP_DEFAULT,
  opts?: PlantSampleOpts
): number | null {
  const explicitBodyY =
    opts?.bodyY != null && Number.isFinite(opts.bodyY);
  const bodyY = explicitBodyY ? opts!.bodyY! : fromY - 2.5;
  const groundedContact = opts?.grounded === true;
  const chainMax = groundedContact ? PLANT_CHAIN_GROUNDED : PLANT_CHAIN_MAX;

  const floorY = sampleSupportY(
    cw,
    x,
    z,
    fromY,
    maxDrop,
    MESH_GROUP_FLOOR,
    bodyY,
    chainMax,
    groundedContact,
    explicitBodyY
  );

  if (opts?.floorOnly === true) {
    return floorY;
  }

  if (floorY != null && !wallPlantCastUseful(bodyY, floorY)) {
    return floorY;
  }

  const wallY = sampleSupportY(
    cw,
    x,
    z,
    fromY,
    maxDrop,
    MESH_GROUP_WALL,
    bodyY,
    chainMax,
    groundedContact,
    explicitBodyY
  );

  if (floorY == null && wallY == null) return null;

  if (floorY == null) {
    return wallY != null && canLandOnWallTop(bodyY, wallY) ? wallY : null;
  }

  if (wallY == null) return floorY;

  if (
    wallY > floorY + WALL_TOP_OVER_FLOOR_M &&
    canLandOnWallTop(bodyY, wallY)
  ) {
    return wallY;
  }
  return floorY;
}

/**
 * Closest support **at or below** feet (highest hit with y ≤ bodyY + feetSlack).
 * Used by stun/zap plant — never snaps up to crowns or through holes to a
 * distant story. null = no floor under feet (void).
 */
export function meshSampleFloorYBelow(
  cw: MeshCollisionWorld,
  x: number,
  z: number,
  bodyY: number,
  maxDrop = PLANT_MAX_DROP_DEFAULT,
  feetSlack = 0.35
): number | null {
  const fromY = bodyY + Math.max(0.2, feetSlack);
  const bottomY = bodyY - maxDrop;
  const ceil = bodyY + feetSlack;
  let best: number | null = null;

  const consider = (groupMask: number) => {
    let castFrom = fromY;
    for (let i = 0; i < PLANT_CHAIN_MAX; i++) {
      if (castFrom <= bottomY + 1e-4) break;
      const hit = meshRaycast(
        cw,
        { x, y: castFrom, z },
        { x, y: bottomY, z },
        groupMask
      );
      if (!hit) break;
      if (hit.y < cw.lowestFloorY - 0.05) break;
      const walkable = Math.abs(hit.ny) >= SUPPORT_NY_MIN;
      if (walkable && hit.y <= ceil + 1e-4) {
        if (best == null || hit.y > best) best = hit.y;
      }
      castFrom = hit.y - 0.02;
    }
  };

  consider(MESH_GROUP_FLOOR);
  consider(MESH_GROUP_WALL);
  return best;
}

/**
 * Playability contract (mesh lateral):
 * - Walls are impassable occupancy only (body radius keep-out).
 * - Movement is accept/reject — never rewrite XZ toward a face.
 * - Idle / proximity: identity. No sandwich, no unstick, no vacuum.
 * - Y plant (support) is separate; it may stick feet to floors.
 *
 * FPS: grounded uses 2 Y slices (feet + torso); air uses full capsule so
 * mid-jump cannot walk through a parapet.
 */
const CARDINAL_DIRS: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const DIAGONAL_DIRS: readonly [number, number][] = [
  [Math.SQRT1_2, Math.SQRT1_2],
  [Math.SQRT1_2, -Math.SQRT1_2],
  [-Math.SQRT1_2, Math.SQRT1_2],
  [-Math.SQRT1_2, -Math.SQRT1_2],
];

function lateralKeep(radius: number): number {
  return Math.max(0.05, radius) + 0.02;
}

const CAPSULE_Y_GROUNDED = [0.15, 0.95] as const;
const CAPSULE_Y_AIR = [0.15, 0.55, 0.95, 1.35, 1.7] as const;
const INSIDE_SHELL_SPAN = 1.95;

type SteepHit = { dist: number; dx: number; dz: number };

const _cardScratch: (SteepHit | null)[] = [null, null, null, null];

function steepHitAt(
  cw: MeshCollisionWorld,
  x: number,
  z: number,
  y: number,
  dx: number,
  dz: number,
  reach: number
): SteepHit | null {
  const hit = meshRaycast(
    cw,
    { x, y, z },
    { x: x + dx * reach, y, z: z + dz * reach },
    MESH_GROUP_FLOOR | MESH_GROUP_WALL
  );
  if (!hit) return null;
  const wallBody =
    hit.collider === cw.wallCollider || cw.wallCollider === cw.floorCollider;
  // Floor tops: skip. Wall crowns (flat tops): skip — plant owns support.
  if (!wallBody && Math.abs(hit.ny) > 0.45) return null;
  if (wallBody && Math.abs(hit.ny) > 0.75) return null;
  const dist = Math.hypot(hit.x - x, hit.z - z);
  if (dist > reach + 1e-6) return null;
  return { dist, dx, dz };
}

function sliceBlocksOccupy(
  cw: MeshCollisionWorld,
  x: number,
  z: number,
  y: number,
  keep: number,
  reach: number
): boolean {
  const card = _cardScratch;
  for (let i = 0; i < 4; i++) {
    const [dx, dz] = CARDINAL_DIRS[i]!;
    const h = steepHitAt(cw, x, z, y, dx, dz, reach);
    if (h && h.dist < keep - 1e-5) return true;
    card[i] = h;
  }
  for (const [ia, ib] of [
    [0, 1],
    [2, 3],
  ] as const) {
    const a = card[ia];
    const b = card[ib];
    if (a && b && a.dist + b.dist < INSIDE_SHELL_SPAN) return true;
  }
  for (const [dx, dz] of DIAGONAL_DIRS) {
    const h = steepHitAt(cw, x, z, y, dx, dz, reach);
    if (h && h.dist < keep - 1e-5) return true;
  }
  return false;
}

/**
 * True if body may occupy (x,z) with feet at bodyY.
 * @param grounded when true (default), 2 Y slices; airborne uses full capsule.
 */
export function meshCanOccupy(
  cw: MeshCollisionWorld,
  x: number,
  z: number,
  bodyY: number,
  radius = 0.4,
  grounded = true
): boolean {
  const keep = lateralKeep(radius);
  const reach = Math.max(keep + 0.3, INSIDE_SHELL_SPAN * 0.55 + 0.2);
  const yOffs = grounded ? CAPSULE_Y_GROUNDED : CAPSULE_Y_AIR;

  for (const yOff of yOffs) {
    if (sliceBlocksOccupy(cw, x, z, bodyY + yOff, keep, reach)) return false;
  }
  return true;
}

/** @deprecated use {@link meshCanOccupy} */
export function meshLateralBlocked(
  cw: MeshCollisionWorld,
  x: number,
  z: number,
  y: number,
  radius = 0.4,
  grounded = true
): boolean {
  return !meshCanOccupy(cw, x, z, y, radius, grounded);
}

/**
 * Mesh lateral "resolve" is identity.
 * Gameplay must never invent XZ (corridor sandwich / face park were vacuums).
 */
export function meshResolveLateral(
  _cw: MeshCollisionWorld,
  x: number,
  z: number,
  _y: number,
  _radius = 0.4
): { x: number; z: number } {
  return { x, z };
}

/** Head/ceiling: nearest face above fromY (walls + floors). */
export function meshSampleCeilingY(
  cw: MeshCollisionWorld,
  x: number,
  z: number,
  fromY: number,
  maxUp = 8
): number | null {
  const hit = meshRaycast(
    cw,
    { x, y: fromY, z },
    { x, y: fromY + maxUp, z },
    MESH_GROUP_FLOOR | MESH_GROUP_WALL
  );
  return hit ? hit.y : null;
}

/**
 * Mesh-only move: accept/reject XZ against keep-out. Never rewrites position
 * to a face. Blocked axes stay put; free axis still applies (tangent slide).
 *
 * Grounded plant-gate: support within step of bodyY (floor + wall crowns, feet
 * disk). Rejects step-off onto a story-below pad that used to count as “any
 * floor in maxDrop”.
 */
export function meshSlideMove(
  cw: MeshCollisionWorld,
  x: number,
  z: number,
  dx: number,
  dz: number,
  bodyY: number,
  radius = 0.4,
  grounded = true
): { x: number; z: number } {
  if (dx === 0 && dz === 0) return { x, z };

  let plantMemoX = Number.NaN;
  let plantMemoZ = Number.NaN;
  let plantMemoOk = false;

  const tryPlant = (px: number, pz: number): boolean => {
    if (!grounded) return true;
    if (px === plantMemoX && pz === plantMemoZ) return plantMemoOk;
    plantMemoX = px;
    plantMemoZ = pz;
    plantMemoOk = meshSupportWithinStep(cw, px, pz, bodyY);
    return plantMemoOk;
  };

  const tryMove = (px: number, pz: number): boolean =>
    meshCanOccupy(cw, px, pz, bodyY, radius, grounded) && tryPlant(px, pz);

  if (dz === 0) {
    return tryMove(x + dx, z) ? { x: x + dx, z } : { x, z };
  }
  if (dx === 0) {
    return tryMove(x, z + dz) ? { x, z: z + dz } : { x, z };
  }

  if (tryMove(x + dx, z + dz)) return { x: x + dx, z: z + dz };
  let nx = x;
  let nz = z;
  if (tryMove(x + dx, z)) nx = x + dx;
  if (tryMove(nx, z + dz)) nz = z + dz;
  return { x: nx, z: nz };
}

// —— Temporary aliases (cannon-era names) — drop after call-sites migrate ——
/** @deprecated use MESH_GROUP_FLOOR */
export const CANNON_GROUP_FLOOR = MESH_GROUP_FLOOR;
/** @deprecated use MESH_GROUP_WALL */
export const CANNON_GROUP_WALL = MESH_GROUP_WALL;
/** @deprecated use MeshCollisionWorld */
export type CannonMeshWorld = MeshCollisionWorld;
/** @deprecated use buildMeshCollisionWorld */
export const buildCannonMeshWorld = buildMeshCollisionWorld;
/** @deprecated use meshRaycast */
export const cannonRaycast = meshRaycast;
/** @deprecated use meshSampleFloorY */
export const cannonSampleFloorY = meshSampleFloorY;
/** @deprecated use meshCanOccupy */
export const cannonCanOccupy = meshCanOccupy;
/** @deprecated use meshLateralBlocked */
export const cannonLateralBlocked = meshLateralBlocked;
/** @deprecated use meshResolveLateral */
export const cannonResolveLateral = meshResolveLateral;
/** @deprecated use meshSampleCeilingY */
export const cannonSampleCeilingY = meshSampleCeilingY;
/** @deprecated use meshSlideMove */
export const cannonSlideMove = meshSlideMove;
