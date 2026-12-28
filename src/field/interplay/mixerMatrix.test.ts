/**
 * Mixer matrix — every pair must have a detect path (or documented lifecycle hook).
 * Guards against silent "does nothing" regressions like fire+death / fire+void.
 */
import { describe, expect, it } from 'vitest';
import { detectStrike, detectZonePairs, detectPhoenix } from './detect';
import type { FieldSnap, Reaction, ZoneSnap } from './types';

function z(
  partial: Partial<ZoneSnap> &
    Pick<ZoneSnap, 'id' | 'kind' | 'x' | 'z' | 'radius'>
): ZoneSnap {
  return { y: 0, ...partial };
}

function snap(over: Partial<FieldSnap> = {}): FieldSnap {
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

const voidShaft = {
  active: true,
  locked: false,
  cx: 0,
  cz: 0,
  radius: 1.2,
  ttl: 2,
  pressureSeal: false,
  waterfall: false,
  electricNear: false,
};

function kinds(rs: Reaction[]): Set<string> {
  return new Set(rs.map((r) => r.kind));
}

describe('mixer matrix detect coverage', () => {
  it('Water+Fire → boil_pool', () => {
    const k = kinds(
      detectZonePairs(
        snap({
          zones: [
            z({ id: 1, kind: 'water', x: 0, z: 0, radius: 3 }),
            z({ id: 2, kind: 'fire', x: 1, z: 0, radius: 2 }),
          ],
        })
      )
    );
    expect(k.has('boil_pool')).toBe(true);
  });

  it('Water+Electric → chain_splash (strike)', () => {
    const k = kinds(
      detectStrike(
        snap({ zones: [z({ id: 1, kind: 'water', x: 0, z: 0, radius: 3 })] }),
        { x: 0, z: 0, y: 0, radius: 2, damage: 5, stun: 0.7 }
      )
    );
    expect(k.has('chain_splash')).toBe(true);
  });

  it('Water+Air → waterspout', () => {
    const k = kinds(
      detectZonePairs(
        snap({
          zones: [
            z({ id: 1, kind: 'water', x: 0, z: 0, radius: 3 }),
            z({ id: 2, kind: 'air', x: 1, z: 0, radius: 2 }),
          ],
        })
      )
    );
    expect(k.has('waterspout')).toBe(true);
  });

  it('Water+Death → bog', () => {
    const k = kinds(
      detectZonePairs(
        snap({
          zones: [
            z({ id: 1, kind: 'water', x: 0, z: 0, radius: 3 }),
            z({ id: 2, kind: 'death', x: 1, z: 0, radius: 2 }),
          ],
        })
      )
    );
    expect(k.has('bog')).toBe(true);
  });

  it('Fire+Air → smoke_dome', () => {
    const k = kinds(
      detectZonePairs(
        snap({
          zones: [
            z({ id: 1, kind: 'fire', x: 0, z: 0, radius: 2 }),
            z({ id: 2, kind: 'air', x: 1, z: 0, radius: 2 }),
          ],
        })
      )
    );
    expect(k.has('smoke_dome')).toBe(true);
  });

  it('Fire+Death → smolder_grave (immediate zone pair)', () => {
    const k = kinds(
      detectZonePairs(
        snap({
          zones: [
            z({ id: 1, kind: 'fire', x: 0, z: 0, radius: 2 }),
            z({ id: 2, kind: 'death', x: 1, z: 0, radius: 2.5 }),
          ],
        })
      )
    );
    expect(k.has('smolder_grave')).toBe(true);
  });

  it('Fire+Death phoenix on risen death still detects', () => {
    expect(
      detectPhoenix(0, 0, false, false, [
        z({ id: 1, kind: 'fire', x: 0, z: 0, radius: 2 }),
      ])?.kind
    ).toBe('phoenix_fail');
    expect(detectPhoenix(0, 0, false, true, [])?.kind).toBe('phoenix_fail');
  });

  it('Fire+Void → blackbody_charge when fire near shaft', () => {
    const k = kinds(
      detectZonePairs(
        snap({
          zones: [z({ id: 1, kind: 'fire', x: 0.5, z: 0, radius: 2 })],
          voidShaft,
        })
      )
    );
    expect(k.has('blackbody_charge')).toBe(true);
  });

  it('Fire+Electric → detonate_patch (strike)', () => {
    const k = kinds(
      detectStrike(
        snap({ zones: [z({ id: 1, kind: 'fire', x: 0, z: 0, radius: 2 })] }),
        { x: 0.5, z: 0, y: 0, radius: 2, damage: 5, stun: 0.7 }
      )
    );
    expect(k.has('detonate_patch')).toBe(true);
  });

  it('Electric+Air → storm_derail (strike)', () => {
    const k = kinds(
      detectStrike(
        snap({ zones: [z({ id: 1, kind: 'air', x: 0, z: 0, radius: 2 })] }),
        { x: 0, z: 0, y: 0, radius: 2, damage: 5, stun: 0.7 }
      )
    );
    expect(k.has('storm_derail')).toBe(true);
  });

  it('Electric+Death → shocked_dead (strike on risen)', () => {
    const k = kinds(
      detectStrike(
        snap({
          risen: [
            {
              id: 9,
              x: 0,
              z: 0,
              hp: 4,
              phoenixUsed: false,
              shockStun: 0,
              burning: false,
            },
          ],
        }),
        { x: 0, z: 0, y: 0, radius: 2, damage: 5, stun: 0.7 }
      )
    );
    expect(k.has('shocked_dead')).toBe(true);
  });

  it('Electric+Death → shocked_dead (strike on death miasma, no risen yet)', () => {
    const k = kinds(
      detectStrike(
        snap({
          zones: [z({ id: 3, kind: 'death', x: 0, z: 0, radius: 2.8 })],
        }),
        { x: 0.5, z: 0, y: 0, radius: 2, damage: 5, stun: 0.7 }
      )
    );
    expect(k.has('shocked_dead')).toBe(true);
  });

  it('Air+Death → crow_storm', () => {
    const k = kinds(
      detectZonePairs(
        snap({
          zones: [
            z({ id: 1, kind: 'air', x: 0, z: 0, radius: 2 }),
            z({ id: 2, kind: 'death', x: 1, z: 0, radius: 2 }),
          ],
        })
      )
    );
    expect(k.has('crow_storm')).toBe(true);
  });

  it('Air+Void → suction_gate', () => {
    const k = kinds(
      detectZonePairs(
        snap({
          zones: [z({ id: 1, kind: 'air', x: 0, z: 0, radius: 2 })],
          voidShaft,
        })
      )
    );
    expect(k.has('suction_gate')).toBe(true);
  });

  it('Death+Void → black_hole', () => {
    const k = kinds(
      detectZonePairs(
        snap({
          zones: [z({ id: 1, kind: 'death', x: 0, z: 0, radius: 2.8 })],
          voidShaft,
        })
      )
    );
    expect(k.has('black_hole')).toBe(true);
    expect(k.has('suction_gate')).toBe(false);
  });

  it('Fire+Void and Air+Void can co-detect on same shaft', () => {
    const k = kinds(
      detectZonePairs(
        snap({
          zones: [
            z({ id: 1, kind: 'fire', x: 0, z: 0, radius: 2 }),
            z({ id: 2, kind: 'air', x: 0.5, z: 0, radius: 2 }),
          ],
          voidShaft,
        })
      )
    );
    expect(k.has('blackbody_charge')).toBe(true);
    expect(k.has('suction_gate')).toBe(true);
  });
});
