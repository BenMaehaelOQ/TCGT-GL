import { describe, expect, it } from 'vitest';
import { StatusBag } from './StatusBag';

describe('StatusBag', () => {
  it('applies haste move mult and expires', () => {
    const bag = new StatusBag();
    bag.apply('player', 'haste', 2, 1.25);
    expect(bag.moveMult('player')).toBeCloseTo(1.25);
    bag.update(2.1);
    expect(bag.moveMult('player')).toBe(1);
  });

  it('stacks curse damage mult and burn dps', () => {
    const bag = new StatusBag();
    bag.apply('enemy', 'curse', 3, 1.3);
    bag.apply('enemy', 'burn', 2, 4);
    expect(bag.damageTakenMult('enemy')).toBeCloseTo(1.3);
    expect(bag.burnDps('enemy')).toBe(4);
  });

  it('slow and haste compound', () => {
    const bag = new StatusBag();
    bag.apply('player', 'haste', 1, 1.2);
    bag.apply('player', 'slow', 1, 0.8);
    expect(bag.moveMult('player')).toBeCloseTo(0.96);
  });
});
