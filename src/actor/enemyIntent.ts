/**
 * Pure MoveIntent composition for rival AI (PR6.1).
 * Loco owns pulse/path/RNG; this packs policy outputs into body intent.
 */
import type { MoveIntent } from './MoveIntent';
import { gaitIntentFlags, type Gait } from './enemyGait';

export interface ComposeEnemyIntentInput {
  wishX: number;
  wishZ: number;
  /** One-shot jump pulse this frame (mirrors player jumpPressed). */
  jumpPressed: boolean;
  gait: Gait;
  grounded: boolean;
  /** Air only: shouldFastFall. */
  fastFall: boolean;
  dodgePressed: boolean;
}

/**
 * Priority already resolved by caller (dodge > jump > gait > fast-fall > wish).
 * This only maps flags → MoveIntent without further branching policy.
 */
export function composeEnemyMoveIntent(
  p: ComposeEnemyIntentInput
): MoveIntent {
  const { sprintHeld, crouchHeld } = gaitIntentFlags(
    p.gait,
    p.grounded,
    p.fastFall
  );
  return {
    wishX: p.wishX,
    wishZ: p.wishZ,
    jumpPressed: p.jumpPressed,
    crouchHeld,
    sprintHeld: sprintHeld && !p.dodgePressed,
    dodgePressed: p.dodgePressed,
    dodgeX: p.dodgePressed ? p.wishX : undefined,
    dodgeZ: p.dodgePressed ? p.wishZ : undefined,
  };
}
