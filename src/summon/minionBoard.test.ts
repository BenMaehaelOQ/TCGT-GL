import { describe, expect, it } from 'vitest';
import { FEEL } from '../data/feel';
import {
  boardPopulation,
  canSpawnOnBoard,
  minionHardCap,
  minionSoftCap,
} from './minionBoard';

describe('minionBoard', () => {
  it('soft cap is shared product budget', () => {
    expect(minionSoftCap()).toBe(FEEL.maxMinionsPerSide);
    expect(minionHardCap()).toBe(FEEL.hardMaxMinionsPerSide);
    expect(minionHardCap()).toBeGreaterThanOrEqual(minionSoftCap());
  });

  it('counts deck + risen + reserve', () => {
    expect(boardPopulation(2, 1, 1)).toBe(4);
  });

  it('blocks spawn at soft cap via ritual+grave race', () => {
    const cap = minionSoftCap();
    // fill to cap − 1 with room for one more, then block
    expect(canSpawnOnBoard(cap - 2, 1, 1)).toBe(false);
    expect(canSpawnOnBoard(cap - 2, 1, 0)).toBe(true);
    expect(canSpawnOnBoard(0, 0, 0)).toBe(true);
  });
});
