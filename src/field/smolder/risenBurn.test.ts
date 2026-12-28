import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';

vi.mock('../vfx/PunchyVfx', () => ({
  punchyBurst: () => {},
}));

vi.mock('../vfxAssets', () => ({
  VFX_PARTICLES: {
    heat_glow: '/vfx/particles/heat_glow.png',
    smoke_puff: '/vfx/particles/smoke_puff.png',
    ember: '/vfx/particles/ember.png',
    flame_f0: '/vfx/particles/flame_f0.png',
  },
  FLAME_LOOP_FRAMES: [
    '/vfx/particles/flame_f0.png',
    '/vfx/particles/flame_f1.png',
    '/vfx/particles/flame_f2.png',
    '/vfx/particles/flame_f3.png',
  ],
  FLAME_LOOP_FPS: 10,
  loadVfxTexture: () => Promise.resolve(new THREE.Texture()),
  loadFlameLoopTextures: () =>
    Promise.resolve([
      new THREE.Texture(),
      new THREE.Texture(),
      new THREE.Texture(),
      new THREE.Texture(),
    ]),
}));

import { countVisibleSheets, sheetHeightSpan } from './burnUpdraft';
import { disposeBurnedRisen, dressBurnedRisen, tickBurnedRisen } from './risenBurn';

function makePill(): THREE.Group {
  const g = new THREE.Group();
  const pill = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.32, 0.85, 4, 8),
    new THREE.MeshStandardMaterial({
      color: 0x4a6b3a,
      emissive: 0x000000,
      emissiveIntensity: 0,
    })
  );
  pill.position.y = 0.9;
  g.add(pill);
  g.updateMatrixWorld(true);
  return g;
}

describe('dressBurnedRisen (flame flipbook cloak)', () => {
  it('dresses stacked tongues + flecks — no trail / stroke segs', () => {
    const body = makePill();
    const scene = new THREE.Group();
    dressBurnedRisen(scene, body, { x: 0, y: 0, z: 0 });

    expect(body.userData.burnedDressed).toBe(true);
    expect(body.getObjectByName('burn-body-fx')).toBeTruthy();
    expect(body.userData.burnSegs).toBeUndefined();
    expect(scene.getObjectByName('burn-heat-trail')).toBeFalsy();

    expect(countVisibleSheets(body)).toBeGreaterThanOrEqual(6);
    expect(sheetHeightSpan(body)).toBeGreaterThan(0.25);
    expect(body.getObjectByName('burn-under')).toBeTruthy();
    expect(body.getObjectByName('burn-fleck')).toBeTruthy();

    // Life cycle advances without exploding
    for (let i = 0; i < 20; i++) {
      tickBurnedRisen(body, 0.05, i * 0.05);
    }
    expect(countVisibleSheets(body)).toBeGreaterThanOrEqual(4);

    disposeBurnedRisen(body);
    expect(body.userData.burnedDressed).toBe(false);
  });

  it('clones body materials so shared GLB cache stays clean', () => {
    const shared = new THREE.MeshStandardMaterial({
      color: 0x4a6b3a,
      emissive: 0x000000,
      emissiveIntensity: 0,
    });
    const body = new THREE.Group();
    const pill = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.3, 0.8, 4, 8),
      shared
    );
    body.add(pill);
    body.updateMatrixWorld(true);
    const scene = new THREE.Group();
    dressBurnedRisen(scene, body, { x: 0, y: 0, z: 0 });
    expect(pill.material).not.toBe(shared);
    expect(shared.emissive.getHex()).toBe(0x000000);
    disposeBurnedRisen(body);
    expect(shared.emissive.getHex()).toBe(0x000000);
  });
});
