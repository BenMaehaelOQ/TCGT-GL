/**
 * Shell / floor contract freeze — see vault/Project/shell-contract-v0.22.md
 *
 * Immutable knobs for 1×1 u⁵ easements. Import from here or shellJoin
 * (shellJoin re-exports for back-compat).
 *
 * v0.22: faceted free-plan walls (no Chaikin/minR as live stations);
 * single bake for mesh + collision + lips; Bishop frames for 3D slopes.
 */

/** A height above floor / below pad (m). */
export const JOIN_RISE = 1;
/** Face → curtain B plan run (m). */
export const JOIN_RUN = 1;
/** Cove power: y = floor + rise · u^JOIN_POW. */
export const JOIN_POW = 5;
/**
 * Apron plan run A→B. Contract: always equals JOIN_RUN (never 1.18).
 * Kept as a name for call sites; do not invent a second distance.
 */
export const JOIN_FILL_RUN = JOIN_RUN;
/**
 * Floor outer edge = curtain B. Contract: always equals JOIN_RUN.
 */
export const FLOOR_SHELL_CLIP = JOIN_RUN;

/** Contract self-check (tests / boot). */
export function assertShellContract(): void {
  if (JOIN_RISE !== 1 || JOIN_RUN !== 1 || JOIN_POW !== 5) {
    throw new Error('shell contract: JOIN_RISE/RUN/POW must be 1/1/5');
  }
  if (JOIN_FILL_RUN !== JOIN_RUN || FLOOR_SHELL_CLIP !== JOIN_RUN) {
    throw new Error(
      'shell contract: JOIN_FILL_RUN and FLOOR_SHELL_CLIP must equal JOIN_RUN'
    );
  }
}
