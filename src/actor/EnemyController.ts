import * as THREE from 'three';
import type { CombatEvent } from '../combat/CombatEvents';
import type { SummonDef } from '../data/deck';
import { FEEL } from '../data/feel';
import type {
  AbilityCallbacks,
  ClassAbilitySystem,
  MageClass,
} from '../ability/ClassAbilitySystem';
import { getClassDef } from '../ability/AbilityCatalog';
import {
  channelManaCost,
  channelSeconds,
  type SpellSystemId,
} from '../ability/spellTypes';
import type { PoolWall } from '../field/poolWall';
import type { RitualSystem } from '../ritual/RitualSystem';
import { getSummonFighterDef } from '../summon/summonManifest';
import type { SummonSystem } from '../summon/SummonSystem';
import { CharacterRig } from '../model/CharacterRig';
import {
  getFighterDef,
  type FighterSlug,
} from '../model/fighterRegistry';
import type { DungeonMap } from '../world/dungeonTypes';
import { emptyMoveIntent } from './MoveIntent';
import { driveLocoVisual } from './driveLocoVisual';
import { EnemyLocomotion } from './EnemyLocomotion';
import { FighterBody } from './FighterBody';
import type { BodyLockRequest } from './BodyLock';
import { pickEnemyAim } from './enemyAim';
import { decideEnemyBrain, type EnemyAbilitySlotSit } from './enemyBrain';
import { ENEMY_CADENCE, ENEMY_RANGE } from './enemyRanges';
import type { Combatant } from '../match/Combatant';
import type { WardChannel } from '../combat/WardChannel';

export interface EnemyControllerOpts {
  dungeon: DungeonMap;
  rituals: RitualSystem;
  enemyRituals: RitualSystem;
  summons: SummonSystem;
  deck: SummonDef[];
  /** Visual model; defaults to mumu (rival). */
  modelSlug?: FighterSlug;
  /** Dual class loadout from char select (Q / E). */
  loadout?: [MageClass, MageClass];
  /** Ritual circle radius mult from rival gear (Anchor Boots etc). */
  ritualRadiusMult?: number;
  /** Shared class-ability system (caster roles flipped in callbacks). */
  abilities?: ClassAbilitySystem;
  /** @deprecated use loadout[0] */
  abilityClass?: MageClass;
}

/**
 * Rival AI: combat + glue. Locomotion is FighterBody + EnemyLocomotion
 * (path, stuck, jump-up/down). No second physics implementation here.
 */
export class EnemyController {
  readonly root = new THREE.Group();
  private readonly body: FighterBody;
  private readonly loco: EnemyLocomotion;

  private mesh: THREE.Mesh;
  private ring: THREE.Mesh;
  private visual: CharacterRig | null = null;
  private modelSlug: FighterSlug;
  /** Q / E classes from char select. */
  private loadout: [MageClass, MageClass];
  private ritualRadiusMult = 1;
  private visualLoadGen = 0;
  private enemyRituals: RitualSystem;
  private summons: SummonSystem;
  private deck: SummonDef[];
  private abilities: ClassAbilitySystem | null = null;
  private abilityCbs: AbilityCallbacks | null = null;
  /** Hold channel until this fraction then release. */
  private abilityChannelTargetFrac = 0.85;
  private abilityChannelTimer = 0;
  private abilityChannelMax = 0;
  /**
   * When false, skip combat AI — idle as a stationary practice target.
   * Still takes damage / knock / body locks; still faces the player.
   */
  private brainEnabled = true;

  /** World feet position (shared body). */
  get position(): THREE.Vector3 {
    return this.body.position;
  }

  get facing(): number {
    return this.body.facing;
  }
  set facing(v: number) {
    this.body.facing = v;
  }

  get fighterBody(): FighterBody {
    return this.body;
  }

  /** Crowd-control lock (stun / void fall loop). */
  applyBodyLock(req: BodyLockRequest): void {
    this.body.applyLock(req);
    this.sync();
  }

  /** Integrate body without AI (active BodyLock). */
  tickPhysicsOnly(dt: number): void {
    this.body.update(dt, emptyMoveIntent());
    this.sync();
  }

  private meleeCd = 0;
  private ritualCd = 4;
  private windup = 0;
  /** External move mult (status haste/slow). */
  private moveSpeedMult = 1;
  /** Attack one-shot latch (mirrors player attackTimer). Gameplay-owned. */
  private attackTimer = 0;

