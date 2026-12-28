import * as THREE from 'three';
import type { ClassDef } from '../ability/AbilityCatalog';
import type { AbilityRuntime } from '../ability/AbilityRuntime';
import type { FieldZoneSystem } from './FieldZoneSystem';
import type { GraveStone, RisenPill } from '../ability/abilityTypes';
import { detectPhoenix } from './interplay/detect';
import { INTERPLAY } from './interplay/balance';
import {
  graveCountFromFrac,
  resolveSpellPropUrl,
  type GraveSpell,
} from '../ability/spellTypes';
import {
  dressBurningTombstone,
  fitGravePropToScorchedSize,
  SMOLDER_STONE_H,
  SMOLDER_STONE_W,
  smolderRisePlume,
  tickBurningTombstone,
} from './smolderGrave';
import {
  attachShockField,
  disposeShockedRisen,
  dressShockedGravestone,
  fireShockFieldPulse,
  shockedFuseBurst,
  tickShockedStone,
  tickShockField,
} from './shockedDead';
import type { MinionDamageBus } from '../summon/minionDamageBus';
import { makeRisenId } from '../summon/minionIds';
import type { MinionRuntime } from '../summon/minionRuntime';
import { disposeDirtMound, frontOfPlant, makeDirtMound } from '../summon/minionPresence';
import { MINION_ROLES } from '../summon/minionRoles';
import type { MinionUnitRef } from '../summon/minionTypes';
import type { SummonOwner } from '../summon/summonPolicy';
import { getSummonFighterDef } from '../summon/summonManifest';
import { punchyBurst } from './vfx/PunchyVfx';
import { beginAshAriseClods } from './phoenixAsh';

const RISEN_TTL = 14;
/** Base melee chip; scaled by zombie role dmgMult at spawn. */
const RISEN_ATK_DMG = 2.2;

/** Shared board + FrameSit peers (deck summons + opposite grave). */
export interface GraveBoardPeers {
  owner: SummonOwner;
  deckLiving: () => number;
  deckReserved: () => number;
  /** Foe minions for brain target pick (deck + peer risen). Built once by wire. */
  foeUnits: () => readonly MinionUnitRef[];
}

/**
 * Death gravestones — stones/miasma/phoenix tags only.
 * Combat units: MinionRuntime.spawnGrave.
 */
/**
 * Phoenix re-rise is always fire-born — body burn cloak must re-dress.
 * (Ash pile → delay → spawn with pendingBurn, not a clean non-burned zombie.)
 */
export const PHOENIX_RISE_PENDING_BURN = true as const;

type PendingPhoenix = {
  pos: THREE.Vector3;
  /** Corpse facing — ash oblong long axis matches body lay. */
  facing: number;
  /**
   * await_corpse — Dead anim playing, no ash yet.
   * ash_hold — pile alone on stage; then rise.
   */
  stage: 'await_corpse' | 'ash_hold';
  delay: number;
  moveSpeed: number;
  attackDmg: number;
  ttl: number;
  /** Always true for phoenix — fire-risen stays fire-risen after ash. */
  pendingBurn: true;
  /** Ash mesh while pile is live (for clod bursts on re-rise). */
  ashMesh?: THREE.Object3D | null;
};

export class GraveSystem {
  private stones: GraveStone[] = [];
  private pendingPhoenix: PendingPhoenix[] = [];
  /** Bumped on clear — aborts in-flight zombie GLB loads. */
  private spawnGen = 0;
  private readonly rt: AbilityRuntime;
  private readonly zones: FieldZoneSystem;
  /** Peer caster zones (FieldWorld) for phoenix / fire DoT union. */
  private worldZones: (() => import('./interplay/types').ZoneSnap[]) | null =
    null;
  private boardPeers: GraveBoardPeers | null = null;
  private runtime: MinionRuntime | null = null;

