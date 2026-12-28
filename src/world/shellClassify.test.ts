import { describe, expect, it } from 'vitest';
import {
  classifyLip,
  isPathwayDropHeights,
  minDualRise,
} from './shellClassify';
import { JOIN_RISE } from './shellJoin';
import { SLOPE_STEP_MAX, STORY_RISE } from './dungeonTypes';

describe('shellClassify (single lip policy)', () => {
  const minShell = minDualRise(0.2);

  it('minDualRise is 2·JOIN_RISE + slop', () => {
    expect(minDualRise(0)).toBeCloseTo(2 * JOIN_RISE, 5);
    expect(minShell).toBeGreaterThan(2 * JOIN_RISE);
  });

  it('pathway drop always cliffs even if solid wall lip flag set', () => {
    const lip = classifyLip({
      onMapEdge: false,
      solidWallLip: true,
      pathwayDrop: true,
      oYHigh: STORY_RISE,
      oYLow: 0,
      minShell,
    });
    expect(lip.kind).toBe('cliff');
    expect(lip.freefall).toBe(true);
  });

  it('map edge is wall never freefall', () => {
    const lip = classifyLip({
      onMapEdge: true,
      solidWallLip: false,
      pathwayDrop: false,
      oYHigh: STORY_RISE,
      oYLow: 0,
      minShell,
    });
    expect(lip.kind).toBe('wall');
    expect(lip.oYLow).toBe(lip.oYHigh);
  });

  it('solid wall lip is wall', () => {
    const lip = classifyLip({
      onMapEdge: false,
      solidWallLip: true,
      pathwayDrop: false,
      oYHigh: 3,
      oYLow: 0,
      minShell,
    });
    expect(lip.kind).toBe('wall');
  });

  it('void dig freefall is cliff (no solid-face demotion)', () => {
    const lip = classifyLip({
      onMapEdge: false,
      solidWallLip: false,
      pathwayDrop: false,
      oYHigh: STORY_RISE,
      oYLow: 0,
      minShell,
    });
    expect(lip.kind).toBe('cliff');
    expect(lip.oYHigh - lip.oYLow).toBeGreaterThanOrEqual(minShell - 1e-3);
  });

  it('isPathwayDropHeights matches slope budget', () => {
    expect(isPathwayDropHeights(3, 0)).toBe(true);
    expect(isPathwayDropHeights(SLOPE_STEP_MAX + 0.01, 0)).toBe(true);
    expect(isPathwayDropHeights(1, 0)).toBe(false);
    expect(isPathwayDropHeights(null, 0)).toBe(false);
  });
});
