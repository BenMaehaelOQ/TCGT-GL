/**
 * Single minion combat host — owns all living units (ritual + grave).
 * SummonSystem / GraveSystem are spawn façades + field tags only.
 * @see docs/ZOMBIE_MASTER.md Phase 2
 */
import * as THREE from 'three';
import { FEEL } from '../data/feel';
import type { SummonDef } from '../data/deck';
import { CharacterRig } from '../model/CharacterRig';
import type { FighterDef } from '../model/fighterRegistry';
import { xzDist } from '../util/chaseXZ';
import type { DungeonMap } from '../world/dungeonTypes';
import {
  sampleFloorHeightSmooth,
  slideMove,
  type FloorSampleOpts,
} from '../world/walkable';

/** Minions use nav heightfield plant + tile slide. */
const MINION_FLOOR: FloorSampleOpts = { source: 'heightfield' };
import { canSpawnOnBoard } from './minionBoard';
import { decideMinion, type MinionSit } from './minionBrain';
import type { MinionDamageBus } from './minionDamageBus';
import {
  ariseAnimHoldSeconds,
  attackAnimHoldSeconds,
  faceToward,
  playMinionLoco,
  unitTargetId,
} from './minionExecute';
import { makeRisenId, makeSummonId } from './minionIds';
import {
  emptyMinionPathState,
  stepMinionPathChase,
} from './minionPathChase';
import {
  ariseHeight,
  beginAriseDirt,
  disposeMinionSpawnPresence,
  MOUND_BURY_DEPTH,
  plantMinionSpawnPresence,
  tickMinionSpawnPresence,
  type MinionSpawnPresence,
} from './minionPresence';
import { roleParams, roleParamsForSlug } from './minionRoles';
import {
  buildSpatialGrid,
  queryNear,
  type SpatialGrid,
} from './minionSpatial';
import { shouldDecideBrain } from './minionStagger';
import type {
  MinionIntent,
  MinionRoleId,
  MinionSource,
  MinionUnitRef,
  SummonOwner,
} from './minionTypes';
import { minionDisplayName, type MinionUnit } from './minionUnit';
import {
  foeOwner,
  summonRawDamage,
} from './summonPolicy';
import {
  disposeShockedRisen,
  dressShockedRisen,
  tickShockedRisen,
} from '../field/shockedDead';
import {
  disposeBurnedRisen,
  dressBurnedRisen,
  tickBurnedRisen,
} from '../field/smolder/risenBurn';

export interface MinionRuntimeWorld {
  fighters: {
    player: { x: number; y: number; z: number };
    enemy: { x: number; y: number; z: number };
  };
  foesForOwner: Record<SummonOwner, readonly MinionUnitRef[]>;
  alliesForOwner: Record<SummonOwner, readonly MinionUnitRef[]>;
}

export interface RitualSpawnRequest {
  owner: SummonOwner;
  card: SummonDef;
  position: THREE.Vector3;
  modelDef: FighterDef;
  faceToward?: THREE.Vector3;
}

export interface GraveSpawnRequest {
  owner: SummonOwner;
  position: THREE.Vector3;
  faceYaw: number;
  moveSpeed: number;
  attackDmg: number;
  ttl: number;
  phoenixUsed: boolean;
  pendingShockStun?: number;
  /** Fire/smolder stone → dress body fire cloak after mesh loads (parity with pendingShock). */
  pendingBurn?: boolean;
  /**
   * Phoenix re-rise from ash — no tombstone/dirt mound.
   * Unit eases up from a shallow bury; ash pile stays in world until rise ends.
   */
  fromAsh?: boolean;
  /** Existing grave props; transferred into presence. */
  stone?: THREE.Object3D | null;
  mound?: THREE.Object3D | null;
  modelDef: FighterDef;
  disposeStone?: (s: THREE.Object3D) => void;
}

const GRAVE_DEFAULT_HP = 4;

export class MinionRuntime {
  readonly root = new THREE.Group();
  private units: MinionUnit[] = [];
  private frame = 0;
  private lastIntent = new Map<string, MinionIntent>();
  private grid: SpatialGrid | null = null;
  private dungeon: DungeonMap | null = null;
  private damageBus: MinionDamageBus | null = null;
  private epoch = 0;
  private reserved: Record<SummonOwner, number> = { player: 0, enemy: 0 };
  private loadSlots = 0;
  private loadWait: Array<() => void> = [];
  private nextRitualId = 1;
  private nextGraveId = 1;
  private tetherLines: THREE.Line[] = [];
  /** GraveSystem phoenix intent at death (no ash yet). */
  private onGraveDeath:
    | ((u: {
        x: number;
        y: number;
        z: number;
        phoenixUsed: boolean;
        burning: boolean;
        owner: SummonOwner;
        facing: number;
      }) => boolean | void)
    | null = null;
  /** After Dead anim + corpse dispose — ash may appear. */
  private onGraveCorpseDone:
    | ((u: {
        x: number;
        y: number;
        z: number;
        owner: SummonOwner;
        facing: number;
      }) => void)
    | null = null;

  setDungeon(d: DungeonMap | null): void {
    this.dungeon = d;
  }

