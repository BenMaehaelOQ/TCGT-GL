/**
 * Surface collision for arena presentation meshes.
 *
 * Hy5 ship: Rapier Trimesh of the full continuous mesh (every face solid).
 * Free-plan / toys: wall panels + optional floor tri soup.
 */
import * as THREE from 'three';
import {
  CELL_SIZE,
  HALF_D,
  HALF_W,
  cellIndex,
  isWalkableTile,
  type DungeonMap,
  type TileId,
} from './dungeonTypes';
import { bakeShellWallColumns } from './shellPaths';
import type { WallPanel } from './wallPanels';
import {
  disposeMeshCollisionWorld,
  meshSampleFloorY,
  type MeshCollisionWorld,
} from './meshCollision';

/** userData key — all arena walk/shell surfaces. */
export const COLLISION_SURFACE_KEY = 'collisionSurface';

export type CollisionSurfaceKind =
  | 'floor'
  | 'wall'
  | 'cliff'
  | 'rim'
  | 'shell';

/** Free-plan solid slab (vertical face) — alias of shared WallPanel. */
export type SurfaceWallSlab = WallPanel;

export type SurfaceCollisionWorld = {
  walls: SurfaceWallSlab[];
  /** World-space floor tris (9 floats per tri) — fallback when no mesh world. */
  floorTris: Float32Array;
  floorTriCount: number;
  /**
   * Hy5 continuous shell: feet plant only on mesh hits.
   * No hit ⇒ void (fall).
   */
  meshIsAuthoritative?: boolean;
  /** Full-mesh Rapier Trimesh (every face). Preferred plant + lateral. */
  mesh?: MeshCollisionWorld | null;
  /**
   * @deprecated alias of {@link mesh} — kept for tests / older call sites.
   */
  cannon?: MeshCollisionWorld | null;
};

let active: SurfaceCollisionWorld | null = null;

export function getActiveSurfaceCollision(): SurfaceCollisionWorld | null {
  return active;
}

export function setActiveSurfaceCollision(
  world: SurfaceCollisionWorld | null
): void {
  if (active?.mesh && active.mesh !== world?.mesh) {
    disposeMeshCollisionWorld(active.mesh);
  } else if (active?.cannon && active.cannon !== world?.mesh && active.cannon !== world?.cannon) {
    disposeMeshCollisionWorld(active.cannon);
  }
  active = world;
}

/** Tag arena presentation meshes as collidable surfaces. */
export function tagArenaCollisionSurfaces(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const name = m.name || '';
    let kind: CollisionSurfaceKind | null = null;
    if (
      name === 'arena-floor' ||
      name.startsWith('arena-floor') ||
      name === 'training-arena-floor'
    ) {
      kind = name.includes('rim') ? 'rim' : 'floor';
    } else if (
      name === 'arena-shell-wall' ||
      name === 'training-arena-wall'
    ) {
      kind = 'wall';
    } else if (name === 'arena-shell-cliff') kind = 'cliff';
    else if (
      // Collision twin meshes (floors/walls+plugs) — not the visual shell
      name === 'hy5-collision' ||
      name === 'hy5-collision-floor' ||
      name === 'hy5-collision-wall' ||
      name === 'hy5-unified' ||
      name === 'hy5-continuous' ||
      name === 'training-collision-floor' ||
      name === 'training-collision-wall'
    ) {
      kind = 'shell';
    }
    if (!kind) return;
    m.userData[COLLISION_SURFACE_KEY] = kind;
    m.userData.collidable = true;
  });
}

/**
 * Hy5 ship / mesh-only collision: Rapier Trimesh is the sole solid.
 * Never touches free-plan bake, wall panels, or floor tri soup.
 */
export function buildMeshAuthoritativeCollision(
  mesh: MeshCollisionWorld | null
): SurfaceCollisionWorld {
  return {
    walls: [],
    floorTris: new Float32Array(0),
    floorTriCount: 0,
    meshIsAuthoritative: true,
    mesh,
    cannon: mesh, // deprecated alias
  };
}