  constructor(rt: AbilityRuntime, zones: FieldZoneSystem) {
    this.rt = rt;
    this.zones = zones;
  }

  /** ARCH-018: peer zone snaps from FieldWorld (not partner pointer). */
  wireWorldZones(
    fn: () => import('./interplay/types').ZoneSnap[]
  ): void {
    this.worldZones = fn;
  }

  /** Shared board budget + foe unit query for minion brain. */
  wireBoardPeers(peers: GraveBoardPeers | null): void {
    this.boardPeers = peers;
  }

  /** Cross-host unit damage (deck + both graves). */
  setDamageBus(_bus: MinionDamageBus | null): void {
    // Combat damage is MinionRuntime-only; bus registration is on runtime.
  }

  setRuntime(rt: MinionRuntime | null): void {
    this.runtime = rt;
  }

  /**
   * HP chip by unit id — delegates to MinionRuntime (sole storage).
   */
  damageUnit(id: string, damage: number): boolean {
    return this.runtime?.damageUnit(id, damage) ?? false;
  }

  get busy(): boolean {
    return this.stones.some((s) => !s.done);
  }

  /** @deprecated Risen list removed — combat units live in MinionRuntime. */
  get risenList(): readonly RisenPill[] {
    return [];
  }

  /** Living grave-source minions for this caster (board / HUD). */
  livingRisenCount(): number {
    const owner = this.boardPeers?.owner ?? 'player';
    return this.runtime?.countBySource(owner, 'grave') ?? 0;
  }