  setDamageBus(bus: MinionDamageBus | null): void {
    this.damageBus = bus;
  }

  setOnGraveDeath(
    cb: typeof this.onGraveDeath
  ): void {
    this.onGraveDeath = cb;
  }

  setOnGraveCorpseDone(cb: typeof this.onGraveCorpseDone): void {
    this.onGraveCorpseDone = cb;
  }

  /** Phoenix: clear ash pile after from-ash arise completes. */
  private onAshRiseDone:
    | ((pos: { x: number; y: number; z: number }) => void)
    | null = null;

  setOnAshRiseDone(cb: typeof this.onAshRiseDone): void {
    this.onAshRiseDone = cb;
  }

  beginFrame(): number {
    this.frame += 1;
    return this.frame;
  }

  get frameIndex(): number {
    return this.frame;
  }

  clear(epoch = this.epoch + 1): void {
    this.epoch = epoch;
    for (const u of this.units) {
      this.disposeUnit(u);
    }
    this.units = [];
    this.reserved = { player: 0, enemy: 0 };
    this.lastIntent.clear();
    this.grid = null;
    this.clearTethers();
  }

  forget(id: string): void {
    this.lastIntent.delete(id);
  }

  rebuildSpatial(allTargetable: readonly MinionUnitRef[]): void {
    const cell = Math.max(2, FEEL.summonEngageRadius * 0.55);
    this.grid = buildSpatialGrid(allTargetable, cell);
  }

  getLastIntent(id: string): MinionIntent | undefined {
    return this.lastIntent.get(id);
  }

  setLastIntent(id: string, intent: MinionIntent): void {
    this.lastIntent.set(id, intent);
  }

  /** Living units (not fizzling/dying-complete). */
  count(owner?: SummonOwner): number {
    return this.units.filter(
      (u) =>
        !u.fizzling &&
        !u.dying &&
        (owner == null || u.owner === owner)
    ).length;
  }

  countBySource(owner: SummonOwner, source: MinionSource): number {
    return this.units.filter(
      (u) =>
        u.owner === owner &&
        u.source === source &&
        !u.fizzling &&
        !u.dying
    ).length;
  }

  reservedCount(owner: SummonOwner): number {
    return this.reserved[owner];
  }

  canSpawn(owner: SummonOwner): boolean {
    return canSpawnOnBoard(this.count(owner), 0, this.reserved[owner]);
  }

  unitRefs(owner?: SummonOwner): MinionUnitRef[] {
    return this.units
      .filter(
        (u) => !u.fizzling && !u.dying && (owner == null || u.owner === owner)
      )
      .map((u) => ({
        id: u.id,
        x: u.position.x,
        y: u.position.y,
        z: u.position.z,
        hp: u.hp,
        maxHp: u.maxHp,
      }));
  }

  getAll(): readonly MinionUnit[] {
    return this.units;
  }

  damageUnit(id: string, damage: number): boolean {
    const u = this.units.find((x) => x.id === id && !uDead(x));
    if (!u) return false;
    u.hp -= damage;
    if (u.hp <= 0) {
      if (u.source === 'ritual') this.beginFizzle(u);
      else u.hp = 0;
    }
    return true;
  }

  applyTag(
    id: string,
    tag: 'shock' | 'burn',
    payload?: { stun?: number }
  ): boolean {
    const u = this.units.find((x) => x.id === id && !uDead(x));
    if (!u) return false;
    if (tag === 'shock') {
      const stun = payload?.stun ?? 0.5;
      u.shockStun = Math.max(u.shockStun, stun);
      // Body crackle stays dressed until death (stun is independent brain lock)
      u.shockVfxT = 1;
      // FX root: parent of unit root (scene) for fuse burst world pos
      const fxRoot = this.root.parent ?? this.root;
      dressShockedRisen(fxRoot, u.rig.root, {
        x: u.position.x,
        y: u.position.y,
        z: u.position.z,
      });
      return true;
    }
    if (tag === 'burn') {
      u.burning = true;
      // Body fire cloak until death (same product contract as shock crackle)
      u.burnVfxT = 1;
      const fxRoot = this.root.parent ?? this.root;
      dressBurnedRisen(fxRoot, u.rig.root, {
        x: u.position.x,
        y: u.position.y,
        z: u.position.z,
      });
      return true;
    }
    return false;
  }

  foesNear(
    owner: SummonOwner,
    x: number,
    z: number,
    engageRadius: number,
    world: MinionRuntimeWorld
  ): readonly MinionUnitRef[] {
    const all = world.foesForOwner[owner];
    if (!all.length) return all;
    if (!this.grid || all.length < 8) {
      return all.filter(
        (u) => xzDist(u.x, u.z, x, z) <= engageRadius * 1.15
      );
    }
    return queryNear(this.grid, x, z, engageRadius * 1.15);
  }

  alliesOf(owner: SummonOwner, world: MinionRuntimeWorld): readonly MinionUnitRef[] {
    return world.alliesForOwner[owner];
  }

  fighterFoe(
    owner: SummonOwner,
    world: MinionRuntimeWorld
  ): { x: number; y: number; z: number } {
    return owner === 'player' ? world.fighters.enemy : world.fighters.player;
  }

