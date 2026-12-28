import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { ActiveZone } from '../../ability/abilityTypes';
import type { Reaction } from './types';

vi.mock('../vfx/PunchyVfx', () => ({
  punchyBurst: vi.fn(),
}));

import {
  applyReaction,
  applyReactions,
  reactionKey,
  type InterplayApplyHost,
} from './apply';

function zone(
  partial: Partial<ActiveZone> & Pick<ActiveZone, 'id' | 'kind'>
): ActiveZone {
  return {
    pos: new THREE.Vector3(0, 0, 0),
    radius: 2,
    ttl: 10,
    mesh: new THREE.Object3D(),
    ...partial,
  };
}

function mockHost(zones: Map<number, ActiveZone>): InterplayApplyHost {
  return {
    getZone: (id) => zones.get(id),
    removeZone: (id) => {
      const z = zones.get(id) ?? null;
      zones.delete(id);
      return z;
    },
    markBoiling: (w, f) => {
      const water = zones.get(w);
      if (water) water.boiling = true;
      if (f >= 0) zones.delete(f);
    },
    markWaterspout: (wId, aId) => {
      const w = zones.get(wId);
      const a = zones.get(aId);
      let changed = false;
      if (w && !w.waterspout) {
        w.waterspout = true;
        changed = true;
      }
      if (a && !a.waterspout) {
        a.waterspout = true;
        changed = true;
      }
      return changed;
    },
    spawnBogFrom: (wId, _dId) => {
      const w = zones.get(wId);
      if (!w || w.kind !== 'water') return false;
      if ([...zones.values()].some((z) => z.kind === 'bog')) return false;
      const id = Math.max(0, ...zones.keys()) + 1;
      zones.set(
        id,
        zone({ id, kind: 'bog', pos: w.pos.clone(), radius: w.radius * 2.5 })
      );
      return true;
    },
    spawnSmokeDome: () => {},
    hasSmokeNearAir: () => false,
    refreshSmokeNearAir: () => {},
    markSmolderGrave: (f, d) => {
      const death = zones.get(d);
      if (!death || death.smoldering) return false;
      death.smoldering = true;
      void f;
      return true;
    },
    beginStormDerail: () => {},
    hasRisen: () => false,
    tagShock: () => {},
    tagShockVolume: () => false,
    damageRisenNear: () => {},
    damageSummonsNear: () => null,
    listWaterConductors: () => [],
    damageSummonAt: () => null,
    damageRisenId: () => {},
    hasVoid: () => true,
    refreshZoneTtl: (id, minSec) => {
      const z = zones.get(id);
      if (z) z.ttl = Math.max(z.ttl, minSec ?? 5.5);
    },
    setSuction: vi.fn(() => true),
    setBlackHole: vi.fn(() => true),
    chargeBlackbody: vi.fn(() => true),
    foePos: () => new THREE.Vector3(1, 0, 0),
    onDamageFoeHp: () => {},
    toast: () => {},
    root: new THREE.Object3D(),
  };
}