  /** Unit refs for peer FrameSit (grave-source only). */
  unitRefs(): MinionUnitRef[] {
    const owner = this.boardPeers?.owner ?? 'player';
    if (!this.runtime) return [];
    return this.runtime
      .getAll()
      .filter(
        (u) =>
          u.owner === owner &&
          u.source === 'grave' &&
          !u.fizzling &&
          !u.dying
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

  private canRise(): boolean {
    const owner = this.boardPeers?.owner ?? 'player';
    return this.runtime?.canSpawn(owner) ?? false;
  }

  clear(): void {
    this.spawnGen += 1;
    for (const s of this.stones) {
      if (s.mound) disposeDirtMound(s.mound, this.rt.root);
      this.rt.dispose(s.mesh);
    }
    this.stones = [];
    // Units cleared via MatchReset → minionRuntime.clear()
    this.pendingPhoenix = [];
  }

  /**
   * Death+Void black hole: eat standing stones into the singularity.
   * Returns how many stones were consumed.
   */
  consumeStonesNear(x: number, z: number, radius: number): number {
    let n = 0;
    const still: typeof this.stones = [];
    for (const s of this.stones) {
      if (s.done) continue;
      const d = Math.hypot(s.pos.x - x, s.pos.z - z);
      if (d <= radius) {
        if (s.mound) disposeDirtMound(s.mound, this.rt.root);
        this.rt.dispose(s.mesh);
        n++;
      } else {
        still.push(s);
      }
    }
    this.stones = still;
    return n;
  }

  /** Burst ignite all grave minions inside a death miasma (smolder apply). */
  igniteRisenInDeath(deathId: number, burst: number): number {
    const death = this.zones.getZone(deathId);
    if (!death || death.kind !== 'death' || !this.runtime) return 0;
    const owner = this.boardPeers?.owner ?? 'player';
    let n = 0;
    for (const u of this.runtime.getAll()) {
      if (u.owner !== owner || u.source !== 'grave' || u.fizzling || u.dying) {
        continue;
      }
      if (u.position.distanceTo(death.pos) > death.radius) continue;
      u.hp = Math.max(0.5, u.hp - burst);
      this.runtime.applyTag(u.id, 'burn');
      u.burnGrace = Math.max(u.burnGrace, INTERPLAY.risenBurnGraceSec);
      n++;
      smolderRisePlume(
        this.rt.root,
        { x: u.position.x, y: u.position.y + 0.35, z: u.position.z },
        { phoenix: false }
      );
    }
    return n;
  }

  tagShock(risenId: number, stun: number): void {
    this.applyShockToUnitId(makeRisenId(risenId), stun);
  }

  /**
   * Volume tag for Electric+Death — grave units, mid-rise stones, fuse burst.
   */
  tagShockVolume(
    x: number,
    z: number,
    radius: number,
    stun: number
  ): boolean {
    let hit = false;
    const owner = this.boardPeers?.owner ?? 'player';
    if (this.runtime) {
      for (const u of this.runtime.getAll()) {
        if (u.owner !== owner || u.source !== 'grave' || u.fizzling) continue;
        if (Math.hypot(u.position.x - x, u.position.z - z) > radius + 0.6) {
          continue;
        }
        this.applyShockToUnitId(u.id, stun);
        hit = true;
      }
    }
    for (const s of this.stones) {
      if (s.done) continue;
      if (Math.hypot(s.pos.x - x, s.pos.z - z) > radius + 0.6) continue;
      s.pendingShockStun = Math.max(s.pendingShockStun ?? 0, stun);
      this.electrifyStone(s);
      hit = true;
    }
    const deathHit = this.zones.list.some(
      (zn) =>
        zn.kind === 'death' &&
        Math.hypot(zn.pos.x - x, zn.pos.z - z) <= zn.radius + radius * 0.35
    );
    if (deathHit && !hit) {
      shockedFuseBurst(
        this.rt.root,
        { x, y: this.rt.floorY(x, z) ?? 0, z },
        1.25
      );
      hit = true;
    }
    return hit;
  }

  /** Shock a living unit by id — dress/tick owned by MinionRuntime.applyTag. */
  private applyShockToUnitId(id: string, stun: number): void {
    if (!this.runtime) return;
    const u = this.runtime.getAll().find((x) => x.id === id);
    if (!u) return;
    const first = u.shockStun <= 0 && u.shockVfxT <= 0;
    this.runtime.applyTag(id, 'shock', { stun });
    if (first && u.rig.hasClip('Electrocution')) {
      u.rig.applyClip({
        key: 'Electrocution',
        loop: false,
        blend: 0.08,
        oneShot: true,
        timeScale: 1,
      });
      u.animHold = Math.max(u.animHold, Math.min(0.85, Math.max(stun, 0.35)));
    }
  }

  /** Struck gravestone: fal reskin + micro-stun field. */
  private electrifyStone(s: GraveStone): void {
    s.mesh.userData.shockFeetY = s.pos.y;
    dressShockedGravestone(s.mesh);
    attachShockField(this.rt.root, s.mesh, {
      x: s.pos.x,
      y: s.pos.y,
      z: s.pos.z,
    });
    shockedFuseBurst(this.rt.root, { x: s.pos.x, y: s.pos.y, z: s.pos.z }, 1.3);
  }

  private shockPulseCbs(): import('./shockedDead').ShockPulseCbs | null {
    if (!this.rt.cbs) return null;
    const cbs = this.rt.cbs;
    return {
      // Caster-centric: "enemy" is the foe of this ability system
      foePos: () => cbs.foePos(),
      onStunFoe: (sec) =>
        cbs.onFoeBodyLock({ kind: 'stun', duration: sec }),
    };
  }

  /**
   * @param castTarget World aim (reticle) — stones plant here, not on the rival.
   */
  spawn(def: ClassDef, castTarget: THREE.Vector3, frac = 1): boolean {
    if (!this.rt.cbs) return false;
    if (def.spell.system !== 'grave') return false;
    if (this.stones.some((s) => !s.done)) return false;

    const spell = def.spell as GraveSpell;
    const count = graveCountFromFrac(frac);
    const ep = this.rt.cbs.foePos();
    const mid = castTarget.clone();
    this.rt.snapFloor(mid);

    const prop = resolveSpellPropUrl(spell);
    const spacing = 1.35;
    // Fan stones along aim→foe so multi-graves read toward the fight
    const faceX = ep.x - mid.x;
    const faceZ = ep.z - mid.z;
    const baseAngle =
      faceX * faceX + faceZ * faceZ > 1e-6
        ? Math.atan2(faceX, faceZ)
        : 0;

    for (let i = 0; i < count; i++) {
      const offset = (i - (count - 1) / 2) * spacing;
      const pos = mid.clone();
      // Lateral offset perpendicular to face dir
      pos.x += Math.cos(baseAngle) * offset;
      pos.z -= Math.sin(baseAngle) * offset;
      this.rt.snapFloor(pos);

      const group = new THREE.Group();
      group.position.copy(pos);
      // Face the foe so stone width is perpendicular to crawl axis
      group.rotation.y = baseAngle;
      // Fallback matches scorched face card size (SMOLDER_STONE_*)
      const fallback = new THREE.Mesh(
        new THREE.BoxGeometry(
          SMOLDER_STONE_W * 0.72,
          SMOLDER_STONE_H * 0.92,
          0.28
        ),
        new THREE.MeshStandardMaterial({
          color: def.color,
          emissive: def.color,
          emissiveIntensity: 0.3,
        })
      );
      fallback.position.y = SMOLDER_STONE_H * 0.46;
      group.add(fallback);
      if (prop) {
        // Attach at unit width then fit height to scorched face size
        void this.rt.attachProp(group, prop, SMOLDER_STONE_W).then(() => {
          if (fallback.parent) {
            group.remove(fallback);
            fallback.geometry.dispose();
            (fallback.material as THREE.Material).dispose();
          }
          fitGravePropToScorchedSize(group);
        });
      }
      this.rt.root.add(group);

      // Body-shaped dirt in FRONT of stone — visible whole rise delay
      const front = frontOfPlant(pos.x, pos.z, baseAngle);
      const mound = makeDirtMound(0x6b5344, baseAngle);
      mound.position.set(front.x, pos.y, front.z);
      this.rt.snapFloor(mound.position);
      this.rt.root.add(mound);

      this.stones.push({
        mesh: group,
        pos: pos.clone(),
        riseIn: spell.riseDelay,
        done: false,
        faceYaw: baseAngle,
        mound,
      });
    }

    const miasmaR = spell.zoneRadius;
    const mR = miasmaR * (0.7 + count * 0.15);
    // Anchor only — no flat purple footprint disc (plumes read the zone)
    const miasma = new THREE.Group();
    miasma.name = 'death-miasma';
    miasma.position.copy(mid);
    miasma.position.y += 0.04;
    this.rt.root.add(miasma);
    // Short cloud: only cover channel + rise, not a sticky field after zombies walk
    const deathZ = this.zones.push({
      kind: 'death',
      pos: mid.clone(),
      radius: mR,
      ttl: spell.riseDelay + 1.25,
      mesh: miasma,
    });
    const deathZoneId = deathZ.id;
    // lazy import loop to avoid circular weight
    void import('./vfx/PunchyVfx').then(({ PunchyLoop }) => {
      // If zone TTL'd before import resolved, do NOT attach an orphan cloud
      const live = this.zones.getZone(deathZoneId);
      if (!live || live.mesh !== miasma || !miasma.parent) return;
      const loop = new PunchyLoop({
        radius: mR,
        plume: 'miasma',
        fleck: 'curse_mote',
        plumeColor: 0x8866aa,
        fleckColor: 0xcc66ff,
        plumeCap: 26,
        fleckCap: 12,
        spawnEvery: 0.07,
        eruptEvery: 1.0,
        lift: 1.1,
        plumeSize: [1.0, 2.1],
        groundPlates: false,
        eruptRing: false,
      });
      loop.attach(miasma);
      live.loopVfx = loop;
    });
    punchyBurst(this.rt.root, {
      x: mid.x,
      y: mid.y,
      z: mid.z,
      radius: mR,
      plume: 'miasma',
      fleck: 'curse_mote',
      plumeColor: 0x9977bb,
      fleckColor: 0xdd88ff,
      power: 0.95 + count * 0.15,
      lift: 1.5,
      ring: false,
      flash: false,
    });

    this.rt.cbs.toast(
      count === 1 ? 'Gravestone' : `${count} Gravestones`
    );
    return true;
  }

  tick(dt: number): void {
    this.tickStones(dt);
    // Combat units tick in MinionRuntime (SummonSystem.update → runtime.tick)
    this.tickPendingPhoenix(dt);
  }

  private tickStones(dt: number): void {
    if (!this.rt.cbs) return;
    const still: GraveStone[] = [];
    const t = performance.now() * 0.001;
    const pulseCbs = this.shockPulseCbs();
    for (const g of this.stones) {
      if (g.done) continue;
      g.riseIn -= dt;
      g.mesh.position.y += dt * 0.15;
      // Keep shock field at rising stone feet
      if (g.pendingShockStun && g.pendingShockStun > 0) {
        g.mesh.userData.shockFeetY = g.mesh.position.y;
        tickShockedStone(g.mesh, dt, t);
        if (pulseCbs && tickShockField(g.mesh, dt, t)) {
          fireShockFieldPulse(
            this.rt.root,
            g.pos.x,
            g.mesh.position.y,
            g.pos.z,
            pulseCbs
          );
        }
      }
      // Scorched fal face while stone sits in fire / ash / smolder miasma
      if (this.stoneIsOnFire(g)) {
        dressBurningTombstone(g.mesh);
        tickBurningTombstone(g.mesh, dt, t);
      }
      if (g.riseIn > 0) {
        still.push(g);
        continue;
      }
      // Rise time done — keep stone + mound through GLB load.
      // Spawn on mound (in front of stone); head toward stone on Arise.
      g.done = true;
      const pendingShock = g.pendingShockStun ?? 0;
      // Fire/smolder on stone → body fire cloak when mesh lands (was tomb-only)
      const pendingBurn = this.stoneIsOnFire(g);
      const faceYaw = g.faceYaw ?? 0;
      const front = frontOfPlant(g.pos.x, g.pos.z, faceYaw);
      const spawnPos = new THREE.Vector3(front.x, g.pos.y, front.z);
      this.rt.snapFloor(spawnPos);
      const zRole = MINION_ROLES.zombie;
      void this.spawnRisenWithPresence(
        spawnPos,
        {
          moveSpeed: zRole.moveSpeed,
          attackDmg: RISEN_ATK_DMG * zRole.dmgMult,
          ttl: RISEN_TTL,
          phoenixUsed: false,
        },
        pendingShock,
        g.mesh,
        g.mound ?? null,
        // Head toward foe (feet toward stone) — matches card presence
        faceYaw,
        pendingBurn
      );
      g.mound = undefined;
    }
    this.stones = still;
  }

  /** True when a standing stone overlaps local or peer fire/ash/smolder. */
  private stoneIsOnFire(g: GraveStone): boolean {
    const inLocal = this.zones.list.some((z) => {
      if (z.kind !== 'fire' && z.kind !== 'ash' && !(z.kind === 'death' && z.smoldering))
        return false;
      return g.pos.distanceTo(z.pos) <= z.radius + 0.55;
    });
    if (inLocal) return true;
    const peer = this.worldZones?.() ?? [];
    for (const z of peer) {
      if (z.kind !== 'fire' && z.kind !== 'ash' && !(z.kind === 'death' && z.smoldering))
        continue;
      if (Math.hypot(g.pos.x - z.x, g.pos.z - z.z) <= z.radius + 0.55) return true;
    }
    return false;
  }

  private spawnRisenPill(
    pos: THREE.Vector3,
    mods: {
      moveSpeed: number;
      attackDmg: number;
      ttl: number;
      phoenixUsed: boolean;
    },
    pendingShockStun = 0,
    pendingBurn = false,
    fromAsh = false
  ): void {
    if (!this.canRise()) return;
    let faceYaw = 0;
    if (this.rt.cbs) {
      const ep = this.rt.cbs.foePos();
      const dx = ep.x - pos.x;
      const dz = ep.z - pos.z;
      if (dx * dx + dz * dz > 1e-6) faceYaw = Math.atan2(dx, dz);
    }
    void this.spawnRisenWithPresence(
      pos,
      mods,
      pendingShockStun,
      null,
      null,
      faceYaw,
      pendingBurn,
      fromAsh
    );
  }

  /**
   * Hand off stone/mound into MinionRuntime.spawnGrave — single combat host.
   */
  private async spawnRisenWithPresence(
    pos: THREE.Vector3,
    mods: {
      moveSpeed: number;
      attackDmg: number;
      ttl: number;
      phoenixUsed: boolean;
    },
    pendingShockStun: number,
    stoneMesh: THREE.Object3D | null,
    existingMound: THREE.Object3D | null,
    ariseFacing: number,
    pendingBurn = false,
    fromAsh = false
  ): Promise<void> {
    const disposeProps = (): void => {
      if (existingMound) disposeDirtMound(existingMound, this.rt.root);
      if (stoneMesh) {
        disposeShockedRisen(stoneMesh);
        stoneMesh.removeFromParent();
        this.rt.dispose(stoneMesh);
      }
    };
    if (!this.rt.cbs || !this.runtime) {
      disposeProps();
      return;
    }
    if (!this.canRise()) {
      disposeProps();
      return;
    }
    const def = getSummonFighterDef('zombie');
    if (!def) {
      disposeProps();
      return;
    }
    const owner = this.boardPeers?.owner ?? 'player';
    const gen = this.spawnGen;
    const u = await this.runtime.spawnGrave({
      owner,
      position: pos.clone(),
      faceYaw: ariseFacing,
      moveSpeed: mods.moveSpeed,
      attackDmg: mods.attackDmg,
      ttl: mods.ttl,
      phoenixUsed: mods.phoenixUsed,
      pendingShockStun,
      pendingBurn,
      fromAsh,
      stone: stoneMesh,
      mound: existingMound,
      modelDef: def,
      disposeStone: (s) => {
        disposeShockedRisen(s);
        s.removeFromParent();
      },
    });
    if (gen !== this.spawnGen) return;
    // pending shock/burn dressed inside runtime.spawnGrave via applyTag
    if (u) {
      this.expireDeathMiasmaNear(pos.x, pos.z, 6);
      this.rt.cbs?.toast(mods.phoenixUsed ? 'Phoenix fail!' : 'The grave rises');
      if (pendingBurn) {
        smolderRisePlume(
          this.rt.root,
          { x: pos.x, y: pos.y + 0.35, z: pos.z },
          { phoenix: mods.phoenixUsed }
        );
      }
    }
  }

  /** Cap death-zone TTL so miasma PunchyLoop cannot linger after rise. */
  private expireDeathMiasmaNear(x: number, z: number, radius: number): void {
    for (const z0 of this.zones.list) {
      if (z0.kind !== 'death') continue;
      if (Math.hypot(z0.pos.x - x, z0.pos.z - z) > radius) continue;
      z0.ttl = Math.min(z0.ttl, 0.55);
    }
  }

  /**
   * Death frame: detect phoenix intent only. No ash yet —
   * wait for full Dead anim + corpse dispose (`notifyPhoenixCorpseSettled`).
   * @returns true if phoenix was queued
   */
  trySchedulePhoenix(
    pos: THREE.Vector3,
    phoenixUsed: boolean,
    burning: boolean,
    facing = 0
  ): boolean {
    const zones = [
      ...this.zones.list.map((z) => ({
        id: z.id,
        kind: z.kind as import('./interplay/types').ZoneKind,
        x: z.pos.x,
        z: z.pos.z,
        y: z.pos.y,
        radius: z.radius,
      })),
      ...(this.worldZones?.() ?? []),
    ];
    const peerFire = this.worldZones?.() ?? [];
    let isBurning = burning;
    if (this.zones.firePatchDpsAtUnion(pos.x, pos.z, peerFire) > 0) {
      isBurning = true;
    }
    const ph = detectPhoenix(pos.x, pos.z, phoenixUsed, isBurning, zones);
    if (!ph || ph.kind !== 'phoenix_fail') return false;
    const zRole = MINION_ROLES.zombie;
    this.pendingPhoenix.push({
      pos: pos.clone(),
      facing,
      stage: 'await_corpse',
      // Failsafe if corpse callback never fires
      delay: 8,
      moveSpeed: zRole.moveSpeed * INTERPLAY.phoenixSpeedMult,
      attackDmg: RISEN_ATK_DMG * zRole.dmgMult * INTERPLAY.phoenixDmgMult,
      ttl: RISEN_TTL * INTERPLAY.phoenixTtlMult,
      pendingBurn: PHOENIX_RISE_PENDING_BURN,
    });
    return true;
  }

  /** Clear phoenix ash piles near a point (after from-ash arise completes). */
  clearAshNear(pos: THREE.Vector3, radius = 1.8): number {
    return this.zones.clearAshNear(pos, radius);
  }

  /**
   * Corpse removed after Dead anim — ash appears, then hold, then rise.
   */
  notifyPhoenixCorpseSettled(pos: THREE.Vector3, facing?: number): void {
    let best: PendingPhoenix | null = null;
    let bestD = 2.5;
    for (const p of this.pendingPhoenix) {
      if (p.stage !== 'await_corpse') continue;
      const d = Math.hypot(p.pos.x - pos.x, p.pos.z - pos.z);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    if (!best) {
      // No prior intent (shouldn't happen) — still allow ash→rise if detect ok
      return;
    }
    best.stage = 'ash_hold';
    best.pos.copy(pos);
    if (facing != null) best.facing = facing;
    best.delay =
      INTERPLAY.phoenixAshHoldSec ?? INTERPLAY.phoenixRiseDelaySec;
    const zone = this.zones.spawnPhoenixAshPile(pos, best.facing);
    best.ashMesh = zone.mesh ?? null;
  }

  private tickPendingPhoenix(dt: number): void {
    if (this.pendingPhoenix.length === 0) return;
    const still: PendingPhoenix[] = [];
    for (const p of this.pendingPhoenix) {
      p.delay -= dt;
      if (p.delay > 0) {
        still.push(p);
        continue;
      }
      if (p.stage === 'await_corpse') {
        // Failsafe: corpse never settled — force ash then short hold
        p.stage = 'ash_hold';
        p.delay =
          INTERPLAY.phoenixAshHoldSec ?? INTERPLAY.phoenixRiseDelaySec;
        const zone = this.zones.spawnPhoenixAshPile(p.pos, p.facing);
        p.ashMesh = zone.mesh ?? null;
        still.push(p);
        continue;
      }
      // ash_hold done → climb out of ash (pile stays until arise ends)
      if (p.ashMesh) {
        beginAshAriseClods(p.ashMesh, 12);
      }
      this.spawnRisenPill(
        p.pos,
        {
          moveSpeed: p.moveSpeed,
          attackDmg: p.attackDmg,
          ttl: p.ttl,
          phoenixUsed: true,
        },
        0,
        p.pendingBurn,
        true // fromAsh — no tombstone / dirt
      );
    }
    this.pendingPhoenix = still;
  }
}
