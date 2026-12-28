import { describe, expect, it } from 'vitest';
import { decideMinion, type MinionSit } from './minionBrain';
import { MINION_ROLES } from './minionRoles';
import type { MinionHandleView } from './minionTypes';
import { pickSummonTarget } from './summonPolicy';

function baseSelf(
  over: Partial<Omit<MinionHandleView, 'flags'>> & {
    flags?: Partial<MinionHandleView['flags']>;
  } = {}
): MinionHandleView {
  const { flags: flagOver, ...rest } = over;
  return {
    id: 'u1',
    owner: 'player',
    x: 0,
    y: 0,
    z: 0,
    facing: 0,
    hp: 10,
    maxHp: 10,
    attackCd: 0,
    animHold: 0,
    role: 'zombie',
    ...rest,
    flags: {
      spawning: false,
      dying: false,
      shocked: false,
      burning: false,
      fizzling: false,
      hasScreamed: false,
      ...flagOver,
    },
  };
}

function sit(over: {
  self?: ReturnType<typeof baseSelf>;
  fighterFoe?: { x: number; y: number; z: number };
  foeUnits?: MinionSit['foeUnits'];
  allyUnits?: MinionSit['allyUnits'];
  role?: MinionSit['role'];
} = {}): MinionSit {
  return {
    self: over.self ?? baseSelf(),
    fighterFoe: over.fighterFoe ?? { x: 10, y: 0, z: 0 },
    foeUnits: over.foeUnits ?? [],
    allyUnits: over.allyUnits,
    role: over.role ?? MINION_ROLES.zombie,
  };
}

