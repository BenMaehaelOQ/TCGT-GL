import * as THREE from 'three';
import { isLegBoneName } from './classify';

/**
 * Move cloak verts off leg bones → Hips/Spine using BufferAttribute API only.
 * Critical: JOINTS on these GLBs are UNSIGNED_BYTE — never treat as float arrays.
 * Returns number of verts reweighted.
 */
export function reweightCloakOffLegs(
  skinned: THREE.SkinnedMesh,
  reweightMask: Uint8Array
): number {
  const geo = skinned.geometry as THREE.BufferGeometry;
  const skinIndex = geo.getAttribute('skinIndex') as THREE.BufferAttribute | null;
  const skinWeight = geo.getAttribute(
    'skinWeight'
  ) as THREE.BufferAttribute | null;
  if (!skinIndex || !skinWeight) return 0;

  const bones = skinned.skeleton.bones;
  const legIdx = new Set<number>();
  let hipsIdx = -1;
  let spineIdx = -1;
  for (let i = 0; i < bones.length; i++) {
    const n = bones[i]!.name;
    if (isLegBoneName(n)) legIdx.add(i);
    if (n === 'Hips') hipsIdx = i;
    if (
      spineIdx < 0 &&
      (n === 'Spine' || n === 'Spine02' || n === 'Spine01')
    ) {
      spineIdx = i;
    }
  }
  if (hipsIdx < 0) return 0;
  if (spineIdx < 0) spineIdx = hipsIdx;

  let n = 0;
  for (let i = 0; i < reweightMask.length; i++) {
    if (!reweightMask[i]) continue;

    const j0 = skinIndex.getX(i);
    const j1 = skinIndex.getY(i);
    const j2 = skinIndex.getZ(i);
    const j3 = skinIndex.getW(i);
    const w0 = skinWeight.getX(i);
    const w1 = skinWeight.getY(i);
    const w2 = skinWeight.getZ(i);
    const w3 = skinWeight.getW(i);

    const kept: { j: number; w: number }[] = [];
    const push = (j: number, w: number) => {
      if (w < 1e-5) return;
      if (legIdx.has(j)) return;
      kept.push({ j, w });
    };
    push(j0, w0);
    push(j1, w1);
    push(j2, w2);
    push(j3, w3);

    let keepSum = 0;
    for (const k of kept) keepSum += k.w;

    let out: { j: number; w: number }[];
    if (keepSum < 0.12) {
      // Pure / near-pure leg cloak → hips + spine
      out = [
        { j: hipsIdx, w: 0.85 },
        { j: spineIdx, w: 0.15 },
      ];
    } else {
      const addHip = 1 - keepSum;
      kept.push({ j: hipsIdx, w: addHip });
      kept.sort((a, b) => b.w - a.w);
      out = kept.slice(0, 4);
      let s = 0;
      for (const o of out) s += o.w;
      for (const o of out) o.w /= s;
    }

    skinIndex.setXYZW(
      i,
      out[0]?.j ?? hipsIdx,
      out[1]?.j ?? hipsIdx,
      out[2]?.j ?? hipsIdx,
      out[3]?.j ?? hipsIdx
    );
    skinWeight.setXYZW(
      i,
      out[0]?.w ?? 1,
      out[1]?.w ?? 0,
      out[2]?.w ?? 0,
      out[3]?.w ?? 0
    );
    n++;
  }

  skinIndex.needsUpdate = true;
  skinWeight.needsUpdate = true;
  return n;
}
