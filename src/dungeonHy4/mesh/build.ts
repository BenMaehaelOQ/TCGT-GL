/**
 * One merged mesh: floors + wall edge shells.
 */
import { SURFACE_FLOOR } from '../config';
import type { Hy4Dungeon } from '../types';
import { buildRoomSlabs } from './floor';
import type { BufferGeo, THREE_NS } from './three';
import { getTHREE, mergeGeometries } from './three';
import { buildFloorEdgeShells } from './walls';

export type UnifiedMeshResult = {
  mesh: InstanceType<THREE_NS['Mesh']>;
  partCount: number;
  triCount: number;
};

export function buildUnifiedHy4Mesh(d: Hy4Dungeon): UnifiedMeshResult | null {
  const THREE = getTHREE();
  if (!THREE?.ExtrudeGeometry || !THREE.BufferGeometry) return null;
  const parts: BufferGeo[] = [];
  parts.push(...buildRoomSlabs(THREE, d));
  parts.push(...buildFloorEdgeShells(THREE, d));
  const partCount = parts.length;
  const merged = mergeGeometries(THREE, parts);
  if (!merged) return null;
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(SURFACE_FLOOR),
    roughness: 0.88,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(merged, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const pos = merged.getAttribute('position');
  const idx = merged.index;
  const triCount = idx
    ? Math.floor(idx.count / 3)
    : pos
      ? Math.floor(pos.count / 3)
      : 0;
  return { mesh, partCount, triCount };
}

export function mountUnifiedHy4Mesh(
  root: HTMLElement,
  d: Hy4Dungeon
): UnifiedMeshResult | null {
  const result = buildUnifiedHy4Mesh(d);
  if (!result) return null;
  const el = document.createElement('a-entity') as HTMLElement & {
    setObject3D: (n: string, o: object) => void;
  };
  el.setAttribute('data-dungeon', '1');
  el.setAttribute('data-hy4-unified', '1');
  el.setAttribute('id', 'hy4-unified-mesh');
  root.appendChild(el);
  el.setObject3D('mesh', result.mesh);
  return result;
}
