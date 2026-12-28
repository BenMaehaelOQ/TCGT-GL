/**
 * Floor presentation API.
 *
 * Live path: walk-cell pads welded into the wall shell bucket
 * (`appendWalkPadFloorToShell` in shellFloorPads.ts). Same mesh as skirts.
 *
 * `buildContinuousFloor` builds a standalone pad mesh for tests/tools only.
 */
import * as THREE from 'three';
import type { DungeonMap } from './dungeonTypes';
import { createCliffMaterial } from './biomeBlendMaterial';
import type { MapPalette } from './mapPalette';
import { makeShellBucket, type ShellBucket } from './shellMesh';
import { appendWalkPadFloorToShell } from './shellFloorPads';
import type { FloorBRingPt } from './shellPaths';

export interface FloorMeshBuild {
  meshes: THREE.Mesh[];
  geometries: THREE.BufferGeometry[];
  triCount: number;
}

/** @deprecated name — use appendWalkPadFloorToShell */
export function appendInsetFloorToShell(
  dungeon: DungeonMap,
  bucket: ShellBucket
): number {
  return appendWalkPadFloorToShell(dungeon, bucket);
}

export { appendWalkPadFloorToShell } from './shellFloorPads';

/**
 * Standalone pad mesh (tests). Production floors live on arena-shell-wall.
 */
export function buildEasementFloor(
  dungeon: DungeonMap,
  pal: MapPalette,
  loadAlbedo: (url: string | undefined) => THREE.Texture | null
): FloorMeshBuild {
  const bucket = makeShellBucket();
  const triCount = appendWalkPadFloorToShell(dungeon, bucket);
  if (triCount <= 0) {
    return { meshes: [], geometries: [], triCount: 0 };
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(bucket.positions, 3)
  );
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(bucket.uvs, 2));
  geo.setIndex(bucket.indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const mat = createCliffMaterial(loadAlbedo, pal, { preferWall: true });
  mat.side = THREE.DoubleSide;
  if (!mat.map) {
    mat.color.setHex(0xa09078);
    mat.emissive.setHex(0x403830);
    mat.emissiveIntensity = 0.55;
  }

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'arena-floor';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.userData.collidable = true;

  return { meshes: [mesh], geometries: [geo], triCount };
}

export const buildContinuousFloor = buildEasementFloor;

// —— Geom helpers (tests / residual) ——

export function ringArea(pts: readonly FloorBRingPt[]): number {
  if (pts.length < 3) return 0;
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    a += p.x * q.z - q.x * p.z;
  }
  return 0.5 * a;
}

export function ringMaxSpan(pts: readonly FloorBRingPt[]): number {
  let m = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    m = Math.max(m, Math.hypot(q.x - p.x, q.z - p.z));
  }
  let minX = Infinity,
    maxX = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }
  return Math.max(m, maxX - minX, maxZ - minZ);
}

export function gapClosed(
  pts: readonly FloorBRingPt[],
  _closed: boolean,
  _dungeon: DungeonMap
): boolean {
  return pts.length < 2;
}

export function earClipBRing(
  pts: readonly FloorBRingPt[]
): Array<[number, number, number]> {
  const n0 = pts.length;
  if (n0 < 3) return [];
  let idxs = pts.map((_, i) => i);
  if (ringArea(pts) < 0) idxs = idxs.reverse();
  const tri: Array<[number, number, number]> = [];
  const orient = (i: number, j: number, k: number) => {
    const a = pts[i]!;
    const b = pts[j]!;
    const c = pts[k]!;
    return (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
  };
  const pointInTri = (
    px: number,
    pz: number,
    i: number,
    j: number,
    k: number
  ) => {
    const a = pts[i]!;
    const b = pts[j]!;
    const c = pts[k]!;
    const v0x = c.x - a.x,
      v0z = c.z - a.z;
    const v1x = b.x - a.x,
      v1z = b.z - a.z;
    const v2x = px - a.x,
      v2z = pz - a.z;
    const dot00 = v0x * v0x + v0z * v0z;
    const dot01 = v0x * v1x + v0z * v1z;
    const dot02 = v0x * v2x + v0z * v2z;
    const dot11 = v1x * v1x + v1z * v1z;
    const dot12 = v1x * v2x + v1z * v2z;
    const inv = 1 / Math.max(1e-18, dot00 * dot11 - dot01 * dot01);
    const u = (dot11 * dot02 - dot01 * dot12) * inv;
    const v = (dot00 * dot12 - dot01 * dot02) * inv;
    return u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6;
  };
  let guard = 0;
  while (idxs.length > 3 && guard++ < n0 * n0) {
    let clipped = false;
    for (let e = 0; e < idxs.length; e++) {
      const i0 = idxs[(e - 1 + idxs.length) % idxs.length]!;
      const i1 = idxs[e]!;
      const i2 = idxs[(e + 1) % idxs.length]!;
      if (orient(i0, i1, i2) <= 1e-10) continue;
      let anyIn = false;
      for (const t of idxs) {
        if (t === i0 || t === i1 || t === i2) continue;
        if (pointInTri(pts[t]!.x, pts[t]!.z, i0, i1, i2)) {
          anyIn = true;
          break;
        }
      }
      if (anyIn) continue;
      tri.push([i0, i1, i2]);
      idxs.splice(e, 1);
      clipped = true;
      break;
    }
    if (!clipped) break;
  }
  if (idxs.length === 3) tri.push([idxs[0]!, idxs[1]!, idxs[2]!]);
  return tri;
}

export function rayHitSeg(
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number | null {
  const ex = bx - ax;
  const ez = bz - az;
  const det = dx * ez - dz * ex;
  if (Math.abs(det) < 1e-12) return null;
  const rx = ax - ox;
  const rz = az - oz;
  const t = (rx * ez - rz * ex) / det;
  const u = (rx * dz - rz * dx) / det;
  if (t < 1e-5 || u < -1e-4 || u > 1 + 1e-4) return null;
  return t;
}

export class SegIndex {
  clear(): void {}
  addRing(_obs: {
    id: number;
    pts: FloorBRingPt[];
    closed: boolean;
  }): void {}
  queryRay(
    _ox: number,
    _oz: number,
    _ux: number,
    _uz: number,
    _amount: number
  ): Array<{
    ax: number;
    az: number;
    bx: number;
    bz: number;
    ringId: number;
    j: number;
  }> {
    return [];
  }
}

export function insetPointSnap(
  p: FloorBRingPt,
  _amount: number,
  _segIndex: SegIndex,
  _skip: {
    ringId: number;
    vertIndex: number;
    nVerts: number;
    closed: boolean;
  } | null,
  _dungeon: DungeonMap
): FloorBRingPt {
  return { ...p };
}

export function insetRing(
  pts: readonly FloorBRingPt[],
  _amount: number,
  _closed: boolean,
  _dungeon: DungeonMap,
  _segIndex: SegIndex = new SegIndex(),
  _ownRingId = -1
): FloorBRingPt[] {
  return pts.map((p) => ({ ...p }));
}
