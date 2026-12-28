/**
 * No floor-facing wall extrude into the pad.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { extrudeWallSeg, miterInto } from './extrude';
import { HY5_FLOOR_WALL_JOIN } from '../config';

describe('no 5u join / into-walk extrude', () => {
  it('wall profile does not place verts into the pad past tiny skin', () => {
    const m = miterInto(1, 0, 0, 1, 2.4);
    const g = extrudeWallSeg(
      THREE as never,
      0,
      0,
      2,
      0,
      0,
      0,
      1,
      0,
      2,
      HY5_FLOOR_WALL_JOIN,
      m.x,
      m.z,
      1,
      0,
      false,
      false,
      false
    )!;
    const pos = g.getAttribute('position')!;
    // Edge along X, into +Z for unit into — but miter at A is diagonal
    // All verts near A: into-depth along unit miter ≤ skin
    const mLen = Math.hypot(m.x, m.z) || 1;
    const ux = m.x / mLen;
    const uz = m.z / mLen;
    let maxDepth = 0;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      if (Math.hypot(x, z) > 1.5) continue;
      const depth = x * ux + z * uz;
      if (depth > maxDepth) maxDepth = depth;
    }
    // No 5u join: into walk ≈ 0 (allow float noise)
    expect(maxDepth).toBeLessThan(0.12);
  });
});
