import { describe, expect, it } from 'vitest';
import { SLOPE_STEP_MAX } from '../dungeonTypes';
import {
  fillSCurveHeights,
  heightAlongRun,
  minSamplesForWalkSCurve,
  sCurve01,
} from './heightProfile';

describe('sCurve height profile', () => {
  it('sCurve01 is S-shaped endpoints and mid', () => {
    expect(sCurve01(0)).toBe(0);
    expect(sCurve01(1)).toBe(1);
    expect(sCurve01(0.5)).toBeCloseTo(0.5, 5);
    // Flat near ends vs linear
    expect(sCurve01(0.2)).toBeLessThan(0.2);
    expect(sCurve01(0.8)).toBeGreaterThan(0.8);
  });

  it('heightAlongRun interpolates with S-curve', () => {
    expect(heightAlongRun(0, 10, 0)).toBe(0);
    expect(heightAlongRun(0, 10, 1)).toBe(10);
    expect(heightAlongRun(0, 10, 0.5)).toBeCloseTo(5, 5);
    expect(heightAlongRun(0, 10, 0.2)).toBeLessThan(2);
  });

  it('minSamplesForWalkSCurve keeps consecutive steps ≤ SLOPE_STEP_MAX', () => {
    for (const rise of [2.4, 3, 6, 9]) {
      const n = minSamplesForWalkSCurve(rise, SLOPE_STEP_MAX);
      const ys = new Float32Array(n);
      fillSCurveHeights(0, rise, n, ys);
      for (let i = 1; i < n; i++) {
        expect(Math.abs(ys[i]! - ys[i - 1]!)).toBeLessThanOrEqual(
          SLOPE_STEP_MAX + 1e-5
        );
      }
    }
  });
});
