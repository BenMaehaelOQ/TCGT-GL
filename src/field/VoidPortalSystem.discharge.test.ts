/**
 * Electric+Void discharge lifecycle — markElectricNear then clear while locked.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('../model/glbCache', () => ({
  loadGltf: async () => ({
    scene: new THREE.Group(),
    animations: [],
    scenes: [],
    cameras: [],
    asset: {},
    parser: {},
    userData: {},
  }),
  clearGltfCache: () => {},
  disposeLoaders: () => {},
}));

vi.mock('./vfx/PunchyVfx', () => ({
  punchyBurst: vi.fn(),
  PunchyLoop: class {
    root = new THREE.Group();
    tick() {}
    dispose() {}
    attach() {}
  },
}));

vi.mock('./vfx/dischargeExit', () => ({
  spawnDischargeCharge: vi.fn(() => ({
    root: new THREE.Group(),
    tick: () => {},
    dispose: () => {},
  })),
  spawnDischargeExit: vi.fn(),
}));

import {
  setClassCatalogForTests,
  type ClassAbilitiesFile,
  getClassDef,
} from '../ability/AbilityCatalog';
import { AbilityRuntime } from '../ability/AbilityRuntime';
import { parseSpell } from '../ability/spellTypes';
import { INTERPLAY } from './interplay/balance';
import { VoidPortalSystem } from './VoidPortalSystem';
import { FieldZoneSystem } from './FieldZoneSystem';

function loadVoidCatalog(): void {
  const path = resolve(process.cwd(), 'public/data/classAbilities.json');
  const raw = JSON.parse(readFileSync(path, 'utf8')) as {
    version: number;
    classes: Record<string, Record<string, unknown>>;
  };
  const r = raw.classes.void;
  if (!r) throw new Error('catalog missing void');
  const spellRaw =
    r.spell && typeof r.spell === 'object'
      ? (r.spell as Record<string, unknown>)
      : {};
  setClassCatalogForTests({
    version: raw.version ?? 1,
    classes: {
      void: {
        id: 'void',
        name: String(r.name ?? 'void'),
        ability: String(r.ability ?? 'void'),
        cost: typeof r.cost === 'number' ? r.cost : 3,
        cooldown: typeof r.cooldown === 'number' ? r.cooldown : 1,
        hotkey: String(r.hotkey ?? ''),
        color: typeof r.color === 'number' ? r.color : 0xffffff,
        spell: parseSpell(spellRaw, 'void'),
      },
      // stubs so ClassAbilitiesFile shape is happy if accessed
      water: undefined,
      fire: undefined,
      electric: undefined,
      air: undefined,
      death: undefined,
    } as unknown as ClassAbilitiesFile['classes'],
  });
}

describe('VoidPortalSystem discharge lifecycle', () => {
  beforeAll(() => {
    loadVoidCatalog();
  });

  it('armed lock clear deals dischargeHp + stun body lock', () => {
    const rt = new AbilityRuntime();
    const onDamageFoeHp = vi.fn();
    const onFoeBodyLock = vi.fn();
    const toast = vi.fn();
    rt.setCallbacks({
      onDamageFoeHp,
      onFoeBodyLock,
      toast,
      foePos: () => new THREE.Vector3(0.5, 0, 0),
      casterPos: () => new THREE.Vector3(8, 0, 0),
      castAim: () => new THREE.Vector3(0, 0, 0),
      trySpendCasterMana: () => true,
      onDamageCasterHp: () => {},
      onHealCasterHp: () => {},
      onDrainFoeMana: () => {},
      onGrantCasterMana: () => {},
      onFlingCaster: () => {},
      casterMana: () => 10,
      casterMaxMana: () => 10,
      foeHpFraction: () => 1,
      foeHasCurse: () => false,
    } as unknown as import('../ability/abilityTypes').AbilityCallbacks);

    const zones = new FieldZoneSystem(rt);
    const portal = new VoidPortalSystem(rt);
    portal.wire(zones);

    const def = getClassDef('void');
    expect(portal.spawn(def, new THREE.Vector3(0, 0, 0))).toBe(true);
    const snap = portal.snapshot;
    expect(snap).not.toBeNull();
    // Simulate foe was locked in freefall (discharge requires wasLocked|locked)
    snap!.locked = true;
    snap!.wasLocked = true;

    portal.markElectricNear();
    expect(snap!.electricNear).toBe(true);
    expect(toast).toHaveBeenCalledWith('Void charged!');

    portal.clear();
    expect(portal.snapshot).toBeNull();
    expect(onDamageFoeHp).toHaveBeenCalledWith(INTERPLAY.dischargeHp);
    expect(onFoeBodyLock).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'stun',
        duration: INTERPLAY.dischargeStun,
      })
    );
    expect(toast).toHaveBeenCalledWith('Discharge exit!');
  });

  it('clear without electric arm does not discharge', () => {
    const rt = new AbilityRuntime();
    const onDamageFoeHp = vi.fn();
    rt.setCallbacks({
      onDamageFoeHp,
      onFoeBodyLock: vi.fn(),
      toast: vi.fn(),
      foePos: () => new THREE.Vector3(0, 0, 0),
      casterPos: () => new THREE.Vector3(8, 0, 0),
      castAim: () => new THREE.Vector3(0, 0, 0),
      trySpendCasterMana: () => true,
      onDamageCasterHp: () => {},
      onHealCasterHp: () => {},
      onDrainFoeMana: () => {},
      onGrantCasterMana: () => {},
      onFlingCaster: () => {},
      casterMana: () => 10,
      casterMaxMana: () => 10,
      foeHpFraction: () => 1,
      foeHasCurse: () => false,
    } as unknown as import('../ability/abilityTypes').AbilityCallbacks);

    const zones = new FieldZoneSystem(rt);
    const portal = new VoidPortalSystem(rt);
    portal.wire(zones);
    expect(portal.spawn(getClassDef('void'), new THREE.Vector3(0, 0, 0))).toBe(
      true
    );
    portal.snapshot!.locked = true;
    portal.clear();
    expect(onDamageFoeHp).not.toHaveBeenCalled();
  });
});
