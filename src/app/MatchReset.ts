/**
 * ARCH-008: atomic match soft-reset.
 * One epoch bump, then clear field / AI CDs / pools / locks — no half-applied state.
 */
import type { EnemyController } from '../actor/EnemyController';
import type { PlayerController } from '../actor/PlayerController';
import type { MeleeSystem } from '../combat/MeleeSystem';
import type { PlayerCastController } from '../combat/PlayerCastController';
import type { Combatant } from '../match/Combatant';
import type { MatchEpoch } from '../match/MatchEpoch';
import type { MatchSystems } from './createMatchSystems';
import { syncGearToAbilities } from './createMatchSystems';
import type { MatchLifecycle } from './MatchLifecycle';

export interface MatchResetDeps {
  matchEpoch: MatchEpoch;
  sys: MatchSystems;
  melee: MeleeSystem;
  life: MatchLifecycle;
  playerPool: Combatant;
  enemyPool: Combatant;
  casts: PlayerCastController;
  getEnemy: () => EnemyController | null;
  getPlayer: () => PlayerController | null;
  /** Re-attach gear after clear (roots may still be valid). */
  syncGearVisuals: () => void;
  /** Clear ward break edge-detect + in-flight shatter (B2). */
  resetWardBreakEdge?: () => void;
}

/**
 * Clear combat world to a clean live-ready state.
 * Returns the new match epoch token.
 */
export function runMatchReset(d: MatchResetDeps): number {
  const epoch = d.matchEpoch.bump();

  d.sys.rituals.clear();
  d.sys.enemyRituals.clear();
  d.playerPool.resetPools();
  d.enemyPool.resetPools();
  d.melee.reset();
  d.life.forceUnpause();
  d.sys.hand.reset();
  d.sys.summons.clear(epoch);
  d.sys.abilities.clear();
  d.sys.rivalAbilities.clear();
  d.sys.fieldWorld.clear();
  d.sys.statuses.clear();
  d.sys.wardChannel.clear();
  d.sys.enemyWardChannel.clear();
  d.sys.minionRuntime.clear();
  d.sys.combatLog.clear();
  d.casts.clearHeld();
  // After pools wiped — prevent absorb 6→0 false shatter on next combat frame.
  d.resetWardBreakEdge?.();

  d.getEnemy()?.applyBodyLock({ kind: 'none' });
  d.getPlayer()?.applyBodyLock({ kind: 'none' });
  d.life.resetMapFlags();
  d.getEnemy()?.resetCDs();

  syncGearToAbilities(d.sys);
  d.syncGearVisuals();

  return epoch;
}

export interface SoftResetDeps extends MatchResetDeps {
  /** Ensure rival exists, then re-place both fighters. */
  placeFighters: () => void;
}

/** Full soft reset: clear + place. Single call site for session / pause / match. */
export function softResetMatch(d: SoftResetDeps): void {
  runMatchReset(d);
  d.placeFighters();
}
