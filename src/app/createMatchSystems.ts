import * as THREE from 'three';
import { CombatLog } from '../combat/CombatLog';
import { GearLoadout } from '../combat/GearLoadout';
import { StatusBag } from '../combat/StatusBag';
import { WardChannel } from '../combat/WardChannel';
import { ClassAbilitySystem } from '../ability/ClassAbilitySystem';
import { FieldWorld } from '../field/FieldWorld';
import { HandSystem } from '../hand/HandSystem';
import { RitualSystem } from '../ritual/RitualSystem';
import { MinionDamageBus } from '../summon/minionDamageBus';
import { MinionRuntime } from '../summon/minionRuntime';
import { SummonSystem } from '../summon/SummonSystem';
import { WardShield } from '../vfx/WardShield';
import type { DungeonMap } from '../world/dungeonTypes';

/**
 * Core combat systems + scene attachment (no UI, no match state).
 */
export interface MatchSystems {
  hand: HandSystem;
  rituals: RitualSystem;
  enemyRituals: RitualSystem;
  summons: SummonSystem;
  abilities: ClassAbilitySystem;
  rivalAbilities: ClassAbilitySystem;
  fieldWorld: FieldWorld;
  gear: GearLoadout;
  rivalGear: GearLoadout;
  statuses: StatusBag;
  wardChannel: WardChannel;
  enemyWardChannel: WardChannel;
  wardShield: WardShield;
  /** Sole combat minion host (ritual + grave units). */
  minionRuntime: MinionRuntime;
  /** FG-style input chain (last 8 per side). Shared with UI. */
  combatLog: CombatLog;
}

/**
 * Wire MinionRuntime as single board + damage target for deck + both graves.
 */
function wireMinionBoard(
  runtime: MinionRuntime,
  summons: SummonSystem,
  abilities: ClassAbilitySystem,
  rivalAbilities: ClassAbilitySystem
): void {
  const playerGrave = abilities.graveSystem;
  const rivalGrave = rivalAbilities.graveSystem;

  const bus = new MinionDamageBus();
  bus.add((id, dmg) => runtime.damageUnit(id, dmg));
  summons.setDamageBus(bus);
  playerGrave.setDamageBus(bus);
  rivalGrave.setDamageBus(bus);

  // Graves only need owner + foe query for brain-less tags; board cap is runtime
  playerGrave.wireBoardPeers({
    owner: 'player',
    deckLiving: () => runtime.count('player'),
    deckReserved: () => runtime.reservedCount('player'),
    foeUnits: () => runtime.unitRefs('enemy'),
  });

  rivalGrave.wireBoardPeers({
    owner: 'enemy',
    deckLiving: () => runtime.count('enemy'),
    deckReserved: () => runtime.reservedCount('enemy'),
    foeUnits: () => runtime.unitRefs('player'),
  });
}