  constructor(opts: EnemyControllerOpts) {
    this.body = new FighterBody({
      dungeon: opts.dungeon,
      voidRespawn: 'opponent',
    });
    this.loco = new EnemyLocomotion(this.body, opts.dungeon);
    this.enemyRituals = opts.enemyRituals;
    this.summons = opts.summons;
    this.deck = opts.deck;
    this.modelSlug = opts.modelSlug ?? 'mumu';
    this.loadout = opts.loadout ?? [
      opts.abilityClass ?? 'fire',
      opts.abilityClass === 'electric' ? 'fire' : 'electric',
    ];
    this.ritualRadiusMult = opts.ritualRadiusMult ?? 1;
    this.abilities = opts.abilities ?? null;
    void opts.rituals; // available for future aggro on player circles

    this.root.name = 'enemy-ai';
    this.mesh = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.35, 0.9, 4, 8),
      new THREE.MeshStandardMaterial({
        color: 0xa04050,
        roughness: 0.65,
        metalness: 0.1,
        emissive: 0x400018,
        emissiveIntensity: 0.25,
      })
    );
    this.mesh.position.y = 0.9;
    this.mesh.castShadow = true;
    this.root.add(this.mesh);

    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.7, 24),
      new THREE.MeshBasicMaterial({
        color: 0xff4a6c,
        transparent: true,
        opacity: 0.5,
        side: THREE.DoubleSide,
      })
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.04;
    this.root.add(this.ring);

    void this.loadVisual();
  }

  /** Load playable rival mesh (capsule remains until ready). */
  private async loadVisual(): Promise<void> {
    const gen = ++this.visualLoadGen;
    const slug = this.modelSlug;
    const def = getFighterDef(slug);
    if (!def) {
      console.warn('enemy model missing from catalog', slug);
      return;
    }
    const rig = new CharacterRig(def);
    try {
      await rig.load(def);
    } catch (err) {
      console.warn('enemy model load failed', err);
      rig.dispose();
      return;
    }
    if (gen !== this.visualLoadGen) {
      rig.dispose();
      return;
    }
    if (this.visual) {
      this.root.remove(this.visual.root);
      this.visual.dispose();
    }
    this.visual = rig;
    this.body.setClipDurationProvider(
      (key) => rig.clipDuration(key as never) || 0
    );
    this.mesh.visible = false;
    this.root.add(rig.root);
    rig.play('Idle');
    this.sync();
  }

  get model(): FighterSlug {
    return this.modelSlug;
  }

  get primaryClass(): MageClass {
    return this.loadout[0];
  }

  get classLoadout(): readonly [MageClass, MageClass] {
    return this.loadout;
  }

  /** Swap rival mesh (char select / soft re-apply). */
  setModel(slug: FighterSlug): void {
    if (slug === this.modelSlug && this.visual?.isLoaded) return;
    this.modelSlug = slug;
    void this.loadVisual();
  }

  /** Char-select dual loadout — Q/E class abilities. */
  setLoadout(q: MageClass, e: MageClass): void {
    this.loadout = [q, e];
    this.abilities?.setLoadout(0, q);
    this.abilities?.setLoadout(1, e);
  }

  /** Wire rival ClassAbilitySystem + caster-flipped callbacks. */
  setAbilities(sys: ClassAbilitySystem, cbs: AbilityCallbacks): void {
    this.abilities = sys;
    this.abilityCbs = cbs;
    sys.setLoadout(0, this.loadout[0]);
    sys.setLoadout(1, this.loadout[1]);
  }

  setRitualRadiusMult(m: number): void {
    this.ritualRadiusMult = m > 0 ? m : 1;
  }

  /**
   * Rival combat AI. Off = idle practice dummy (no chase / cast / melee).
   * Cancels open channels when disabled.
   */
  setBrainEnabled(on: boolean): void {
    if (this.brainEnabled === on) return;
    this.brainEnabled = on;
    if (!on) {
      this.abilities?.cancelChannel();
      this.abilityChannelTimer = 0;
      this.windup = 0;
      this.loco.resetPath();
      const ward = this.combatResources.ward;
      const pool = this.combatResources.enemyPool;
      if (ward?.isChanneling && pool) ward.release(pool);
    }
  }

  isBrainEnabled(): boolean {
    return this.brainEnabled;
  }

  /** @deprecated use setLoadout */
  setAbilityClass(cls: MageClass): void {
    this.loadout[0] = cls;
    this.abilities?.setLoadout(0, cls);
  }

  setDungeon(d: DungeonMap): void {
    this.loco.setDungeon(d);
  }

  place(dungeon: DungeonMap): void {
    this.loco.setDungeon(dungeon);
    this.body.respawnAt(dungeon.opponentSpawn, dungeon.opponentFacing);
    this.loco.resetPath();
    this.sync();
  }

  get aimPoint(): THREE.Vector3 {
    return new THREE.Vector3(
      this.position.x,
      this.position.y + 1.0,
      this.position.z
    );
  }

  flashHit(): void {
    const mat = this.mesh.material as THREE.MeshStandardMaterial;
    const prev = mat.emissiveIntensity;
    mat.emissiveIntensity = 1.2;
    setTimeout(() => {
      mat.emissiveIntensity = prev;
    }, 80);
  }

  /**
   * ARCH-012: shared driveLocoVisual (player parity). Windup freezes Attack.
   */
  tickVisual(dt: number): void {
    if (!this.visual?.isLoaded) return;
    const b = this.body;
    const hSpeed = Math.hypot(b.velocity.x, b.velocity.z);
    const hasMove = this.loco.moving && hSpeed > 0.12;
    driveLocoVisual({
      body: b,
      rig: this.visual,
      dt,
      hasMove,
      hSpeed,
      attacking: this.attackTimer > 0,
      casting: b.isCasting,
      holdAttackPose: this.windup > 0,
    });
  }

  /**
   * ARCH-012: body-level knock away from world point (melee).
   */
  applyKnockback(from: THREE.Vector3, strength = 3.8): void {
    this.body.knockAwayFrom(from.x, from.z, strength);
  }

  /**
   * Cancel in-progress combat so blast knock/fling owns the body.
   * Clears melee latch, ability windup, and class channel.
   */
  interruptCombat(): void {
    this.attackTimer = 0;
    this.windup = 0;
    this.abilityChannelTimer = 0;
    this.abilities?.cancelChannel();
  }

  /** Detonate / ability blast: cancel actions then loft. */
  applyBlastFling(dirX: number, dirZ: number, strength: number): void {
    this.interruptCombat();
    this.body.fling(new THREE.Vector3(dirX, 0, dirZ), strength);
  }

  /** Sustained XZ shove (also cancels combat). */
  applyBlastKnock(dirX: number, dirZ: number, speed: number): void {
    this.interruptCombat();
    this.body.knockLinear(dirX, dirZ, speed);
  }

  /** Status haste/slow product (1 = neutral). */
  /**
   * Smoke FOW — dim whole visual (0 = nearly invisible, 1 = full).
   */
  setMeshOpacity(opacity: number): void {
    const o = Math.max(0.03, Math.min(1, opacity));
    const root = this.visual?.root ?? this.mesh;
    root.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        const bm = mat as THREE.MeshStandardMaterial | THREE.MeshBasicMaterial;
        if (!bm || !('opacity' in bm)) continue;
        bm.transparent = true;
        bm.opacity = o;
        bm.depthWrite = o > 0.4;
      }
    });
  }

  setMoveSpeedMult(mult: number): void {
    this.moveSpeedMult = Number.isFinite(mult) && mult > 0 ? mult : 1;
  }

  /** Hot-swap AI deck (e.g. after late boot load). */
  setDeck(deck: readonly SummonDef[]): void {
    this.deck = [...deck];
  }

  resetCDs(): void {
    this.meleeCd = 0;
    this.ritualCd = 4;
    this.windup = 0;
    this.attackTimer = 0;
    this.loco.resetPath();
    this.abilities?.cancelChannel();
    this.abilityChannelTimer = 0;
  }

  /**
   * Optional resources for ward / defensive brain (wired by CombatLoop).
   */
  private combatResources: {
    enemyHpFrac: number;
    ward: WardChannel | null;
    enemyPool: Combatant | null;
  } = { enemyHpFrac: 1, ward: null, enemyPool: null };

  setCombatResources(r: {
    enemyHpFrac: number;
    ward: WardChannel | null;
    enemyPool: Combatant | null;
  }): void {
    this.combatResources = r;
  }

  /**
   * AI tick. Returns structured combat events for CombatLoop to apply.
   * Damage is **raw** — CombatLoop scales to HP via FEEL helpers / shared melee.
   */
  update(
    dt: number,
    playerPos: THREE.Vector3,
    playerChanneling: boolean,
    playerRitualPos: THREE.Vector3 | null,
    playerSummonCount: number,
    playerVel: THREE.Vector3,
    enemyMana: number
  ): CombatEvent[] {
    this.meleeCd = Math.max(0, this.meleeCd - dt);
    this.ritualCd = Math.max(0, this.ritualCd - dt);
    this.windup = Math.max(0, this.windup - dt);
    // Fix #8: attack latch is gameplay-owned (not tickVisual)
    this.attackTimer = Math.max(0, this.attackTimer - dt);

    if (this.abilities?.isChanneling) {
      this.abilityChannelTimer += dt;
    }

    const events: CombatEvent[] = [];
    const ward = this.combatResources.ward;
    const enemyPool = this.combatResources.enemyPool;

    // Blast knock / fling air-dodge — body owns motion; no AI, no new melee
    if (this.body.isKnocking || this.body.airDodgeTimer > 0) {
      this.body.update(dt, emptyMoveIntent());
      this.refreshCastLatch(ward);
      this.sync();
      return events;
    }

    // Windup: hold feet, face player (presentation / body — not brain)
    if (this.windup > 0) {
      this.loco.idle(dt);
      this.facing = Math.atan2(
        playerPos.x - this.position.x,
        playerPos.z - this.position.z
      );
      this.refreshCastLatch(ward);
      this.sync();
      return events;
    }

    // Practice dummy: idle + face player. Still plant/knock via body above.
    if (!this.brainEnabled) {
      this.loco.idle(dt);
      this.facing = Math.atan2(
        playerPos.x - this.position.x,
        playerPos.z - this.position.z
      );
      this.refreshCastLatch(ward);
      this.sync();
      return events;
    }

    const ownRitual = this.enemyRituals.getActive();
    const dPlayer = this.position.distanceTo(playerPos);
    const dPlayerRitual = playerRitualPos
      ? this.position.distanceTo(playerRitualPos)
      : null;
    const dOwnRitual = ownRitual
      ? this.position.distanceTo(ownRitual.position)
      : null;

    const channelMax = this.abilityChannelMax;
    const channelFrac =
      this.abilities?.isChanneling && channelMax > 0
        ? Math.min(1, this.abilityChannelTimer / channelMax)
        : this.abilities?.channelFraction ?? 0;

    // ARCH-011: pure brain — chase + one combat action (player verbs only)
    const decision = decideEnemyBrain({
      dPlayer,
      dPlayerRitual,
      dOwnRitual,
      playerChanneling,
      playerSummonCount,
      enemyMana,
      enemyHpFrac: this.combatResources.enemyHpFrac,
      cds: {
        melee: this.meleeCd,
        ritual: this.ritualCd,
        ability: 0,
        windup: this.windup,
        attackTimer: this.attackTimer,
      },
      bodyBusy: this.body.rolling || this.body.airDodgeTimer > 0,
      enemyRitualBusy: this.enemyRituals.isBusy,
      enemyRitualChanneling: this.enemyRituals.isChanneling,
      canManifest: this.summons.canManifest('enemy'),
      deck: this.deck,
      hasAbilitySystem: !!(this.abilities && this.abilityCbs),
      abilityChanneling: !!this.abilities?.isChanneling,
      channelFrac,
      channelTargetFrac: this.abilityChannelTargetFrac,
      abilitySlots: this.buildAbilitySlotSit(enemyMana),
      wardChanneling: !!ward?.isChanneling,
      wardAbsorb: enemyPool?.wardAbsorb ?? 0,
      wardMax: FEEL.wardMaxCharges,
      canAffordWardTick:
        !!ward &&
        !!enemyPool &&
        enemyPool.mana >= FEEL.wardManaPerCharge * 0.25,
      rng: Math.random,
    });

    let target = playerPos;
    if (decision.chase === 'player_ritual' && playerRitualPos) {
      target = playerRitualPos;
    } else if (decision.chase === 'own_ritual' && ownRitual) {
      target = ownRitual.position;
    }

    if (decision.face === 'player') {
      this.facing = Math.atan2(
        playerPos.x - this.position.x,
        playerPos.z - this.position.z
      );
    }

    const chasing = this.loco.tick(dt, target, playerPos, {
      playerChanneling,
      attackLatch: this.attackTimer > 0,
      meleeOnCd: this.meleeCd > 0,
      statusMoveMult: this.moveSpeedMult,
    });
    if (
      chasing &&
      decision.face === 'chase' &&
      !this.body.rolling &&
      this.body.airDodgeTimer <= 0
    ) {
      this.facing = Math.atan2(
        target.x - this.position.x,
        target.z - this.position.z
      );
    }

    const act = decision.action;
    if (act?.type === 'finish_channel') {
      this.releaseAbilityAt(playerPos, playerVel, playerRitualPos);
    } else if (act?.type === 'cancel_channel') {
      this.abilities?.cancelChannel();
      this.abilityChannelTimer = 0;
    } else if (act?.type === 'ward_begin' && ward && enemyPool) {
      if (ward.begin(enemyPool)) {
        events.push({ type: 'enemy_cast', label: 'Ward' });
      }
    } else if (act?.type === 'ward_release' && ward && enemyPool) {
      ward.release(enemyPool);
    } else if (act?.type === 'melee') {
      this.meleeCd = act.meleeCd;
      this.attackTimer = act.attackLatch;
      this.facing = Math.atan2(
        playerPos.x - this.position.x,
        playerPos.z - this.position.z
      );
      events.push({ type: 'enemy_melee' });
    } else if (act?.type === 'ritual') {
      const feet = this.position
        .clone()
        .add(new THREE.Vector3(act.jitterX, 0, act.jitterZ));
      if (
        this.enemyRituals.start(
          'enemy',
          act.card,
          feet,
          1,
          this.ritualRadiusMult
        )
      ) {
        this.ritualCd = act.nextCd;
      }
    } else if (act?.type === 'ability_begin') {
      const cast = this.tryStartClassAbility(
        act.slot,
        act.system,
        playerPos,
        playerVel,
        playerRitualPos,
        enemyMana
      );
      if (cast) {
        this.windup = act.windup;
        // Mana spend is inside ClassAbilitySystem via caster callbacks.
        events.push({ type: 'enemy_cast', label: cast.label });
      }
    }

    this.refreshCastLatch(ward);
    this.sync();
    return events;
  }

  private refreshCastLatch(ward: WardChannel | null): void {
    this.body.setCasting(
      !!this.abilities?.isChanneling ||
        this.windup > 0 ||
        this.enemyRituals.isChanneling ||
        !!ward?.isChanneling
    );
  }

  private buildAbilitySlotSit(enemyMana: number): EnemyAbilitySlotSit[] {
    if (!this.abilities) return [];
    const out: EnemyAbilitySlotSit[] = [];
    for (const slot of [0, 1] as const) {
      const cls = this.loadout[slot]!;
      const def = getClassDef(cls);
      const system = def.spell.system as SpellSystemId;
      // Same min gate as ClassAbilitySystem.begin (tap / instant floor).
      const minCost = channelManaCost(
        def.cost,
        def.spell.cast === 'instant' ? 1 : 0,
        def.spell.cast
      );
      out.push({
        slot,
        ready: this.abilities.cooldown(slot) <= 0,
        affordable: enemyMana + 1e-6 >= minCost,
        system,
        minRange: ENEMY_RANGE.abilityMin,
        maxRange: ENEMY_RANGE.abilityMax,
      });
    }
    return out;
  }

  /**
   * Begin chosen Q/E slot. Instant spells resolve in begin();
   * channelled spells hold until brain finish_channel.
   * Costs + damage come from shared catalog / ClassAbilitySystem.
   */
  private tryStartClassAbility(
    slot: 0 | 1,
    system: SpellSystemId,
    playerPos: THREE.Vector3,
    playerVel: THREE.Vector3,
    playerRitualPos: THREE.Vector3 | null,
    enemyMana: number
  ): { label: string } | null {
    if (!this.abilities || !this.abilityCbs) return null;
    // Mutex: don't start ability while warding
    if (this.combatResources.ward?.isChanneling) return null;

    const cls = this.loadout[slot]!;
    const def = getClassDef(cls);
    const minCost = channelManaCost(
      def.cost,
      def.spell.cast === 'instant' ? 1 : 0,
      def.spell.cast
    );
    if (enemyMana + 1e-6 < minCost) return null;

    this.abilities.setLoadout(slot, cls);
    const aimPt = pickEnemyAim({
      system,
      caster: {
        x: this.position.x,
        y: this.position.y,
        z: this.position.z,
      },
      foe: { x: playerPos.x, y: playerPos.y, z: playerPos.z },
      foeVel: { x: playerVel.x, z: playerVel.z },
      channelFrac: 0,
      foeRitual: playerRitualPos
        ? {
            x: playerRitualPos.x,
            y: playerRitualPos.y,
            z: playerRitualPos.z,
          }
        : null,
    });
    const aim = new THREE.Vector3(aimPt.x, aimPt.y, aimPt.z);
    const ok = this.abilities.begin(slot, this.abilityCbs, aim);
    if (!ok) return null;

    const spell = def.spell;
    if (spell.cast === 'instant' || !this.abilities.isChanneling) {
      return { label: def.ability };
    }

    this.abilityChannelMax = channelSeconds(spell) || 2;
    this.abilityChannelTimer = 0;
    this.abilityChannelTargetFrac =
      ENEMY_CADENCE.channelTargetFracMin +
      Math.random() * ENEMY_CADENCE.channelTargetFracSpan;
    return { label: def.ability };
  }

  private releaseAbilityAt(
    playerPos: THREE.Vector3,
    playerVel: THREE.Vector3,
    playerRitualPos: THREE.Vector3 | null
  ): void {
    if (!this.abilities?.isChanneling || !this.abilityCbs) return;
    const slot = this.abilities.channelingSlot ?? 0;
    const cls = this.loadout[slot]!;
    const system = getClassDef(cls).spell.system as SpellSystemId;
    const aimPt = pickEnemyAim({
      system,
      caster: {
        x: this.position.x,
        y: this.position.y,
        z: this.position.z,
      },
      foe: { x: playerPos.x, y: playerPos.y, z: playerPos.z },
      foeVel: { x: playerVel.x, z: playerVel.z },
      channelFrac: this.abilityChannelTargetFrac,
      foeRitual: playerRitualPos
        ? {
            x: playerRitualPos.x,
            y: playerRitualPos.y,
            z: playerRitualPos.z,
          }
        : null,
    });
    this.abilities.release(new THREE.Vector3(aimPt.x, aimPt.y, aimPt.z));
    this.abilityChannelTimer = 0;
  }

  /**
   * @deprecated Channel completion is brain-driven (finish_channel).
   * Kept as no-op so older call sites compile; safe to delete later.
   */
  tickAbilityChannel(_dt: number, _playerPos: THREE.Vector3): void {
    // no-op — see decideEnemyBrain finish_channel
  }

  /** Combat loop: water rims (reserved for future projectile block). */
  setPoolWalls(_walls: readonly PoolWall[]): void {
    // Walls applied to actor collision in CombatLoop.
  }

  private sync(): void {
    // Combat root: feet + ring only. Scale visual child (not ring/gear).
    this.root.position.copy(this.body.position);
    this.root.rotation.y = this.body.facing;
    this.root.scale.set(1, 1, 1);
    const s = this.body.visualScale;
    if (this.visual) {
      this.visual.setVisualScale(s.x, s.y, s.z);
      this.mesh.scale.set(1, 1, 1);
    } else {
      // Capsule placeholder until GLB loads
      this.mesh.scale.set(s.x, s.y, s.z);
    }
  }

  /** After external position correction (e.g. pool wall). */
  syncRoot(): void {
    this.sync();
  }

  dispose(): void {
    if (this.visual) {
      this.root.remove(this.visual.root);
      this.visual.dispose();
      this.visual = null;
    }
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.geometry?.dispose();
        const mat = m.material;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else mat?.dispose();
      }
    });
  }
}

/** Helper to resolve enemy ritual complete → summon. */
export async function manifestEnemyRitual(
  card: SummonDef,
  pos: THREE.Vector3,
  summons: SummonSystem,
  faceToward?: THREE.Vector3
): Promise<boolean> {
  const def = getSummonFighterDef(card.slug);
  if (!def) return false;
  const s = await summons.manifest({
    owner: 'enemy',
    card,
    position: pos,
    modelDef: def,
    faceToward,
  });
  return !!s;
}

