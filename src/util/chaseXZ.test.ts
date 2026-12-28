import { describe, expect, it } from 'vitest';
import { stepTowardXZ, wishTowardXZ, xzDist } from './chaseXZ';

describe('xzDist', () => {
  it('ignores y conceptually (xz only)', () => {
    expect(xzDist(0, 0, 3, 4)).toBeCloseTo(5, 5);
  });
});

describe('wishTowardXZ', () => {
  it('returns unit wish', () => {
    const w = wishTowardXZ(0, 0, 10, 0);
    expect(w.wishX).toBeCloseTo(1, 5);
    expect(w.wishZ).toBeCloseTo(0, 5);
    expect(w.dist).toBeCloseTo(10, 5);
  });

  it('zeros wish inside stop radius', () => {
    const w = wishTowardXZ(0, 0, 1, 0, 1.5);
    expect(w.wishX).toBe(0);
    expect(w.wishZ).toBe(0);
    expect(w.dist).toBeCloseTo(1, 5);
  });
});

describe('stepTowardXZ', () => {
  it('steps toward target without overshooting', () => {
    const r = stepTowardXZ(0, 0, 10, 0, 5, 0.2);
    expect(r.x).toBeCloseTo(1, 5);
    expect(r.z).toBeCloseTo(0, 5);
    expect(r.dist).toBeCloseTo(10, 5);
    expect(r.arrived).toBe(false);
  });

  it('holds at stopRadius', () => {
    const r = stepTowardXZ(0, 0, 1, 0, 10, 1, { stopRadius: 1.8 });
    expect(r.x).toBe(0);
    expect(r.arrived).toBe(true);
  });

  it('no move inside epsilon', () => {
    const r = stepTowardXZ(0, 0, 0.01, 0, 10, 1, { epsilon: 0.05 });
    expect(r.x).toBe(0);
    expect(r.arrived).toBe(true);
  });
});
