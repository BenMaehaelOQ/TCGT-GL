/**
 * Hy5 unified mesh: visual shell + collision twin.
 *
 * Visual = floors + upright walls (no 5u into-walk join).
 * Collision floors = pad floors + **wall crowns** (reliable parapet plant).
 * Collision walls = rim slabs (lateral). Interior mask clips walk intrusion.
 *
 * Topology (densify / void / LiveWall) is sacred and shared.
 */
import * as THREE_MOD from 'three';
import { SURFACE_FLOOR } from '../config';
import { buildFloorDeck } from '../floorDeck';
import type { Hy5Dungeon } from '../types';
import { buildHy5Floors } from './floors';
import {
  buildInteriorMask,
  clipWallGeometryToMask,
} from './interiorMask';
import { selectLiveWalls } from './liveWalls';
import type { UnionWallStats } from './liveWalls';
import { buildHy5Walls } from './walls';
import type { BufferGeo, THREE_NS } from './three';
import { getTHREE, mergeGeometries } from './three';

export type UnifiedMeshResult = {
  /**
   * Primary visual mesh (wall shell). Prefer floorMesh + wallMesh for
   * separate floor grass / wall rock materials. Alias of wallMesh.
   */
  mesh: InstanceType<THREE_NS['Mesh']>;
  /** Walk pads / floors — world-XZ floor albedos. */
  floorMesh: InstanceType<THREE_NS['Mesh']>;
  /** Upright wall shells — cliff/wall rock albedos. */
  wallMesh: InstanceType<THREE_NS['Mesh']>;
  /** Combined collision (floors + wall slabs). Prefer floor/wall splits. */
  collisionMesh: InstanceType<THREE_NS['Mesh']>;
  /** Exact visual floor merge (plant). */
  collisionFloorMesh: InstanceType<THREE_NS['Mesh']>;
  /** Upright box slabs for lateral (not visual profile). */
  collisionWallMesh: InstanceType<THREE_NS['Mesh']>;
  partCount: number;
  triCount: number;
  collisionTriCount: number;
  wallStats: UnionWallStats;
};

export function resolveTHREE(ns?: THREE_NS | null): THREE_NS | null {
  if (ns?.BufferGeometry) return ns;
  const fromWin = getTHREE();
  if (fromWin?.BufferGeometry) return fromWin;
  const mod = THREE_MOD as unknown as THREE_NS;
  return mod?.BufferGeometry ? mod : null;
}

/** World-XZ UVs for floor tops. */
function ensurePlanarUVs(THREE: THREE_NS, geo: BufferGeo, scale = 0.28): void {
  const pos = geo.getAttribute('position');
  if (!pos || pos.count < 1) return;
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uvs[i * 2] = pos.getX(i) * scale;
    uvs[i * 2 + 1] = pos.getZ(i) * scale;
  }
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
}

/**
 * Wall UVs: vertical = run×height; tops = planar XZ.
 * Never pure world-XZ on uprights (streaks rock).
 */
function ensureWallUVs(THREE: THREE_NS, geo: BufferGeo, scale = 0.28): void {
  const pos = geo.getAttribute('position');
  if (!pos || pos.count < 1) return;
  if (
    !geo.getAttribute('normal') &&
    typeof geo.computeVertexNormals === 'function'
  ) {
    geo.computeVertexNormals();
  }
  const nrm = geo.getAttribute('normal');
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = nrm ? nrm.getX(i) : 0;
    const ny = nrm ? nrm.getY(i) : 0;
    const nz = nrm ? nrm.getZ(i) : 1;
    if (Math.abs(ny) > 0.65) {
      uvs[i * 2] = x * scale;
      uvs[i * 2 + 1] = z * scale;
    } else {
      const tLen = Math.hypot(nx, nz) || 1;
      const tx = -nz / tLen;
      const tz = nx / tLen;
      uvs[i * 2] = (x * tx + z * tz) * scale;
      uvs[i * 2 + 1] = y * scale;
    }
  }
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
}

function visualMesh(
  THREE: THREE_NS,
  geo: BufferGeo,
  name: string
): InstanceType<THREE_NS['Mesh']> & { name: string } {
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(SURFACE_FLOOR),
    roughness: 0.88,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat) as InstanceType<THREE_NS['Mesh']> & {
    name: string;
  };
  mesh.name = name;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

function triCountOf(geo: BufferGeo): number {
  const idx = geo.index;
  if (idx) return Math.floor(idx.count / 3);
  const pos = geo.getAttribute('position');
  return pos ? Math.floor(pos.count / 3) : 0;
}

function mergeBucket(
  THREE: THREE_NS,
  parts: BufferGeo[],
  weld: boolean
): BufferGeo | null {
  if (parts.length === 0) return null;
  return mergeGeometries(THREE, parts, {
    weld,
    weldEps: weld ? 1e-3 : 0,
  });
}

