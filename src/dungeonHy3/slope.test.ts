import { describe, expect, it } from 'vitest';
import { CELL_SIZE, MAX_WALK_SLOPE_DEG, STORY_RISE } from './config';
import {
  gradeDegrees,
  gradeWithinBudget,
  minPathCellsForRise,
  minRunMeters,
  polylineLength,
} from './slope';

describe('hy3 slope budget', () => {
  it('minRun for zero rise is 0', () => {
    expect(minRunMeters(0)).toBe(0);
  });

  it('minRun for STORY_RISE at 45° equals rise (tan45=1)', () => {
    expect(MAX_WALK_SLOPE_DEG).toBe(45);
    expect(minRunMeters(STORY_RISE)).toBeCloseTo(STORY_RISE, 6);
    expect(minPathCellsForRise(STORY_RISE)).toBeCloseTo(
      STORY_RISE / CELL_SIZE,
      6
    );
  });

  it('gradeDegrees and gradeWithinBudget', () => {
    expect(gradeDegrees(5, 5)).toBeCloseTo(45, 5);
    expect(gradeDegrees(5, 0)).toBe(90);
    expect(gradeDegrees(0, 10)).toBe(0);
    expect(gradeWithinBudget(5, 5)).toBe(true);
    expect(gradeWithinBudget(5, 4)).toBe(false);
  });

  it('polylineLength sums segments', () => {
    expect(
      polylineLength([
        { x: 0, z: 0 },
        { x: 3, z: 4 },
      ])
    ).toBeCloseTo(5, 6);
  });
});
