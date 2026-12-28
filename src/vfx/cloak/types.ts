/** Playables with fused cloak+leg Meshy skins. */
export type CloakSlug = 'water_wizard' | 'dark_mage';

export interface CloakProfile {
  /** Mesh-local min XZ radius for cloak / hem. */
  minRadius: number;
  /** Reweight any outer vert in this Y band off leg bones. */
  reweightYMin: number;
  reweightYMax: number;
  minLegWeight: number;
  /** Free hem band (lower skirt only). */
  hemYMin: number;
  hemYMax: number;
  maxHemVerts: number;
  maxDisplace: number;
  restSpring: number;
  damping: number;
  windGain: number;
  gravityY: number;
}

export const CLOAK_PROFILES: Record<CloakSlug, CloakProfile> = {
  water_wizard: {
    minRadius: 0.18,
    reweightYMin: 0.02,
    reweightYMax: 1.35,
    minLegWeight: 0.12,
    hemYMin: 0.02,
    hemYMax: 0.48,
    maxHemVerts: 280,
    maxDisplace: 0.055,
    restSpring: 0.42,
    damping: 0.86,
    windGain: 0.45,
    gravityY: -1.8,
  },
  dark_mage: {
    minRadius: 0.2,
    reweightYMin: 0.02,
    reweightYMax: 1.45,
    minLegWeight: 0.12,
    hemYMin: 0.02,
    hemYMax: 0.55,
    maxHemVerts: 320,
    maxDisplace: 0.06,
    restSpring: 0.4,
    damping: 0.86,
    windGain: 0.5,
    gravityY: -2.0,
  },
};

export function isCloakSlug(id: string): id is CloakSlug {
  return id === 'water_wizard' || id === 'dark_mage';
}