describe('interplay apply', () => {
  it('reactionKey is stable for boil', () => {
    const r: Reaction = { kind: 'boil_pool', waterId: 1, fireId: 2 };
    expect(reactionKey(r)).toBe('boil:1:2');
  });

  it('waterspout is idempotent after first tag', () => {
    const zones = new Map<number, ActiveZone>([
      [1, zone({ id: 1, kind: 'water' })],
      [2, zone({ id: 2, kind: 'air' })],
    ]);
    const host = mockHost(zones);
    const r: Reaction = { kind: 'waterspout', waterId: 1, airId: 2 };
    expect(applyReaction(host, r)).toBe(true);
    expect(applyReaction(host, r)).toBe(false);
    // Cross-owner half: only water present
    const half = new Map<number, ActiveZone>([
      [1, zone({ id: 1, kind: 'water', waterspout: true })],
    ]);
    const hostHalf = mockHost(half);
    expect(
      applyReaction(hostHalf, { kind: 'waterspout', waterId: 1, airId: 99 })
    ).toBe(false);
  });

  it('crow_storm never one-shots (continuous elsewhere)', () => {
    const zones = new Map<number, ActiveZone>([
      [1, zone({ id: 1, kind: 'air' })],
    ]);
    const host = mockHost(zones);
    expect(
      applyReaction(host, { kind: 'crow_storm', airId: 1, deathId: 2 })
    ).toBe(false);
  });

  it('applyReactions dedupes by reactionKey', () => {
    const zones = new Map<number, ActiveZone>([
      [1, zone({ id: 1, kind: 'water' })],
      [2, zone({ id: 2, kind: 'fire' })],
    ]);
    const host = mockHost(zones);
    const r: Reaction = { kind: 'boil_pool', waterId: 1, fireId: 2 };
    let n = 0;
    applyReactions(host, [r, r, r], () => {
      n++;
    });
    expect(n).toBe(1);
    expect(zones.get(1)?.boiling).toBe(true);
    expect(zones.has(2)).toBe(false);
  });

  it('cross-owner waterspout tags only owned side once', () => {
    const zones = new Map<number, ActiveZone>([
      [10, zone({ id: 10, kind: 'water' })],
    ]);
    const host = mockHost(zones);
    const r: Reaction = { kind: 'waterspout', waterId: 10, airId: 20 };
    expect(applyReaction(host, r)).toBe(true);
    expect(zones.get(10)?.waterspout).toBe(true);
    expect(applyReaction(host, r)).toBe(false);
  });

  it('smolder_grave tags death once', () => {
    const zones = new Map<number, ActiveZone>([
      [1, zone({ id: 1, kind: 'fire' })],
      [2, zone({ id: 2, kind: 'death' })],
    ]);
    const host = mockHost(zones);
    const r: Reaction = { kind: 'smolder_grave', fireId: 1, deathId: 2 };
    expect(applyReaction(host, r)).toBe(true);
    expect(zones.get(2)?.smoldering).toBe(true);
    expect(applyReaction(host, r)).toBe(false);
  });

  it('blackbody_charge rising edge consumes fire', () => {
    const zones = new Map<number, ActiveZone>([
      [3, zone({ id: 3, kind: 'fire' })],
    ]);
    const host = mockHost(zones);
    const charge = host.chargeBlackbody as ReturnType<typeof vi.fn>;
    expect(
      applyReaction(host, { kind: 'blackbody_charge', fireId: 3 })
    ).toBe(true);
    expect(charge).toHaveBeenCalledWith(3);
    expect(zones.has(3)).toBe(false);
  });

  /**
   * Every Fire+X reaction must remove the fire patch when this host owns it.
   * Cross-owner dispatch runs apply on both systems — fire host must still
   * consume even if water/death/void/air live elsewhere.
   */
  it.each([
    {
      name: 'Fire+Water boil',
      reaction: {
        kind: 'boil_pool' as const,
        waterId: 1,
        fireId: 2,
      },
      seed: () =>
        new Map<number, ActiveZone>([
          [1, zone({ id: 1, kind: 'water' })],
          [2, zone({ id: 2, kind: 'fire' })],
        ]),
    },
    {
      name: 'Fire+Air smoke',
      reaction: {
        kind: 'smoke_dome' as const,
        fireId: 2,
        airId: 1,
      },
      seed: () =>
        new Map<number, ActiveZone>([
          [1, zone({ id: 1, kind: 'air' })],
          [2, zone({ id: 2, kind: 'fire' })],
        ]),
    },
    {
      name: 'Fire+Death smolder',
      reaction: {
        kind: 'smolder_grave' as const,
        fireId: 2,
        deathId: 1,
      },
      seed: () =>
        new Map<number, ActiveZone>([
          [1, zone({ id: 1, kind: 'death' })],
          [2, zone({ id: 2, kind: 'fire' })],
        ]),
    },
    {
      name: 'Fire+Void blackbody',
      reaction: {
        kind: 'blackbody_charge' as const,
        fireId: 2,
      },
      seed: () =>
        new Map<number, ActiveZone>([[2, zone({ id: 2, kind: 'fire' })]]),
    },
    {
      name: 'Fire+Electric detonate',
      reaction: {
        kind: 'detonate_patch' as const,
        fireId: 2,
        strikeX: 0,
        strikeZ: 0,
      },
      seed: () =>
        new Map<number, ActiveZone>([[2, zone({ id: 2, kind: 'fire' })]]),
    },
  ])('$name consumes fireId', ({ reaction, seed }) => {
    const zones = seed();
    const host = mockHost(zones);
    applyReaction(host, reaction);
    expect(zones.has(2)).toBe(false);
  });

  it('detonate dual-impulse: fling loft + knock shove from patch center', () => {
    const zones = new Map<number, ActiveZone>([
      [2, zone({ id: 2, kind: 'fire', pos: new THREE.Vector3(0, 0, 0), radius: 2 })],
    ]);
    const onKnockFoe = vi.fn();
    const onFlingFoe = vi.fn();
    const host = {
      ...mockHost(zones),
      foePos: () => new THREE.Vector3(3, 0, 0),
      onKnockFoe,
      onFlingFoe,
    };
    applyReaction(host, {
      kind: 'detonate_patch',
      fireId: 2,
      strikeX: 0.5,
      strikeZ: 0,
    });
    expect(onFlingFoe).toHaveBeenCalled();
    expect(onKnockFoe).toHaveBeenCalled();
    const [fx, fz, flingStr] = onFlingFoe.mock.calls[0]!;
    expect(fx).toBeGreaterThan(0.9);
    expect(Math.abs(fz as number)).toBeLessThan(0.2);
    expect(flingStr as number).toBeGreaterThanOrEqual(15);
    const [kx, kz, knockSpd] = onKnockFoe.mock.calls[0]!;
    expect(kx).toBeGreaterThan(0.9);
    expect(Math.abs(kz as number)).toBeLessThan(0.2);
    expect(knockSpd as number).toBeGreaterThanOrEqual(30);
  });

  it('fire-only host still consumes fire on smolder when death zone missing', () => {
    // Half-host apply: fire on this store, death on another slice / missing
    const zones = new Map<number, ActiveZone>([
      [2, zone({ id: 2, kind: 'fire' })],
    ]);
    const host = mockHost(zones);
    // markSmolder no-ops (no death); consume still eats fire
    expect(
      applyReaction(host, {
        kind: 'smolder_grave',
        fireId: 2,
        deathId: 99,
      })
    ).toBe(false);
    expect(zones.has(2)).toBe(false);
  });

  it('fire-only host still consumes fire on blackbody when void not on this host', () => {
    const zones = new Map<number, ActiveZone>([
      [2, zone({ id: 2, kind: 'fire' })],
    ]);
    const host = mockHost(zones);
    host.hasVoid = () => false;
    expect(
      applyReaction(host, { kind: 'blackbody_charge', fireId: 2 })
    ).toBe(false);
    expect(zones.has(2)).toBe(false);
  });

  it('Water+Death bog consumes death miasma (water remains for rim decay)', () => {
    const zones = new Map<number, ActiveZone>([
      [1, zone({ id: 1, kind: 'water' })],
      [2, zone({ id: 2, kind: 'death' })],
    ]);
    const host = mockHost(zones);
    expect(
      applyReaction(host, { kind: 'bog', waterId: 1, deathId: 2 })
    ).toBe(true);
    expect(zones.has(2)).toBe(false);
    expect(zones.has(1)).toBe(true);
    expect([...zones.values()].some((z) => z.kind === 'bog')).toBe(true);
  });

  it('death-only host still consumes death on bog when water zone missing', () => {
    const zones = new Map<number, ActiveZone>([
      [2, zone({ id: 2, kind: 'death' })],
    ]);
    const host = mockHost(zones);
    expect(
      applyReaction(host, { kind: 'bog', waterId: 99, deathId: 2 })
    ).toBe(false);
    expect(zones.has(2)).toBe(false);
  });

  it('continuous tags do not consume parents (waterspout)', () => {
    const zones = new Map<number, ActiveZone>([
      [1, zone({ id: 1, kind: 'water' })],
      [2, zone({ id: 2, kind: 'air' })],
    ]);
    const host = mockHost(zones);
    expect(
      applyReaction(host, { kind: 'waterspout', waterId: 1, airId: 2 })
    ).toBe(true);
    expect(zones.has(1)).toBe(true);
    expect(zones.has(2)).toBe(true);
  });
});
