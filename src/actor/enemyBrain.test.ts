import { describe, expect, it } from 'vitest';
import {
  decideEnemyBrain,
  pickAbilitySlot,
  pickChaseTarget,
  type EnemyAbilitySlotSit,
  type EnemyBrainInput,
} from './enemyBrain';
import { ENEMY_RANGE } from './enemyRanges';

const slotsReady: EnemyAbilitySlotSit[] = [
  {
    slot: 0,
    ready: true,
    affordable: true,
    system: 'fireball',
    minRange: ENEMY_RANGE.abilityMin,
    maxRange: ENEMY_RANGE.abilityMax,
  },
  {
    slot: 1,
    ready: true,
    affordable: true,
    system: 'water_pool',
    minRange: ENEMY_RANGE.abilityMin,
    maxRange: ENEMY_RANGE.abilityMax,
  },
];

function baseInput(over: Partial<EnemyBrainInput> = {}): EnemyBrainInput {
  return {
    dPlayer: 10,
    dPlayerRitual: null,
    dOwnRitual: null,
    playerChanneling: false,
    playerSummonCount: 0,
    enemyMana: 12,
    enemyHpFrac: 1,
    cds: {
      melee: 0,
      ritual: 0,
      ability: 0,
      windup: 0,
      attackTimer: 0,
    },
    bodyBusy: false,
    enemyRitualBusy: false,
    enemyRitualChanneling: false,
    canManifest: true,
    deck: [{ id: 'c1', name: 'Imp', cost: 3 } as never],
    hasAbilitySystem: true,
    abilityChanneling: false,
    channelFrac: 0,
    channelTargetFrac: 0.85,
    abilitySlots: slotsReady,
    wardChanneling: false,
    wardAbsorb: 0,
    wardMax: 10,
    canAffordWardTick: true,
    rng: () => 0.5,
    ...over,
  };
}

describe('pickChaseTarget', () => {
  it('prefers player ritual when closer by bias', () => {
    expect(
      pickChaseTarget({
        dPlayer: 10,
        dPlayerRitual: 5,
        dOwnRitual: null,
      })
    ).toBe('player_ritual');
  });

  it('approaches own ritual when far', () => {
    expect(
      pickChaseTarget({
        dPlayer: 8,
        dPlayerRitual: null,
        dOwnRitual: 4,
      })
    ).toBe('own_ritual');
  });

  it('defaults to player', () => {
    expect(
      pickChaseTarget({
        dPlayer: 6,
        dPlayerRitual: 20,
        dOwnRitual: 0.5,
      })
    ).toBe('player');
  });
});

describe('decideEnemyBrain', () => {
  it('melee wins at close range over ability', () => {
    const out = decideEnemyBrain(
      baseInput({ dPlayer: ENEMY_RANGE.meleeCommit - 0.1 })
    );
    expect(out.action?.type).toBe('melee');
  });

  it('no melee while body busy', () => {
    const out = decideEnemyBrain(
      baseInput({
        dPlayer: 2,
        bodyBusy: true,
      })
    );
    expect(out.action?.type).not.toBe('melee');
  });

  it('ability_begin mid band when slots ready (player parity — no telegraph)', () => {
    const out = decideEnemyBrain(baseInput({ dPlayer: 12 }));
    expect(out.action?.type).toBe('ability_begin');
    if (out.action?.type === 'ability_begin') {
      expect(out.action.slot === 0 || out.action.slot === 1).toBe(true);
      expect(out.action.system).toBeTruthy();
      expect(out.action.nextCd).toBe(0);
    }
  });

  it('ability before ritual when both available mid range', () => {
    const out = decideEnemyBrain(
      baseInput({
        dPlayer: 10,
        cds: {
          melee: 9,
          ritual: 0,
          ability: 0,
          windup: 0,
          attackTimer: 0,
        },
        rng: () => 0.9, // avoid ward stochastic
      })
    );
    expect(out.action?.type).toBe('ability_begin');
    if (out.action?.type === 'ability_begin') {
      expect(out.action.slot === 0 || out.action.slot === 1).toBe(true);
      expect(out.action.system).toBeTruthy();
    }
  });

  it('ritual when closer systems on CD / slots not ready', () => {
    const out = decideEnemyBrain(
      baseInput({
        dPlayer: 25,
        cds: {
          melee: 9,
          ritual: 0,
          ability: 9,
          windup: 0,
          attackTimer: 0,
        },
        abilitySlots: slotsReady.map((s) => ({ ...s, ready: false })),
        rng: () => 0.9,
      })
    );
    expect(out.action?.type).toBe('ritual');
  });

  it('faces player when close', () => {
    const out = decideEnemyBrain(baseInput({ dPlayer: 3 }));
    expect(out.face).toBe('player');
  });

  it('windup suppresses new actions', () => {
    const out = decideEnemyBrain(
      baseInput({
        dPlayer: 2,
        cds: {
          melee: 0,
          ritual: 0,
          ability: 0,
          windup: 0.5,
          attackTimer: 0,
        },
      })
    );
    expect(out.action).toBeNull();
  });

  it('finish_channel when frac reaches target', () => {
    const out = decideEnemyBrain(
      baseInput({
        abilityChanneling: true,
        channelFrac: 0.9,
        channelTargetFrac: 0.85,
        dPlayer: 8,
      })
    );
    expect(out.action?.type).toBe('finish_channel');
  });

  it('cancel_channel under melee threat mid-channel', () => {
    const out = decideEnemyBrain(
      baseInput({
        abilityChanneling: true,
        channelFrac: 0.2,
        channelTargetFrac: 0.85,
        dPlayer: 2,
      })
    );
    expect(out.action?.type).toBe('cancel_channel');
  });

  it('holds channel without other commits', () => {
    const out = decideEnemyBrain(
      baseInput({
        abilityChanneling: true,
        channelFrac: 0.4,
        channelTargetFrac: 0.85,
        dPlayer: 10,
      })
    );
    expect(out.action).toBeNull();
  });

  it('ward_begin when low HP mid-range (rng open)', () => {
    const out = decideEnemyBrain(
      baseInput({
        dPlayer: 4,
        enemyHpFrac: 0.3,
        cds: {
          melee: 9,
          ritual: 9,
          ability: 9,
          windup: 0,
          attackTimer: 0,
        },
        abilitySlots: slotsReady.map((s) => ({ ...s, ready: false })),
        rng: () => 0.1,
      })
    );
    expect(out.action?.type).toBe('ward_begin');
  });
});

describe('pickAbilitySlot', () => {
  it('returns null when none ready', () => {
    expect(
      pickAbilitySlot({
        dPlayer: 10,
        abilitySlots: slotsReady.map((s) => ({ ...s, ready: false })),
        rng: () => 0,
      })
    ).toBeNull();
  });

  it('picks a ready affordable slot in band', () => {
    const s = pickAbilitySlot({
      dPlayer: 10,
      abilitySlots: slotsReady,
      rng: () => 0,
    });
    expect(s).not.toBeNull();
    expect(s!.ready).toBe(true);
  });
});
