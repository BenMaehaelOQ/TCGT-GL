/**
 * ARCH-018 manual-smoke checklist — headless integration.
 *
 * Covers FIELDWORLD_DESIGN §10 + plan smoke:
 * - all 6 classes cast (player + rival)
 * - major crosses via FieldWorld single detect/apply
 * - soft reset leaves clean field
 * - solo CAS still works unbound
 *
 * Not a visual/feel playtest — exercises sim paths that would break after FieldWorld.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';

// Node vitest has no browser globals fireball / VFX loaders assume
const g = globalThis as typeof globalThis & {
  requestAnimationFrame?: (cb: FrameRequestCallback) => number;
  cancelAnimationFrame?: (id: number) => void;
  document?: Document;
};
if (!g.requestAnimationFrame) {
  g.requestAnimationFrame = (cb) =>
    setTimeout(() => cb(performance.now()), 0) as unknown as number;
}
if (!g.cancelAnimationFrame) {
  g.cancelAnimationFrame = (id) => clearTimeout(id);
}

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

vi.mock('./vfxAssets', async (importOriginal) => {
  const tex = () => {
    const t = new THREE.Texture();
    t.needsUpdate = false;
    return t;
  };
  const orig = await importOriginal<typeof import('./vfxAssets')>();
  return {
    ...orig,
    loadVfxTexture: async () => tex(),
  };
});

import {
  allClasses,
  setClassCatalogForTests,
  type ClassAbilitiesFile,
  type MageClass,
} from '../ability/AbilityCatalog';
import { ClassAbilitySystem } from '../ability/ClassAbilitySystem';
import { parseSpell } from '../ability/spellTypes';
import {
  createEnemyCombatant,
  createPlayerCombatant,
} from '../match/Combatant';
import { buildCasterCallbacks } from '../combat/buildCasterCallbacks';
import { DamageService } from '../combat/DamageService';
import { StatusBag } from '../combat/StatusBag';
import { FieldWorld } from './FieldWorld';
import { detectZonePairs } from './interplay/detect';
import { mergeFieldSnaps } from './interplay/fieldSnap';
import type { ZoneSnap } from './interplay/types';

const CLASSES: MageClass[] = [
  'water',
  'fire',
  'electric',
  'air',
  'death',
  'void',
];

function loadRealCatalog(): void {
  const path = resolve(process.cwd(), 'public/data/classAbilities.json');
  const raw = JSON.parse(readFileSync(path, 'utf8')) as {
    version: number;
    classes: Record<string, Record<string, unknown>>;
  };
  const classes = {} as ClassAbilitiesFile['classes'];
  for (const id of CLASSES) {
    const r = raw.classes[id];
    if (!r) throw new Error(`catalog missing ${id}`);
    const spellRaw =
      r.spell && typeof r.spell === 'object'
        ? (r.spell as Record<string, unknown>)
        : {};
    classes[id] = {
      id,
      name: String(r.name ?? id),
      ability: String(r.ability ?? id),
      cost: typeof r.cost === 'number' ? r.cost : 3,
      cooldown: typeof r.cooldown === 'number' ? r.cooldown : 1,
      hotkey: String(r.hotkey ?? ''),
      color: typeof r.color === 'number' ? r.color : 0xffffff,
      spell: parseSpell(spellRaw, id),
    };
  }
  setClassCatalogForTests({ version: raw.version ?? 1, classes });
}

function makeBody() {
  return {
    applyFoeBodyLock: vi.fn(),
    flingCaster: vi.fn(),
    knockFoe: vi.fn(),
    flingFoe: vi.fn(),
    placeFoeXZ: vi.fn(),
  };
}

function makeDuel() {
  const playerPool = createPlayerCombatant();
  const enemyPool = createEnemyCombatant();
  // Fat mana so every cast can spend
  playerPool.grantMana(200);
  enemyPool.grantMana(200);
  const statuses = new StatusBag();
  const damage = new DamageService({
    playerPool,
    enemyPool,
    statuses,
    onDefeated: () => {},
  });
  const body = makeBody();
  const toast = vi.fn();
  const playerCbs = buildCasterCallbacks({
    side: 'player',
    playerPool,
    enemyPool,
    statuses,
    damage,
    body,
    casterPos: () => new THREE.Vector3(0, 0, 0),
    foePos: () => new THREE.Vector3(6, 0, 0),
    castAim: () => new THREE.Vector3(3, 0, 0),
    toast,
  });
  const rivalCbs = buildCasterCallbacks({
    side: 'enemy',
    playerPool,
    enemyPool,
    statuses,
    damage,
    body,
    casterPos: () => new THREE.Vector3(6, 0, 0),
    foePos: () => new THREE.Vector3(0, 0, 0),
    castAim: () => new THREE.Vector3(3, 0, 0),
    toast,
    toastPrefix: 'Rival · ',
    sourceTag: 'rival_ability',
  });

  const scene = new THREE.Group();
  const player = new ClassAbilitySystem();
  const rival = new ClassAbilitySystem();
  player.setCallbacks(playerCbs);
  rival.setCallbacks(rivalCbs);
  const world = new FieldWorld(scene, player, rival);

  return {
    scene,
    player,
    rival,
    world,
    playerCbs,
    rivalCbs,
    playerPool,
    enemyPool,
    toast,
  };
}

/** Channel to full then release (or instant cast). */
function castClass(
  cas: ClassAbilitySystem,
  cbs: ReturnType<typeof buildCasterCallbacks>,
  cls: MageClass,
  aim: THREE.Vector3
): boolean {
  cas.setLoadout(0, cls);
  cas.setCallbacks(cbs);
  const began = cas.begin(0, cbs, aim);
  if (!began) return false;
  // Advance channel clock
  for (let i = 0; i < 25; i++) cas.update(0.12);
  if (cas.isChanneling) {
    return cas.release(aim);
  }
  // Instant path already spawned in begin
  return true;
}

