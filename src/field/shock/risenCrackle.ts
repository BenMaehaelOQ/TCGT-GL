/**
 * Shocked risen surface crackle.
 * Base: Ben-approved capsule walk (pretty, always works).
 * Upgrade: posed skinned-mesh shell (RadiantOutline skinning path) when available.
 * Graph engine: bodySurfaceCrackle (shared with fire).
 * @see RISEN_CRACKLE_PORT.md
 */
import * as THREE from 'three';
import { shockedFuseBurst } from './fuseBurst';
import {
  rebuildBodySurfaceNetwork,
  refreshBodyShell,
  type SurfaceSeg,
} from './bodySurfaceCrackle';
import { SHARED_GEO, makeSegMat } from './strokeCore';

const SEG_POOL = 110;

/** Graph flicker — re-path crackle, not full shell bake. */
const GRAPH_REBUILD_MIN = 0.07;
const GRAPH_REBUILD_JITTER = 0.04;
/** Posed silhouette bake rate (expensive skinned sample). */
const SHELL_REFRESH_MIN = 0.25;
const SHELL_REFRESH_JITTER = 0.1;

const CRACKLE_COLOR = 0xcc99ff;
const FLASH_COLOR = 0xffffcc;

/** Electric keeps optional torso arc; fire uses 0. */
export const SHOCK_BELT_CHANCE = 0.7;

type BoltSeg = SurfaceSeg & { flash: boolean };

function rebuildBodyNetwork(mesh: THREE.Object3D): void {
  const segs = mesh.userData.shockSegs as BoltSeg[] | undefined;
  const matCrackle = mesh.userData.shockMatCrackle as
    | THREE.MeshBasicMaterial
    | undefined;
  const matFlash = mesh.userData.shockMatFlash as
    | THREE.MeshBasicMaterial
    | undefined;
  if (!segs || !matCrackle || !matFlash) return;
  rebuildBodySurfaceNetwork(mesh, {
    segs,
    matCold: matCrackle,
    matHot: matFlash,
    beltChance: SHOCK_BELT_CHANCE,
  });
}

/**
 * Shocked risen: electric crackle along the body surface with tip forks.
 * Parent = mesh (local). No ground field.
 */
export function dressShockedRisen(
  root: THREE.Object3D,
  mesh: THREE.Object3D,
  pos: { x: number; y: number; z: number }
): void {
  const firstDress = !mesh.userData.shockedDressed;
  // Fuse only on first dress — re-shock must not spam particles
  if (firstDress) {
    shockedFuseBurst(root, pos, 1.35);
  }

  refreshBodyShell(mesh);
  mesh.userData.shockShellCd =
    SHELL_REFRESH_MIN + Math.random() * SHELL_REFRESH_JITTER;

  if (!mesh.userData.shockEmissiveSet) {
    mesh.userData.shockEmissiveSet = true;
    const backup: {
      mat: THREE.MeshStandardMaterial;
      hex: number;
      intensity: number;
    }[] = [];
    mesh.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.name.startsWith('shock-') || m.name.startsWith('burn-'))
        return;
      const mat = m.material as THREE.MeshStandardMaterial;
      if (mat && 'emissive' in mat) {
        backup.push({
          mat,
          hex: mat.emissive.getHex(),
          intensity: mat.emissiveIntensity,
        });
        // Brighter violet so shock-risen don't sink into dark arena
        mat.emissive.setHex(0x9966ff);
        mat.emissiveIntensity = Math.max(mat.emissiveIntensity, 0.7);
        mat.needsUpdate = true;
      }
    });
    mesh.userData.shockEmissiveBackup = backup;
  }

  if (!firstDress) {
    rebuildBodyNetwork(mesh);
    return;
  }
  mesh.userData.shockedDressed = true;

  const fx = new THREE.Group();
  fx.name = 'shock-body-fx';
  mesh.add(fx);
  mesh.userData.shockZombieFx = fx;
  mesh.userData.shockForkRebuild = 0;

  const matCrackle = makeSegMat(CRACKLE_COLOR, 0.9);
  const matFlash = makeSegMat(FLASH_COLOR, 0.9);
  mesh.userData.shockMatCrackle = matCrackle;
  mesh.userData.shockMatFlash = matFlash;

  const segs: BoltSeg[] = [];
  for (let i = 0; i < SEG_POOL; i++) {
    const m = new THREE.Mesh(SHARED_GEO, matCrackle);
    m.visible = false;
    m.name = 'shock-seg';
    m.frustumCulled = false;
    fx.add(m);
    segs.push({ mesh: m, active: false, flash: false });
  }
  mesh.userData.shockSegs = segs;
  rebuildBodyNetwork(mesh);
}

export function tickShockedRisen(
  mesh: THREE.Object3D,
  dt: number,
  t: number
): void {
  if (!mesh.userData.shockedDressed) return;

  let shellCd = (mesh.userData.shockShellCd as number) ?? 0;
  shellCd -= dt;
  if (shellCd <= 0) {
    refreshBodyShell(mesh);
    shellCd = SHELL_REFRESH_MIN + Math.random() * SHELL_REFRESH_JITTER;
  }
  mesh.userData.shockShellCd = shellCd;

  let rebuild = (mesh.userData.shockForkRebuild as number) ?? 0;
  rebuild -= dt;
  if (rebuild <= 0) {
    rebuild = GRAPH_REBUILD_MIN + Math.random() * GRAPH_REBUILD_JITTER;
    rebuildBodyNetwork(mesh);
  }
  mesh.userData.shockForkRebuild = rebuild;

  const matCrackle = mesh.userData.shockMatCrackle as
    | THREE.MeshBasicMaterial
    | undefined;
  const matFlash = mesh.userData.shockMatFlash as
    | THREE.MeshBasicMaterial
    | undefined;
  if (matCrackle) {
    matCrackle.opacity = 0.65 + Math.sin(t * 20) * 0.25;
  }
  if (matFlash) {
    matFlash.opacity = 0.75 + Math.sin(t * 22 + 1) * 0.2;
  }
}

export function disposeShockedRisen(mesh: THREE.Object3D): void {
  for (const key of ['shockField', 'shockZombieFx'] as const) {
    const fx = mesh.userData[key] as THREE.Object3D | undefined;
    if (!fx) continue;
    fx.removeFromParent();
    mesh.userData[key] = undefined;
  }

  const matCrackle = mesh.userData.shockMatCrackle as
    | THREE.MeshBasicMaterial
    | undefined;
  const matFlash = mesh.userData.shockMatFlash as
    | THREE.MeshBasicMaterial
    | undefined;
  matCrackle?.dispose();
  matFlash?.dispose();
  mesh.userData.shockMatCrackle = undefined;
  mesh.userData.shockMatFlash = undefined;

  mesh.userData.shockSegs = undefined;
  mesh.userData.shockedDressed = false;
  mesh.userData.shockStoneDressed = false;
  mesh.userData.shockMeshShell = undefined;
  mesh.userData.shockShellCd = undefined;
  mesh.userData.shockForkRebuild = undefined;

  const backup = mesh.userData.shockEmissiveBackup as
    | { mat: THREE.MeshStandardMaterial; hex: number; intensity: number }[]
    | undefined;
  if (backup) {
    for (const b of backup) {
      b.mat.emissive.setHex(b.hex);
      b.mat.emissiveIntensity = b.intensity;
    }
  }
  mesh.userData.shockEmissiveBackup = undefined;
  mesh.userData.shockEmissiveSet = false;
}