  decide(sit: MinionSit, distToFighter: number): MinionIntent {
    const id = sit.self.id;
    const last = this.lastIntent.get(id);
    const decideNow = shouldDecideBrain({
      unitId: id,
      frame: this.frame,
      distToFighter,
      farDist: FEEL.minionStaggerFarDist,
      period: FEEL.minionStaggerPeriod,
    });

    if (!decideNow && last) {
      if (last.type === 'attack' || last.type === 'scream') {
        return { type: 'hold' };
      }
      return last;
    }

    const intent = decideMinion(sit);
    this.lastIntent.set(id, intent);
    return intent;
  }

  // ── Spawn ───────────────────────────────────────────────────────────────

  async spawnRitual(req: RitualSpawnRequest): Promise<MinionUnit | null> {
    if (!this.canSpawn(req.owner)) return null;
    if (this.count(req.owner) >= FEEL.hardMaxMinionsPerSide) return null;

    const token = this.epoch;
    this.reserved[req.owner] += 1;

    const stonePos = req.position.clone();
    if (this.dungeon) {
      const h = sampleFloorHeightSmooth(
        this.dungeon,
        stonePos.x,
        stonePos.z,
        MINION_FLOOR
      );
      if (h != null) stonePos.y = h;
    }
    let faceYaw = 0;
    if (req.faceToward) {
      const dx = req.faceToward.x - stonePos.x;
      const dz = req.faceToward.z - stonePos.z;
      if (dx * dx + dz * dz > 1e-6) faceYaw = Math.atan2(dx, dz);
    }

    const role = roleParamsForSlug(req.card.slug || req.modelDef.id);
    let presence: MinionSpawnPresence | null = null;
    if (role.ariseHoldUsesClip) {
      presence = plantMinionSpawnPresence(this.root, stonePos, faceYaw);
      if (this.dungeon) {
        const h = sampleFloorHeightSmooth(
          this.dungeon,
          presence.spawnPos.x,
          presence.spawnPos.z,
          MINION_FLOOR
        );
        if (h != null) {
          presence.spawnPos.y = h;
          presence.buriedY = h - MOUND_BURY_DEPTH;
          presence.mound.position.y = h;
        }
      }
    }

    await this.acquireLoadSlot();
    const rig = new CharacterRig(req.modelDef);
    try {
      try {
        // Minion suite — not full fighter boot
        await rig.load(req.modelDef, { suite: 'minion' });
      } catch (err) {
        console.error('summon load failed', err);
        rig.dispose();
        disposeMinionSpawnPresence(presence);
        return null;
      }
      if (token !== this.epoch) {
        rig.dispose();
        disposeMinionSpawnPresence(presence);
        return null;
      }
      if (
        !this.canSpawn(req.owner) ||
        this.count(req.owner) >= FEEL.hardMaxMinionsPerSide
      ) {
        rig.dispose();
        disposeMinionSpawnPresence(presence);
        return null;
      }

      const pos = presence
        ? new THREE.Vector3(
            presence.spawnPos.x,
            presence.buriedY,
            presence.spawnPos.z
          )
        : stonePos.clone();
      const facing = presence ? presence.ariseFacing : faceYaw;
      rig.root.position.copy(pos);
      rig.root.rotation.y = facing;
      this.root.add(rig.root);

      let spawnHold: number = FEEL.summonSpawnHold;
      if (role.ariseHoldUsesClip && rig.hasClip('Arise')) {
        rig.applyClip({
          key: 'Arise',
          loop: false,
          blend: 0,
          oneShot: true,
          timeScale: 1,
          startTime: 0,
        });
        rig.update(0);
        spawnHold = ariseAnimHoldSeconds(rig.clipDuration('Arise'));
        if (presence) beginAriseDirt(presence, spawnHold);
      } else if (rig.hasClip('Idle')) {
        rig.play('Idle');
      }

      const maxHp = Math.max(1, req.card.hp);
      const u: MinionUnit = {
        id: makeSummonId(this.nextRitualId++),
        source: 'ritual',
        owner: req.owner,
        role: role.id,
        card: req.card,
        rig,
        position: pos,
        facing,
        age: 0,
        attackCd: 0,
        animHold: spawnHold,
        hp: maxHp,
        maxHp,
        attackDmg: summonRawDamage(req.card.attack) * role.dmgMult,
        ttl: null,
        phoenixUsed: false,
        shockStun: 0,
        shockVfxT: 0,
        burning: false,
        burnGrace: 0,
        fizzling: false,
        fizzleT: 0,
        dying: false,
        deathT: 0,
        pendingFighterDmg: 0,
        hasScreamed: false,
        path: emptyMinionPathState(),
        presence,
        spawnFloorY: presence?.spawnPos.y,
      };
      presence = null;
      this.units.push(u);
      // Rare clips (Dead/Scream/…) load on demand via ensureClip
      return u;
    } finally {
      this.releaseLoadSlot();
      this.reserved[req.owner] = Math.max(0, this.reserved[req.owner] - 1);
      disposeMinionSpawnPresence(presence);
    }
  }

