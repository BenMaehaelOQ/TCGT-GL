/**
 * Simple map graph — clearings on height bands, halls/ramps between them.
 * No free-form vertical math: y = BANDS[band].
 */
import type { RoomShape } from './roomShapes';
export type { RoomShape };

export type ClearingKind = 'clearing' | 'cave';

/** 0 = ground, 1 = mid, 2 = high. Cave uses band -1. */
export type HeightBand = -1 | 0 | 1 | 2;

export interface Clearing {
  id: number;
  kind: ClearingKind;
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  /** Discrete height band. */
  band: HeightBand;
  /** World Y (BANDS[band] or cave). */
  y: number;
  shape: RoomShape;
}

/**
 * flat — same band hall
 * ramp — walk-safe S-curve between bands (all edges canStep)
 * jump_ledge — forced jumpable rise (step < ΔY ≤ jump apex), S-tapered in mesh
 * cliff_ledge — forced unjumpable rise (ΔY > jump apex), S-tapered in mesh
 */
export type LinkKind = 'flat' | 'ramp' | 'jump_ledge' | 'cliff_ledge';

export interface Link {
  id: number;
  kind: LinkKind;
  a: number;
  b: number;
  /** 4-connected cell path, a-rim → b-rim. */
  path: { gx: number; gz: number }[];
  /** Walk width in cells. */
  halfWidth: number;
}

export interface MapGraph {
  seed: number;
  clearings: Clearing[];
  links: Link[];
}
