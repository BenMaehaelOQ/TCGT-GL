import * as THREE from 'three';
import { punchyBurst } from '../vfx/PunchyVfx';

/** Dual fuse burst at a world point. */
export function shockedFuseBurst(
  root: THREE.Object3D,
  pos: { x: number; y: number; z: number },
  power = 1.35
): void {
  // spark flecks only — shock_arc fal PNG is a cartoon S-bolt silhouette
  punchyBurst(root, {
    x: pos.x,
    y: pos.y + 0.9,
    z: pos.z,
    radius: 1.5 * power,
    plume: 'spark',
    fleck: 'spark',
    plumeColor: 0xffff88,
    fleckColor: 0xeeff66,
    power,
    lift: 2.8,
    plumeN: 14,
    fleckN: 16,
    ring: false,
    flash: false,
  });
  punchyBurst(root, {
    x: pos.x,
    y: pos.y + 0.75,
    z: pos.z,
    radius: 1.25 * power,
    plume: 'miasma',
    fleck: 'curse_mote',
    plumeColor: 0x9966cc,
    fleckColor: 0xdd88ff,
    power: power * 0.9,
    lift: 2.1,
    plumeN: 12,
    fleckN: 12,
    ring: false,
    flash: false,
  });
}

export function shockedMeleeBurst(
  root: THREE.Object3D,
  pos: { x: number; y: number; z: number }
): void {
  shockedFuseBurst(root, pos, 1.05);
}
