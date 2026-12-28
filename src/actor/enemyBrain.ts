/**
 * ARCH-011: pure rival combat brain.
 * Inputs → chase target + optional combat action (no GLB / Three).
 *
 * Priority under free control (CC / knock / windup handled by controller):
 *   finish_channel > cancel_channel > ward > melee > ability_begin > ritual > move
 *
 * While channeling: only finish / cancel (no new commits).
 *
 * Invariant: rival combat verbs mirror the player (Q/E, melee, ritual, ward).
 * Pathing/loco stays AI-owned. No parallel spell kit.
 */
import type { SummonDef } from '../data/deck';
import type { SpellSystemId } from '../ability/spellTypes';
import { ENEMY_CADENCE, ENEMY_RANGE } from './enemyRanges';

export type ChaseKind = 'player' | 'player_ritual' | 'own_ritual';

export type EnemyFace = 'player' | 'chase' | 'none';

export type AbilitySlotIdx = 0 | 1;

export type EnemyBrainAction =
  | {
      type: 'melee';
      meleeCd: number;
      attackLatch: number;
    }
  | {
      type: 'ritual';
      card: SummonDef;
      jitterX: number;
      jitterZ: number;
      nextCd: number;
    }
  | {
      type: 'ability_begin';
      slot: AbilitySlotIdx;
      system: SpellSystemId;
      nextCd: number;
      windup: number;
    }
  | { type: 'finish_channel' }
  | { type: 'cancel_channel'; reason: 'pressure' | 'melee_threat' }
  | { type: 'ward_begin' }
  | { type: 'ward_release' };

export interface EnemyBrainCds {
  melee: number;
  ritual: number;
  /** Reserved; ability spacing uses per-slot catalog CD only (player parity). */
  ability: number;
  windup: number;
  attackTimer: number;
}

/** Per loadout slot readiness (controller fills from catalog). */
export interface EnemyAbilitySlotSit {
  slot: AbilitySlotIdx;
  ready: boolean;
  affordable: boolean;
  system: SpellSystemId;
  /** Preferred cast band (from ENEMY_RANGE unless overridden). */
  minRange: number;
  maxRange: number;
}

export interface EnemyBrainInput {
  dPlayer: number;
  /** Distance to player ritual, or null if none. */
  dPlayerRitual: number | null;
  /** Distance to own ritual feet, or null if none. */
  dOwnRitual: number | null;
  playerChanneling: boolean;
  playerSummonCount: number;
  enemyMana: number;
  /** 0..1 rival HP for defensive choices. */
  enemyHpFrac: number;
  cds: EnemyBrainCds;
  /** Rolling or air-dodge — no melee commit. */
  bodyBusy: boolean;
  /** Rival rituals busy. */
  enemyRitualBusy: boolean;
  enemyRitualChanneling: boolean;
  canManifest: boolean;
  deck: readonly SummonDef[];
  hasAbilitySystem: boolean;
  abilityChanneling: boolean;
  /** 0..1 progress on current channel (0 if none). */
  channelFrac: number;
  /** Release when channelFrac >= this (controller-chosen target). */
  channelTargetFrac: number;
  /** Dual Q/E options; empty if no ability system. */
  abilitySlots: readonly EnemyAbilitySlotSit[];
  /** Ward bank room and channel state. */
  wardChanneling: boolean;
  wardAbsorb: number;
  wardMax: number;
  canAffordWardTick: boolean;
  /** 0..1 uniform RNG. */
  rng: () => number;
}

export interface EnemyBrainOutput {
  chase: ChaseKind;
  face: EnemyFace;
  /** At most one combat action (priority list). */
  action: EnemyBrainAction | null;
}

/** Chase target selection (pure). */
export function pickChaseTarget(input: {
  dPlayer: number;
  dPlayerRitual: number | null;
  dOwnRitual: number | null;
}): ChaseKind {
  if (
    input.dPlayerRitual != null &&
    input.dPlayerRitual + ENEMY_RANGE.ritualTargetBias < input.dPlayer
  ) {
    return 'player_ritual';
  }
  if (
    input.dOwnRitual != null &&
    input.dOwnRitual > ENEMY_RANGE.ownRitualApproach
  ) {
    return 'own_ritual';
  }
  return 'player';
}

/**
 * One combat decision frame. Locomotion still runs after (move is default).
 */
export function decideEnemyBrain(input: EnemyBrainInput): EnemyBrainOutput {
  const chase = pickChaseTarget(input);
  let face: EnemyFace = 'none';
  if (input.dPlayer < ENEMY_RANGE.facePlayer) face = 'player';

  const action = pickCombatAction(input);
  // Face chase target when running far while chasing
  if (
    !action &&
    chase !== 'player' &&
    input.dPlayer >= ENEMY_RANGE.facePlayer
  ) {
    face = 'chase';
  } else if (
    !action &&
    face === 'none' &&
    input.dPlayer >= ENEMY_RANGE.facePlayer
  ) {
    face = 'chase';
  }

  return { chase, face, action };
}

