import { describe, expect, it } from 'vitest';
import {
  facingDelta,
  inMeleeArc,
  knockDirFromTo,
  MELEE,
} from './meleeResolve';

describe('meleeResolve', () => {
  it('inMeleeArc accepts target in front within range', () => {
    expect(
      inMeleeArc(
        { x: 0, z: 0, facing: 0 },
        { x: 0, z: 2 },
        MELEE.range,
        MELEE.halfCone
      )
    ).toBe(true);
  });

  it('inMeleeArc rejects out of range', () => {
    expect(
      inMeleeArc({ x: 0, z: 0, facing: 0 }, { x: 0, z: 9 })
    ).toBe(false);
  });

  it('inMeleeArc rejects behind back', () => {
    expect(
      inMeleeArc({ x: 0, z: 0, facing: 0 }, { x: 0, z: -1.5 })
    ).toBe(false);
  });

  it('facingDelta wraps to (−π, π]', () => {
    const d = facingDelta(Math.PI - 0.1, 0, 0, 0, -1);
    expect(Math.abs(d)).toBeLessThan(Math.PI + 1e-6);
  });

  it('knockDirFromTo normalizes', () => {
    const k = knockDirFromTo(0, 0, 3, 4);
    expect(k.x).toBeCloseTo(0.6, 5);
    expect(k.z).toBeCloseTo(0.8, 5);
  });
});
