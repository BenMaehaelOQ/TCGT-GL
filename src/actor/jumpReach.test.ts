import { describe, expect, it } from 'vitest';
import { FEEL } from '../data/feel';
import {
  JUMP_DOWN_SAFE_MAX,
  MAX_WALK_STEP_UP,
  STORY_RISE,
} from '../world/dungeonTypes';
import {
  JUMP_COMMIT_XZ_MAX,
  JUMP_COMMIT_XZ_MIN_VERTICAL,
  canJumpDown,
  canJumpUp,
  jumpApexHeight,
  shouldCommitTerrainJump,
  shouldFastFall,
  type TerrainJumpInput,
} from './jumpReach';

function baseJump(partial: Partial<TerrainJumpInput> = {}): TerrainJumpInput {
  return {
    gapToTarget: 3,
    myFloorY: 0,
    targetFloorY: 0,
    hasWalkPath: false,
    wishX: 0,
    wishZ: -1,
    wishProbeY: null,
    wishProbeFarY: null,
    canWalkToWishFar: true,
    pathLen: null,
    straightCells: 2,
    longPathThreshold: 7,
    longPathJumpDownThreshold: 9,
    ...partial,
  };
}

describe('jumpReach', () => {
  it('apex clears hy5 wall height + 0.25m', () => {
    const apex = jumpApexHeight();
    // WALL_DEFAULT_H = 3.75, +0.25 clear = 4.0m
    expect(apex).toBeCloseTo(3.75 + 0.25, 5);
    expect(canJumpDown(STORY_RISE, 0)).toBe(true);
    expect(canJumpUp(0, STORY_RISE)).toBe(true);
    expect(apex).toBeGreaterThanOrEqual(STORY_RISE - 0.1);
  });

  it('rejects walk steps as jumps', () => {
    expect(canJumpDown(0.5, 0)).toBe(false);
    expect(canJumpUp(0, MAX_WALK_STEP_UP)).toBe(false);
  });

  it('rejects lethal drops', () => {
    expect(canJumpDown(JUMP_DOWN_SAFE_MAX + 1, 0)).toBe(false);
  });

  it('matches FEEL formula', () => {
    expect(jumpApexHeight()).toBeCloseTo(
      (FEEL.jumpSpeed * FEEL.jumpSpeed) / (2 * FEEL.gravity),
      8
    );
  });

  it('vertical chase allows tight XZ commit', () => {
    expect(JUMP_COMMIT_XZ_MIN_VERTICAL).toBeLessThan(0.5);
    expect(JUMP_COMMIT_XZ_MIN_VERTICAL).toBeGreaterThan(0);
  });

  it('primary: jump up when no full path within commit band', () => {
    expect(
      shouldCommitTerrainJump(
        baseJump({
          gapToTarget: 2.5,
          myFloorY: 0,
          targetFloorY: STORY_RISE,
          hasWalkPath: false,
          wishX: 0,
          wishZ: 0,
        })
      )
    ).toBe(true);
  });

  it('primary: no jump when full path exists (prefer stairs/route)', () => {
    expect(
      shouldCommitTerrainJump(
        baseJump({
          gapToTarget: 2.5,
          myFloorY: 0,
          targetFloorY: STORY_RISE,
          hasWalkPath: true,
          wishX: 0,
          wishZ: 0,
        })
      )
    ).toBe(false);
  });

  it('primary: no jump when target XZ is beyond soft max', () => {
    expect(
      shouldCommitTerrainJump(
        baseJump({
          gapToTarget: JUMP_COMMIT_XZ_MAX * 1.5,
          myFloorY: 0,
          targetFloorY: STORY_RISE,
          hasWalkPath: false,
          wishX: 0,
          wishZ: 0,
        })
      )
    ).toBe(false);
  });

  it('local edge: jump down when target is FAR and no path', () => {
    expect(
      shouldCommitTerrainJump(
        baseJump({
          gapToTarget: 14,
          myFloorY: STORY_RISE,
          targetFloorY: 0,
          hasWalkPath: false,
          wishX: 0,
          wishZ: -1,
          wishProbeY: 0,
        })
      )
    ).toBe(true);
  });

  it('local edge: no free jump when short stair path exists', () => {
    // hasWalkPath true + short path → do not treat as long detour
    expect(
      shouldCommitTerrainJump(
        baseJump({
          gapToTarget: 4,
          myFloorY: 0,
          targetFloorY: STORY_RISE,
          hasWalkPath: true,
          wishX: 0,
          wishZ: -1,
          wishProbeY: STORY_RISE,
          pathLen: 5,
          straightCells: 3,
        })
      )
    ).toBe(false);
  });

  it('local edge: long detour prefers jump-up shortcut', () => {
    expect(
      shouldCommitTerrainJump(
        baseJump({
          gapToTarget: 8,
          myFloorY: 0,
          targetFloorY: STORY_RISE,
          hasWalkPath: true,
          wishX: 0,
          wishZ: -1,
          wishProbeY: STORY_RISE,
          pathLen: 20,
          straightCells: 4,
          longPathThreshold: 7,
        })
      )
    ).toBe(true);
  });

  it('no micro-jump when face-hugging same floor', () => {
    expect(
      shouldCommitTerrainJump(
        baseJump({
          gapToTarget: 0.4,
          myFloorY: 0,
          targetFloorY: 0,
          hasWalkPath: true,
          wishX: 0,
          wishZ: -1,
          wishProbeY: -0.01,
        })
      )
    ).toBe(false);
  });

  it('shouldFastFall only past apex with goal below', () => {
    expect(
      shouldFastFall({
        grounded: true,
        velocityY: -1,
        bodyY: 3,
        targetFloorY: 0,
      })
    ).toBe(false);
    expect(
      shouldFastFall({
        grounded: false,
        velocityY: 2,
        bodyY: 3,
        targetFloorY: 0,
      })
    ).toBe(false);
    expect(
      shouldFastFall({
        grounded: false,
        velocityY: -0.5,
        bodyY: 3,
        targetFloorY: 0,
      })
    ).toBe(true);
    expect(
      shouldFastFall({
        grounded: false,
        velocityY: -0.5,
        bodyY: 0.2,
        targetFloorY: 0,
      })
    ).toBe(false);
  });
});
