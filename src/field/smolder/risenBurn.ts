/**
 * Fire + Death → burning risen body cloak.
 * fal flame flipbook tongues + heat underlay + smoke + rising flecks.
 * No heat trail. No crackle fork.
 * Wire: pendingBurn → applyTag('burn') → dress/tick until dispose.
 *
 * Materials are cloned on dress so shared GLB mats aren't mutated
 * (prevents undead-green flash / cross-unit pollution on dispose).
 */
import * as THREE from 'three';
import { punchyBurst } from '../vfx/PunchyVfx';
import { refreshBodyShell } from '../shock/bodySurfaceCrackle';
import {
  disposeBurnUpdraft,
  initBurnUpdraft,
  tickBurnUpdraft,
} from './burnUpdraft';

const SHELL_MIN = 0.25;
const SHELL_JIT = 0.1;

/**
 * Warm fire glow on body — bright enough to read under arena lights.
 * Dark coal (0x4a1808) made fire-risen look black next to card summons.
 */
const BURN_EMISSIVE = 0xff6622;
const BURN_EMISSIVE_I = 0.55;

type EmissiveBackup = {
  mat: THREE.MeshStandardMaterial;
  hex: number;
  intensity: number;
};

/**
 * Clone standard materials on this mesh tree once so burn emissive
 * doesn't mutate SkeletonUtils-shared GLB materials (cache pollution →
 * green/wrong tint on other units and on death restore).
 */
function ensurePrivateMats(mesh: THREE.Object3D): void {
  if (mesh.userData.burnMatsCloned) return;
  mesh.userData.burnMatsCloned = true;
  mesh.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.material) return;
    if (m.name.startsWith('shock-') || m.name.startsWith('burn-')) return;
    if (Array.isArray(m.material)) {
      m.material = m.material.map((mat) => mat.clone());
    } else {
      m.material = m.material.clone();
    }
  });
}

function applyBurnEmissive(mesh: THREE.Object3D): void {
  ensurePrivateMats(mesh);

  if (mesh.userData.burnEmissiveSet) {
    // Already set on this instance — keep soft coal
    mesh.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.name.startsWith('shock-') || m.name.startsWith('burn-'))
        return;
      const mat = m.material as THREE.MeshStandardMaterial;
      if (mat && 'emissive' in mat) {
        mat.emissive.setHex(BURN_EMISSIVE);
        mat.emissiveIntensity = Math.max(mat.emissiveIntensity, BURN_EMISSIVE_I);
      }
    });
    return;
  }

  // Don't fight electric purple if both somehow active
  if (mesh.userData.shockEmissiveSet) {
    mesh.userData.burnEmissiveSet = true;
    return;
  }

  mesh.userData.burnEmissiveSet = true;
  const backup: EmissiveBackup[] = [];
  mesh.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.name.startsWith('shock-') || m.name.startsWith('burn-'))
      return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const raw of mats) {
      const mat = raw as THREE.MeshStandardMaterial;
      if (!mat || !('emissive' in mat)) continue;
      backup.push({
        mat,
        hex: mat.emissive.getHex(),
        intensity: mat.emissiveIntensity,
      });
      mat.emissive.setHex(BURN_EMISSIVE);
      mat.emissiveIntensity = Math.max(mat.emissiveIntensity, BURN_EMISSIVE_I);
      mat.needsUpdate = true;
    }
  });
  mesh.userData.burnEmissiveBackup = backup;
}

export function dressBurnedRisen(
  root: THREE.Object3D,
  mesh: THREE.Object3D,
  pos: { x: number; y: number; z: number }
): void {
  const first = !mesh.userData.burnedDressed;
  if (first) {
    punchyBurst(root, {
      x: pos.x,
      y: pos.y + 0.75,
      z: pos.z,
      radius: 0.7,
      plume: 'ember',
      fleck: 'heat_glow',
      plumeColor: 0xff8833,
      fleckColor: 0xffcc88,
      power: 0.65,
      lift: 2.0,
      plumeN: 8,
      fleckN: 6,
      ring: false,
      flash: false,
    });
  }

  refreshBodyShell(mesh);
  mesh.userData.burnShellCd = SHELL_MIN + Math.random() * SHELL_JIT;
  applyBurnEmissive(mesh);

  if (!first) return;

  mesh.userData.burnedDressed = true;

  const fx = new THREE.Group();
  fx.name = 'burn-body-fx';
  mesh.add(fx);
  mesh.userData.burnZombieFx = fx;

  initBurnUpdraft(fx, mesh);
}

export type BurnMotion = {
  x: number;
  y: number;
  z: number;
  moving?: boolean;
  vx?: number;
  vz?: number;
  speed?: number;
  facing?: number;
};

export function tickBurnedRisen(
  mesh: THREE.Object3D,
  dt: number,
  t: number,
  motion?: BurnMotion
): void {
  if (!mesh.userData.burnedDressed) return;

  let shellCd = (mesh.userData.burnShellCd as number) ?? 0;
  shellCd -= dt;
  if (shellCd <= 0) {
    refreshBodyShell(mesh);
    shellCd = SHELL_MIN + Math.random() * SHELL_JIT;
  }
  mesh.userData.burnShellCd = shellCd;

  tickBurnUpdraft(mesh, dt, t, {
    vx: motion?.vx,
    vz: motion?.vz,
    speed: motion?.speed,
    facing: motion?.facing,
  });
}

export function disposeBurnedRisen(mesh: THREE.Object3D): void {
  disposeBurnUpdraft(mesh);

  const fx = mesh.userData.burnZombieFx as THREE.Object3D | undefined;
  if (fx) {
    fx.removeFromParent();
    mesh.userData.burnZombieFx = undefined;
  }

  mesh.userData.burnedDressed = false;
  mesh.userData.burnMeshShell = undefined;
  mesh.userData.burnShellCd = undefined;

  const backup = mesh.userData.burnEmissiveBackup as
    | EmissiveBackup[]
    | undefined;
  // Only restore if we own private clones and shock isn't holding the look
  if (backup && !mesh.userData.shockedDressed) {
    for (const b of backup) {
      b.mat.emissive.setHex(b.hex);
      b.mat.emissiveIntensity = b.intensity;
    }
  }
  mesh.userData.burnEmissiveBackup = undefined;
  mesh.userData.burnEmissiveSet = false;
  // leave burnMatsCloned — clones die with the rig dispose
}
