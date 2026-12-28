import { describe, expect, it } from 'vitest';
import {
  clipFloorPolyToB,
  freePlanFloorClipPoint,
  freePlanFloorNearestLip,
  freePlanFloorSignedDist,
  freePlanInShellApronBand,
  freePlanProjectToB,
  type FloorClipLip,
} from './shellFloorClip';
import { FLOOR_SHELL_CLIP, JOIN_FILL_RUN, JOIN_RISE, JOIN_RUN } from './shellJoin';

/**
 * Curtain B segment along X at z=1 (into walk +Z).
 * s = (p − B)·n : 0 on B, + deeper into pad, − toward face.
 */
const lip: FloorClipLip = {
  ax: -2,
  az: JOIN_RUN,
  bx: 2,
  bz: JOIN_RUN,
  nx: 0,
  nz: 1,
};

describe('shellFloorClip easement contact', () => {
  it('1×1 knobs: rise = run = fill = 1m', () => {
    expect(JOIN_RISE).toBe(1);
    expect(JOIN_RUN).toBe(1);
    expect(JOIN_FILL_RUN).toBe(1);
    expect(FLOOR_SHELL_CLIP).toBe(1);
  });

  it('ignores deep interior (no opposite-wall drag)', () => {
    const hit = freePlanFloorNearestLip(0, 5, [lip]);
    expect(hit).toBeNull();
    expect(freePlanFloorSignedDist(0, 5, [lip])).toBe(-Infinity);
  });

  it('sees samples near B line', () => {
    // Between face (z=0) and B (z=1): s negative
    const hit = freePlanFloorNearestLip(0, 0.4, [lip]);
    expect(hit).not.toBeNull();
    expect(hit!.s).toBeCloseTo(0.4 - JOIN_RUN, 4);
  });

  it('snaps apron samples onto curtain B; pad side stays (inward fill)', () => {
    const r = freePlanFloorClipPoint(0, 0.3, [lip]);
    expect(r.clipped).toBe(true);
    expect(r.z).toBeCloseTo(JOIN_RUN, 5);
    expect(r.x).toBeCloseTo(0, 5);
    const onB = freePlanFloorClipPoint(0, JOIN_RUN, [lip]);
    expect(onB.z).toBeCloseTo(JOIN_RUN, 5);
    // Pad-side past B is keep — fill inward, do not clamp pad to B
    const past = freePlanFloorClipPoint(0, JOIN_RUN + 0.08, [lip]);
    expect(past.clipped).toBe(false);
    expect(past.z).toBeCloseTo(JOIN_RUN + 0.08, 5);
  });

  it('projectToB lands exactly on B segment', () => {
    const b = freePlanProjectToB(0.2, 0.35, [lip], JOIN_RUN);
    expect(b).not.toBeNull();
    expect(b!.x).toBeCloseTo(0.2, 4);
    expect(b!.z).toBeCloseTo(JOIN_RUN, 5);
  });

  it('inShellApronBand only between face and B', () => {
    expect(freePlanInShellApronBand(0, 0.4, [lip])).toBe(true);
    expect(freePlanInShellApronBand(0, JOIN_RUN + 0.2, [lip])).toBe(false);
    expect(freePlanInShellApronBand(0, 4, [lip])).toBe(false);
  });

  it('clipFloorPolyToB keeps pad slice, cuts apron slice (not whole chunk)', () => {
    // Quad straddles B (z=1): two corners apron-side, two pad-side
    const poly = [
      { x: -0.5, y: 0, z: 0.3 },
      { x: 0.5, y: 0, z: 0.3 },
      { x: 0.5, y: 0, z: 1.5 },
      { x: -0.5, y: 0, z: 1.5 },
    ];
    const clipped = clipFloorPolyToB(poly, [lip]);
    expect(clipped.length).toBeGreaterThanOrEqual(3);
    for (const p of clipped) {
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.z)).toBe(true);
      expect(p.z).toBeGreaterThanOrEqual(JOIN_RUN - 0.05);
    }
    // Outer edge lands on B
    const onB = clipped.filter((p) => Math.abs(p.z - JOIN_RUN) < 0.05);
    expect(onB.length).toBeGreaterThanOrEqual(2);

    // Wholly apron → empty
    const apronOnly = [
      { x: 0, y: 0, z: 0.2 },
      { x: 1, y: 0, z: 0.2 },
      { x: 1, y: 0, z: 0.5 },
      { x: 0, y: 0, z: 0.5 },
    ];
    expect(clipFloorPolyToB(apronOnly, [lip]).length).toBe(0);

    // Wholly pad → intact
    const padOnly = [
      { x: 0, y: 0, z: 1.2 },
      { x: 1, y: 0, z: 1.2 },
      { x: 1, y: 0, z: 2.0 },
      { x: 0, y: 0, z: 2.0 },
    ];
    expect(clipFloorPolyToB(padOnly, [lip]).length).toBe(4);
  });

  it('clipFloorPolyToB narrow hall: all corners apron, center pad → fill to both B', () => {
    // 2.4m cell, B at z=1 and z=1.4 (1m inset from each wall) — corners apron
    const lips: FloorClipLip[] = [
      { ax: -2, az: 1, bx: 2, bz: 1, nx: 0, nz: 1 },
      { ax: -2, az: 1.4, bx: 2, bz: 1.4, nx: 0, nz: -1 },
    ];
    const poly = [
      { x: 0, y: 0, z: 0.2 },
      { x: 1, y: 0, z: 0.2 },
      { x: 1, y: 0, z: 2.2 },
      { x: 0, y: 0, z: 2.2 },
    ];
    const clipped = clipFloorPolyToB(poly, lips);
    expect(clipped.length).toBeGreaterThanOrEqual(3);
    for (const p of clipped) {
      expect(Number.isFinite(p.x)).toBe(true);
      // Pad band is z ∈ [1, 1.4]
      expect(p.z).toBeGreaterThanOrEqual(1 - 0.08);
      expect(p.z).toBeLessThanOrEqual(1.4 + 0.08);
    }
  });

  it('clipFloorPolyToB freeform arc: outer edge on B, fill inward, no NaN', () => {
    // Quarter-circle B at R=5, into-pad toward origin
    const freeLips: FloorClipLip[] = [];
    const R = 5;
    const nSeg = 16;
    for (let i = 0; i < nSeg; i++) {
      const a0 = (i / nSeg) * Math.PI * 0.5;
      const a1 = ((i + 1) / nSeg) * Math.PI * 0.5;
      const ax = Math.cos(a0) * R;
      const az = Math.sin(a0) * R;
      const bx = Math.cos(a1) * R;
      const bz = Math.sin(a1) * R;
      const mx = (ax + bx) * 0.5;
      const mz = (az + bz) * 0.5;
      let nx = -mx;
      let nz = -mz;
      const nl = Math.hypot(nx, nz) || 1;
      freeLips.push({ ax, az, bx, bz, nx: nx / nl, nz: nz / nl });
    }
    // Straddle B near +X axis: x 4.2..5.8, z -0.5..0.5
    const poly = [
      { x: 4.2, y: 0, z: -0.5 },
      { x: 5.8, y: 0, z: -0.5 },
      { x: 5.8, y: 0, z: 0.5 },
      { x: 4.2, y: 0, z: 0.5 },
    ];
    const clipped = clipFloorPolyToB(poly, freeLips);
    expect(clipped.length).toBeGreaterThanOrEqual(3);
    for (const p of clipped) {
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.z)).toBe(true);
      // No apron past B (radial > R + tol)
      const r = Math.hypot(p.x, p.z);
      expect(r).toBeLessThanOrEqual(R + 0.12);
    }
    // At least one vert lands on freeform B
    const onB = clipped.filter((p) => Math.abs(Math.hypot(p.x, p.z) - R) < 0.12);
    expect(onB.length).toBeGreaterThanOrEqual(1);
    // Pad interior kept (inward)
    const pad = clipped.filter((p) => Math.hypot(p.x, p.z) < R - 0.3);
    expect(pad.length).toBeGreaterThanOrEqual(1);
  });
});
