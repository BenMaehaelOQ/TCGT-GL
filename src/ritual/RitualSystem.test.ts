import { describe, expect, it } from 'vitest';
import { FEEL } from '../data/feel';
import { ritualDurationMultiplier } from './RitualSystem';

describe('ritualDurationMultiplier (range band)', () => {
  it('brawl distance multiplies duration', () => {
    expect(ritualDurationMultiplier(2.9)).toBe(FEEL.ritualMultBrawl);
    expect(ritualDurationMultiplier(0)).toBe(FEEL.ritualMultBrawl);
  });

  it('mid band is 1×', () => {
    expect(ritualDurationMultiplier(5)).toBe(1);
  });

  it('far distance multiplies duration', () => {
    expect(ritualDurationMultiplier(9)).toBe(FEEL.ritualMultFar);
  });
});