describe('decideMinion', () => {
  it('short-circuits on dying', () => {
    const i = decideMinion(
      sit({ self: baseSelf({ flags: { dying: true } }) })
    );
    expect(i.type).toBe('hold');
  });

  it('holds during spawn / animHold', () => {
    expect(
      decideMinion(sit({ self: baseSelf({ flags: { spawning: true } }) })).type
    ).toBe('hold');
    expect(
      decideMinion(sit({ self: baseSelf({ animHold: 0.4 }) })).type
    ).toBe('hold');
  });

  it('holds while shocked', () => {
    expect(
      decideMinion(sit({ self: baseSelf({ flags: { shocked: true } }) })).type
    ).toBe('hold');
  });

  it('attacks when in range and cd ready', () => {
    const i = decideMinion(
      sit({
        self: baseSelf({
          x: 0,
          z: 0,
          attackCd: 0,
          flags: { hasScreamed: true },
        }),
        fighterFoe: { x: 1.5, y: 0, z: 0 },
      })
    );
    expect(i.type).toBe('attack');
    if (i.type === 'attack') {
      expect(i.target.kind).toBe('fighter');
    }
  });

  it('does not attack while cd cooling', () => {
    const i = decideMinion(
      sit({
        self: baseSelf({
          x: 0,
          z: 0,
          attackCd: 0.5,
          flags: { hasScreamed: true },
        }),
        fighterFoe: { x: 1.5, y: 0, z: 0 },
      })
    );
    expect(i.type).not.toBe('attack');
  });

  it('chases preferred foe unit over distant fighter', () => {
    const i = decideMinion(
      sit({
        self: baseSelf({
          x: 0,
          z: 0,
          flags: { hasScreamed: true },
        }),
        fighterFoe: { x: 50, y: 0, z: 0 },
        foeUnits: [{ id: 'f1', x: 4, y: 0, z: 0, hp: 5, maxHp: 10 }],
      })
    );
    expect(i.type).toBe('chase');
    if (i.type === 'chase') {
      expect(i.targetId).toBe('f1');
      expect(i.x).toBe(4);
    }
  });

  it('idles when arrived and cd not ready', () => {
    const i = decideMinion(
      sit({
        self: baseSelf({
          x: 0,
          z: 0,
          attackCd: 1,
          flags: { hasScreamed: true },
        }),
        fighterFoe: { x: 0.5, y: 0, z: 0 },
      })
    );
    expect(i.type).toBe('idle');
  });

  it('prefers wounded foe unit (zombie role)', () => {
    const i = decideMinion(
      sit({
        self: baseSelf({
          x: 0,
          z: 0,
          flags: { hasScreamed: true },
        }),
        fighterFoe: { x: 40, y: 0, z: 0 },
        foeUnits: [
          { id: 'full', x: 3, y: 0, z: 0, hp: 10, maxHp: 10 },
          { id: 'hurt', x: 3.2, y: 0, z: 0, hp: 2, maxHp: 10 },
        ],
      })
    );
    expect(i.type).toBe('chase');
    if (i.type === 'chase') {
      expect(i.targetId).toBe('hurt');
    }
  });

  it('screams once on first engage when role allows', () => {
    // Mid band: inside 0.75*engage (~7.7), outside 1.35*attack (~3.7)
    // Zombie ships canScream:false for Slice A/B — force-on for brain coverage.
    const i = decideMinion(
      sit({
        self: baseSelf({
          x: 0,
          z: 0,
          flags: { hasScreamed: false },
        }),
        fighterFoe: { x: 5.5, y: 0, z: 0 },
        role: { ...MINION_ROLES.zombie, canScream: true },
      })
    );
    expect(i.type).toBe('scream');
  });

  it('prefers attack over scream when already in melee', () => {
    const i = decideMinion(
      sit({
        self: baseSelf({
          x: 0,
          z: 0,
          attackCd: 0,
          flags: { hasScreamed: false },
        }),
        fighterFoe: { x: 2.0, y: 0, z: 0 },
        role: { ...MINION_ROLES.zombie, canScream: true },
      })
    );
    expect(i.type).toBe('attack');
  });

  it('does not scream after hasScreamed', () => {
    const i = decideMinion(
      sit({
        self: baseSelf({
          x: 0,
          z: 0,
          flags: { hasScreamed: true },
        }),
        fighterFoe: { x: 5, y: 0, z: 0 },
        role: { ...MINION_ROLES.zombie, canScream: true },
      })
    );
    expect(i.type).not.toBe('scream');
  });

  it('zombie role can scream once at mid engage band', () => {
    const i = decideMinion(
      sit({
        self: baseSelf({
          x: 0,
          z: 0,
          flags: { hasScreamed: false },
        }),
        fighterFoe: { x: 5.5, y: 0, z: 0 },
      })
    );
    expect(i.type).toBe('scream');
  });

  it('anti-clump prefers less crowded foe', () => {
    const i = decideMinion(
      sit({
        self: baseSelf({
          x: 0,
          z: 0,
          flags: { hasScreamed: true },
        }),
        fighterFoe: { x: 40, y: 0, z: 0 },
        foeUnits: [
          // Same HP; pack piled on crowded, open is free but slightly farther
          { id: 'crowded', x: 3, y: 0, z: 0, hp: 5, maxHp: 10 },
          { id: 'open', x: 7, y: 0, z: 0, hp: 5, maxHp: 10 },
        ],
        allyUnits: [
          { id: 'a1', x: 3.1, y: 0, z: 0 },
          { id: 'a2', x: 2.9, y: 0, z: 0 },
          { id: 'a3', x: 3.0, y: 0, z: 0.2 },
        ],
      })
    );
    expect(i.type).toBe('chase');
    if (i.type === 'chase') {
      expect(i.targetId).toBe('open');
    }
  });
});

describe('pickSummonTarget preferWounded', () => {
  it('picks lowest HP fraction in band', () => {
    const t = pickSummonTarget(
      { x: 0, y: 0, z: 0 },
      { x: 20, y: 0, z: 0 },
      [
        { id: 'a', x: 2, y: 0, z: 0, hp: 8, maxHp: 10 },
        { id: 'b', x: 3, y: 0, z: 0, hp: 1, maxHp: 10 },
      ],
      9,
      { preferWounded: true }
    );
    expect(t.kind).toBe('summon');
    if (t.kind === 'summon') expect(t.id).toBe('b');
  });
});
