/**
 * Pure combat-input policy: pause, mutual exclusion, live match.
 * Keeps cast legality out of main's key handlers.
 */

export interface CastGateInput {
  matchLive: boolean;
  paused: boolean;
  menuOpen: boolean;
  abilityChanneling: boolean;
  abilityHeld: boolean;
  ritualBusy: boolean;
  handBusy: boolean;
  /** Hold-R ward channel — required so callers can't omit it. */
  wardChanneling: boolean;
}

export type CastDeny =
  | { ok: false; reason?: string }
  | { ok: true };

export function combatInputBlocked(
  s: Pick<CastGateInput, 'paused' | 'menuOpen'>
): boolean {
  return s.paused || s.menuOpen;
}

export function canBeginAbility(s: CastGateInput): CastDeny {
  if (!s.matchLive || combatInputBlocked(s)) return { ok: false };
  if (s.ritualBusy) return { ok: false };
  if (s.abilityChanneling || s.abilityHeld || s.wardChanneling) {
    return { ok: false, reason: 'Already casting' };
  }
  return { ok: true };
}

export function canBeginWard(s: CastGateInput): CastDeny {
  if (!s.matchLive || combatInputBlocked(s)) return { ok: false };
  if (s.ritualBusy || s.handBusy) {
    return { ok: false, reason: 'Already channeling' };
  }
  if (s.abilityChanneling || s.abilityHeld || s.wardChanneling) {
    return { ok: false, reason: 'Already casting' };
  }
  return { ok: true };
}

/**
 * Ability/ward release allowed while paused so keyup never traps a hold.
 * Still blocked when rebind/menu has exclusive capture.
 */
export function canReleaseAbility(
  s: Pick<CastGateInput, 'menuOpen'>
): boolean {
  return !s.menuOpen;
}

/** @see canReleaseAbility */
export function canReleaseWard(
  s: Pick<CastGateInput, 'menuOpen'>
): boolean {
  return canReleaseAbility(s);
}

export function canBeginRitual(s: CastGateInput): CastDeny {
  if (!s.matchLive || combatInputBlocked(s)) return { ok: false };
  if (s.abilityChanneling || s.abilityHeld || s.wardChanneling) {
    return { ok: false, reason: 'Already casting' };
  }
  if (s.ritualBusy || s.handBusy) {
    return { ok: false, reason: 'Already channeling' };
  }
  return { ok: true };
}

export function canMelee(
  s: Pick<CastGateInput, 'matchLive' | 'paused' | 'menuOpen'>
): boolean {
  return s.matchLive && !combatInputBlocked(s);
}