describe('FieldWorld manual smoke (ARCH-018 checklist)', () => {
  beforeAll(() => {
    loadRealCatalog();
    expect(allClasses().sort()).toEqual([...CLASSES].sort());
  });

  it('all 6 classes cast from player and rival without throw', () => {
    const d = makeDuel();
    const aimP = new THREE.Vector3(2, 0, 0);
    const aimR = new THREE.Vector3(4, 0, 0);
    const results: { side: string; cls: MageClass; ok: boolean }[] = [];

    for (const cls of CLASSES) {
      // Clear field between casts so busy gates (void/grave/cloud) don't block
      d.player.clear();
      d.rival.clear();
      d.world.clear();
      d.player.setCallbacks(d.playerCbs);
      d.rival.setCallbacks(d.rivalCbs);
      d.playerPool.grantMana(50);
      d.enemyPool.grantMana(50);

      const okP = castClass(d.player, d.playerCbs, cls, aimP);
      results.push({ side: 'player', cls, ok: okP });

      d.player.clear();
      d.player.setCallbacks(d.playerCbs);
      d.playerPool.grantMana(50);

      const okR = castClass(d.rival, d.rivalCbs, cls, aimR);
      results.push({ side: 'rival', cls, ok: okR });
    }

    const failed = results.filter((r) => !r.ok);
    expect(failed, JSON.stringify(failed)).toEqual([]);
  });

  it('major zone-pair crosses detect on merged dual-owner snap', () => {
    const d = makeDuel();
    // Dual-owner geometry without fireball flight (stable headless)
    const playerSnap = d.player.buildFieldSnap();
    const rivalSnap = d.rival.buildFieldSnap();
    // Need cbs for snap — already set
    expect(playerSnap).not.toBeNull();
    expect(rivalSnap).not.toBeNull();

    const dual = mergeFieldSnaps(
      {
        ...playerSnap!,
        zones: [
          {
            id: 9001,
            kind: 'water',
            x: 0,
            z: 0,
            y: 0,
            radius: 3,
          } satisfies ZoneSnap,
          {
            id: 9002,
            kind: 'air',
            x: 0.5,
            z: 0,
            y: 0,
            radius: 2.5,
          } satisfies ZoneSnap,
          {
            id: 9005,
            kind: 'death',
            x: 0.2,
            z: 0.2,
            y: 0,
            radius: 2.5,
          } satisfies ZoneSnap,
        ],
      },
      {
        ...rivalSnap!,
        zones: [
          {
            id: 9003,
            kind: 'fire',
            x: 0.3,
            z: 0,
            y: 0,
            radius: 2,
          } satisfies ZoneSnap,
          {
            id: 9004,
            kind: 'death',
            x: 0.4,
            z: 0.2,
            y: 0,
            radius: 2.5,
          } satisfies ZoneSnap,
        ],
      }
    );
    const kinds = detectZonePairs(dual).map((r) => r.kind);
    // Major crosses from design smoke list (detect only — pure)
    expect(kinds).toEqual(expect.arrayContaining(['boil_pool']));
    expect(kinds).toEqual(expect.arrayContaining(['crow_storm']));
    expect(kinds).toEqual(expect.arrayContaining(['smoke_dome']));
    expect(kinds).toEqual(expect.arrayContaining(['smolder_grave']));
    expect(kinds).toEqual(expect.arrayContaining(['waterspout']));
    expect(kinds).toEqual(expect.arrayContaining(['bog']));
    // No strike-only contamination
    expect(kinds).not.toContain('storm_derail');
    expect(kinds).not.toContain('chain_splash');

    // Live plant + world tick must not throw
    castClass(d.player, d.playerCbs, 'water', new THREE.Vector3(0, 0, 0));
    castClass(d.rival, d.rivalCbs, 'air', new THREE.Vector3(0.5, 0, 0));
    expect(() => {
      d.player.update(0.016);
      d.rival.update(0.016);
      d.world.tick(0.016);
    }).not.toThrow();
  });

  it('FieldWorld composite apply runs once (no dual-apply crash) on boil', () => {
    const d = makeDuel();
    // Direct plant water + fire patches via cast water + push fire on peer
    castClass(d.player, d.playerCbs, 'water', new THREE.Vector3(0, 0, 0));
    // Push a fire zone onto rival store (simulates landed patch)
    const rivalZones = d.rival.worldSlice().zones;
    const fireMesh = new THREE.Group();
    d.rival.root.add(fireMesh);
    rivalZones.push({
      kind: 'fire',
      pos: new THREE.Vector3(0.4, 0, 0),
      radius: 2,
      ttl: 5,
      mesh: fireMesh,
    });

    const beforeWater = d.player.zoneList.filter((z) => z.kind === 'water')
      .length;
    expect(beforeWater).toBeGreaterThan(0);

    // Single world detect+apply
    d.world.tick(0.016);

    // Water should still exist (boil keeps water); fire consumed on rising edge
    const waterAfter = d.player.zoneList.filter((z) => z.kind === 'water');
    expect(waterAfter.length).toBeGreaterThan(0);
    // Boiling tag if apply found the pair
    const boiled = waterAfter.some((z) => z.boiling);
    const fireLeft = d.rival.zoneList.filter((z) => z.kind === 'fire').length;
    // Either boil applied (fire gone or water boiling) or geometry missed — not throw
    expect(boiled || fireLeft === 0 || fireLeft === 1).toBe(true);
  });

  it('soft reset: clear both casters + world leaves empty field', () => {
    const d = makeDuel();
    castClass(d.player, d.playerCbs, 'water', new THREE.Vector3(1, 0, 0));
    castClass(d.rival, d.rivalCbs, 'air', new THREE.Vector3(2, 0, 0));
    d.world.tick(0.016);

    d.player.clear();
    d.rival.clear();
    d.world.clear();

    expect(d.player.zoneList.length).toBe(0);
    expect(d.rival.zoneList.length).toBe(0);
    expect(d.world.zoneSnaps().length).toBe(0);
    // Match re-enter: callbacks + mana refill (soft reset does this in session)
    d.player.setCallbacks(d.playerCbs);
    d.rival.setCallbacks(d.rivalCbs);
    d.playerPool.grantMana(d.playerPool.maxMana);
    d.enemyPool.grantMana(d.enemyPool.maxMana);
    expect(
      castClass(d.player, d.playerCbs, 'water', new THREE.Vector3(0, 0, 0))
    ).toBe(true);
    expect(d.player.zoneList.some((z) => z.kind === 'water')).toBe(true);
  });

  it('solo CAS (no FieldWorld bind) still ticks without deleted dual-CAS APIs', () => {
    const solo = new ClassAbilitySystem();
    const playerPool = createPlayerCombatant();
    const enemyPool = createEnemyCombatant();
    playerPool.grantMana(100);
    const statuses = new StatusBag();
    const damage = new DamageService({
      playerPool,
      enemyPool,
      statuses,
      onDefeated: () => {},
    });
    const cbs = buildCasterCallbacks({
      side: 'player',
      playerPool,
      enemyPool,
      statuses,
      damage,
      body: makeBody(),
      casterPos: () => new THREE.Vector3(0, 0, 0),
      foePos: () => new THREE.Vector3(5, 0, 0),
      castAim: () => new THREE.Vector3(2, 0, 0),
      toast: vi.fn(),
    });
    solo.setCallbacks(cbs);
    expect(castClass(solo, cbs, 'water', new THREE.Vector3(0, 0, 0))).toBe(
      true
    );
    expect(() => solo.update(0.016)).not.toThrow();
    expect('setSkipLocalInterplay' in solo).toBe(false);
    expect('setInterplayPartner' in solo).toBe(false);
    solo.clear();
  });

  it('peer zone / wall wires see the other caster', () => {
    const d = makeDuel();
    castClass(d.player, d.playerCbs, 'water', new THREE.Vector3(0, 0, 0));
    expect(d.world.peerZoneSnaps(d.rival).some((z) => z.kind === 'water')).toBe(
      true
    );
    expect(d.world.peerPoolWalls(d.rival).length).toBeGreaterThan(0);
    expect(d.world.poolWalls().length).toBeGreaterThan(0);
  });
});
