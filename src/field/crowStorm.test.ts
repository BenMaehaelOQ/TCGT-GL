import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { ActiveZone } from '../ability/abilityTypes';
import { airHasCrowFuse, deathOverlapsAir, deathSnapsNearAir } from './crowStorm';

function air(x = 0, z = 0, r = 2): ActiveZone {
  return {
    id: 1,
    kind: 'air',
    pos: new THREE.Vector3(x, 0, z),
    radius: r,
    ttl: 10,
    mesh: new THREE.Object3D(),
  };
}

function death(id: number, x = 0, z = 0, r = 2): ActiveZone {
  return {
    id,
    kind: 'death',
    pos: new THREE.Vector3(x, 0, z),
    radius: r,
    ttl: 10,
    mesh: new THREE.Object3D(),
  };
}

describe('crow fuse (local + world death snaps)', () => {
  it('local death overlaps air', () => {
    const a = air();
    expect(deathOverlapsAir(a, [death(2)])).toBe(true);
    expect(deathOverlapsAir(a, [death(2, 20, 0)])).toBe(false);
  });

  it('world death snaps near air counts for fuse', () => {
    const a = air();
    expect(deathSnapsNearAir(a, [{ x: 0.5, z: 0, radius: 2 }])).toBe(true);
    expect(deathSnapsNearAir(a, [{ x: 50, z: 0, radius: 2 }])).toBe(false);
  });

  it('airHasCrowFuse uses world death when local has none', () => {
    const a = air();
    // no local death zones
    expect(airHasCrowFuse(a, [a], undefined)).toBe(false);
    expect(
      airHasCrowFuse(a, [a], [{ x: 0, z: 0, radius: 2.5 }])
    ).toBe(true);
  });

  it('crowFlock present forces fuse true', () => {
    const a = air();
    // Minimal stand-in — only presence is checked
    a.crowFlock = {
      group: new THREE.Group(),
      tick: () => [],
      dispose: () => {},
    } as NonNullable<ActiveZone['crowFlock']>;
    expect(airHasCrowFuse(a, [a], undefined)).toBe(true);
  });
});
