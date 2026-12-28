import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  OVERHEAD_GHOST_OPACITY,
  OVERHEAD_OPAQUE,
  applyOverheadFade,
  clearOverheadFadeCache,
  isOverheadMesh,
} from './overheadFade';

describe('overheadFade', () => {
  it('detects support underside mesh', () => {
    const m = new THREE.Mesh();
    m.name = 'arena-support-underside';
    expect(isOverheadMesh(m)).toBe(true);
    const m2 = new THREE.Mesh();
    m2.userData.overhead = true;
    expect(isOverheadMesh(m2)).toBe(true);
    expect(isOverheadMesh(new THREE.Mesh())).toBe(false);
  });

  it('ghosts when shelf is above head, opaque when head is above shelf', () => {
    const root = new THREE.Group();
    const mat = new THREE.MeshLambertMaterial({ transparent: true, opacity: 1 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
    mesh.name = 'arena-support-underside';
    mesh.userData.overhead = true;
    mesh.userData.shelfY = 0; // mass shelf at ground
    root.add(mesh);
    clearOverheadFadeCache(root);

    // Player standing on high pad (head above shelf) → opaque
    applyOverheadFade(root, 4);
    expect(mat.opacity).toBe(OVERHEAD_OPAQUE);
    expect(mat.depthWrite).toBe(true);

    // Player under the shelf → ghost
    applyOverheadFade(root, -1);
    expect(mat.opacity).toBe(OVERHEAD_GHOST_OPACITY);
    expect(mat.depthWrite).toBe(false);

    // Same head again: idempotent (cache path)
    applyOverheadFade(root, -1);
    expect(mat.opacity).toBe(OVERHEAD_GHOST_OPACITY);
  });

  it('empty hy5-style root is a no-op after first pass', () => {
    const root = new THREE.Group();
    root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)));
    clearOverheadFadeCache(root);
    applyOverheadFade(root, 1);
    applyOverheadFade(root, 2); // cached empty
  });
});
