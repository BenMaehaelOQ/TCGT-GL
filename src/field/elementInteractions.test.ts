import { describe, expect, it } from 'vitest';
import {
  arcaneFireLabel,
  fireballDamage,
  isInsideElementZones,
} from './elementInteractions';

describe('elementInteractions', () => {
  it('isInsideElementZones', () => {
    const zones = [
      { kind: 'water', pos: { x: 0, z: 0 }, radius: 3 },
      { kind: 'fire', pos: { x: 10, z: 0 }, radius: 2 },
    ];
    expect(isInsideElementZones({ x: 1, z: 1 }, zones, 'water')).toBe(true);
    expect(isInsideElementZones({ x: 1, z: 1 }, zones, 'fire')).toBe(false);
    expect(isInsideElementZones({ x: 10, z: 0 }, zones, 'fire')).toBe(true);
  });

  it('fireballDamage charge curve caps at 20', () => {
    expect(fireballDamage(0)).toBe(5);
    expect(fireballDamage(0.5)).toBe(10);
    expect(fireballDamage(0.875)).toBeCloseTo(12.5);
    expect(fireballDamage(1)).toBe(20);
  });

  it('arcane fire gear label', () => {
    expect(arcaneFireLabel()).toBe('Rune Ember!');
  });
});