  async spawnGrave(req: GraveSpawnRequest): Promise<MinionUnit | null> {
    if (!this.canSpawn(req.owner)) {
      if (req.stone) {
        if (req.disposeStone) req.disposeStone(req.stone);
        else req.stone.removeFromParent();
      }
      req.mound?.removeFromParent();
      return null;
    }

    const token = this.epoch;
    this.reserved[req.owner] += 1;
    const p = req.position.clone();
    if (this.dungeon) {
      const h = sampleFloorHeightSmooth(
        this.dungeon,
        p.x,
        p.z,
        MINION_FLOOR
      );
      if (h != null) p.y = h;
    }
    const floorY = p.y;
    const faceYaw = req.faceYaw;

    let presence: MinionSpawnPresence | null = null;
    const fromAsh = !!req.fromAsh;
    if (fromAsh) {
      // Phoenix: no tombstone / dirt mound — ash pile is the prop
      presence = null;
      if (req.stone && req.disposeStone) req.disposeStone(req.stone);
      else req.stone?.removeFromParent();
      req.mound?.removeFromParent();
    } else if (req.stone && req.mound) {
      req.stone.position.y = floorY;
      presence = {
        stone: req.stone,
        mound: req.mound,
        stonePos: req.stone.position.clone(),
        spawnPos: new THREE.Vector3(p.x, floorY, p.z),
        buriedY: floorY - MOUND_BURY_DEPTH,
        faceYaw,
        ariseFacing: faceYaw,
        parent: this.root,
        clods: [],
        clodCd: 0,
        ariseActive: false,
        ariseDur: 0.85,
        disposeStone: req.disposeStone,
      };
    } else {
      presence = plantMinionSpawnPresence(this.root, p, faceYaw, {
        disposeStone: req.disposeStone,
      });
      if (req.stone && req.disposeStone) req.disposeStone(req.stone);
      else req.stone?.removeFromParent();
      req.mound?.removeFromParent();
    }

    await this.acquireLoadSlot();
    const rig = new CharacterRig(req.modelDef);
    try {
      try {
        await rig.load(req.modelDef, { suite: 'minion' });
      } catch (err) {
        console.error('grave rise load failed', err);
        rig.dispose();
        disposeMinionSpawnPresence(presence);
        return null;
      }
      if (token !== this.epoch || !this.canSpawn(req.owner)) {
        rig.dispose();
        disposeMinionSpawnPresence(presence);
        return null;
      }

      const role = roleParamsForSlug(req.modelDef.id);
      // Shallow bury from ash; full dirt bury for normal graves
      const buriedY = fromAsh
        ? floorY - 0.38
        : (presence?.buriedY ?? floorY - MOUND_BURY_DEPTH);
      const pos = new THREE.Vector3(p.x, buriedY, p.z);
      const facing = faceYaw;
      rig.root.position.copy(pos);
      rig.root.rotation.y = facing;
      this.root.add(rig.root);

      let spawnHold: number = FEEL.summonSpawnHold;
      if (rig.hasClip('Arise')) {
        rig.applyClip({
          key: 'Arise',
          loop: false,
          blend: 0,
          oneShot: true,
          timeScale: 1,
          startTime: 0,
        });
        rig.update(0);
        spawnHold = ariseAnimHoldSeconds(rig.clipDuration('Arise'));
        if (presence) beginAriseDirt(presence, spawnHold);
      } else if (rig.hasClip('Idle')) {
        rig.play('Idle');
      }

      const maxHp = GRAVE_DEFAULT_HP;
      const u: MinionUnit = {
        id: makeRisenId(this.nextGraveId++),
        source: 'grave',
        owner: req.owner,
        role: role.id as MinionRoleId,
        card: null,
        rig,
        position: pos,
        facing,
        age: 0,
        attackCd: 0.35,
        animHold: spawnHold,
        hp: maxHp,
        maxHp,
        attackDmg: req.attackDmg,
        ttl: req.ttl,
        phoenixUsed: req.phoenixUsed,
        shockStun: 0,
        shockVfxT: 0,
        burning: false,
        burnGrace: 0,
        fizzling: false,
        fizzleT: 0,
        dying: false,
        deathT: 0,
        pendingFighterDmg: 0,
        hasScreamed: false,
        path: emptyMinionPathState(),
        presence,
        spawnFloorY: floorY,
        spawnFromAsh: fromAsh,
        ashAriseDur: fromAsh ? spawnHold : undefined,
        ashClearPos: fromAsh
          ? { x: p.x, y: floorY, z: p.z }
          : null,
      };
      presence = null;
      this.units.push(u);
      if (req.pendingShockStun && req.pendingShockStun > 0) {
        this.applyTag(u.id, 'shock', { stun: req.pendingShockStun });
      }
      if (req.pendingBurn) {
        this.applyTag(u.id, 'burn');
      }
      return u;
    } finally {
      this.releaseLoadSlot();
      this.reserved[req.owner] = Math.max(0, this.reserved[req.owner] - 1);
      disposeMinionSpawnPresence(presence);
    }
  }

  // ── Tick ────────────────────────────────────────────────────────────────

