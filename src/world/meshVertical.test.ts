import { describe, expect, it } from 'vitest';
import {
  airLandCatchMeters,
  MESH_AIR_LAND_BAND,
  MESH_AIR_LAND_CATCH_MAX,
  MESH_GROUND_STICK,
  MESH_MAX_Y_SNAP,
  MESH_STEP_BUDGET,
  pickDiskSupportY,
  snapYToward,
} from './meshVertical';

describe('meshVertical Y authority', () => {
  it('ground stick is tight; walk step budget stays large for slide only', () => {
    expect(MESH_GROUND_STICK).toBeLessThanOrEqual(0.4);
    expect(MESH_GROUND_STICK).toBeGreaterThan(0.15);
    expect(MESH_STEP_BUDGET).toBeGreaterThan(MESH_GROUND_STICK * 3);
    expect(MESH_MAX_Y_SNAP).toBeLessThanOrEqual(0.5);
  });

  it('snapYToward never teleports beyond maxSnap', () => {
    expect(snapYToward(0, 2.5, 0.4)).toBeCloseTo(0.4, 5);
    expect(snapYToward(0, 0.2, 0.4)).toBeCloseTo(0.2, 5);
    // |1 − 0.5| = 0.5 > 0.4 → only move 0.4 toward target → 0.6
    expect(snapYToward(1, 0.5, 0.4)).toBeCloseTo(0.6, 5);
    expect(snapYToward(1, -1, 0.4)).toBeCloseTo(0.6, 5);
  });

  it('walk steps stay inside the slide budget; multi-story flips do not', () => {
    const stair = 0.9;
    const midStory = 1.5;
    expect(Math.abs(stair) <= MESH_STEP_BUDGET).toBe(true);
    expect(Math.abs(stair) <= MESH_GROUND_STICK).toBe(false);
    expect(Math.abs(midStory) <= MESH_STEP_BUDGET).toBe(true);
    expect(Math.abs(midStory) <= MESH_GROUND_STICK).toBe(false);
    expect(5).toBeGreaterThan(MESH_STEP_BUDGET);
  });

  it('disk pick prefers support near feet, not uphill highest', () => {
    // Slope: center at feet, ring hits higher uphill face
    const samples = [1.0, 1.05, 1.8, 0.98, 1.02];
    expect(pickDiskSupportY(samples, 1.0)).toBeCloseTo(1.0, 5);
    // No preferY → highest (legacy top-skin behavior)
    expect(pickDiskSupportY(samples, null)).toBeCloseTo(1.8, 5);
  });

  it('air land catch expands with dive speed so wall-top overshoot still seats', () => {
    // Soft float: base stick only
    const soft = airLandCatchMeters(0, MESH_GROUND_STICK, 1 / 60, MESH_AIR_LAND_CATCH_MAX);
    expect(soft.pen).toBeCloseTo(MESH_GROUND_STICK, 5);
    expect(soft.above).toBeGreaterThanOrEqual(MESH_AIR_LAND_BAND);

    // Hard dive: g=38 fastfall ~25 m/s @ 30fps → ~0.83m frame step
    const dive = airLandCatchMeters(-25, MESH_GROUND_STICK, 1 / 30, MESH_AIR_LAND_CATCH_MAX);
    expect(dive.pen).toBeGreaterThan(0.5);
    expect(dive.pen).toBeLessThanOrEqual(MESH_AIR_LAND_CATCH_MAX + 1e-6);
    // Old 0.12 band + 0.35 stick would miss dy=-0.55; expanded catch must cover it
    expect(dive.pen).toBeGreaterThanOrEqual(0.55);

    // Rising: no fall step
    const up = airLandCatchMeters(12, MESH_GROUND_STICK, 1 / 60, MESH_AIR_LAND_CATCH_MAX);
    expect(up.pen).toBeCloseTo(MESH_GROUND_STICK, 5);
  });
});