function pickCombatAction(input: EnemyBrainInput): EnemyBrainAction | null {
  const { cds, rng } = input;
  const R = ENEMY_RANGE;
  const C = ENEMY_CADENCE;

  // windup blocks new commits
  if (cds.windup > 0) return null;

  // --- Channel ownership: finish / cancel only ---
  if (input.abilityChanneling) {
    const underMelee =
      input.dPlayer < R.meleeCommit && !input.bodyBusy;
    const lowHp = input.enemyHpFrac < 0.28;
    if (
      (underMelee || lowHp) &&
      input.channelFrac < input.channelTargetFrac * 0.85
    ) {
      return {
        type: 'cancel_channel',
        reason: underMelee ? 'melee_threat' : 'pressure',
      };
    }
    if (input.channelFrac >= input.channelTargetFrac) {
      return { type: 'finish_channel' };
    }
    // Hold channel — no melee/ritual mid-cast
    return null;
  }

  // Release ward when full or when ready to re-engage close
  if (input.wardChanneling) {
    if (input.wardAbsorb >= input.wardMax - 1e-6) {
      return { type: 'ward_release' };
    }
    // Keep holding if still mid-range pressure; drop to fight if glued
    if (input.dPlayer < R.meleeCommit && cds.melee <= 0) {
      return { type: 'ward_release' };
    }
    return null;
  }

  // 0) Ward bank when pressured mid band (not face-hug)
  if (
    input.canAffordWardTick &&
    input.wardAbsorb < input.wardMax - 0.5 &&
    input.dPlayer >= R.meleeCommit &&
    input.dPlayer <= R.channel &&
    (input.enemyHpFrac < 0.45 || input.playerChanneling) &&
    !input.bodyBusy &&
    cds.attackTimer <= 0
  ) {
    // Stochastic so it doesn't look metronomic
    if (rng() < 0.35) return { type: 'ward_begin' };
  }

  // 1) Melee
  if (
    input.dPlayer < R.meleeCommit &&
    cds.melee <= 0 &&
    cds.attackTimer <= 0 &&
    !input.bodyBusy
  ) {
    return {
      type: 'melee',
      meleeCd: C.meleeCd,
      attackLatch: C.attackLatch,
    };
  }

  // 2) Class ability begin — ready+affordable Q/E in band (catalog CD only)
  if (input.hasAbilitySystem && !input.abilityChanneling) {
    const slot = pickAbilitySlot(input);
    if (slot) {
      return {
        type: 'ability_begin',
        slot: slot.slot,
        system: slot.system,
        nextCd: 0,
        windup: C.abilityWindup,
      };
    }
  }

  // 3) Ritual
  if (
    cds.ritual <= 0 &&
    !input.enemyRitualBusy &&
    input.enemyMana >= C.ritualMinMana &&
    input.canManifest &&
    input.deck.length
  ) {
    const card = input.deck[Math.floor(rng() * input.deck.length)]!;
    if (input.enemyMana >= card.cost) {
      const j = C.ritualJitter;
      return {
        type: 'ritual',
        card,
        jitterX: (rng() - 0.5) * j,
        jitterZ: (rng() - 0.5) * j,
        nextCd: C.ritualCdBase + rng() * C.ritualCdSpan,
      };
    }
  }

  // 4) move — no combat action
  return null;
}

/** Prefer ready+affordable slot whose range band fits dPlayer. */
export function pickAbilitySlot(
  input: Pick<EnemyBrainInput, 'dPlayer' | 'abilitySlots' | 'rng'>
): EnemyAbilitySlotSit | null {
  const eligible = input.abilitySlots.filter(
    (s) =>
      s.ready &&
      s.affordable &&
      input.dPlayer >= s.minRange &&
      input.dPlayer <= s.maxRange
  );
  if (!eligible.length) return null;
  // Prefer tighter max-range fit (skill-shots when closer, long tools when far)
  eligible.sort((a, b) => {
    const fitA = Math.abs(input.dPlayer - (a.minRange + a.maxRange) * 0.5);
    const fitB = Math.abs(input.dPlayer - (b.minRange + b.maxRange) * 0.5);
    return fitA - fitB;
  });
  // Light RNG among top 2 so dual loadout both show up
  if (eligible.length >= 2 && input.rng() < 0.35) return eligible[1]!;
  return eligible[0]!;
}
