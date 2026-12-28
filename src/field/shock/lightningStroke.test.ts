import { describe, expect, it } from 'vitest';
import {
  buildArcPoints,
  buildGroundCrackleEdges,
  hexStrikeLandings,
} from './lightningStroke';

describe('buildArcPoints', () => {
  it('starts at A and ends at B', () => {
    const pts = buildArcPoints(0, 0.1, 0, 6, 1.0, 0, { segs: 8, jag: 0 });
    expect(pts[0]!.x).toBeCloseTo(0, 5);
    expect(pts[0]!.z).toBeCloseTo(0, 5);
    const last = pts[pts.length - 1]!;
    expect(last.x).toBeCloseTo(6, 5);
    expect(last.z).toBeCloseTo(0, 5);
  });

  it('midpoint is higher than chord (semi-arc lift)', () => {
    const pts = buildArcPoints(0, 0.2, 0, 4, 0.2, 0, {
      segs: 10,
      peakMult: 0.5,
      jag: 0,
    });
    const mid = pts[Math.floor(pts.length / 2)]!;
    expect(mid.y).toBeGreaterThan(0.2 + 0.8);
  });

  it('has expected sample count', () => {
    const pts = buildArcPoints(0, 0, 0, 1, 0, 0, { segs: 5, jag: 0 });
    expect(pts).toHaveLength(6);
  });
});

describe('buildGroundCrackleEdges', () => {
  it('emits many short segs on the disc (risen graph shape)', () => {
    const edges = buildGroundCrackleEdges(0, 0, 3, 0.05, [{ x: 2, z: 0 }]);
    expect(edges.length).toBeGreaterThan(20);
    // All near ground
    for (const e of edges) {
      expect(e.ay).toBeLessThan(0.2);
      expect(e.by).toBeLessThan(0.2);
    }
  });
});

describe('hexStrikeLandings', () => {
  it('is center + 6 hex points', () => {
    const pts = hexStrikeLandings(0, 0, 5);
    expect(pts).toHaveLength(7);
    expect(pts[0]).toEqual({ x: 0, z: 0 });
    // Ring radius ~0.72 * 5
    for (let i = 1; i < 7; i++) {
      const d = Math.hypot(pts[i]!.x, pts[i]!.z);
      expect(d).toBeCloseTo(5 * 0.72, 5);
    }
  });
});
