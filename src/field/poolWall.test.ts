import { describe, expect, it } from 'vitest';
import {
  POOL_WALL_INNER_FRAC,
  projectOntoOuterRim,
  projectileBlockedByPoolWall,
  resolveActorAgainstPoolWalls,
  segmentIntersectsPoolWall,
  type PoolWall,
} from './poolWall';

const wall: PoolWall = { x: 0, y: 0, z: 0, radius: 4 };

describe('segmentIntersectsPoolWall', () => {
  it('hits when segment crosses the rim annulus', () => {
    // From outside (5,0) to center — crosses rim
    expect(segmentIntersectsPoolWall(5, 0, 0, 0, wall)).toBe(true);
  });

  it('misses when entirely outside', () => {
    expect(segmentIntersectsPoolWall(6, 0, 7, 0, wall)).toBe(false);
  });

  it('misses when entirely in the interior bowl', () => {
    const r = wall.radius * POOL_WALL_INNER_FRAC * 0.5;
    expect(segmentIntersectsPoolWall(r, 0, -r, 0, wall)).toBe(false);
  });

  it('hits when start sits on the rim', () => {
    const rim = wall.radius * 0.92;
    expect(segmentIntersectsPoolWall(rim, 0, rim + 0.1, 0, wall)).toBe(true);
  });
});

describe('projectileBlockedByPoolWall', () => {
  it('blocks low fireball crossing rim', () => {
    expect(
      projectileBlockedByPoolWall(
        { x: 5, y: 0.8, z: 0 },
        { x: 3.5, y: 0.7, z: 0 },
        wall
      )
    ).toBe(true);
  });

  it('allows high loft over the rim', () => {
    expect(
      projectileBlockedByPoolWall(
        { x: 5, y: 2.5, z: 0 },
        { x: 3.5, y: 2.4, z: 0 },
        wall
      )
    ).toBe(false);
  });
});

describe('resolveActorAgainstPoolWalls', () => {
  it('pushes grounded actor out of rim band', () => {
    const rim = wall.radius * 0.9;
    const r = resolveActorAgainstPoolWalls(rim, 0.05, 0, [wall], 0.35);
    expect(r.blocked).toBe(true);
    const d = Math.hypot(r.x, r.z);
    // Either inside bowl or outside outer
    const inner = wall.radius * POOL_WALL_INNER_FRAC;
    expect(d < inner || d > wall.radius).toBe(true);
  });

  it('allows airborne actor above wall height', () => {
    const rim = wall.radius * 0.9;
    const r = resolveActorAgainstPoolWalls(rim, 1.2, 0, [wall], 0.35);
    expect(r.blocked).toBe(false);
    expect(r.x).toBeCloseTo(rim, 5);
  });

  it('allows free walk inside the slow bowl', () => {
    const r = resolveActorAgainstPoolWalls(1, 0.05, 0, [wall], 0.35);
    expect(r.blocked).toBe(false);
  });
});

describe('projectOntoOuterRim', () => {
  it('projects interior point out to radius', () => {
    const p = projectOntoOuterRim(1, 0.5, 0, wall);
    expect(Math.hypot(p.x, p.z)).toBeCloseTo(wall.radius, 5);
    expect(p.y).toBe(0.5);
  });

  it('keeps exterior direction at outer radius', () => {
    const p = projectOntoOuterRim(10, 0, 0, wall);
    expect(p.x).toBeCloseTo(wall.radius, 5);
    expect(p.z).toBeCloseTo(0, 5);
  });
});
