/**
 * Electric + Void — discharge arm + exit VFX.
 *
 * Setup: lightning near shaft arms the well (charge crackle on the column).
 * Exit: when void lock ends charged → radial shock at shaft + arcs to victim.
 */
import * as THREE from 'three';
import {
  spawnArcCrackleBolt,
  spawnGroundCrackleCharge,
  spawnShellCrackleCharge,
} from '../shock/lightningStroke';
import { crackleSpokes3d, flashSphere } from './burstPrims';
import { punchyBurst, PunchyLoop } from './PunchyVfx';

export function spawnDischargeCharge(
  root: THREE.Object3D,
  cx: number,
  floorY: number,
  cz: number,
  portalRadius: number,
  portalGap: number
): PunchyLoop {
  const R = Math.max(1.2, portalRadius);
  const midY = floorY + portalGap * 0.45;

  // Column shell voltage
  spawnShellCrackleCharge(root, cx, midY, cz, R * 0.85, {
    durationMs: 900,
    hemisphere: false,
  });
  // Floor plate under shaft — electric disc on void
  spawnGroundCrackleCharge(root, cx, cz, R * 1.15, {
    durationMs: 700,
    y: floorY + 0.05,
  });

  flashSphere(root, cx, midY, cz, 0xffffaa, 0.35, R * 0.9, 0.35, 0.75);
  flashSphere(root, cx, midY, cz, 0xaa66ff, 0.5, R * 1.15, 0.45, 0.5);
  crackleSpokes3d(root, cx, midY, cz, R * 1.1, 7, [0xffff88, 0xcc66ff]);

  punchyBurst(root, {
    x: cx,
    y: midY,
    z: cz,
    radius: R,
    plume: 'spark',
    fleck: 'void_swirl',
    plumeColor: 0xffff88,
    fleckColor: 0xbb66ff,
    power: 1.6,
    lift: portalGap * 0.35,
    plumeN: 18,
    fleckN: 14,
    ring: false,
    flash: false,
  });

  // Sustained charge until void ends
  const loop = new PunchyLoop({
    radius: R * 0.9,
    plume: 'spark',
    fleck: 'void_swirl',
    plumeColor: 0xffff99,
    fleckColor: 0xcc77ff,
    ringColor: 0xaa88ff,
    underglowColor: 0x6644aa,
    surfaceColor: 0x8866ff,
    plumeCap: 14,
    fleckCap: 10,
    spawnEvery: 0.09,
    eruptEvery: 0.85,
    lift: portalGap * 0.4,
    plumeSize: [0.7, 1.5],
    fleckSize: [0.4, 0.9],
    groundPlates: true,
    eruptRing: false,
  });
  loop.root.position.set(cx, floorY, cz);
  root.add(loop.root);
  return loop;
}

/**
 * Void lock ends while charged — discharge shock.
 * Radial crackle at shaft + arcs into the victim + void-electric boom.
 */
export function spawnDischargeExit(
  root: THREE.Object3D,
  shaft: { x: number; y: number; z: number },
  portalRadius: number,
  foe?: { x: number; y: number; z: number } | null
): void {
  const R = Math.max(2.0, portalRadius * 1.5);
  const x = shaft.x;
  const y = shaft.y;
  const z = shaft.z;
  const midY = y + 1.1;

  // Core flash (void purple + electric gold)
  flashSphere(root, x, midY, z, 0xffffff, 0.4, R * 0.55, 0.28, 0.95);
  flashSphere(root, x, midY, z, 0xffff66, 0.55, R * 0.9, 0.4, 0.8);
  flashSphere(root, x, midY, z, 0xaa55ff, 0.7, R * 1.25, 0.55, 0.55);

  // Expanding shell crackle (volumetric — not a floor disc)
  spawnShellCrackleCharge(root, x, midY, z, R * 0.85, {
    durationMs: 620,
    hemisphere: true,
  });
  setTimeout(() => {
    spawnShellCrackleCharge(root, x, midY + 0.2, z, R * 1.15, {
      durationMs: 420,
      hemisphere: true,
    });
  }, 70);

  // Ground radial shock at victim feet (or shaft if no foe)
  const gx = foe?.x ?? x;
  const gz = foe?.z ?? z;
  const gy = foe != null ? Math.min(foe.y, y + 0.1) : y;
  spawnGroundCrackleCharge(root, gx, gz, R, {
    durationMs: 640,
    y: gy + 0.05,
    targets: foe ? [{ x: foe.x, z: foe.z }] : undefined,
  });

  // Arcs: shaft mid → foe torso
  if (foe) {
    const hitY = foe.y > 0.3 ? foe.y + 0.95 : y + 1.2;
    for (let i = 0; i < 3; i++) {
      const jx = (Math.random() - 0.5) * 0.35;
      const jz = (Math.random() - 0.5) * 0.35;
      spawnArcCrackleBolt(
        root,
        x + jx,
        midY + (Math.random() - 0.5) * 0.4,
        z + jz,
        foe.x + (Math.random() - 0.5) * 0.25,
        hitY + (Math.random() - 0.5) * 0.3,
        foe.z + (Math.random() - 0.5) * 0.25,
        {
          ttlMs: 240 + i * 40,
          segs: 14,
          peakMult: 0.4 + Math.random() * 0.25,
          midForks: true,
        }
      );
    }
    // Extra arcs from ground under foe up the body
    spawnArcCrackleBolt(root, gx, gy + 0.08, gz, foe.x, hitY, foe.z, {
      ttlMs: 280,
      segs: 12,
      peakMult: 0.55,
      midForks: true,
    });
  }

  crackleSpokes3d(root, x, midY, z, R * 1.15, 12, [0xffff88, 0xcc66ff]);

  punchyBurst(root, {
    x,
    y: midY,
    z,
    radius: R,
    plume: 'spark',
    fleck: 'void_swirl',
    plumeColor: 0xffff88,
    fleckColor: 0xcc66ff,
    power: 2.6,
    lift: 4.2,
    plumeN: 28,
    fleckN: 22,
    ring: false,
    flash: false,
  });
  punchyBurst(root, {
    x: gx,
    y: gy + 0.4,
    z: gz,
    radius: R * 0.85,
    plume: 'spark',
    fleck: 'curse_mote',
    plumeColor: 0xffee66,
    fleckColor: 0xaa44ff,
    power: 2.0,
    lift: 3.4,
    plumeN: 18,
    fleckN: 16,
    ring: false,
    flash: false,
  });

  // Residual shell pulse
  setTimeout(() => {
    flashSphere(root, x, midY, z, 0xdd88ff, R * 0.5, R * 1.6, 0.45, 0.35);
    crackleSpokes3d(root, x, midY, z, R * 1.3, 6, [0xffff88, 0xcc66ff]);
  }, 90);
}
