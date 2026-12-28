/**
 * Shared board population budget — deck rituals + grave risen count as one army.
 * @see MINION_RUNTIME_PLAN.md PR-M4
 */
import { FEEL } from '../data/feel';

/** Soft product cap (both systems check this). */
export function minionSoftCap(): number {
  return FEEL.maxMinionsPerSide;
}

/** Absolute safety — never exceed even if soft is raised later. */
export function minionHardCap(): number {
  return FEEL.hardMaxMinionsPerSide;
}

export function boardPopulation(
  deckLiving: number,
  risenLiving: number,
  reserved = 0
): number {
  return Math.max(0, deckLiving) + Math.max(0, risenLiving) + Math.max(0, reserved);
}

/**
 * True if one more unit may enter (manifest reserve or grave rise).
 * Uses soft cap, clamped by hard cap.
 */
export function canSpawnOnBoard(
  deckLiving: number,
  risenLiving: number,
  reserved = 0
): boolean {
  const cap = Math.min(minionSoftCap(), minionHardCap());
  return boardPopulation(deckLiving, risenLiving, reserved) < cap;
}