  tick(
    dt: number,
    targets: { player: THREE.Vector3; enemy: THREE.Vector3 },
    ownerMana: { player: number; enemy: number }
  ): { playerDrain: number; enemyDrain: number } {
    let playerDrain = 0;
    let enemyDrain = 0;

    const living = this.units.filter((u) => !u.fizzling && !u.dying);
    const byOwner: Record<SummonOwner, MinionUnitRef[]> = {
      player: [],
      enemy: [],
    };
    for (const u of living) {
      byOwner[u.owner].push({
        id: u.id,
        x: u.position.x,
        y: u.position.y,
        z: u.position.z,
        hp: u.hp,
        maxHp: u.maxHp,
      });
    }
    const world: MinionRuntimeWorld = {
      fighters: {
        player: {
          x: targets.player.x,
          y: targets.player.y,
          z: targets.player.z,
        },
        enemy: {
          x: targets.enemy.x,
          y: targets.enemy.y,
          z: targets.enemy.z,
        },
      },
      foesForOwner: {
        player: byOwner.enemy,
        enemy: byOwner.player,
      },
      alliesForOwner: {
        player: byOwner.player,
        enemy: byOwner.enemy,
      },
    };
    const allTargetable = [
      ...world.foesForOwner.player,
      ...world.foesForOwner.enemy,
    ];
    const seen = new Set<string>();
    const unique: MinionUnitRef[] = [];
    for (const r of allTargetable) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      unique.push(r);
    }
    this.rebuildSpatial(unique);

