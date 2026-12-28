/**
 * ARCH-014: single input phase owner contract.
 *
 * Subsystems must not fight capture:
 * - select: CharSelect only (listening flag)
 * - playing: GameplayInputRouter combat + MiniMap alt-floor keys
 * - paused: PauseMenu chrome; combat blocked (CastGate)
 * - rebind: PauseMenu key listen only; router combat blocked
 */

export type InputPhase = 'select' | 'playing' | 'paused' | 'rebind';

export interface InputPhaseState {
  /** Match entered (not on char select overlay). */
  entered: boolean;
  /** MatchLifecycle.paused */
  paused: boolean;
  /** Pause overlay visible */
  pauseMenuOpen: boolean;
  /** Pause menu waiting for a bind key */
  rebinding: boolean;
}

/** Resolve phase from lifecycle + pause menu (pure). */
export function resolveInputPhase(s: InputPhaseState): InputPhase {
  if (!s.entered) return 'select';
  if (s.rebinding) return 'rebind';
  if (s.paused || s.pauseMenuOpen) return 'paused';
  return 'playing';
}

/** Cast / ritual / melee / debug combat keys. */
export function combatKeysAllowed(phase: InputPhase): boolean {
  return phase === 'playing';
}

/** MiniMap floor focus (Alt+1–9). */
export function minimapKeysAllowed(phase: InputPhase): boolean {
  return phase === 'playing';
}

/** CharSelect navigation (WASD / arrows / Space). */
export function charSelectKeysAllowed(phase: InputPhase): boolean {
  return phase === 'select';
}

/** Pause toggle (P) — not while rebinding a key. */
export function pauseToggleAllowed(phase: InputPhase): boolean {
  return phase === 'playing' || phase === 'paused';
}
