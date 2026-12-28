import type * as THREE from 'three';
import type { Combatant } from '../match/Combatant';
import type { MatchEpoch } from '../match/MatchEpoch';
import type { HandSystem } from '../hand/HandSystem';
import { getSummonFighterDef } from '../summon/summonManifest';
import type { SummonSystem } from '../summon/SummonSystem';
import type { ActiveRitual, RitualSystem } from './RitualSystem';

export interface PlayerHandoffDeps {
  epoch: MatchEpoch;
  hand: HandSystem;
  playerPool: Combatant;
  summons: SummonSystem;
  rituals: RitualSystem;
  toast: (msg: string) => void;
  /** Rival feet — face spawn toward them. */
  rivalPos?: () => THREE.Vector3 | null;
}

export interface EnemyHandoffDeps {
  epoch: MatchEpoch;
  enemyPool: Combatant;
  summons: SummonSystem;
  enemyRituals: RitualSystem;
  toast: (msg: string) => void;
  /** Load+spawn enemy summon; returns false on fail. */
  manifestEnemy: (
    card: ActiveRitual['card'],
    pos: THREE.Vector3,
    summons: SummonSystem,
    faceToward?: THREE.Vector3
  ) => Promise<boolean>;
  /** Player feet — face rival spawn toward them. */
  casterPos?: () => THREE.Vector3 | null;
}

/**
 * Player ritual complete → manifest. Commit hand only on success.
 * Stale epoch (soft-reset) aborts without double-refund.
 */
export async function settlePlayerHandoff(
  ritual: ActiveRitual,
  token: number,
  deps: PlayerHandoffDeps
): Promise<void> {
  const { epoch, hand, playerPool, summons, rituals, toast, rivalPos } = deps;
  try {
    if (!epoch.isCurrent(token)) return;

    const def = getSummonFighterDef(ritual.card.slug);
    if (!def) {
      if (!epoch.isCurrent(token)) return;
      const cost = hand.refundRitual();
      playerPool.grantMana(cost);
      toast(`No model for ${ritual.card.name} — refunded`);
      return;
    }

    const face = rivalPos?.() ?? null;
    const spawned = await summons.manifest({
      owner: ritual.owner,
      card: ritual.card,
      position: ritual.position.clone(),
      modelDef: def,
      faceToward: face ?? undefined,
    });

    if (!epoch.isCurrent(token)) return;

    if (!spawned) {
      const cost = hand.refundRitual();
      playerPool.grantMana(cost);
      toast(`Summon failed — refunded ${cost} MP`);
    } else {
      hand.commitRitual();
      toast(`Summoned ${ritual.card.name}`);
    }
  } finally {
    if (epoch.isCurrent(token)) rituals.resolveHandoff();
  }
}

/**
 * Enemy ritual complete → spend mana then manifest. Refund mana on fail.
 */
export async function settleEnemyHandoff(
  ritual: ActiveRitual,
  token: number,
  deps: EnemyHandoffDeps
): Promise<void> {
  const {
    epoch,
    enemyPool,
    summons,
    enemyRituals,
    toast,
    manifestEnemy,
    casterPos,
  } = deps;
  const cost = ritual.card.cost;

  if (!epoch.isCurrent(token)) {
    enemyRituals.resolveHandoff();
    return;
  }

  if (!enemyPool.tryDrainMana(cost)) {
    enemyRituals.resolveHandoff();
    return;
  }

  try {
    if (!epoch.isCurrent(token)) return;

    const face = casterPos?.() ?? undefined;
    const ok = await manifestEnemy(
      ritual.card,
      ritual.position.clone(),
      summons,
      face ?? undefined
    );

    if (!epoch.isCurrent(token)) return;

    if (!ok) enemyPool.grantMana(cost);
    else toast(`Rival summoned ${ritual.card.name}`);
  } finally {
    if (epoch.isCurrent(token)) enemyRituals.resolveHandoff();
  }
}
