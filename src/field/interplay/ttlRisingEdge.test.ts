/**
 * Multi-cross TTL: rising-edge floor only — no immortal fields while overlapping.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { ActiveZone } from '../../ability/abilityTypes';
import { INTERPLAY } from './balance';
import { refreshZoneTtl } from './crossRefresh';
import { applyReaction, type InterplayApplyHost } from './apply';

function zone(
  id: number,
  kind: ActiveZone['kind'],
  ttl: number,
  extra: Partial<ActiveZone> = {}
): ActiveZone {
  return {
    id,
    kind,
    pos: new THREE.Vector3(),
    radius: 2.5,
    ttl,
    mesh: new THREE.Object3D(),
    ...extra,
  };
}

describe('cross TTL rising edge (no immortal multi-cross)', () => {
  it('refreshZoneTtl floors short residual once', () => {
    const z = zone(1, 'air', 0.8);
    refreshZoneTtl(z, INTERPLAY.crossRefreshSec);
    expect(z.ttl).toBe(INTERPLAY.crossRefreshSec);
  });

  it('smolder re-detect does not re-floor already smoldering death', () => {
    const death = zone(2, 'death', 1.0, { smoldering: true });
    const fire = zone(1, 'fire', 1.0);
    const zones = new Map<number, ActiveZone>([
      [1, fire],
      [2, death],
    ]);
    const host: InterplayApplyHost = {
      getZone: (id) => zones.get(id),
      removeZone: () => null,
      markBoiling: () => {},
      markWaterspout: () => false,
      spawnBogFrom: () => false,
      spawnSmokeDome: () => {},
      hasSmokeNearAir: () => false,
      refreshSmokeNearAir: () => {},
      markSmolderGrave: (f, d) => {
        // Mimic FieldZoneSystem: only floor on first mark
        const deathZ = zones.get(d);
        const fireZ = zones.get(f);
        if (!deathZ || deathZ.smoldering) return false;
        deathZ.smoldering = true;
        if (deathZ) deathZ.ttl = Math.max(deathZ.ttl, INTERPLAY.crossRefreshSec);
        if (fireZ) fireZ.ttl = Math.max(fireZ.ttl, INTERPLAY.crossRefreshSec);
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
      hasVoid: () => false,
      refreshZoneTtl: (id, min) => {
        const z = zones.get(id);
        if (z) z.ttl = Math.max(z.ttl, min ?? INTERPLAY.crossRefreshSec);
      },
      setBlackHole: () => false,
      setSuction: () => false,
      chargeBlackbody: () => false,
      foePos: () => new THREE.Vector3(),
      onDamageFoeHp: () => {},
      toast: () => {},
      root: new THREE.Object3D(),
    };

    // Already smoldering — apply should no-op and leave short TTL
    death.ttl = 1.0;
    fire.ttl = 1.0;
    expect(
      applyReaction(host, { kind: 'smolder_grave', fireId: 1, deathId: 2 })
    ).toBe(false);
    expect(death.ttl).toBe(1.0);
    expect(fire.ttl).toBe(1.0);
  });

  it('smoke already-present re-detect does not require TTL floor', () => {
    const refreshSmokeNearAir = vi.fn();
    const host: InterplayApplyHost = {
      getZone: (id) =>
        id === 2
          ? zone(2, 'air', 0.5)
          : id === 1
            ? zone(1, 'fire', 0.5)
            : undefined,
      removeZone: () => null,
      markBoiling: () => {},
      markWaterspout: () => false,
      spawnBogFrom: () => false,
      spawnSmokeDome: () => {},
      hasSmokeNearAir: () => true,
      refreshSmokeNearAir,
      markSmolderGrave: () => false,
      beginStormDerail: () => {},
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
    // Existing smoke path: returns false (no edge VFX), may call no-op refresh
    expect(
      applyReaction(host, { kind: 'smoke_dome', fireId: 1, airId: 2 })
    ).toBe(false);
  });

  it('blackbody rising edge consumes fire; re-detect does not re-charge', () => {
    let charged = false;
    const removeZone = vi.fn(() => null);
    const refreshZoneTtl = vi.fn();
    const host: InterplayApplyHost = {
      getZone: () => undefined,
      removeZone,
      markBoiling: () => {},
      markWaterspout: () => false,
      spawnBogFrom: () => false,
      spawnSmokeDome: () => {},
      hasSmokeNearAir: () => false,
      refreshSmokeNearAir: () => {},
      markSmolderGrave: () => false,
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
      refreshZoneTtl,
      setBlackHole: () => false,
      setSuction: () => false,
      chargeBlackbody: () => {
        if (charged) return false;
        charged = true;
        return true;
      },
      foePos: () => new THREE.Vector3(),
      onDamageFoeHp: () => {},
      toast: () => {},
      root: new THREE.Object3D(),
    };
    expect(
      applyReaction(host, { kind: 'blackbody_charge', fireId: 9 })
    ).toBe(true);
    expect(removeZone).toHaveBeenCalledWith(9);
    expect(refreshZoneTtl).not.toHaveBeenCalled();
    expect(
      applyReaction(host, { kind: 'blackbody_charge', fireId: 9 })
    ).toBe(false);
    // Re-detect still eats fire if a new patch re-overlaps
    expect(removeZone).toHaveBeenCalledTimes(2);
  });
});
