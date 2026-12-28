/**
 * Pure vertical edge rules for walk graph + jump edges.
 * Lives in world/ so pathfinding does not import actor/.
 */
import { FEEL } from '../data/feel';
import { JUMP_DOWN_SAFE_MAX, MAX_WALK_STEP_UP } from './dungeonTypes';

/** Theoretical apex height from a grounded jump (no air drag). */
export function jumpApexHeight(): number {
  return (FEEL.jumpSpeed * FEEL.jumpSpeed) / (2 * FEEL.gravity);
}

/** Drop from high → low is jump-downable (not a walk step, not lethal). */
export function canJumpDown(fromY: number, toY: number): boolean {
  const drop = fromY - toY;
  return drop > MAX_WALK_STEP_UP && drop <= JUMP_DOWN_SAFE_MAX + 1e-3;
}

/** Rise low → high is jump-upable within apex budget (story rise ≈ apex). */
export function canJumpUp(fromY: number, toY: number): boolean {
  const rise = toY - fromY;
  return rise > MAX_WALK_STEP_UP && rise <= jumpApexHeight() + 0.08;
}
