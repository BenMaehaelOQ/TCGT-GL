import { describe, expect, it } from 'vitest';
import { hybridFocus, hybridStatusLine, offsetCenterline } from './present';
import type { HybridDungeon, Pt3 } from './types';

function miniDungeon(over: Partial<HybridDungeon> = {}): HybridDungeon {
  return {
    seed: 1,
    width: 40,
    height: 40,
    cellSize: 2.4,
    stories: [0, 1],
    storyY: { 0: 0, 1: 4 },
    clearings: [
      {
        id: 1,
        kind: 'clearing',
        story: 0,
        cx: 20,
        cz: 20,
        rx: 3,
        rz: 3,
        rot: 0,
        shape: 'ellipse',
        y: 0, // floor top
        outline: [
          { x: -4, z: -2 },
          { x: -2, z: -4 },
          { x: 2, z: -4 },
          { x: 4, z: -2 },
          { x: 4, z: 2 },
          { x: 2, z: 4 },
          { x: -2, z: 4 },
          { x: -4, z: 2 },
        ],
        pillars: [],
      },
    ],
    floors: [],
    corridors: [],
    doors: [],
    walls: [],
    meta: 'test hybrid meta',
    stats: {
      clearingCount: 1,
      roomCount: 1,
      corridorRoomCount: 0,
      pillarCount: 0,
      floorCount: 0,
      corridorCount: 0,
      rampCount: 0,
      cliffCount: 0,
      doorCount: 0,
      wallPathCount: 0,
    } as HybridDungeon['stats'],
    ...over,
  };
}

describe('hybrid present helpers', () => {
  it('hybridFocus uses ground clearing outline centroid', () => {
    const d = miniDungeon();
    const f = hybridFocus(d);
    expect(f.x).toBeCloseTo(0, 5);
    expect(f.z).toBeCloseTo(0, 5);
    // eye above floor top
    expect(f.y).toBeCloseTo(2, 5);
  });

  it('hybridFocus falls back to origin when empty', () => {
    const d = miniDungeon({ clearings: [] });
    expect(hybridFocus(d)).toEqual({ x: 0, y: 2, z: 0 });
  });

  it('hybridStatusLine prefers meta', () => {
    expect(hybridStatusLine(miniDungeon())).toBe('test hybrid meta');
  });

  it('hybridStatusLine builds compact stats when meta empty', () => {
    const line = hybridStatusLine(
      miniDungeon({
        meta: '',
        stats: {
          clearingCount: 3,
          roomCount: 4,
          corridorRoomCount: 1,
          pillarCount: 1,
          floorCount: 0,
          corridorCount: 0,
          rampCount: 0,
          cliffCount: 0,
          doorCount: 0,
          wallPathCount: 4,
        },
      })
    );
    expect(line).toContain('seed 1');
    expect(line).toContain('rooms 4');
    expect(line).toContain('pillars 1');
    expect(line).toContain('walls 4');
  });

  it('offsetCenterline shifts path sideways with into toward center', () => {
    const cl: Pt3[] = [
      { x: 0, y: 0, z: 0 },
      { x: 10, y: 0, z: 0 },
    ];
    const left = offsetCenterline(cl, 2, 1);
    expect(left).not.toBeNull();
    // Along +X → left normal (−tz, tx) = +Z, so path.z = +2
    expect(left!.path[0]!.z).toBeCloseTo(2, 5);
    expect(left!.path[1]!.z).toBeCloseTo(2, 5);
    // Into walk is −Z (back to centerline)
    expect(left!.intoZ).toBeLessThan(0);
  });
});