    const still: MinionUnit[] = [];
    for (const u of this.units) {
      u.age += dt;
      u.attackCd = Math.max(0, u.attackCd - dt);
      if (u.animHold > 0) u.animHold = Math.max(0, u.animHold - dt);
      u.pendingFighterDmg = 0;

      if (u.presence) {
        tickMinionSpawnPresence(u.presence, dt);
        const floorY = u.spawnFloorY ?? u.presence.spawnPos.y;
        const buried = u.presence.buriedY;
        const dur = Math.max(0.35, u.presence.ariseDur);
        const progress =
          u.animHold > 0 ? 1 - Math.min(1, u.animHold / dur) : 1;
        u.position.y = ariseHeight(buried, floorY, progress);
        if (u.animHold <= 0 && u.age >= 0.55) {
          u.position.y = floorY;
          this.disposePresence(u);
        }
      } else if (u.spawnFromAsh && u.ashAriseDur != null) {
        // Phoenix climb-out: shallow bury → floor, ash clods on pile, then clear ash
        const floorY = u.spawnFloorY ?? u.position.y;
        const buried = floorY - 0.38;
        const dur = Math.max(0.35, u.ashAriseDur);
        const progress =
          u.animHold > 0 ? 1 - Math.min(1, u.animHold / dur) : 1;
        u.position.y = ariseHeight(buried, floorY, progress);
        if (u.animHold <= 0) {
          u.position.y = floorY;
          u.spawnFromAsh = false;
          if (u.ashClearPos) {
            this.onAshRiseDone?.(u.ashClearPos);
            u.ashClearPos = null;
          }
        }
      }

      if (u.shockStun > 0) {
        u.shockStun = Math.max(0, u.shockStun - dt);
      }

      if (u.ttl != null) {
        u.ttl -= dt;
      }

      if (u.dying) {
        u.deathT -= dt;
        u.rig.update(dt);
        this.tickBodyVfx(u, dt);
        if (u.deathT > 0) still.push(u);
        else this.disposeUnit(u);
        continue;
      }

      if (u.fizzling) {
        u.fizzleT += dt;
        u.rig.root.scale.setScalar(Math.max(0.01, 1 - u.fizzleT / 0.5));
        u.rig.root.rotation.y += dt * 8;
        u.rig.update(dt);
        this.tickBodyVfx(u, dt);
        if (u.fizzleT < 0.5) still.push(u);
        else this.disposeUnit(u);
        continue;
      }

      if (u.hp <= 0 || (u.ttl != null && u.ttl <= 0)) {
        if (u.source === 'grave') {
          // Intent only — ash waits until corpse is gone (see disposeUnit)
          const scheduled = this.onGraveDeath?.({
            x: u.position.x,
            y: u.position.y,
            z: u.position.z,
            phoenixUsed: u.phoenixUsed,
            burning: u.burning || !!u.rig.root.userData.burnedDressed,
            owner: u.owner,
            facing: u.facing,
          });
          if (scheduled === true) u.phoenixPending = true;
          // Dead is not in minion spawn suite — load on demand
          if (u.rig.hasClip('Dead')) {
            this.beginDeadAnim(u);
            still.push(u);
          } else {
            const dying = u;
            dying.dying = true;
            dying.deathT = 1.25; // hold while ensureClip binds
            dying.animHold = 1.25;
            still.push(dying);
            void dying.rig.ensureClip('Dead').then((ok) => {
              if (!this.units.includes(dying)) return;
              if (ok) this.beginDeadAnim(dying);
              else this.disposeUnit(dying);
            });
          }
        } else {
          this.beginFizzle(u);
          still.push(u);
        }
        continue;
      }

      // Ritual tether
      if (u.source === 'ritual' && u.card) {
        if (u.age > FEEL.summonSustainGrace) {
          const drain = FEEL.tetherDrainPerSec * dt;
          if (u.owner === 'player') playerDrain += drain;
          else enemyDrain += drain;
          const mana =
            u.owner === 'player' ? ownerMana.player : ownerMana.enemy;
          if (mana < u.card.cost) {
            this.beginFizzle(u);
            still.push(u);
            continue;
          }
        }
      }

      const role =
        u.source === 'ritual' && u.card
          ? roleParamsForSlug(u.card.slug || u.role)
          : roleParams(u.role);
      const fighterFoe = this.fighterFoe(u.owner, world);
      const dFighter = xzDist(
        u.position.x,
        u.position.z,
        fighterFoe.x,
        fighterFoe.z
      );
      const foeUnits = this.foesNear(
        u.owner,
        u.position.x,
        u.position.z,
        role.engageRadius,
        world
      );
      const allyUnits = this.alliesOf(u.owner, world);

      const sit: MinionSit = {
        self: {
          id: u.id,
          owner: u.owner,
          x: u.position.x,
          y: u.position.y,
          z: u.position.z,
          facing: u.facing,
          hp: u.hp,
          maxHp: u.maxHp,
          attackCd: u.attackCd,
          animHold: u.animHold,
          role: role.id,
          flags: {
            spawning: false,
            dying: u.dying,
            shocked: u.shockStun > 0,
            burning: u.burning,
            fizzling: u.fizzling,
            hasScreamed: u.hasScreamed,
          },
        },
        fighterFoe,
        foeUnits,
        allyUnits,
        role,
      };

      const intent = this.decide(sit, dFighter);

      if (intent.type === 'hold') {
        u.rig.update(dt);
      } else if (intent.type === 'scream') {
        this.executeScream(u, role.clips.scream ?? 'ZombieScream');
        u.rig.update(dt);
      } else if (intent.type === 'attack') {
        this.executeAttack(u, intent.target, role.attackCd);
        u.rig.update(dt);
      } else if (intent.type === 'chase') {
        this.stepChase(u, intent.x, intent.z, role.moveSpeed, role.stopRadius, dt);
      } else if (intent.type === 'idle') {
        if (u.animHold <= 0) playMinionLoco(u.rig, false);
        u.rig.update(dt);
      }

      u.rig.root.position.copy(u.position);
      u.rig.root.rotation.y = u.facing;
      // Crackle after anim so bone-cap endpoints match posed skeleton
      this.tickBodyVfx(u, dt);
      still.push(u);
    }
    this.units = still;
    this.rebuildTethers(targets);
    return { playerDrain, enemyDrain };
  }

  collectAttackDamage(): { toPlayer: number; toEnemy: number } {
    let toPlayer = 0;
    let toEnemy = 0;
    for (const u of this.units) {
      if (u.fizzling || u.pendingFighterDmg <= 0) continue;
      if (u.owner === 'player') toEnemy += u.pendingFighterDmg;
      else toPlayer += u.pendingFighterDmg;
      u.pendingFighterDmg = 0;
    }
    return { toPlayer, toEnemy };
  }

  damageNear(
    center: THREE.Vector3,
    radius: number,
    damage: number,
    owner?: SummonOwner
  ): { hit: number; killed: string[] } {
    const killed: string[] = [];
    let hit = 0;
    for (const u of this.units) {
      if (uDead(u)) continue;
      if (owner && u.owner !== owner) continue;
      if (xzDist(u.position.x, u.position.z, center.x, center.z) > radius) {
        continue;
      }
      hit += 1;
      u.hp -= damage;
      if (u.hp <= 0) {
        if (u.source === 'ritual') this.beginFizzle(u);
        killed.push(minionDisplayName(u));
      }
    }
    return { hit, killed };
  }

  meleeHitUnits(
    attacker: SummonOwner,
    from: THREE.Vector3,
    facing: number,
    opts: { range: number; halfCone: number; damage: number }
  ): { hit: number; killed: string[] } {
    const foe = foeOwner(attacker);
    const killed: string[] = [];
    let hit = 0;
    const faceFwd = new THREE.Vector3(-Math.sin(facing), 0, -Math.cos(facing));

    for (const u of this.units) {
      if (u.owner !== foe || uDead(u)) continue;
      const dx = u.position.x - from.x;
      const dz = u.position.z - from.z;
      const dist = Math.hypot(dx, dz);
      if (dist > opts.range || dist < 1e-4) continue;
      const to = new THREE.Vector3(dx / dist, 0, dz / dist);
      const ang = Math.acos(Math.max(-1, Math.min(1, faceFwd.dot(to))));
      if (ang > opts.halfCone) continue;

      hit += 1;
      u.hp -= opts.damage;
      if (u.hp <= 0) {
        if (u.source === 'ritual') this.beginFizzle(u);
        killed.push(minionDisplayName(u));
      } else if (u.rig.hasClip('Attack')) {
        u.rig.applyClip({
          key: 'Attack',
          loop: false,
          blend: 0.06,
          oneShot: true,
          timeScale: 1.4,
        });
      }
    }
    return { hit, killed };
  }

  // ── Internals ───────────────────────────────────────────────────────────

  private beginDeadAnim(u: MinionUnit): void {
    u.dying = true;
    u.rig.applyClip({
      key: 'Dead',
      loop: false,
      blend: 0.08,
      oneShot: true,
      timeScale: 1,
    });
    u.deathT = Math.max(0.45, u.rig.clipDuration('Dead'));
    u.animHold = u.deathT;
  }

  private executeScream(u: MinionUnit, clipKey: string): void {
    u.hasScreamed = true;
    const key = clipKey as 'ZombieScream';
    const play = () => {
      if (!u.rig.hasClip(key)) {
        u.animHold = Math.max(u.animHold, 0.35);
        return;
      }
      u.rig.applyClip({
        key,
        loop: false,
        blend: 0.08,
        oneShot: true,
        timeScale: 1,
      });
      const hold = u.rig.clipDuration(key);
      u.animHold = Math.max(u.animHold, attackAnimHoldSeconds(hold));
    };
    if (u.rig.hasClip(key)) play();
    else void u.rig.ensureClip(key).then(() => play());
  }

  private executeAttack(
    u: MinionUnit,
    target: { kind: string; id?: string; x: number; y: number; z: number },
    attackCd: number
  ): void {
    u.attackCd = attackCd;
    u.facing = faceToward(u.position.x, u.position.z, target.x, target.z);

    if (u.rig.hasClip('Attack')) {
      u.rig.applyClip({
        key: 'Attack',
        loop: false,
        blend: 0.08,
        oneShot: true,
        timeScale: 1,
      });
      const hold = u.rig.clipDuration('Attack');
      u.animHold = Math.max(u.animHold, attackAnimHoldSeconds(hold));
    } else {
      u.animHold = Math.max(u.animHold, attackAnimHoldSeconds(0));
    }

    const dmg = u.attackDmg;
    const unitId =
      target.kind === 'unit' && target.id
        ? unitTargetId({
            kind: 'unit',
            id: target.id,
            x: target.x,
            y: target.y,
            z: target.z,
          })
        : null;
    if (unitId) {
      const hpChip =
        u.source === 'ritual' ? dmg * FEEL.summonAttackHpMult : dmg;
      if (!this.damageBus?.tryDamage(unitId, hpChip)) {
        this.damageUnit(unitId, hpChip);
      }
    } else {
      u.pendingFighterDmg = dmg;
    }
  }

  private stepChase(
    u: MinionUnit,
    tx: number,
    tz: number,
    moveSpeed: number,
    stopRadius: number,
    dt: number
  ): void {
    if (u.animHold > 0) {
      u.rig.update(dt);
      return;
    }

    // --- Airborne ballistic step (ledge chase) ---
    if (u.path.airborne) {
      const stepped = stepMinionPathChase({
        x: u.position.x,
        z: u.position.z,
        y: u.position.y,
        goalX: tx,
        goalZ: tz,
        moveSpeed,
        stopRadius,
        dt,
        dungeon: this.dungeon,
        path: u.path,
      });
      u.position.x = stepped.x;
      u.position.z = stepped.z;
      u.path.vy -= FEEL.gravity * dt;
      u.position.y += u.path.vy * dt;
      u.facing = stepped.facing;

      const floor =
        this.dungeon != null
          ? sampleFloorHeightSmooth(
              this.dungeon,
              u.position.x,
              u.position.z,
              MINION_FLOOR
            )
          : 0;
      const floorY = floor ?? 0;
      if (u.path.vy <= 0 && u.position.y <= floorY + 0.05) {
        u.position.y = floorY;
        u.path.vy = 0;
        u.path.airborne = false;
        if (u.rig.hasClip('Walking')) u.rig.play('Walking');
        else if (u.animHold <= 0) playMinionLoco(u.rig, true);
      } else if (u.rig.hasClip('Jump') && u.rig.activeClip !== 'Jump') {
        u.rig.applyClip({
          key: 'Jump',
          loop: false,
          blend: 0.08,
          oneShot: true,
          timeScale: 1,
        });
      }
      u.rig.update(dt);
      return;
    }

    const stepped = stepMinionPathChase({
      x: u.position.x,
      z: u.position.z,
      y: u.position.y,
      goalX: tx,
      goalZ: tz,
      moveSpeed,
      stopRadius,
      dt,
      dungeon: this.dungeon,
      path: u.path,
    });
    if (stepped.arrived) {
      if (u.animHold <= 0) playMinionLoco(u.rig, false);
      u.rig.update(dt);
      u.facing = stepped.facing;
      return;
    }

    // Commit jump at lip before ground slide
    if (stepped.jumpToY != null && this.dungeon) {
      u.path.airborne = true;
      u.path.vy = FEEL.jumpSpeed;
      u.path.stuckT = 0;
      const nx = stepped.x - u.position.x;
      const nz = stepped.z - u.position.z;
      // Nudge toward ledge in air
      u.position.x += nx;
      u.position.z += nz;
      u.facing = stepped.facing;
      if (u.rig.hasClip('Jump')) {
        u.rig.applyClip({
          key: 'Jump',
          loop: false,
          blend: 0.06,
          oneShot: true,
          timeScale: 1,
        });
      }
      u.rig.update(dt);
      return;
    }

    const nx = stepped.x - u.position.x;
    const nz = stepped.z - u.position.z;
    if (this.dungeon) {
      const slid = slideMove(this.dungeon, u.position.x, u.position.z, nx, nz, {
        radius: 0.3,
        grounded: true,
        bodyY: u.position.y,
        meshCollision: false,
      });
      u.position.x = slid.x;
      u.position.z = slid.z;
      const h = sampleFloorHeightSmooth(
        this.dungeon,
        u.position.x,
        u.position.z,
        MINION_FLOOR
      );
      if (h != null) u.position.y = h;
    } else {
      u.position.x = stepped.x;
      u.position.z = stepped.z;
    }
    u.facing = stepped.facing;
    if (u.animHold <= 0) playMinionLoco(u.rig, stepped.moving);
    u.rig.update(dt);
  }

  /** Body cloaks after mixer update — shell tracks pose. Until death. */
  private tickBodyVfx(u: MinionUnit, dt: number): void {
    const t = performance.now() * 0.001;
    if (u.shockVfxT > 0 || u.rig.root.userData.shockedDressed) {
      u.shockVfxT = 1;
      tickShockedRisen(u.rig.root, dt, t);
    }
    if (u.burning || u.rig.root.userData.burnedDressed) {
      u.burnVfxT = 1;
      // Travel wind for flame lean (local XZ velocity)
      const last = u.rig.root.userData.burnLastPos as
        | { x: number; z: number; t: number }
        | undefined;
      let vx = 0;
      let vz = 0;
      let speed = 0;
      const now = t;
      if (last && now > last.t) {
        const idt = Math.max(1e-3, now - last.t);
        vx = (u.position.x - last.x) / idt;
        vz = (u.position.z - last.z) / idt;
        speed = Math.hypot(vx, vz);
      }
      u.rig.root.userData.burnLastPos = {
        x: u.position.x,
        z: u.position.z,
        t: now,
      };
      tickBurnedRisen(u.rig.root, dt, t, {
        x: u.position.x,
        y: u.position.y,
        z: u.position.z,
        vx,
        vz,
        speed,
        facing: u.facing,
      });
    }
  }

  private beginFizzle(u: MinionUnit): void {
    u.fizzling = true;
    u.fizzleT = 0;
  }

  private disposePresence(u: MinionUnit): void {
    if (!u.presence) return;
    disposeMinionSpawnPresence(u.presence);
    u.presence = null;
  }

  private disposeUnit(u: MinionUnit): void {
    this.forget(u.id);
    this.disposePresence(u);
    if (u.shockVfxT > 0 || u.rig.root.userData.shockedDressed) {
      disposeShockedRisen(u.rig.root);
      u.shockVfxT = 0;
    }
    if (u.burning || u.rig.root.userData.burnedDressed) {
      disposeBurnedRisen(u.rig.root);
      u.burnVfxT = 0;
      u.burning = false;
    }
    // Phoenix ash only after full Dead anim + corpse removal
    if (u.phoenixPending) {
      u.phoenixPending = false;
      this.onGraveCorpseDone?.({
        x: u.position.x,
        y: u.position.y,
        z: u.position.z,
        owner: u.owner,
        facing: u.facing,
      });
    }
    this.root.remove(u.rig.root);
    u.rig.dispose();
  }

  private async acquireLoadSlot(): Promise<void> {
    const max = FEEL.maxConcurrentSummonLoads;
    if (this.loadSlots < max) {
      this.loadSlots += 1;
      return;
    }
    await new Promise<void>((resolve) => {
      this.loadWait.push(resolve);
    });
    this.loadSlots += 1;
  }

  private releaseLoadSlot(): void {
    this.loadSlots = Math.max(0, this.loadSlots - 1);
    const next = this.loadWait.shift();
    if (next) next();
  }

  private rebuildTethers(targets: {
    player: THREE.Vector3;
    enemy: THREE.Vector3;
  }): void {
    this.clearTethers();
    for (const u of this.units) {
      if (u.source !== 'ritual' || u.fizzling || u.age < FEEL.summonSustainGrace) {
        continue;
      }
      const ownerPos = u.owner === 'player' ? targets.player : targets.enemy;
      const geo = new THREE.BufferGeometry().setFromPoints([
        ownerPos.clone().add(new THREE.Vector3(0, 1.2, 0)),
        u.position.clone().add(new THREE.Vector3(0, 1.0, 0)),
      ]);
      const mat = new THREE.LineBasicMaterial({
        color: u.owner === 'player' ? 0x4a9eff : 0xff4a6c,
        transparent: true,
        opacity: 0.45,
      });
      const line = new THREE.Line(geo, mat);
      this.root.add(line);
      this.tetherLines.push(line);
    }
  }

  private clearTethers(): void {
    for (const line of this.tetherLines) {
      this.root.remove(line);
      line.geometry.dispose();
      (line.material as THREE.Material).dispose();
    }
    this.tetherLines = [];
  }
}

function uDead(u: MinionUnit): boolean {
  return u.fizzling || u.dying || u.hp <= 0;
}
