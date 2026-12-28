import { describe, expect, it } from 'vitest';
import { FEEL } from '../data/feel';
import {
  foeOwner,
  inSummonAttackRange,
  pickSummonTarget,
  summonRawDamage,
} from './summonPolicy';

describe('pickSummonTarget', () => {
  const self = { x: 0, y: 0, z: 0 };
  const rival = { x: 20, y: 0, z: 0 };

  it('falls back to rival when no foes in engage band', () => {
    const t = pickSummonTarget(self, rival, [
      { id: 'a', x: 50, y: 0, z: 0 },
    ]);
    expect(t.kind).toBe('fighter');
    if (t.kind === 'fighter') {
      expect(t.x).toBe(20);
    }
  });

  it('picks nearest foe summon inside engage radius', () => {
    const t = pickSummonTarget(self, rival, [
      { id: 'far', x: 8, y: 0, z: 0 },
      { id: 'near', x: 3, y: 0, z: 1 },
    ]);
    expect(t.kind).toBe('summon');
    if (t.kind === 'summon') {
      expect(t.id).toBe('near');
    }
  });

  it('ignores foe just outside engage radius', () => {
    const t = pickSummonTarget(
      self,
      rival,
      [{ id: 'edge', x: FEEL.summonEngageRadius + 0.5, y: 0, z: 0 }],
      FEEL.summonEngageRadius
    );
    expect(t.kind).toBe('fighter');
  });

  it('preferWounded picks lowest HP fraction', () => {
    const t = pickSummonTarget(
      self,
      rival,
      [
        { id: 'healthy', x: 2, y: 0, z: 0, hp: 9, maxHp: 10 },
        { id: 'weak', x: 3, y: 0, z: 0, hp: 1, maxHp: 10 },
      ],
      FEEL.summonEngageRadius,
      { preferWounded: true }
    );
    expect(t.kind).toBe('summon');
    if (t.kind === 'summon') expect(t.id).toBe('weak');
  });
});

describe('summon combat helpers', () => {
  it('attack range includes stop band', () => {
    expect(inSummonAttackRange(FEEL.summonStopRadius)).toBe(true);
    expect(inSummonAttackRange(FEEL.summonAttackRange)).toBe(true);
    expect(inSummonAttackRange(FEEL.summonAttackRange + 0.5)).toBe(false);
  });

  it('raw damage floors at min', () => {
    expect(summonRawDamage(0)).toBe(FEEL.summonAttackMin);
    expect(summonRawDamage(10)).toBeCloseTo(
      10 * FEEL.summonAttackScale,
      5
    );
  });

  it('foeOwner flips sides', () => {
    expect(foeOwner('player')).toBe('enemy');
    expect(foeOwner('enemy')).toBe('player');
  });
});
