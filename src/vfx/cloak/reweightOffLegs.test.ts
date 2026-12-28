import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { reweightCloakOffLegs } from './reweightOffLegs';

function makeSkinned(): {
  mesh: THREE.SkinnedMesh;
  mask: Uint8Array;
} {
  // Minimal skeleton: Hips, LeftUpLeg, Spine
  const hips = new THREE.Bone();
  hips.name = 'Hips';
  const leg = new THREE.Bone();
  leg.name = 'LeftUpLeg';
  const spine = new THREE.Bone();
  spine.name = 'Spine';
  hips.add(leg);
  hips.add(spine);

  const bones = [hips, leg, spine];
  const skeleton = new THREE.Skeleton(bones);

  // 2 verts: 0 = pure leg cloak, 1 = torso (no reweight)
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([0.3, 0.2, 0, 0, 1, 0]), 3)
  );
  // UNSIGNED_BYTE joints like Meshy
  geo.setAttribute(
    'skinIndex',
    new THREE.BufferAttribute(new Uint8Array([1, 0, 0, 0, 0, 2, 0, 0]), 4)
  );
  geo.setAttribute(
    'skinWeight',
    new THREE.BufferAttribute(new Float32Array([1, 0, 0, 0, 0.7, 0.3, 0, 0]), 4)
  );

  const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshBasicMaterial());
  mesh.add(hips);
  mesh.bind(skeleton);

  const mask = new Uint8Array([1, 0]);
  return { mesh, mask };
}

describe('reweightCloakOffLegs', () => {
  it('moves pure-leg cloak vert onto hips/spine without corrupting counts', () => {
    const { mesh, mask } = makeSkinned();
    const n = reweightCloakOffLegs(mesh, mask);
    expect(n).toBe(1);

    const si = mesh.geometry.getAttribute('skinIndex') as THREE.BufferAttribute;
    const sw = mesh.geometry.getAttribute('skinWeight') as THREE.BufferAttribute;

    // Vert 0 should no longer reference bone 1 (LeftUpLeg) as primary
    const joints = [si.getX(0), si.getY(0), si.getZ(0), si.getW(0)];
    const weights = [sw.getX(0), sw.getY(0), sw.getZ(0), sw.getW(0)];
    expect(joints[0]).toBe(0); // Hips
    expect(weights[0]).toBeGreaterThan(0.5);
    // Weights finite and sum ~1
    const sum = weights.reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1, 4);
    for (const w of weights) {
      expect(Number.isFinite(w)).toBe(true);
      expect(w).toBeGreaterThanOrEqual(0);
    }

    // Vert 1 untouched (still Hips+Spine mix)
    expect(si.getX(1)).toBe(0);
    expect(si.getY(1)).toBe(2);
  });
});
