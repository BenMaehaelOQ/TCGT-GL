/**
 * Multi-slice buildApplyHost — fire on one store, death/void on another.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { ActiveZone } from '../../ability/abilityTypes';
import type { FieldZoneSystem } from '../FieldZoneSystem';
import type { GraveSystem } from '../GraveSystem';
import type { VoidPortalSystem } from '../VoidPortalSystem';
import type { AbilityRuntime } from '../../ability/AbilityRuntime';
import { applyReaction } from './apply';
import { buildApplyHost, type CasterSlice } from './applyHost';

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

/** Minimal zone store for host routing tests. */
function makeZoneSlice(
  map: Map<number, ActiveZone>,
  extras: {
    hasVoid?: boolean;
    chargeBlackbody?: () => boolean;
    markSmolderGrave?: (f: number, d: number) => boolean;
  } = {}
): CasterSlice {
  const zones = {
    getZone: (id: number) => map.get(id),
    removeZone: (id: number) => {
      const z = map.get(id) ?? null;
      map.delete(id);
      return z;
    },
    markBoiling: () => {},
    markWaterspout: () => false,
    spawnBogFrom: () => false,
    spawnSmokeDome: () => {},
    hasSmokeNearAir: () => false,
    refreshSmokeNearAir: () => {},
    markSmolderGrave: extras.markSmolderGrave ?? (() => false),
    beginStormDerail: () => {},
    sealWaterRim: () => false,
  } as unknown as FieldZoneSystem;

  const grave = {
    risenList: [],
    igniteRisenInDeath: vi.fn(),
    tagShockVolume: () => false,
    tagShock: () => {},
  } as unknown as GraveSystem;

  const voidPortal = {
    snapshot: extras.hasVoid ? { cx: 0, cz: 0 } : null,
    setSuction: () => false,
    setBlackHole: () => false,
    chargeBlackbody: extras.chargeBlackbody ?? (() => false),
  } as unknown as VoidPortalSystem;

  const rt = {
    root: new THREE.Group(),
    summons: null,
  } as unknown as AbilityRuntime;

  return {
    zones,
    grave,
    voidPortal,
    rt,
    cbs: () =>
      ({
        foePos: () => new THREE.Vector3(1, 0, 0),
        onDamageFoeHp: () => {},
        toast: () => {},
        onFoeBodyLock: () => {},
        onDrainFoeMana: () => {},
        onDamageCasterHp: () => {},
        onGrantCasterMana: () => {},
        onFlingCaster: () => {},
        casterMana: () => 10,
        casterMaxMana: () => 10,
        trySpendCasterMana: () => true,
        casterPos: () => new THREE.Vector3(0, 0, 0),
      }) as unknown as NonNullable<ReturnType<CasterSlice['cbs']>>,
  };
}

describe('buildApplyHost multi-slice', () => {
  it('smolder consumes fire on fire-owner slice when death is on peer slice', () => {
    const fireMap = new Map<number, ActiveZone>([
      [2, zone({ id: 2, kind: 'fire' })],
    ]);
    const deathMap = new Map<number, ActiveZone>([
      [9, zone({ id: 9, kind: 'death' })],
    ]);
    const markSmolder = vi.fn(() => true);
    const fireSlice = makeZoneSlice(fireMap);
    const deathSlice = makeZoneSlice(deathMap, {
      markSmolderGrave: markSmolder,
    });

    const host = buildApplyHost([fireSlice, deathSlice]);
    expect(host).not.toBeNull();

    // Smolder finds death on peer, marks it, consumes fire on fire store
    const edge = applyReaction(host!, {
      kind: 'smolder_grave',
      fireId: 2,
      deathId: 9,
    });
    expect(edge).toBe(true);
    expect(markSmolder).toHaveBeenCalledWith(2, 9);
    expect(fireMap.has(2)).toBe(false);
    expect(deathMap.has(9)).toBe(true); // death kept (smolder dress), fire gone
  });

  it('blackbody consumes fire when void lives on other slice', () => {
    const fireMap = new Map<number, ActiveZone>([
      [2, zone({ id: 2, kind: 'fire' })],
    ]);
    const emptyMap = new Map<number, ActiveZone>();
    const charge = vi.fn(() => true);
    const fireSlice = makeZoneSlice(fireMap);
    const voidSlice = makeZoneSlice(emptyMap, {
      hasVoid: true,
      chargeBlackbody: charge,
    });

    const host = buildApplyHost([fireSlice, voidSlice]);
    expect(host).not.toBeNull();
    expect(host!.hasVoid()).toBe(true);

    const edge = applyReaction(host!, {
      kind: 'blackbody_charge',
      fireId: 2,
    });
    expect(edge).toBe(true);
    expect(charge).toHaveBeenCalledWith(2);
    expect(fireMap.has(2)).toBe(false);
  });
});