/** Deep-enough clone so Cannon dispose cannot free the visual geo. */
function cloneGeo(geo: BufferGeo): BufferGeo {
  return geo.clone();
}

function invisibleMesh(
  THREE: THREE_NS,
  geo: BufferGeo,
  name: string
): InstanceType<THREE_NS['Mesh']> & { name: string } {
  const mat = new THREE.MeshBasicMaterial({
    visible: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat) as InstanceType<THREE_NS['Mesh']> & {
    name: string;
  };
  mesh.name = name;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.visible = false;
  mesh.frustumCulled = false;
  return mesh;
}

/**
 * Build visual shell + collision that is position-identical to visual floors/walls.
 */
export function buildUnifiedHy5Mesh(
  d: Hy5Dungeon,
  threeNs?: THREE_NS | null
): UnifiedMeshResult | null {
  const THREE = resolveTHREE(threeNs ?? null);
  if (!THREE?.BufferGeometry) return null;

  const deck = buildFloorDeck(d);
  const live = selectLiveWalls(d, deck);

  // Visual walls (fancy); collision slabs (cheap) share LiveWall plan
  const floorParts = buildHy5Floors(THREE, d);
  const walls = buildHy5Walls(THREE, d, deck, live);
  const partCount = floorParts.length + walls.geos.length;

  // Same weld rules as the eye: within floors, within walls, no floor↔wall weld
  const floorsMerged = mergeBucket(THREE, floorParts, true);
  const wallsMerged = mergeBucket(THREE, walls.geos, true);
  if (!floorsMerged || !wallsMerged) return null;

  // Collision walls: weld so shared corner verts collapse
  const collWallGeo = mergeBucket(THREE, walls.collisionSlabs, true);
  if (!collWallGeo) return null;

  // Kill any extrusion into walkable: walls stay void-side of rim
  const mask = buildInteriorMask(live.walls, deck);
  clipWallGeometryToMask(wallsMerged, mask);
  clipWallGeometryToMask(collWallGeo, mask);

  // Plant: pad floors + wide wall crowns (parapet land pads)
  // Crowns intentionally reach slightly into walk so jump plant hits reliably;
  // they are floor-group only (not lateral) and not interior-masked away.
  const crownParts = walls.collisionCrowns ?? [];
  const collFloorGeo =
    crownParts.length > 0
      ? mergeBucket(THREE, [cloneGeo(floorsMerged), ...crownParts], true)
      : cloneGeo(floorsMerged);
  if (!collFloorGeo) return null;

  const collCombined = mergeBucket(
    THREE,
    [cloneGeo(collFloorGeo), cloneGeo(collWallGeo)],
    false
  );
  if (!collCombined) return null;

  // Split visual floors / walls so ship can bind grass + wall rock separately
  ensurePlanarUVs(THREE, floorsMerged);
  ensureWallUVs(THREE, wallsMerged);
  if (typeof floorsMerged.computeBoundingSphere === 'function') {
    floorsMerged.computeBoundingSphere();
  }
  if (typeof wallsMerged.computeBoundingSphere === 'function') {
    wallsMerged.computeBoundingSphere();
  }

  const floorMesh = visualMesh(THREE, floorsMerged, 'hy5-floor');
  const wallMesh = visualMesh(THREE, wallsMerged, 'hy5-unified');

  const collisionFloorMesh = invisibleMesh(
    THREE,
    collFloorGeo,
    'hy5-collision-floor'
  );
  const collisionWallMesh = invisibleMesh(
    THREE,
    collWallGeo,
    'hy5-collision-wall'
  );
  const collisionMesh = invisibleMesh(THREE, collCombined, 'hy5-collision');

  return {
    mesh: wallMesh,
    floorMesh,
    wallMesh,
    collisionMesh,
    collisionFloorMesh,
    collisionWallMesh,
    partCount,
    triCount: triCountOf(floorsMerged) + triCountOf(wallsMerged),
    collisionTriCount: triCountOf(collCombined),
    wallStats: walls.stats,
  };
}

export function mountUnifiedHy5Mesh(
  root: HTMLElement,
  d: Hy5Dungeon
): UnifiedMeshResult | null {
  const result = buildUnifiedHy5Mesh(d);
  if (!result) return null;
  const el = document.createElement('a-entity') as HTMLElement & {
    setObject3D: (n: string, o: object) => void;
  };
  el.setAttribute('data-dungeon', '1');
  el.setAttribute('data-hy5-unified', '1');
  el.setAttribute('id', 'hy5-unified-mesh');
  root.appendChild(el);
  const group = new THREE_MOD.Group();
  group.name = 'hy5-unified-group';
  group.add(result.floorMesh as unknown as THREE_MOD.Object3D);
  group.add(result.wallMesh as unknown as THREE_MOD.Object3D);
  el.setObject3D('mesh', group);
  return result;
}
