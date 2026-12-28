/**
 * ARCH-008: rival AI ensure + loadout fan-out (out of GameSession body).
 */
import * as THREE from 'three';
import { EnemyController } from '../actor/EnemyController';
import type { PlayerController } from '../actor/PlayerController';
import type { ThirdPersonCamera } from '../camera/ThirdPersonCamera';
import { buildCasterCallbacks } from '../combat/buildCasterCallbacks';
import type { DamageService } from '../combat/DamageService';
import { GearVisual } from '../combat/GearVisual';
import type { SummonDef } from '../data/deck';
import type { AbilityCallbacks } from '../ability/abilityTypes';
import type { Combatant } from '../match/Combatant';
import type { CharacterRig } from '../model/CharacterRig';
import type { DungeonMap } from '../world/dungeonTypes';
import type { MatchSystems } from './createMatchSystems';
import { syncGearToAbilities } from './createMatchSystems';
import type { CharSelectState } from './matchEnter';
import type { MatchFeedback } from '../ui/MatchFeedback';
import type { CharSelect } from '../ui/CharSelect';

export interface MatchRivalDeps {
  scene: THREE.Scene;
  sys: MatchSystems;
  charSelect: CharSelect;
  feedback: MatchFeedback;
  chase: ThirdPersonCamera;
  damage: DamageService;
  playerPool: Combatant;
  enemyPool: Combatant;
  getPlayer: () => PlayerController | null;
  getRig: () => CharacterRig | null;
  getDungeonMap: () => DungeonMap;
}

/**
 * Owns enemy controller lifetime, rival loadout apply, gear meshes, demo deck cache.
 */
export class MatchRival {
  private enemy: EnemyController | null = null;
  private demoDeck: SummonDef[] = [];
  private readonly playerGearVis = new GearVisual();
  private readonly rivalGearVis = new GearVisual();
  private readonly d: MatchRivalDeps;

  constructor(d: MatchRivalDeps) {
    this.d = d;
  }

  getEnemy(): EnemyController | null {
    return this.enemy;
  }

  getDemoDeck(): readonly SummonDef[] {
    return this.demoDeck;
  }

  /** Atomic deck fan-out: cache + hand pool + rival AI deck. */
  applyDemoDeck(deck: SummonDef[]): void {
    this.demoDeck = deck;
    this.d.sys.hand.setPool(deck);
    this.enemy?.setDeck(deck);
  }

  syncGearVisuals(): void {
    const playerRoot = this.d.getRig()?.root ?? null;
    this.playerGearVis.set(playerRoot, this.d.sys.gear.active);
    this.rivalGearVis.set(this.enemy?.root ?? null, this.d.sys.rivalGear.active);
  }

  applyPreMatchLoadout(s: CharSelectState): void {
    const sys = this.d.sys;
    sys.abilities.setLoadout(0, s.qClass);
    sys.abilities.setLoadout(1, s.eClass);
    sys.rivalAbilities.setLoadout(0, s.rivalQClass);
    sys.rivalAbilities.setLoadout(1, s.rivalEClass);
    sys.gear.equipMapSet(s.gear);
    sys.rivalGear.equipMapSet(s.rivalGear);
    syncGearToAbilities(sys);
    sys.abilities.preloadProps();
    sys.rivalAbilities.preloadProps();
    this.syncGearVisuals();
    if (this.enemy) this.applyRivalFromSelect();
  }

  applyRivalFromSelect(): void {
    const s = this.d.charSelect.getState();
    const sys = this.d.sys;
    sys.rivalGear.equipMapSet(s.rivalGear);
    sys.rivalAbilities.setLoadout(0, s.rivalQClass);
    sys.rivalAbilities.setLoadout(1, s.rivalEClass);
    if (!this.enemy) return;
    this.enemy.setModel(s.rivalModel);
    this.enemy.setLoadout(s.rivalQClass, s.rivalEClass);
    this.enemy.setAbilities(sys.rivalAbilities, this.rivalAbilityCallbacks());
    this.enemy.setRitualRadiusMult(sys.rivalGear.mods().ritualRadiusMult);
    this.enemy.setBrainEnabled(s.cpuBrain);
    this.syncGearVisuals();
  }

  ensureEnemy(): EnemyController {
    const s = this.d.charSelect.getState();
    const sys = this.d.sys;
    sys.rivalGear.equipMapSet(s.rivalGear);
    if (!this.enemy) {
      this.enemy = new EnemyController({
        dungeon: this.d.getDungeonMap(),
        rituals: sys.rituals,
        enemyRituals: sys.enemyRituals,
        summons: sys.summons,
        deck: this.demoDeck,
        modelSlug: s.rivalModel,
        loadout: [s.rivalQClass, s.rivalEClass],
        ritualRadiusMult: sys.rivalGear.mods().ritualRadiusMult,
        abilities: sys.rivalAbilities,
      });
      this.enemy.setAbilities(sys.rivalAbilities, this.rivalAbilityCallbacks());
      this.enemy.setBrainEnabled(s.cpuBrain);
      this.d.scene.add(this.enemy.root);
      this.syncGearVisuals();
    } else {
      this.applyRivalFromSelect();
    }
    return this.enemy;
  }

  /** Rival caster callbacks — factory maps world sides once (ARCH-003). */
  rivalAbilityCallbacks(): AbilityCallbacks {
    const d = this.d;
    return buildCasterCallbacks({
      side: 'enemy',
      playerPool: d.playerPool,
      enemyPool: d.enemyPool,
      statuses: d.sys.statuses,
      damage: d.damage,
      body: {
        applyFoeBodyLock: (req) => {
          d.getPlayer()?.applyBodyLock(req);
        },
        flingCaster: (dir, strength) => {
          this.enemy?.fighterBody.fling(dir, strength);
        },
        knockFoe: (dirX, dirZ, speed) => {
          d.sys.abilities.cancelChannel();
          d.getPlayer()?.applyBlastKnock(dirX, dirZ, speed);
        },
        flingFoe: (dirX, dirZ, strength) => {
          d.sys.abilities.cancelChannel();
          d.getPlayer()?.applyBlastFling(
            new THREE.Vector3(dirX, 0, dirZ),
            strength
          );
        },
        placeFoeXZ: (x, z) => {
          d.getPlayer()?.placeXZ(x, z);
        },
      },
      casterPos: () => this.enemy?.position.clone() ?? new THREE.Vector3(),
      foePos: () => d.getPlayer()?.position.clone() ?? new THREE.Vector3(),
      castAim: () => d.getPlayer()?.position.clone() ?? new THREE.Vector3(),
      casterRitualPos: () => d.sys.enemyRituals.getActivePosition(),
      onFoeDamaged: () => {
        d.feedback.flashHurt();
        d.chase.shake(0.12, 0.14);
      },
      onCasterDamaged: () => {
        /* rival self-chip */
      },
      toast: (msg) => d.feedback.toast(msg),
      toastPrefix: 'Rival · ',
      sourceTag: 'rival_ability',
    });
  }
}
