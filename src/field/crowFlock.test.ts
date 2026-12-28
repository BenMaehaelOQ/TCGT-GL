import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  findHelixSpin,
  makeHelix,
  promoteTornadoUserData,
} from '../ability/abilityVisuals';
import { createCrowFlock } from './crowFlock';

describe('tornado helix', () => {
  it('exposes a helixSpin group with multiple tube arms', () => {
    const g = makeHelix(2.5, 0xaaccff, 4.5);
    const spin = g.userData.helixSpin as THREE.Group;
    expect(spin).toBeTruthy();
    expect(spin.children.length).toBeGreaterThanOrEqual(3);
    let tubes = 0;
    spin.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) tubes++;
    });
    expect(tubes).toBeGreaterThanOrEqual(3);
  });

  it('promoteTornadoUserData puts helixSpin on zone root for tick', () => {
    const root = new THREE.Group();
    const helix = makeHelix(2.5, 0xaaccff, 4.5);
    root.add(helix);
    // Without promote, root has no spin (the original bug)
    expect(root.userData.helixSpin).toBeUndefined();
    promoteTornadoUserData(root, helix);
    expect(findHelixSpin(root)).toBeTruthy();
    expect(root.userData.helixSpin).toBe(helix.userData.helixSpin);
  });
});

describe('crow flock', () => {
  it('spawns fal crow sprites mid-pillar (not pill capsules)', () => {
    const host = new THREE.Group();
    let r = 2.5;
    const colH = 5.5;
    const flock = createCrowFlock(host, () => r, () => colH);
    expect(host.children).toContain(flock.group);
    expect(flock.group.name).toBe('crow-flock');
    expect(flock.group.children.length).toBe(5);

    // Sprites only — no mesh capsules (risen pills)
    let capsules = 0;
    let sprites = 0;
    flock.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.geometry?.type === 'CapsuleGeometry') capsules++;
      if ((o as THREE.Sprite).isSprite) sprites++;
    });
    expect(capsules).toBe(0);
    expect(sprites).toBe(5);

    flock.tick(0.016);
    // Birds fly mid–upper pillar — above head height (~1.7m)
    for (const child of flock.group.children) {
      expect(child.position.y).toBeGreaterThanOrEqual(1.7);
      expect(child.position.y).toBeLessThan(colH * 0.95);
    }

    const p0 = flock.group.children[0]!.position.clone();
    flock.tick(0.5);
    const p1 = flock.group.children[0]!.position.clone();
    expect(p0.distanceTo(p1)).toBeGreaterThan(0.05);

    // Orbit scales with tornado grow — some birds on outer bands
    r = 4;
    flock.tick(0.05);
    let maxDist = 0;
    for (const child of flock.group.children) {
      maxDist = Math.max(
        maxDist,
        Math.hypot(child.position.x, child.position.z)
      );
    }
    expect(maxDist).toBeGreaterThan(2.5);

    // Hunt: birds leave orbit toward foe
    const foe = new THREE.Vector3(6, 0, 0);
    host.position.set(0, 0, 0);
    host.updateMatrixWorld(true);
    for (let i = 0; i < 40; i++) {
      flock.tick(0.05, { hunt: true, foeWorld: foe });
    }
    // At least some birds should have moved toward +X (foe)
    let maxX = -999;
    for (const child of flock.group.children) {
      maxX = Math.max(maxX, child.position.x);
    }
    expect(maxX).toBeGreaterThan(1.5);

    flock.dispose(host);
    expect(host.children).not.toContain(flock.group);
  });
});

describe('crow loop assets', () => {
  it('exposes 7 loop frame paths', async () => {
    const { CROW_LOOP_FRAMES } = await import('./vfxAssets');
    expect(CROW_LOOP_FRAMES.length).toBe(7);
    expect(CROW_LOOP_FRAMES[0]).toContain('crow_00');
    expect(CROW_LOOP_FRAMES[6]).toContain('crow_06');
  });
});
