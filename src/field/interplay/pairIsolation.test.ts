/**
 * Pair isolation — each cross has one trigger and one effect family.
 * Guards against contaminating crow with storm derail (or any wrong fuse).
 */
import { describe, expect, it, vi } from 'vitest';
import type { ActiveZone } from '../../ability/abilityTypes';
import * as THREE from 'three';
import {
  applyReaction,
  type InterplayApplyHost,
} from './apply';
import { detectStrike, detectZonePairs } from './detect';
import type { FieldSnap, Reaction, ZoneSnap } from './types';

function z(
  p: Partial<ZoneSnap> & Pick<ZoneSnap, 'id' | 'kind' | 'x' | 'z' | 'radius'>
): ZoneSnap {
  return { y: 0, ...p };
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

function kinds(rs: Reaction[]): string[] {
  return [...new Set(rs.map((r) => r.kind))].sort();
}

/** Strike-only reaction kinds — must never come from detectZonePairs. */
const STRIKE_ONLY = new Set([
  'chain_splash',
  'detonate_patch',
  'storm_derail',
  'shocked_dead',
]);

/** Zone-pair-only — must never come from detectStrike. */
const ZONE_PAIR_ONLY = new Set([
  'boil_pool',
  'waterspout',
  'bog',
  'smoke_dome',
  'smolder_grave',
  'crow_storm',
  'suction_gate',
  'black_hole',
  'blackbody_charge',
]);

describe('pair isolation: detect routing', () => {
  it('Air+Death emits crow_storm only (never storm_derail)', () => {
    const k = kinds(
      detectZonePairs(
        snap({
          zones: [
            z({ id: 1, kind: 'air', x: 0, z: 0, radius: 2.5 }),
            z({ id: 2, kind: 'death', x: 1, z: 0, radius: 2.8 }),
          ],
        })
      )
    );
    expect(k).toEqual(['crow_storm']);
    expect(k).not.toContain('storm_derail');
  });

  it('zone pairs never emit any strike-only reaction', () => {
    const rich = detectZonePairs(
      snap({
        zones: [
          z({ id: 1, kind: 'water', x: 0, z: 0, radius: 3 }),
          z({ id: 2, kind: 'fire', x: 1, z: 0, radius: 2 }),
          z({ id: 3, kind: 'air', x: 0.5, z: 0.5, radius: 2.5 }),
          z({ id: 4, kind: 'death', x: 1.5, z: 0, radius: 2.5 }),
        ],
        voidShaft: {
          active: true,
          locked: false,
          cx: 0,
          cz: 0,
          radius: 1.2,
          ttl: 2,
          pressureSeal: false,
          waterfall: false,
          electricNear: false,
        },
      })
    );
    for (const r of rich) {
      expect(STRIKE_ONLY.has(r.kind)).toBe(false);
    }
  });

  it('Electric+Air (lightning strike) emits storm_derail without needing death', () => {
    const k = kinds(
      detectStrike(
        snap({
          zones: [z({ id: 1, kind: 'air', x: 0, z: 0, radius: 2.5 })],
          foeX: 0,
          foeZ: 0,
        }),
        { x: 0, z: 0, y: 0, radius: 2, damage: 5, stun: 0.7 }
      )
    );
    expect(k).toContain('storm_derail');
    expect(k).not.toContain('crow_storm');
  });

  it('detectStrike never emits zone-pair-only reactions', () => {
    const rs = detectStrike(
      snap({
        zones: [
          z({ id: 1, kind: 'water', x: 0, z: 0, radius: 3 }),
          z({ id: 2, kind: 'fire', x: 0, z: 0, radius: 2 }),
          z({ id: 3, kind: 'air', x: 0, z: 0, radius: 2 }),
          z({ id: 4, kind: 'death', x: 0, z: 0, radius: 2 }),
        ],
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
      { x: 0, z: 0, y: 0, radius: 2.5, damage: 5, stun: 0.7 }
    );
    for (const r of rs) {
      expect(ZONE_PAIR_ONLY.has(r.kind)).toBe(false);
    }
  });

  it('full zone pair matrix emits expected kinds only', () => {
    const cases: { name: string; zones: ZoneSnap[]; expect: string[] }[] = [
      {
        name: 'Water+Fire',
        zones: [
          z({ id: 1, kind: 'water', x: 0, z: 0, radius: 3 }),
          z({ id: 2, kind: 'fire', x: 1, z: 0, radius: 2 }),
        ],
        expect: ['boil_pool'],
      },
      {
        name: 'Water+Air',
        zones: [
          z({ id: 1, kind: 'water', x: 0, z: 0, radius: 3 }),
          z({ id: 2, kind: 'air', x: 1, z: 0, radius: 2 }),
        ],
        expect: ['waterspout'],
      },
      {
        name: 'Water+Death',
        zones: [
          z({ id: 1, kind: 'water', x: 0, z: 0, radius: 3 }),
          z({ id: 2, kind: 'death', x: 1, z: 0, radius: 2 }),
        ],
        expect: ['bog'],
      },
      {
        name: 'Fire+Air',
        zones: [
          z({ id: 1, kind: 'fire', x: 0, z: 0, radius: 2 }),
          z({ id: 2, kind: 'air', x: 1, z: 0, radius: 2 }),
        ],
        expect: ['smoke_dome'],
      },
      {
        name: 'Fire+Death',
        zones: [
          z({ id: 1, kind: 'fire', x: 0, z: 0, radius: 2 }),
          z({ id: 2, kind: 'death', x: 1, z: 0, radius: 2 }),
        ],
        expect: ['smolder_grave'],
      },
      {
        name: 'Air+Death',
        zones: [
          z({ id: 1, kind: 'air', x: 0, z: 0, radius: 2 }),
          z({ id: 2, kind: 'death', x: 1, z: 0, radius: 2 }),
        ],
        expect: ['crow_storm'],
      },
    ];
    for (const c of cases) {
      expect(kinds(detectZonePairs(snap({ zones: c.zones }))), c.name).toEqual(
        c.expect
      );
    }
  });
});

describe('pair isolation: apply never cross-wires crow ↔ derail', () => {
  function zone(id: number, kind: ActiveZone['kind']): ActiveZone {
    return {
      id,
      kind,
      pos: new THREE.Vector3(),
      radius: 2.5,
      ttl: 6,
      mesh: new THREE.Object3D(),
    };
  }

  it('crow_storm apply does not call beginStormDerail', () => {
    const beginStormDerail = vi.fn();
    const host: InterplayApplyHost = {
      getZone: (id) => (id === 1 ? zone(1, 'air') : zone(2, 'death')),
      removeZone: () => null,
      markBoiling: () => {},
      markWaterspout: () => false,
      spawnBogFrom: () => false,
      spawnSmokeDome: () => {},
      hasSmokeNearAir: () => false,
      refreshSmokeNearAir: () => {},
      markSmolderGrave: () => false,
      beginStormDerail,
      hasRisen: () => false,
      tagShock: () => {},
      tagShockVolume: () => false,
      damageRisenNear: () => {},
      damageSummonsNear: () => null,
    listWaterConductors: () => [],
    damageSummonAt: () => null,
    damageRisenId: () => {},
      hasVoid: () => false,
      refreshZoneTtl: () => {},
      setBlackHole: () => false,
      setSuction: () => false,
      chargeBlackbody: () => false,
      foePos: () => new THREE.Vector3(),
      onDamageFoeHp: () => {},
      toast: () => {},
      root: new THREE.Object3D(),
    };
    const ok = applyReaction(host, {
      kind: 'crow_storm',
      airId: 1,
      deathId: 2,
    });
    expect(ok).toBe(false);
    expect(beginStormDerail).not.toHaveBeenCalled();
  });

  it('storm_derail apply calls beginStormDerail only', () => {
    const beginStormDerail = vi.fn();
    const air = zone(1, 'air');
    const host: InterplayApplyHost = {
      getZone: (id) => (id === 1 ? air : undefined),
      removeZone: () => null,
      markBoiling: () => {},
      markWaterspout: () => false,
      spawnBogFrom: () => false,
      spawnSmokeDome: () => {},
      hasSmokeNearAir: () => false,
      refreshSmokeNearAir: () => {},
      markSmolderGrave: () => false,
      beginStormDerail,
      hasRisen: () => false,
      tagShock: () => {},
      tagShockVolume: () => false,
      damageRisenNear: () => {},
      damageSummonsNear: () => null,
    listWaterConductors: () => [],
    damageSummonAt: () => null,
    damageRisenId: () => {},
      hasVoid: () => false,
      refreshZoneTtl: () => {},
      setBlackHole: () => false,
      setSuction: () => false,
      chargeBlackbody: () => false,
      foePos: () => new THREE.Vector3(),
      onDamageFoeHp: () => {},
      toast: () => {},
      root: new THREE.Object3D(),
    };
    expect(
      applyReaction(host, { kind: 'storm_derail', airId: 1, carry: false })
    ).toBe(true);
    expect(beginStormDerail).toHaveBeenCalledOnce();
    expect(beginStormDerail).toHaveBeenCalledWith(1);
  });
});

