import { describe, expect, it } from 'vitest';
import {
  detectPhoenix,
  detectStrike,
  detectVoidCatch,
  detectZonePairs,
  findHostWater,
} from './detect';
import type { FieldSnap, ZoneSnap } from './types';

function z(
  partial: Partial<ZoneSnap> & Pick<ZoneSnap, 'id' | 'kind' | 'x' | 'z' | 'radius'>
): ZoneSnap {
  return { y: 0, ...partial };
}

function baseSnap(over: Partial<FieldSnap> = {}): FieldSnap {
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

describe('interplay detect', () => {
  it('detects boil when fire overlaps water', () => {
    const snap = baseSnap({
      zones: [
        z({ id: 1, kind: 'water', x: 0, z: 0, radius: 3 }),
        z({ id: 2, kind: 'fire', x: 1, z: 0, radius: 2 }),
      ],
    });
    const r = detectZonePairs(snap);
    expect(r.some((x) => x.kind === 'boil_pool')).toBe(true);
  });

  it('chain splash when strike hits water', () => {
    const snap = baseSnap({
      zones: [z({ id: 1, kind: 'water', x: 0, z: 0, radius: 3 })],
    });
    const r = detectStrike(snap, {
      x: 0.5,
      z: 0,
      y: 0,
      radius: 2,
      damage: 5,
      stun: 0.7,
    });
    expect(r.some((x) => x.kind === 'chain_splash')).toBe(true);
  });

  it('cursed execute only under 15% with curse', () => {
    const snap = baseSnap({
      foeCursed: true,
      foeHpFrac: 0.1,
      voidShaft: {
        active: true,
        locked: true,
        cx: 0,
        cz: 0,
        radius: 1,
        ttl: 1,
        pressureSeal: false,
        waterfall: false,
        electricNear: false,
      },
    });
    expect(detectVoidCatch(snap).some((x) => x.kind === 'cursed_execute')).toBe(
      true
    );
    expect(
      detectVoidCatch(
        baseSnap({
          foeCursed: true,
          foeHpFrac: 0.5,
          voidShaft: snap.voidShaft,
        })
      )
    ).toEqual([]);
  });

  it('phoenix needs fire or burn', () => {
    expect(
      detectPhoenix(0, 0, false, false, [
        z({ id: 1, kind: 'fire', x: 0, z: 0, radius: 2 }),
      ])
    ).not.toBeNull();
    expect(detectPhoenix(0, 0, false, true, [])).not.toBeNull();
    expect(detectPhoenix(0, 0, true, true, [])).toBeNull();
  });

  it('findHostWater picks containing pool', () => {
    const w = findHostWater(
      [
        z({ id: 1, kind: 'water', x: 0, z: 0, radius: 2 }),
        z({ id: 2, kind: 'water', x: 10, z: 0, radius: 5 }),
      ],
      0.5,
      0
    );
    expect(w?.id).toBe(1);
  });

  it('suction_gate when air near void', () => {
    const snap = baseSnap({
      zones: [z({ id: 1, kind: 'air', x: 0, z: 0, radius: 2 })],
      voidShaft: {
        active: true,
        locked: false,
        cx: 1,
        cz: 0,
        radius: 1.1,
        ttl: 2,
        pressureSeal: false,
        waterfall: false,
        electricNear: false,
      },
    });
    expect(detectZonePairs(snap).some((x) => x.kind === 'suction_gate')).toBe(
      true
    );
  });

  it('smoke_dome when fire overlaps air', () => {
    const snap = baseSnap({
      zones: [
        z({ id: 1, kind: 'fire', x: 0, z: 0, radius: 2 }),
        z({ id: 2, kind: 'air', x: 1, z: 0, radius: 2 }),
      ],
    });
    expect(detectZonePairs(snap).some((x) => x.kind === 'smoke_dome')).toBe(
      true
    );
  });

  it('detonate when strike hits fire', () => {
    const snap = baseSnap({
      zones: [z({ id: 1, kind: 'fire', x: 0, z: 0, radius: 2 })],
    });
    const r = detectStrike(snap, {
      x: 0.5,
      z: 0,
      y: 0,
      radius: 2,
      damage: 5,
      stun: 0.7,
    });
    expect(r.some((x) => x.kind === 'detonate_patch')).toBe(true);
  });
});
