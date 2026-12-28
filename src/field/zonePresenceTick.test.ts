import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { ActiveZone } from '../ability/abilityTypes';
import { applyZonePresence, type PresenceCallbacks } from './zonePresenceTick';

function zone(
  partial: Partial<ActiveZone> & Pick<ActiveZone, 'kind' | 'pos' | 'radius'>
): ActiveZone {
  return {
    id: partial.id ?? 1,
    kind: partial.kind,
    pos: partial.pos,
    radius: partial.radius,
    ttl: partial.ttl ?? 10,
    mesh: new THREE.Group(),
    boiling: partial.boiling,
    restored: partial.restored,
    manaRestoreFrac: partial.manaRestoreFrac,
    chipMana: partial.chipMana,
    columnHeight: partial.columnHeight ?? 4,
  };
}

function makeCbs(overrides: Partial<PresenceCallbacks> = {}): PresenceCallbacks & {
  damageFoe: ReturnType<typeof vi.fn>;
  damageCaster: ReturnType<typeof vi.fn>;
  drainFoe: ReturnType<typeof vi.fn>;
  grantCaster: ReturnType<typeof vi.fn>;
  status: ReturnType<typeof vi.fn>;
} {
  const damageFoe = vi.fn();
  const damageCaster = vi.fn();
  const drainFoe = vi.fn();
  const grantCaster = vi.fn();
  const status = vi.fn();
  return {
    casterPos: () => new THREE.Vector3(0, 0, 0),
    foePos: () => new THREE.Vector3(0, 0, 0),
    casterMana: () => 5,
    casterMaxMana: () => 10,
    onGrantCasterMana: grantCaster,
    onDrainFoeMana: drainFoe,
    onDamageFoeHp: damageFoe,
    onDamageCasterHp: damageCaster,
    onStatus: status,
    damageFoe,
    damageCaster,
    drainFoe,
    grantCaster,
    status,
    ...overrides,
  };
}

describe('applyZonePresence', () => {
  it('restores mana once when caster steps into water', () => {
    const cbs = makeCbs();
    const water = zone({
      kind: 'water',
      pos: new THREE.Vector3(0, 0, 0),
      radius: 3,
      manaRestoreFrac: 0.5,
    });
    applyZonePresence([water], 0.1, cbs);
    expect(cbs.grantCaster).toHaveBeenCalled();
    expect(water.restored).toBe(true);
    const n = cbs.grantCaster.mock.calls.length;
    applyZonePresence([water], 0.1, cbs);
    expect(cbs.grantCaster.mock.calls.length).toBe(n);
  });

  it('fire damages foe and caster in volume', () => {
    const cbs = makeCbs();
    const fire = zone({
      kind: 'fire',
      pos: new THREE.Vector3(0, 0, 0),
      radius: 2,
    });
    applyZonePresence([fire], 0.5, cbs);
    expect(cbs.damageFoe).toHaveBeenCalled();
    expect(cbs.damageCaster).toHaveBeenCalled();
    expect(cbs.status).toHaveBeenCalled();
  });

  it('boil DoT only when boiling', () => {
    const cbs = makeCbs();
    const cold = zone({
      kind: 'water',
      pos: new THREE.Vector3(0, 0, 0),
      radius: 3,
      restored: true,
    });
    applyZonePresence([cold], 1, cbs);
    expect(cbs.damageFoe).not.toHaveBeenCalled();

    const hot = zone({
      kind: 'water',
      pos: new THREE.Vector3(0, 0, 0),
      radius: 3,
      restored: true,
      boiling: true,
    });
    applyZonePresence([hot], 1, cbs);
    expect(cbs.damageFoe).toHaveBeenCalled();
    expect(cbs.damageCaster).toHaveBeenCalled();
  });

  it('air chip drains foe mana when not crow-fused', () => {
    const cbs = makeCbs();
    const air = zone({
      kind: 'air',
      pos: new THREE.Vector3(0, 0, 0),
      radius: 2,
      chipMana: 1.5,
      columnHeight: 5,
    });
    applyZonePresence([air], 0.5, cbs);
    expect(cbs.drainFoe).toHaveBeenCalledWith(1.5 * 0.5);
  });

  it('skips fire when body outside volume', () => {
    const cbs = makeCbs({
      casterPos: () => new THREE.Vector3(50, 0, 0),
      foePos: () => new THREE.Vector3(50, 0, 0),
    });
    const fire = zone({
      kind: 'fire',
      pos: new THREE.Vector3(0, 0, 0),
      radius: 1,
    });
    applyZonePresence([fire], 1, cbs);
    expect(cbs.damageFoe).not.toHaveBeenCalled();
    expect(cbs.damageCaster).not.toHaveBeenCalled();
  });
});
