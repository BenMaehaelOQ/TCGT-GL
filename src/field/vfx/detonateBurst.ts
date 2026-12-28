/**
 * Fire+Electric detonate — volumetric fireball + hemispheric shell crackle.
 * No flat discs / ground rings (flat = bad).
 */
import * as THREE from 'three';
import { spawnShellCrackleCharge } from '../shock/lightningStroke';
import { crackleSpokes3d, flashSphere } from './burstPrims';
import { punchyBurst } from './PunchyVfx';

function expandShell(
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
    new THREE.SphereGeometry(1, 28, 20),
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
      opacity0 * (1 - u) * (1 - u * 0.4);
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(tick);
    } else {
      setTimeout(tick, 16);
    }
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(tick);
  else setTimeout(tick, 16);
}

export function spawnDetonateExplosion(
  root: THREE.Object3D,
  pos: { x: number; y: number; z: number },
  patchRadius: number
): void {
  const R = Math.max(3.6, patchRadius * 3.1);
  const x = pos.x;
  // Lift center so the ball sits in volume, not glued to floor
  const y = pos.y + Math.max(0.85, R * 0.28);
  const z = pos.z;

  // --- Volumetric core flashes ---
  flashSphere(root, x, y, z, 0xffffff, 0.45, R * 0.7, 0.3, 1.0);
  flashSphere(root, x, y, z, 0xffff66, 0.6, R * 1.0, 0.4, 0.88);
  flashSphere(root, x, y, z, 0xff7700, 0.85, R * 1.3, 0.55, 0.72);
  flashSphere(root, x, y, z, 0xff2200, 1.1, R * 1.55, 0.72, 0.5);

  // Expanding spherical shells (3D shockwave, not floor rings)
  expandShell(root, x, y, z, 0xffffaa, 0.5, R * 1.4, 0.38, 0.55);
  expandShell(root, x, y, z, 0xff8833, 0.7, R * 1.85, 0.5, 0.4);
  expandShell(root, x, y, z, 0xff3300, 1.0, R * 2.25, 0.65, 0.28);

  // 3D crackle spokes through the ball
  crackleSpokes3d(root, x, y, z, R * 1.1);

  // Lightning crawls the **hemisphere shell** (risen language, not flat disc)
  spawnShellCrackleCharge(root, x, y, z, R * 0.95, {
    durationMs: 700,
    hemisphere: true,
  });
  setTimeout(() => {
    spawnShellCrackleCharge(root, x, y, z, R * 1.2, {
      durationMs: 480,
      hemisphere: true,
    });
  }, 85);

  // Particle fireball — ring/flash OFF (those are flat floor stamps in punchy)
  punchyBurst(root, {
    x,
    y,
    z,
    radius: R * 1.05,
    plume: 'ember',
    fleck: 'spark',
    plumeColor: 0xff2200,
    fleckColor: 0xffff66,
    power: 4.2,
    lift: 5.8,
    plumeN: 48,
    fleckN: 40,
    ring: false,
    flash: false,
  });

  punchyBurst(root, {
    x,
    y: y + 0.2,
    z,
    radius: R * 0.9,
    plume: 'heat_glow',
    fleck: 'ember',
    plumeColor: 0xffcc33,
    fleckColor: 0xff4400,
    power: 3.4,
    lift: 4.8,
    plumeN: 32,
    fleckN: 28,
    ring: false,
    flash: false,
  });

  punchyBurst(root, {
    x,
    y: y + 0.35,
    z,
    radius: R * 0.75,
    plume: 'spark',
    fleck: 'spark',
    plumeColor: 0xffffee,
    fleckColor: 0xaaddff,
    power: 2.8,
    lift: 4.2,
    plumeN: 24,
    fleckN: 36,
    ring: false,
    flash: false,
  });

  setTimeout(() => {
    punchyBurst(root, {
      x,
      y: y + 0.4,
      z,
      radius: R * 1.15,
      plume: 'heat_glow',
      fleck: 'ember',
      plumeColor: 0xff7733,
      fleckColor: 0xff1100,
      power: 2.5,
      lift: 3.4,
      plumeN: 22,
      fleckN: 18,
      ring: false,
      flash: false,
    });
    expandShell(root, x, y, z, 0xffaa44, R * 0.6, R * 2.5, 0.6, 0.32);
    crackleSpokes3d(root, x, y, z, R * 1.2);
  }, 70);

  setTimeout(() => {
    punchyBurst(root, {
      x,
      y: y + 0.15,
      z,
      radius: R * 0.95,
      plume: 'ember',
      fleck: 'spark',
      plumeColor: 0xff1100,
      fleckColor: 0xffee55,
      power: 2.0,
      lift: 2.8,
      plumeN: 16,
      fleckN: 22,
      ring: false,
      flash: false,
    });
  }, 140);
}
