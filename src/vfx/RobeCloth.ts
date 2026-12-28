import * as THREE from 'three';
import { classifyCloakVerts } from './cloak/classify';
import { tryCreateHemSim, type HemSim } from './cloak/hemSim';
import { reweightCloakOffLegs } from './cloak/reweightOffLegs';
import {
  CLOAK_PROFILES,
  isCloakSlug,
  type CloakSlug,
} from './cloak/types';

export type { CloakSlug } from './cloak/types';
export { isCloakSlug };

/**
 * Cloak separation for fused Meshy playables (water_wizard, dark_mage).
 *
 * Code-judo (after spike-fan postmortem):
 *  1. NEVER strip triangles (shredded the body).
 *  2. Reweight via BufferAttribute get/set only — JOINTS are UNSIGNED_BYTE;
 *     raw Float32 views corrupted indices → vertex explosion.
 *  3. Optional tiny hem sim parented to Hips, spring-clamped (max ~6cm).
 */
export class RobeCloth {
  private hem: HemSim | null = null;
  private windWorld = new THREE.Vector3();

  static supports(slug: string): slug is CloakSlug {
    return isCloakSlug(slug);
  }

  setWindVelocity(worldVel: THREE.Vector3): void {
    this.windWorld.copy(worldVel);
    this.windWorld.y = 0;
  }

  attach(root: THREE.Object3D, slug: CloakSlug): boolean {
    this.dispose();
    const profile = CLOAK_PROFILES[slug];
    const skinned = findPrimarySkinned(root);
    const hips = findNamed(root, 'Hips');
    if (!skinned || !hips) return false;

    // Clone geometry before weight edits (SkeletonUtils shares buffers).
    const geo = skinned.geometry as THREE.BufferGeometry;
    if (!geo.userData.__cloakReweighted) {
      skinned.geometry = geo.clone();
      (skinned.geometry as THREE.BufferGeometry).userData.__cloakReweighted =
        true;
    }
    const g = skinned.geometry as THREE.BufferGeometry;
    const pos = g.getAttribute('position') as THREE.BufferAttribute | null;
    const skinIndex = g.getAttribute('skinIndex') as THREE.BufferAttribute | null;
    const skinWeight = g.getAttribute(
      'skinWeight'
    ) as THREE.BufferAttribute | null;
    if (!pos || !skinIndex || !skinWeight) return false;

    const legBoneIdx = new Set<number>();
    skinned.skeleton.bones.forEach((b, i) => {
      if (/UpLeg|LeftLeg|RightLeg|Foot|Toe/i.test(b.name)) legBoneIdx.add(i);
    });

    // Pack joint/weight into plain arrays for pure classify
    const nVert = pos.count;
    const jointArr = new Float32Array(nVert * 4);
    const weightArr = new Float32Array(nVert * 4);
    for (let i = 0; i < nVert; i++) {
      jointArr[i * 4] = skinIndex.getX(i);
      jointArr[i * 4 + 1] = skinIndex.getY(i);
      jointArr[i * 4 + 2] = skinIndex.getZ(i);
      jointArr[i * 4 + 3] = skinIndex.getW(i);
      weightArr[i * 4] = skinWeight.getX(i);
      weightArr[i * 4 + 1] = skinWeight.getY(i);
      weightArr[i * 4 + 2] = skinWeight.getZ(i);
      weightArr[i * 4 + 3] = skinWeight.getW(i);
    }

    const { reweight, hem } = classifyCloakVerts(
      pos.array as ArrayLike<number>,
      jointArr,
      weightArr,
      nVert,
      legBoneIdx,
      profile
    );

    const nRw = reweightCloakOffLegs(skinned, reweight);
    if (nRw < 30) {
      if (import.meta.env.DEV) {
        console.warn(`[RobeCloth] ${slug}: reweight too few (${nRw})`);
      }
      return false;
    }

    this.hem = tryCreateHemSim(skinned, hips, hem, profile);

    if (import.meta.env.DEV) {
      console.info(
        `[RobeCloth] ${slug}: reweight×${nRw} hem=${this.hem ? 'on' : 'off'}`
      );
    }
    return true;
  }

  update(dt: number): void {
    this.hem?.update(dt, this.windWorld);
  }

  dispose(): void {
    this.hem?.dispose();
    this.hem = null;
    this.windWorld.set(0, 0, 0);
  }
}

function findPrimarySkinned(root: THREE.Object3D): THREE.SkinnedMesh | null {
  let best: THREE.SkinnedMesh | null = null;
  let bestVerts = 0;
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh) return;
    const c =
      (m.geometry as THREE.BufferGeometry).getAttribute('position')?.count ??
      0;
    if (c > bestVerts) {
      bestVerts = c;
      best = m;
    }
  });
  return best;
}

function findNamed(root: THREE.Object3D, name: string): THREE.Object3D | null {
  let found: THREE.Object3D | null = null;
  root.traverse((o) => {
    if (!found && o.name === name) found = o;
  });
  return found;
}
