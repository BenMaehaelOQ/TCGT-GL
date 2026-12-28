/**
 * Shared one-shot burst primitives (detonate, discharge, etc.).
 * Avoids twin flashSphere / spoke helpers per cross VFX file.
 */
import * as THREE from 'three';

const Y_UP = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _mid = new THREE.Vector3();

function raf(fn: () => void): void {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(fn);
  else setTimeout(fn, 16);
}

/** Expanding / fading additive sphere. */
export function flashSphere(
  root: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  color: number,
  startS: number,
  endS: number,
  life: number,
  opacity0: number
): void {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(1, 20, 16),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: opacity0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })
  );
  mesh.position.set(x, y, z);
  mesh.scale.setScalar(startS);
  root.add(mesh);
  const t0 = performance.now();
  const tick = () => {
    const u = (performance.now() - t0) / 1000 / life;
    if (u >= 1) {
      root.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      return;
    }
    const ease = 1 - (1 - u) * (1 - u);
    mesh.scale.setScalar(startS + (endS - startS) * ease);
    (mesh.material as THREE.MeshBasicMaterial).opacity =
      opacity0 * Math.max(0, 1 - u * 1.15);
    raf(tick);
  };
  raf(tick);
}

/** Short 3D radial spokes (not floor rings). */
export function crackleSpokes3d(
  root: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  radius: number,
  n = 10,
  colors: [number, number] = [0xffffaa, 0xff8833]
): void {
  const geo = new THREE.CylinderGeometry(1, 1, 1, 5, 1);
  for (let i = 0; i < n; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.random() * Math.PI * 0.6;
    const len = radius * (0.45 + Math.random() * 0.7);
    const bx = x + Math.sin(phi) * Math.cos(theta) * len;
    const by = y + Math.cos(phi) * len * 0.9;
    const bz = z + Math.sin(phi) * Math.sin(theta) * len;
    const dx = bx - x;
    const dy = by - y;
    const dz = bz - z;
    const L = Math.hypot(dx, dy, dz);
    if (L < 1e-4) continue;
    const mat = new THREE.MeshBasicMaterial({
      color: i % 2 === 0 ? colors[0] : colors[1],
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(geo, mat);
    _mid.set(x + dx * 0.5, y + dy * 0.5, z + dz * 0.5);
    _dir.set(dx / L, dy / L, dz / L);
    mesh.position.copy(_mid);
    mesh.scale.set(0.03, L, 0.03);
    mesh.quaternion.setFromUnitVectors(Y_UP, _dir);
    mesh.frustumCulled = false;
    root.add(mesh);
    const t0 = performance.now();
    const life = 180 + Math.random() * 120;
    const fade = () => {
      const u = (performance.now() - t0) / life;
      if (u >= 1) {
        root.remove(mesh);
        mat.dispose();
        return;
      }
      mat.opacity = 0.95 * (1 - u);
      raf(fade);
    };
    raf(fade);
  }
}
