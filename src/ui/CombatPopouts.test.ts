import { describe, expect, it } from 'vitest';
import { formatPopAmount } from './CombatPopouts';

describe('formatPopAmount', () => {
  it('never shows −0 for positive sub-1 damage', () => {
    expect(formatPopAmount('damage', 0.3)).toBe('−0.3');
    expect(formatPopAmount('damage', 0.05)).toBe('−0.1');
    expect(formatPopAmount('damage', 12)).not.toContain('−0');
  });

  it('rounds large amounts', () => {
    expect(formatPopAmount('damage', 12.4)).toBe('−12');
    expect(formatPopAmount('mana', 3)).toBe('−3MP');
  });

  it('heal uses plus', () => {
    expect(formatPopAmount('heal', 5)).toBe('+5');
  });
});