/**
 * Build free-plan wall/cliff solids + optional floor triangle soup.
 * Hy5 ship uses `buildMeshAuthoritativeCollision` instead — do not call this for ship.
 *
 * When `panels` is explicitly provided (including empty `[]`), use it as-is.
 * Only fall back to `bakeShellWallColumns` when `panels` is null/undefined.
 */
export function buildSurfaceCollisionWorld(
  dungeon: DungeonMap,
  arenaRoot?: THREE.Object3D | null,
  panels?: readonly WallPanel[] | null
): SurfaceCollisionWorld {
  const walls: SurfaceWallSlab[] =
    panels != null
      ? panels.map((p) => ({ ...p }))
      : bakeShellWallColumns(dungeon).panels.map((p) => ({ ...p }));
  const { floorTris, floorTriCount } = arenaRoot
    ? extractFloorTris(arenaRoot)
    : { floorTris: new Float32Array(0), floorTriCount: 0 };
  return { walls, floorTris, floorTriCount };
}

function extractFloorTris(root: THREE.Object3D): {
  floorTris: Float32Array;
  floorTriCount: number;
} {
  const chunks: number[] = [];
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  root.updateMatrixWorld(true);

  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry) return;
    const kind = m.userData[COLLISION_SURFACE_KEY] as
      | CollisionSurfaceKind
      | undefined;
    const name = m.name || '';
    const fromShell =
      name === 'arena-shell-wall' ||
      name === 'arena-shell-cliff' ||
      name === 'hy5-arena' ||
      name === 'hy5-unified' ||
      name === 'hy5-continuous' ||
      kind === 'shell';
    if (kind !== 'floor' && kind !== 'rim' && !fromShell) return;
    const geo = m.geometry as THREE.BufferGeometry;
    const pos = geo.getAttribute('position');
    if (!pos) return;
    const idx = geo.getIndex();
    const pushTri = (ia: number, ib: number, ic: number) => {
      vA.fromBufferAttribute(pos, ia).applyMatrix4(m.matrixWorld);
      vB.fromBufferAttribute(pos, ib).applyMatrix4(m.matrixWorld);
      vC.fromBufferAttribute(pos, ic).applyMatrix4(m.matrixWorld);
      chunks.push(vA.x, vA.y, vA.z, vB.x, vB.y, vB.z, vC.x, vC.y, vC.z);
    };
    if (idx) {
      for (let i = 0; i < idx.count; i += 3) {
        pushTri(idx.getX(i), idx.getX(i + 1), idx.getX(i + 2));
      }
    } else {
      for (let i = 0; i < pos.count; i += 3) {
        pushTri(i, i + 1, i + 2);
      }
    }
  });

  const floorTris = new Float32Array(chunks);
  return { floorTris, floorTriCount: (chunks.length / 9) | 0 };
}

/**
 * Raycast down for feet plant.
 * Prefer Rapier Trimesh (every face). Else Möller–Trumbore on floor soup.
 */
