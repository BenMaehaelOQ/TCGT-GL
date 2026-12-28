import type { CloakProfile } from './types';

const LEG_RE = /UpLeg|LeftLeg|RightLeg|Foot|Toe/i;

export function isLegBoneName(name: string): boolean {
  return LEG_RE.test(name);
}

/**
 * Per-vertex flags for cloak work. Pure: no Three.js mutation.
 * `pos` = float xyz packed; joint/weight arrays are 4 components per vert.
 */
export function classifyCloakVerts(
  pos: ArrayLike<number>,
  joint: ArrayLike<number>,
  weight: ArrayLike<number>,
  nVert: number,
  legBoneIdx: ReadonlySet<number>,
  profile: CloakProfile
): { reweight: Uint8Array; hem: Uint8Array } {
  const reweight = new Uint8Array(nVert);
  const hem = new Uint8Array(nVert);

  for (let i = 0; i < nVert; i++) {
    const x = pos[i * 3]!;
    const y = pos[i * 3 + 1]!;
    const z = pos[i * 3 + 2]!;
    const r = Math.hypot(x, z);
    let legW = 0;
    const b = i * 4;
    for (let k = 0; k < 4; k++) {
      if (legBoneIdx.has(joint[b + k]!)) legW += weight[b + k]!;
    }

    if (
      r >= profile.minRadius &&
      y >= profile.reweightYMin &&
      y <= profile.reweightYMax &&
      legW >= profile.minLegWeight
    ) {
      reweight[i] = 1;
    }

    if (
      r >= profile.minRadius * 1.08 &&
      y >= profile.hemYMin &&
      y <= profile.hemYMax &&
      (legW >= profile.minLegWeight || r >= profile.minRadius * 1.25)
    ) {
      hem[i] = 1;
    }
  }
  return { reweight, hem };
}
