/**
 * Clearings + bands + ramps — the whole gen knobs in one place.
 */
import { STORY_RISE, caveFloorY } from '../dungeonTypes';

/** Play height bands (m). Close-knit verticality, not free Y. */
export const BAND_Y = [0, STORY_RISE, STORY_RISE * 2] as const;

export function bandToY(band: number): number {
  if (band < 0) return caveFloorY(0);
  const i = Math.max(0, Math.min(BAND_Y.length - 1, band | 0));
  return BAND_Y[i]!;
}

export const CLEARING_COUNT_MIN = 5;
export const CLEARING_COUNT_MAX = 8;
/** Always ship ≥1 open sunken cave (band −1). */
export const CAVE_COUNT_MIN = 1;
export const CAVE_COUNT_MAX = 1;

/** Extra chords beyond MST (loops). */
export const CHORD_FRAC = 0.3;

/** Plan gap between clearings (cells). All pads non-overlap in XY. */
export const CLEARING_GAP = 1.5;

/** Play margin from grid border. */
export const PLAY_MARGIN = 4;

export const PLACE_ATTEMPTS = 80;

/** Mild lateral jog for flat halls only (cells). Keep low — chokes stay clean. */
export const HALL_JOG = 0.5;

/**
 * Hall half-width in cells. Full walk width = 2*HALF+1.
 * 1 → 3 cells ≈ 7.2m body-friendly curved choke between rounded opens.
 */
export const HALL_HALF = 1;

/** Minimum forced jumpable ledges per map (step < rise ≤ jump apex). */
export const FORCE_JUMP_LEDGES = 1;

/** Minimum forced unjumpable ledges per map (rise > jump apex). */
export const FORCE_CLIFF_LEDGES = 1;

/**
 * Short path length for ledge links (cells) — contact shelf, not long ramp.
 * S-taper lives in free-plan mesh; gen stamps a hard adjacent height break.
 */
export const LEDGE_PATH_MIN_STEPS = 5;
