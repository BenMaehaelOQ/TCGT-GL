/**
 * FieldWorld building blocks (no full CAS — avoids DRACO / GLB preload).
 */
import { describe, expect, it } from 'vitest';
import {
  allocFieldId,
  resetFieldIdCounter,
} from './fieldOwner';
import { buildApplyHost } from './interplay/applyHost';
import { mergeFieldSnaps } from './interplay/fieldSnap';
import type { FieldSnap } from './interplay/types';

function emptySnap(over: Partial<FieldSnap> = {}): FieldSnap {
  return {
    zones: [],
    risen: [],
    voidShaft: null,
    foeX: 0,
    foeZ: 0,
    foeY: 0,
    foeHpFrac: 1,
    foeCursed: false,
    foeBurnDps: 0,
    foeFirePatchDps: 0,
    ...over,
  };
}

describe('FieldWorld building blocks (ARCH-018)', () => {
  it('allocFieldId is monotonic shared counter', () => {
    resetFieldIdCounter(100);
    expect(allocFieldId()).toBe(100);
    expect(allocFieldId()).toBe(101);
    resetFieldIdCounter(1);
  });

  it('mergeFieldSnaps unions zone lists for world detect', () => {
    const a = emptySnap({
      zones: [
        { id: 1, kind: 'water', x: 0, z: 0, y: 0, radius: 2 },
      ],
    });
    const b = emptySnap({
      zones: [
        { id: 2, kind: 'fire', x: 1, z: 0, y: 0, radius: 1.5 },
      ],
    });
    const m = mergeFieldSnaps(a, b);
    expect(m.zones).toHaveLength(2);
    expect(m.zones.map((z) => z.id).sort()).toEqual([1, 2]);
  });

  it('buildApplyHost returns null with empty slices', () => {
    expect(buildApplyHost([])).toBeNull();
  });
});