export function createMatchSystems(
  scene: THREE.Scene,
  dungeon: DungeonMap
): MatchSystems {
  const hand = new HandSystem();
  const rituals = new RitualSystem();
  const enemyRituals = new RitualSystem();
  const minionRuntime = new MinionRuntime();
  const summons = new SummonSystem();
  const abilities = new ClassAbilitySystem();
  const rivalAbilities = new ClassAbilitySystem();
  const fieldWorld = new FieldWorld(scene, abilities, rivalAbilities);
  const gear = new GearLoadout();
  const rivalGear = new GearLoadout();
  const statuses = new StatusBag();
  const wardChannel = new WardChannel();
  const enemyWardChannel = new WardChannel();
  const wardShield = new WardShield();
  const combatLog = new CombatLog(8);

  rituals.setDungeon(dungeon);
  enemyRituals.setDungeon(dungeon);
  minionRuntime.setDungeon(dungeon);
  summons.setDungeon(dungeon);
  abilities.setDungeon(dungeon);
  abilities.setSummons(summons);
  rivalAbilities.setDungeon(dungeon);
  rivalAbilities.setSummons(summons);

  summons.setRuntime(minionRuntime);
  abilities.graveSystem.setRuntime(minionRuntime);
  rivalAbilities.graveSystem.setRuntime(minionRuntime);
  // Phoenix schedules on the grave system that owns the dying unit's side —
  // both graves register; handler uses whichever still has fire context.
  minionRuntime.setOnGraveDeath((u) => {
    const pos = new THREE.Vector3(u.x, u.y, u.z);
    const grave =
      u.owner === 'enemy' ? rivalAbilities.graveSystem : abilities.graveSystem;
    // Intent only — ash waits for corpse settle (facing = body lay axis)
    return grave.trySchedulePhoenix(
      pos,
      u.phoenixUsed,
      u.burning,
      u.facing
    );
  });
  minionRuntime.setOnGraveCorpseDone((u) => {
    const pos = new THREE.Vector3(u.x, u.y, u.z);
    const grave =
      u.owner === 'enemy' ? rivalAbilities.graveSystem : abilities.graveSystem;
    grave.notifyPhoenixCorpseSettled(pos, u.facing);
  });
  minionRuntime.setOnAshRiseDone((pos) => {
    // Clear body ash after climb-out (either side may own the pile)
    const p = new THREE.Vector3(pos.x, pos.y, pos.z);
    abilities.graveSystem.clearAshNear(p, 1.8);
    rivalAbilities.graveSystem.clearAshNear(p, 1.8);
  });
  wireMinionBoard(minionRuntime, summons, abilities, rivalAbilities);
  fieldWorld.setCombatLog(combatLog);

  scene.add(rituals.root);
  scene.add(enemyRituals.root);
  scene.add(summons.root);
  scene.add(abilities.root);
  scene.add(rivalAbilities.root);
  scene.add(wardShield.root);
  scene.add(wardShield.worldFx);

  return {
    hand,
    rituals,
    enemyRituals,
    summons,
    abilities,
    rivalAbilities,
    fieldWorld,
    gear,
    rivalGear,
    statuses,
    wardChannel,
    enemyWardChannel,
    wardShield,
    minionRuntime,
    combatLog,
  };
}

/** Fan-out dungeon change to systems that sample walkable terrain. */
export function bindSystemsToDungeon(
  sys: MatchSystems,
  d: DungeonMap,
  extra?: {
    miniMap?: { setDungeon(d: DungeonMap): void };
    enemy?: { setDungeon(d: DungeonMap): void } | null;
    player?: { setDungeon(d: DungeonMap): void } | null;
  }
): void {
  sys.rituals.setDungeon(d);
  sys.enemyRituals.setDungeon(d);
  sys.summons.setDungeon(d);
  sys.minionRuntime.setDungeon(d);
  sys.abilities.setDungeon(d);
  sys.rivalAbilities.setDungeon(d);
  extra?.miniMap?.setDungeon(d);
  extra?.enemy?.setDungeon(d);
  extra?.player?.setDungeon(d);
}

export function syncGearToAbilities(sys: MatchSystems): void {
  const m = sys.gear.mods();
  const pack = {
    poolDurationMult: m.poolDurationMult,
    tornadoRadiusMult: m.tornadoRadiusMult,
    unlocks: m.unlocks,
    hasUnlock: (id: string) => m.hasUnlock(id),
    getMult: (key: string, fallback?: number) => m.getMult(key, fallback),
  };
  sys.abilities.setGearMods(pack);
  const rm = sys.rivalGear.mods();
  sys.rivalAbilities.setGearMods({
    poolDurationMult: rm.poolDurationMult,
    tornadoRadiusMult: rm.tornadoRadiusMult,
    unlocks: rm.unlocks,
    hasUnlock: (id) => rm.hasUnlock(id),
    getMult: (key, fallback) => rm.getMult(key, fallback),
  });
}
