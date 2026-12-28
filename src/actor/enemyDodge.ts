/**
 * Pure dodge policy for rival AI (ground roll + air-dodge).
 * Body owns FEEL physics via dodgePressed intent; this only decides when/where.
 */
import { ENEMY_RANGE } from './enemyRanges';

export type DodgeMode = 'away' | 'side' | 'toward';

export interface DodgeSit {
  grounded: boolean;
  /** Ground: roll ready. Air: air-dodge ready. */
  canDodge: boolean;
  dPlayer: number;
  playerChanneling: boolean;
  /** Mid melee swing — never dodge (cancel soup). */
  attackLatch: boolean;
  /** Recently swung / melee on CD. */
  meleeOnCd: boolean;
  /**
   * Caller RNG/rate-limit for opportunistic brawl juke.
   * Pure policy never rolls dice.
   */
  allowOpportunisticJuke: boolean;
  /** Air: past apex / descending. */
  falling: boolean;
}

export interface DodgeDecision {
  mode: DodgeMode;
  /** Hint for pulse CD (caller). */
  kind: 'channel' | 'disengage' | 'juke' | 'air';
}

/**
 * Whether the rival should dodge this frame.
 * Priority: no mid-swing → channel → post-melee space → opportunistic juke (ground)
 *          / channel → fall-into-brawl (air).
 */
export function decideDodge(sit: DodgeSit): DodgeDecision | null {
  if (!sit.canDodge) return null;
  if (sit.attackLatch) return null;

  if (sit.grounded) {
    if (sit.playerChanneling && sit.dPlayer < ENEMY_RANGE.channel) {
      return {
        mode: sit.dPlayer < ENEMY_RANGE.channelAway ? 'away' : 'side',
        kind: 'channel',
      };
    }
    if (sit.meleeOnCd && sit.dPlayer < ENEMY_RANGE.meleeFaceHug) {
      return { mode: 'away', kind: 'disengage' };
    }
    if (
      sit.allowOpportunisticJuke &&
      !sit.meleeOnCd &&
      sit.dPlayer < ENEMY_RANGE.juke
    ) {
      return { mode: 'side', kind: 'juke' };
    }
    return null;
  }

  if (sit.playerChanneling && sit.dPlayer < ENEMY_RANGE.channelAir) {
    return {
      mode: sit.dPlayer < ENEMY_RANGE.channelAirAway ? 'away' : 'side',
      kind: 'air',
    };
  }
  if (sit.falling && sit.dPlayer < ENEMY_RANGE.fallBrawl) {
    return { mode: 'away', kind: 'air' };
  }
  return null;
}

/** World XZ dodge direction from mode + player relative vector. */
export function dodgeDirFromMode(
  mode: DodgeMode,
  toPlayerX: number,
  toPlayerZ: number
): { x: number; z: number } {
  const len = Math.hypot(toPlayerX, toPlayerZ) || 1;
  const px = toPlayerX / len;
  const pz = toPlayerZ / len;
  if (mode === 'away') return { x: -px, z: -pz };
  if (mode === 'toward') return { x: px, z: pz };
  return { x: -pz, z: px };
}