export function sampleFloorMeshY(
  world: SurfaceCollisionWorld,
  dungeon: Pick<DungeonMap, 'width' | 'height' | 'tiles'>,
  x: number,
  z: number,
  fromY = 50
): number | null {
  const mw = world.mesh ?? world.cannon;
  if (mw) {
    return meshSampleFloorY(mw, x, z, fromY, 14, {
      bodyY: fromY - 3,
    });
  }

  if (world.floorTriCount <= 0) return null;
  const gx = Math.floor((x + HALF_W) / CELL_SIZE);
  const gz = Math.floor((z + HALF_D) / CELL_SIZE);
  if (gx < 0 || gz < 0 || gx >= dungeon.width || gz >= dungeon.height) {
    return null;
  }
  if (
    !world.meshIsAuthoritative &&
    !isWalkableTile(dungeon.tiles[cellIndex(gx, gz)] as TileId)
  ) {
    return null;
  }

  // Nearest hit below fromY (first surface under feet)
  let bestT = Infinity;
  let bestY: number | null = null;
  const tris = world.floorTris;
  const n = world.floorTriCount;
  for (let t = 0; t < n; t++) {
    const o = t * 9;
    const ax = tris[o]!;
    const ay = tris[o + 1]!;
    const az = tris[o + 2]!;
    const bx = tris[o + 3]!;
    const by = tris[o + 4]!;
    const bz = tris[o + 5]!;
    const cx = tris[o + 6]!;
    const cy = tris[o + 7]!;
    const cz = tris[o + 8]!;
    const e1x = bx - ax;
    const e1y = by - ay;
    const e1z = bz - az;
    const e2x = cx - ax;
    const e2y = cy - ay;
    const e2z = cz - az;
    const pvecx = -e2z;
    const pvecy = 0;
    const pvecz = e2x;
    const det = e1x * pvecx + e1y * pvecy + e1z * pvecz;
    if (Math.abs(det) < 1e-10) continue;
    const invDet = 1 / det;
    const tx = x - ax;
    const ty = fromY - ay;
    const tz = z - az;
    const u = (tx * pvecx + ty * pvecy + tz * pvecz) * invDet;
    if (u < 0 || u > 1) continue;
    const qvecx = ty * e1z - tz * e1y;
    const qvecy = tz * e1x - tx * e1z;
    const qvecz = tx * e1y - ty * e1x;
    const v = (0 * qvecx + -1 * qvecy + 0 * qvecz) * invDet;
    if (v < 0 || u + v > 1) continue;
    const tt = (e2x * qvecx + e2y * qvecy + e2z * qvecz) * invDet;
    if (tt < 0 || tt > fromY + 20) continue;
    const hitY = fromY - tt;
    if (hitY > fromY + 0.5) continue;
    if (tt < bestT) {
      bestT = tt;
      bestY = hitY;
    }
  }
  return bestY;
}

/**
 * Free-plan wall panels: push out of solid slabs.
 * Mesh-authoritative (hy5): **identity** — occupancy is accept/reject in
 * {@link meshSlideMove}; never invent XZ on the mesh path.
 */
export function resolveAgainstSurfaceWalls(
  world: SurfaceCollisionWorld,
  x: number,
  z: number,
  y: number,
  radius = 0.35
): { x: number; z: number } {
  // Mesh-only: no push / no vacuum (slide uses meshCanOccupy)
  if (
    world.meshIsAuthoritative ||
    (!world.walls.length && (world.mesh || world.cannon))
  ) {
    return { x, z };
  }

  let px = x;
  let pz = z;
  for (let iter = 0; iter < 3; iter++) {
    let moved = false;
    for (const w of world.walls) {
      if (y < w.yLo || y > w.yHi) continue;
      const dx = w.bx - w.ax;
      const dz = w.bz - w.az;
      const L2 = dx * dx + dz * dz;
      if (L2 < 1e-12) continue;
      let t = ((px - w.ax) * dx + (pz - w.az) * dz) / L2;
      t = Math.max(0, Math.min(1, t));
      const fx = w.ax + dx * t;
      const fz = w.az + dz * t;
      const s = (px - fx) * w.nx + (pz - fz) * w.nz;
      const alongOff = Math.hypot(px - fx - s * w.nx, pz - fz - s * w.nz);
      if (alongOff > Math.sqrt(L2) * 0.55 + radius + 0.15) continue;

      if (w.mode === 'one') {
        if (s < -0.4) continue;
        if (s < radius) {
          const push = radius - s + 1e-4;
          px += w.nx * push;
          pz += w.nz * push;
          moved = true;
        }
      } else {
        if (Math.abs(s) < radius) {
          const sign = s >= 0 ? 1 : -1;
          const push = radius - Math.abs(s) + 1e-4;
          px += w.nx * sign * push;
          pz += w.nz * sign * push;
          moved = true;
        }
      }
    }
    if (!moved) break;
  }
  return { x: px, z: pz };
}
