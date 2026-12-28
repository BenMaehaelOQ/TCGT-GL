/**
 * Ritual / deck façade — combat units live in MinionRuntime.
 * Keeps stable API for ritualHandoff, melee, HUD.
 */
import * as THREE from 'three';
import type { SummonDef } from '../data/deck';
import type { FighterDef } from '../model/fighterRegistry';
import type { DungeonMap } from '../world/dungeonTypes';
import type { MinionDamageBus } from './minionDamageBus';
import type { MinionRuntime } from './minionRuntime';
import type { MinionUnit } from './minionUnit';
import type { MinionUnitRef, SummonOwner } from './minionTypes';

export type { SummonOwner };

export interface ManifestRequest {
  owner: SummonOwner;
  card: SummonDef;
  position: THREE.Vector3;
  modelDef: FighterDef;
  faceToward?: THREE.Vector3;
}

/** @deprecated Prefer MinionUnit — alias for call-site compatibility. */
export type ActiveSummon = MinionUnit;

/** @deprecated Board peers no longer needed; runtime is sole owner. */
export interface SummonBoardPeers {
  risenLiving: (owner: SummonOwner) => number;
  risenUnitRefs?: () => {
    player: readonly MinionUnitRef[];
    enemy: readonly MinionUnitRef[];
  };
}

/**
 * Thin orchestrator: manifest → MinionRuntime.spawnRitual.
 * Tick/damage live on MinionRuntime.
 */
export class SummonSystem {
  /** Scene root for tethers + legacy parenting; runtime.root holds units. */
  readonly root = new THREE.Group();
  private runtime: MinionRuntime | null = null;
  private dungeon: DungeonMap | null = null;

  setDungeon(d: DungeonMap | null): void {
    this.dungeon = d;
    this.runtime?.setDungeon(d);
  }

  wireBoardPeers(_peers: SummonBoardPeers | null): void {
    // no-op — single runtime board
  }

  setDamageBus(bus: MinionDamageBus | null): void {
    this.runtime?.setDamageBus(bus);
  }

  setRuntime(rt: MinionRuntime | null): void {
    this.runtime = rt;
    if (rt && this.dungeon) rt.setDungeon(this.dungeon);
    // Parent runtime root under summon root for scene graph convenience
    if (rt && rt.root.parent !== this.root) {
      this.root.add(rt.root);
    }
  }

  count(owner: SummonOwner): number {
    return this.runtime?.count(owner) ?? 0;
  }

  reservedCount(owner: SummonOwner): number {
    return this.runtime?.reservedCount(owner) ?? 0;
  }

  canManifest(owner: SummonOwner): boolean {
    return this.runtime?.canSpawn(owner) ?? false;
  }

  getAll(): readonly MinionUnit[] {
    return this.runtime?.getAll() ?? [];
  }

  unitRefs(owner?: SummonOwner): MinionUnitRef[] {
    return this.runtime?.unitRefs(owner) ?? [];
  }

  damageUnit(id: string, damage: number): boolean {
    return this.runtime?.damageUnit(id, damage) ?? false;
  }

  clear(epoch?: number): void {
    this.runtime?.clear(epoch);
  }

  async manifest(req: ManifestRequest): Promise<MinionUnit | null> {
    if (!this.runtime) {
      console.error('SummonSystem.manifest: MinionRuntime not wired');
      return null;
    }
    return this.runtime.spawnRitual(req);
  }

  damageNear(
    center: THREE.Vector3,
    radius: number,
    damage: number,
    owner?: SummonOwner
  ): { hit: number; killed: string[] } {
    return (
      this.runtime?.damageNear(center, radius, damage, owner) ?? {
        hit: 0,
        killed: [],
      }
    );
  }

  meleeHitSummons(
    attacker: SummonOwner,
    from: THREE.Vector3,
    facing: number,
    opts: { range: number; halfCone: number; damage: number }
  ): { hit: number; killed: string[] } {
    return (
      this.runtime?.meleeHitUnits(attacker, from, facing, opts) ?? {
        hit: 0,
        killed: [],
      }
    );
  }

  /**
   * Tick all minions (ritual + grave). CombatLoop entry.
   */
  update(
    dt: number,
    targets: { player: THREE.Vector3; enemy: THREE.Vector3 },
    ownerMana: { player: number; enemy: number }
  ): { playerDrain: number; enemyDrain: number } {
    return (
      this.runtime?.tick(dt, targets, ownerMana) ?? {
        playerDrain: 0,
        enemyDrain: 0,
      }
    );
  }

  collectAttackDamage(_targets: {
    player: THREE.Vector3;
    enemy: THREE.Vector3;
  }): { toPlayer: number; toEnemy: number } {
    void _targets;
    return this.runtime?.collectAttackDamage() ?? { toPlayer: 0, toEnemy: 0 };
  }
}

/** @deprecated use summonFighterDef from summonManifest */
export { summonFighterDef } from './summonManifest';
