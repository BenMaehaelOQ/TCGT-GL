/**
 * Shared crackle stroke primitives (geometry, place, radii).
 */
import * as THREE from 'three';

const Y_UP = new THREE.Vector3(0, 1, 0);
const _mid = new THREE.Vector3();
const _dir = new THREE.Vector3();

/** Thin crackle stroke radius (world). */
export const CRACKLE_R = 0.011;
/** Brighter primary stroke. */
export const FLASH_R = 0.018;
/** Tip fork stroke. */
export const FORK_R = 0.009;

export const SHARED_GEO = new THREE.CylinderGeometry(1, 1, 1, 5, 1);

export interface BoltPoint {
  x: number;
  y: number;
  z: number;
}

export function makeSegMat(color: number, opacity: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

/** Place a unit cylinder as a thin stroke from A→B. */
export function placeStrokeSeg(
  mesh: THREE.Mesh,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  radius: number
): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-4) {
    mesh.visible = false;
    return false;
  }
  _mid.set((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5);
  _dir.set(dx / len, dy / len, dz / len);
  mesh.position.copy(_mid);
  mesh.scale.set(radius, len, radius);
  mesh.quaternion.setFromUnitVectors(Y_UP, _dir);
  mesh.visible = true;
  return true;
}

/**
 * Build a temporary group of crackle segs along a polyline, then auto-dispose.
 * Colors: warm core + violet secondary (risen language).
 */
