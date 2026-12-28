/**
 * Pure ground gait for rival AI (sprint + crouch).
 * Exclusive: walk | sprint | crouch. Air crouchHeld is fast-fall (jumpReach), not gait.
 */
import { FEEL } from '../data/feel';
import { ENEMY_RANGE } from './enemyRanges';

export type Gait = 'walk' | 'sprint' | 'crouch';

export interface GaitSit {
  grounded: boolean;
  /** Mid roll / air-dodge or dodge pulse this frame — gait yields. */
  dodging: boolean;
  /** XZ to chase target (player, ritual, pad). */
  distTarget: number;
  /** XZ to player (combat). */
  dPlayer: number;
  /** Path waypoint count; null = direct step / no active path. */
  pathLen: number | null;
  playerChanneling: boolean;
  attackLatch: boolean;
  meleeOnCd: boolean;
}

/**
 * Ground gait only. Priority: crouch (brawl posture) → sprint (close gap) → walk.
 */
export function decideGait(sit: GaitSit): Gait {
  if (!sit.grounded || sit.dodging) return 'walk';

  if (sit.attackLatch && sit.dPlayer < ENEMY_RANGE.latchCrouch) return 'crouch';
  if (
    sit.meleeOnCd &&
    sit.dPlayer < ENEMY_RANGE.meleeFaceHug &&
    !sit.playerChanneling
  ) {
    return 'crouch';
  }
  if (
    sit.playerChanneling &&
    sit.dPlayer >= ENEMY_RANGE.channelAway &&
    sit.dPlayer < ENEMY_RANGE.channel
  ) {
    return 'crouch';
  }

  if (sit.distTarget < FEEL.rangeBrawlMax) return 'walk';
  if (sit.playerChanneling && sit.dPlayer < ENEMY_RANGE.channel) return 'walk';

  const longPath =
    sit.pathLen != null && sit.pathLen > ENEMY_RANGE.longPath;
  if (sit.distTarget > FEEL.rangeFarMin || longPath) {
    return 'sprint';
  }

  return 'walk';
}

/** Map gait + air fast-fall into MoveIntent flags. */
export function gaitIntentFlags(
  gait: Gait,
  grounded: boolean,
  fastFall: boolean
): { sprintHeld: boolean; crouchHeld: boolean } {
  return {
    sprintHeld: grounded && gait === 'sprint',
    crouchHeld: (!grounded && fastFall) || (grounded && gait === 'crouch'),
  };
}
