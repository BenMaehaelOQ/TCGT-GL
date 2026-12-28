import { describe, expect, it } from 'vitest';
import {
  CELL_SIZE,
  MAX_WALK_SLOPE_DEG,
  SLOPE_CLEARANCE_M,
  SLOPE_HALF_WIDTH_M,
  SLOPE_KAPPA_HW_SLACK,
  SLOPE_WIDTH_M,
  STORY_RISE,
} from './config';
import {
  gradeDegrees,
  gradeWithinBudget,
  maxKappaForHalfWidthMeters,
  maxLateralAmpCells,
  minPathCellsForRise,
  minRunMeters,
  minTurnRadiusCells,
  minTurnRadiusMeters,
  pathSelfClearsMeters,
  polylineLength,
} from './slope';

describe('hy4 slope budget', () => {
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

  it('fixed FULL width ⇒ R_min ≥ max(W/slack, W, clearance) so ribbon cannot self-touch', () => {
    expect(SLOPE_WIDTH_M).toBe(3);
    expect(SLOPE_CLEARANCE_M).toBe(3);
    expect(SLOPE_HALF_WIDTH_M).toBeCloseTo(1.5, 10);
    const r = minTurnRadiusMeters();
    const byW = SLOPE_WIDTH_M / SLOPE_KAPPA_HW_SLACK;
    expect(r).toBeCloseTo(
      Math.max(byW, SLOPE_WIDTH_M, SLOPE_CLEARANCE_M),
      10
    );
    expect(r).toBeGreaterThanOrEqual(SLOPE_WIDTH_M);
    expect(minTurnRadiusCells()).toBeCloseTo(r / CELL_SIZE, 10);
    expect(maxKappaForHalfWidthMeters()).toBeCloseTo(1 / r, 10);
    expect(minTurnRadiusMeters(4)).toBeGreaterThan(minTurnRadiusMeters(2));
  });

  it('3m XZ clear between curve sides; 3m Y when XZ meets', () => {
    expect(SLOPE_CLEARANCE_M).toBe(3);
    // U-turn legs 1m apart — fails 3m XZ clear
    const hairpin = [
      { x: 0, z: 0 },
      { x: 0, z: 8 },
      { x: 1, z: 8 },
      { x: 1, z: 0 },
    ];
    expect(pathSelfClearsMeters(hairpin)).toBe(false);
    // Gentle single C — sides stay ≥ 3m for non-local samples
    const wide = [
      { x: 0, z: 0 },
      { x: 6, z: 1.2 },
      { x: 12, z: 1.2 },
      { x: 18, z: 0 },
    ];
    expect(pathSelfClearsMeters(wide)).toBe(true);
    // skip > clear so smooth bends are not false self-touches
    const gentleS = [
      { x: 0, z: 0 },
      { x: 8, z: 3 },
      { x: 16, z: -3 },
      { x: 24, z: 0 },
    ];
    expect(pathSelfClearsMeters(gentleS, 3)).toBe(true);
  });

  it('maxLateralAmpCells shrinks with larger R_min', () => {
    const aLoose = maxLateralAmpCells(8, 1);
    const aTight = maxLateralAmpCells(8, 4);
    expect(aTight).toBeLessThan(aLoose);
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
