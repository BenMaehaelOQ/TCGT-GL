import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';

vi.mock('./fuseBurst', () => ({
  shockedFuseBurst: () => {},
}));

import { bakePosedMeshShell } from './shockMeshShell';
import {
  SHOCK_BELT_CHANCE,
  disposeShockedRisen,
  dressShockedRisen,
  tickShockedRisen,
} from './risenCrackle';

/** Pill body — capsule path must light up. */
function makePill(): THREE.Group {
  const g = new THREE.Group();
  const pill = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.32, 0.85, 4, 8),
    new THREE.MeshStandardMaterial()
  );
  pill.position.y = 0.9;
  g.add(pill);
  g.updateMatrixWorld(true);
  return g;
}

/**
 * Simple skinned chain with bind verts spanning height.
 * (Real zombie uses same skinning path as RadiantOutline mask.)
 */
function makeSkinnedPillar(): THREE.Group {
  const root = new THREE.Group();
  const bone0 = new THREE.Bone();
  bone0.name = 'Hips';
  bone0.position.set(0, 0, 0);
  const bone1 = new THREE.Bone();
  bone1.name = 'Head';
  bone1.position.set(0, 1.6, 0);
  bone0.add(bone1);
  root.add(bone0);

  // Vertical stack of verts 0→1.6 with full weight on bones
  const n = 40;
  const positions = new Float32Array(n * 3);
  const normals = new Float32Array(n * 3);
  const skinIndex = new Float32Array(n * 4);
  const skinWeight = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    positions[i * 3] = Math.cos(t * 6) * 0.2;
    positions[i * 3 + 1] = t * 1.6;
    positions[i * 3 + 2] = Math.sin(t * 6) * 0.2;
    normals[i * 3] = Math.cos(t * 6);
    normals[i * 3 + 1] = 0;
    normals[i * 3 + 2] = Math.sin(t * 6);
    // Blend hips→head by height
    skinIndex[i * 4] = 0;
    skinIndex[i * 4 + 1] = 1;
    skinWeight[i * 4] = 1 - t;
    skinWeight[i * 4 + 1] = t;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));

  const skinned = new THREE.SkinnedMesh(
    geo,
    new THREE.MeshStandardMaterial()
  );
  const skeleton = new THREE.Skeleton([bone0, bone1]);
  skinned.add(bone0);
  skinned.bind(skeleton);
  root.add(skinned);
  root.updateMatrixWorld(true);
  skeleton.update();
  return root;
}

describe('capsule crackle base', () => {
  it('dresses seg pool on pill (pretty VFX always works)', () => {
    const body = makePill();
    const scene = new THREE.Group();
    dressShockedRisen(scene, body, { x: 0, y: 0, z: 0 });
    expect(body.userData.shockedDressed).toBe(true);
    const segs = body.userData.shockSegs as {
      active: boolean;
      mesh: THREE.Mesh;
    }[];
    expect(segs.length).toBeGreaterThan(50);
    const active = segs.filter((s) => s.active);
    expect(active.length).toBeGreaterThan(10);
    expect(body.getObjectByName('shock-body-fx')).toBeTruthy();
    // Full-body cloak, not a collapsed ring
    const ys = active.map((s) => s.mesh.position.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0.35);
    // Tick rebuild still lights segs (shared graph path)
    tickShockedRisen(body, 0.2, 1.0);
    expect(segs.filter((s) => s.active).length).toBeGreaterThan(10);
    disposeShockedRisen(body);
  });

  it('electric keeps optional belt path (fire is the one with 0)', () => {
    expect(SHOCK_BELT_CHANCE).toBe(0.7);
  });
});

describe('posed mesh shell (outline skinning path)', () => {
  it('samples full-height posed surface from skinned mesh', () => {
    const body = makeSkinnedPillar();
    const shell = bakePosedMeshShell(body);
    expect(shell).not.toBeNull();
    expect(shell!.nPts).toBeGreaterThanOrEqual(32);
    expect(shell!.maxY - shell!.minY).toBeGreaterThan(0.8);
  });
});
