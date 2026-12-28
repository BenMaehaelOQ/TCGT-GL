import { describe, expect, it } from 'vitest';
import { generateDungeon } from './DungeonGenerator';
import {
  appendInsetFloorToShell,
  buildEasementFloor,
  buildContinuousFloor,
  earClipBRing,
  rayHitSeg,
} from './easementFloorMesh';
import { makeShellBucket } from './shellMesh';
import { getMapPalette } from './mapPalette';
import type { FloorBRingPt } from './shellPaths';

describe('easementFloorMesh → walk pads', () => {
  it('appendInsetFloorToShell aliases pad fill', () => {
    const d = generateDungeon(42);
    const bucket = makeShellBucket();
    const n = appendInsetFloorToShell(d, bucket);
    expect(n).toBeGreaterThan(100);
    expect(bucket.indices.length).toBe(n * 3);
  });

  it('buildEasementFloor / buildContinuousFloor emit pads', () => {
    const d = generateDungeon(42);
    const pal = getMapPalette('abyss_tide');
    const a = buildEasementFloor(d, pal, () => null);
    const b = buildContinuousFloor(d, pal, () => null);
    expect(a.triCount).toBeGreaterThan(100);
    expect(a.meshes.length).toBe(1);
    expect(b.triCount).toBe(a.triCount);
  });

  it('earClipBRing still triangulates a simple square', () => {
    const sq: FloorBRingPt[] = [
      { x: 0, z: 0, nx: 0, nz: 1 },
      { x: 2, z: 0, nx: 0, nz: 1 },
      { x: 2, z: 2, nx: 0, nz: 1 },
      { x: 0, z: 2, nx: 0, nz: 1 },
    ];
    expect(earClipBRing(sq).length).toBe(2);
  });

  it('rayHitSeg finds intersection', () => {
    const t = rayHitSeg(0, 0, 0, 1, -1, 2, 1, 2);
    expect(t).not.toBeNull();
    expect(t!).toBeCloseTo(2, 5);
  });
});
