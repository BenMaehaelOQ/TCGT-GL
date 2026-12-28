import { lockBlocksControl } from '../actor/BodyLock';
import type { EnemyController } from '../actor/EnemyController';
import type { PlayerController } from '../actor/PlayerController';
import {
  frameBudgetEnabled,
  markSimPhase,
} from '../app/frameBudget';
import type { ThirdPersonCamera } from '../camera/ThirdPersonCamera';
import type { CombatEvent } from '../combat/CombatEvents';
import type { CombatLog } from '../combat/CombatLog';
import type { DamageService } from '../combat/DamageService';
import { spellToken } from '../combat/combatLogTokens';
import type { PlayerCastController } from '../combat/PlayerCastController';
import type { MeleeSystem } from '../combat/MeleeSystem';
import type { StatusBag } from '../combat/StatusBag';
import type { WardChannel } from '../combat/WardChannel';
import { FEEL } from '../data/feel';
import { RAINCLOUD_DIRECT_HP_DEFAULT } from '../ability/spellTypes';
import { resolveActorAgainstPoolWalls } from '../field/poolWall';
import type { ClassAbilitySystem } from '../ability/ClassAbilitySystem';
import type { FieldWorld } from '../field/FieldWorld';
import type { HandSystem } from '../hand/HandSystem';
import type { CharacterRig } from '../model/CharacterRig';
import type { RitualSystem } from '../ritual/RitualSystem';
import type { MinionRuntime } from '../summon/minionRuntime';
import type { SummonSystem } from '../summon/SummonSystem';
import type { MatchFeedback } from '../ui/MatchFeedback';
import type { WardShield } from '../vfx/WardShield';
import type { Combatant } from './Combatant';
import type { MatchState } from './MatchState';

export interface CombatLoopDeps {
  getPlayer: () => PlayerController | null;
  getRig: () => CharacterRig | null;
  getEnemy: () => EnemyController | null;
  ensureEnemy: () => void;
  getEntered: () => boolean;
  getPaused: () => boolean;
  match: MatchState;
  hand: HandSystem;
  rituals: RitualSystem;
  enemyRituals: RitualSystem;
  abilities: ClassAbilitySystem;
  rivalAbilities: ClassAbilitySystem;
  fieldWorld: FieldWorld;
  casts: PlayerCastController;
  summons: SummonSystem;
  statuses: StatusBag;
  /** ARCH-007: sole combat HP sink. */
  damage: DamageService;
  playerPool: Combatant;
  enemyPool: Combatant;
  wardChannel: WardChannel;
  enemyWardChannel: WardChannel;
  wardShield: WardShield;
  melee: MeleeSystem;
  chase: ThirdPersonCamera;
  feedback: MatchFeedback;
  pingEnemyMap: (seconds?: number) => void;
  /** Shared minion frame counter + stagger state. */
  minionRuntime: MinionRuntime;
  combatLog?: CombatLog;
}

/**
 * One frame of match combat (live) or idle mixer (paused/select/respawn).
 *
 * ## Canonical live tick order (ARCH-001 / ARCH-013)
 * Single owner — do not add a second frame god. `tickLive` is a phase table:
 *
 * 1. **preMove** — slow mults into player
 * 2. **bodies** — player integrate (+ lock visual); pool walls; hand;
 *    ensure enemy; enemy pool walls; ward
 * 3. **field** — rituals; player+rival CAS.update; FieldWorld (detect/apply);
 *    cast pose latch
 * 4. **combatResolve** — status + burn (both sides); air fling/lift/pull;
 *    bog slow; enemy AI/events under lock
 * 5. **pools** — summons drain/attack; combatant.update; defeat safety net
 * 6. **present** — smoke FOW opacity + player outline; enemy tickVisual
 *
 * Body lock gate: `lockBlocksControl`. See BodyLock.ts for kind priority + TTL.
 *
 * ## Continuous suction / BH (ARCH-004)
 * Sole geometry: `voidProximity`. Solo/duel via CAS.refreshContinuousVoidFromZones.
 */
export class CombatLoop {
  private readonly d: CombatLoopDeps;
  /** Edge-detect full ward break for shatter VFX. */
  private prevWardAbsorb = 0;

  constructor(d: CombatLoopDeps) {
    this.d = d;
  }

  /**
   * Call on match soft-reset so pool wipe (absorb → 0) does not false-trigger
   * shatter VFX (B2).
   */
  resetWardBreakEdge(): void {
    this.prevWardAbsorb = 0;
    this.d.wardShield.clearWorldFx();
  }

  /**
   * Advance sim systems. Camera / HUD are left to the session.
   * Returns whether a player rig was available for chase follow.
   */
  update(dt: number): { hasPlayer: boolean } {
    const d = this.d;

    if (!d.getPaused()) {
      d.match.update(dt);
      d.melee.update(dt);
    }

    const player = d.getPlayer();
    const rig = d.getRig();
    if (!player || !rig?.isLoaded) return { hasPlayer: false };

    const entered = d.getEntered();
    const paused = d.getPaused();

    if (entered && d.match.isLive() && !paused) {
      this.tickLive(dt, player, d.ensureEnemy);
    } else if (entered && d.match.phase === 'respawning') {
      rig.play('Idle');
      rig.update(dt);
      this.updateWardShield(player, dt, false);
    } else if (!entered) {
      rig.play('Idle');
      rig.update(dt);
      this.updateWardShield(player, dt, false);
    } else {
      rig.update(dt);
      if (paused || !d.match.isLive()) {
        this.updateWardShield(player, dt, false);
      }
    }

    d.chase.update(player.position, dt);
    return { hasPlayer: true };
  }

  /** Phase table — order is the contract. */
  private tickLive(
    dt: number,
    player: PlayerController,
    ensureEnemy: () => void
  ): void {
    // One frame stamp for deck + both graves (D3 stagger)
    this.d.minionRuntime.beginFrame();
    const budget = frameBudgetEnabled();
    const mark = (name: string, t0: number) => {
      if (budget) markSimPhase(name, performance.now() - t0);
    };
    let t = performance.now();
    this.phasePreMove(player);
    mark('pre', t);
    t = performance.now();
    const enemy = this.phaseBodies(dt, player, ensureEnemy);
    mark('bodies', t);
    t = performance.now();
    this.phaseField(dt, player, enemy);
    mark('field', t);
    t = performance.now();
    this.phaseCombatResolve(dt, player, enemy);
    mark('combat', t);
    t = performance.now();
    this.phasePools(dt, player, enemy);
    mark('pools', t);
    t = performance.now();
    this.phasePresent(dt, player, enemy);
    mark('present', t);
  }

  /** 1. Slow mults into this frame's player move. */
  private phasePreMove(player: PlayerController): void {
    const d = this.d;
    const moveM =
      d.abilities.playerSlowMult(player.position) *
      d.rivalAbilities.playerSlowMult(player.position) *
      d.statuses.moveMult('player');
    player.setExternalMoveMult(moveM);
  }

  /** 2. Player/enemy body integrate, pool walls, hand, ward. */
  private phaseBodies(
    dt: number,
    player: PlayerController,
    ensureEnemy: () => void
  ): EnemyController {
    const d = this.d;
    const budget = frameBudgetEnabled();
    let t0 = budget ? performance.now() : 0;

    if (lockBlocksControl(player.fighterBody.bodyLock)) {
      if (d.wardChannel.isChanneling) {
        d.wardChannel.cancel(d.playerPool, true);
      }
      player.fighterBody.update(dt, {
        wishX: 0,
        wishZ: 0,
        jumpPressed: false,
        crouchHeld: false,
        sprintHeld: false,
        dodgePressed: false,
      });
      player.tickVisual(dt);
    } else {
      player.update(dt);
    }
    // Electric stun over open void: regular raincloud HP + plant at lowest floor
    // (body already displaced Y; no void insta-kill).
    if (player.fighterBody.consumeStunDisplace()) {
      d.damage.applyHp('player', RAINCLOUD_DIRECT_HP_DEFAULT, {
        applyCurse: false,
        source: 'electric',
      });
    }
    if (this.applyPoolWallCollision(player.position, player.velocity)) {
      player.syncRoot();
    }
    if (budget) {
      markSimPhase('bodyP', performance.now() - t0);
      t0 = performance.now();
    }

    d.hand.update(dt);
    ensureEnemy();
    const enemy = d.getEnemy()!;
    if (enemy.fighterBody.consumeStunDisplace()) {
      d.damage.applyHp('enemy', RAINCLOUD_DIRECT_HP_DEFAULT, {
        applyCurse: false,
        source: 'electric',
      });
    }
    if (this.applyPoolWallCollision(enemy.position)) {
      enemy.syncRoot();
    }
    // Only rebind walls when any pools exist
    const wA = d.abilities.getPoolWalls();
    const wB = d.rivalAbilities.getPoolWalls();
    if (wA.length || wB.length) {
      enemy.setPoolWalls(wA.length && wB.length ? [...wA, ...wB] : wA.length ? wA : wB);
    } else {
      enemy.setPoolWalls([]);
    }

    if (d.wardChannel.isChanneling) {
      const result = d.wardChannel.tick(dt, d.playerPool);
      if (result === 'ring') {
        void import('../audio/wardSfx').then((a) => a.wardChargeTick());
      } else if (result === 'auto_committed') {
        const n = d.playerPool.wardAbsorb;
        if (n > 0) d.feedback.toast(`Ward ${n.toFixed(0)}`);
        void import('../audio/wardSfx').then((a) => a.wardCommit());
      }
    }
    if (d.enemyWardChannel.isChanneling) {
      d.enemyWardChannel.tick(dt, d.enemyPool);
    }
    this.updateWardShield(player, dt, true);
    if (budget) markSimPhase('bodyRest', performance.now() - t0);

    return enemy;
  }

  /** 3. Rituals + both field systems + cross interplay. */
  private phaseField(
    dt: number,
    player: PlayerController,
    enemy: EnemyController
  ): void {
    const d = this.d;
    d.rituals.update(dt, enemy.position);
    d.enemyRituals.update(dt, player.position);
    d.abilities.update(dt);
    d.rivalAbilities.update(dt);
    d.fieldWorld.tick(dt);
    // Single casting latch — ability / ward / ritual hold.
    player.setCasting(
      d.abilities.isChanneling ||
        d.casts.abilityHeldSlot != null ||
        d.wardChannel.isChanneling ||
        d.rituals.isBusy
    );
  }

  private updateWardShield(
    player: PlayerController,
    dt: number,
    live: boolean
  ): void {
    const d = this.d;
    if (!live) {
      d.wardShield.update(player.position, player.facing, dt, {
        channeling: false,
        absorb: d.playerPool.wardAbsorb,
      });
      return;
    }
    const absorb = d.playerPool.wardAbsorb;
    const prev = this.prevWardAbsorb;
    if (prev > 1e-6 && absorb <= 1e-6) {
      d.wardShield.playShatter(player.position, player.facing, prev);
      void import('../audio/wardSfx').then((a) => a.wardBreakFull());
    } else if (prev > absorb + 1e-6 && absorb > 1e-6) {
      d.wardShield.playChip(player.position, player.facing, prev, absorb);
      void import('../audio/wardSfx').then((a) => a.wardChip());
    } else if (prev > absorb + 1e-6) {
      // mitigated but still >0 handled above; flash if bank held
    }
    this.prevWardAbsorb = absorb;
    d.wardShield.update(player.position, player.facing, dt, {
      channeling: d.wardChannel.isChanneling,
      absorb,
    });
  }

  /** Call after damage that mitigated into the bank (still holding). */
  flashWardIfMitigated(mitigated: number, remainingAbsorb: number): void {
    if (mitigated > 0 && remainingAbsorb > 1e-6) {
      this.d.wardShield.flashHit();
    }
  }

  /** 4. Status/burn, air, enemy AI (no mesh present). */
  private phaseCombatResolve(
    dt: number,
    player: PlayerController,
    enemy: EnemyController
  ): void {
    const d = this.d;
    const budget = frameBudgetEnabled();
    let t0 = budget ? performance.now() : 0;

    d.statuses.update(dt);
    this.applyBurnTick(dt, 'player');
    this.applyBurnTick(dt, 'enemy');
    this.applyAirFlingAndField(player, enemy);

    // Bog slow on enemy (player already via externalMoveMult in preMove)
    const bogE =
      d.abilities.playerSlowMult(enemy.position) *
      d.rivalAbilities.playerSlowMult(enemy.position);
    enemy.setMoveSpeedMult(d.statuses.moveMult('enemy') * bogE);
    if (budget) {
      markSimPhase('statusAir', performance.now() - t0);
      t0 = performance.now();
    }

    if (lockBlocksControl(enemy.fighterBody.bodyLock)) {
      enemy.tickPhysicsOnly(dt);
    } else {
      enemy.setCombatResources({
        enemyHpFrac: d.enemyPool.hpFraction,
        ward: d.enemyWardChannel,
        enemyPool: d.enemyPool,
      });
      const events = enemy.update(
        dt,
        player.position,
        d.rituals.isChanneling,
        d.rituals.getActivePosition(),
        d.summons.count('player'),
        player.velocity,
        d.enemyPool.mana
      );
      this.applyCombatEvents(events, enemy);
    }
    if (budget) markSimPhase('enemyAI', performance.now() - t0);
  }

  /** 5. Summons + combatant pools. */
  private phasePools(
    dt: number,
    player: PlayerController,
    enemy: EnemyController
  ): void {
    const d = this.d;
    const drain = d.summons.update(
      dt,
      { player: player.position, enemy: enemy.position },
      { player: d.playerPool.mana, enemy: d.enemyPool.mana }
    );
    if (drain.playerDrain > 0) d.playerPool.drainMana(drain.playerDrain);
    if (drain.enemyDrain > 0) d.enemyPool.drainMana(drain.enemyDrain);

    const atk = d.summons.collectAttackDamage({
      player: player.position,
      enemy: enemy.position,
    });
    if (atk.toPlayer > 0) {
      const r = d.damage.applyHp(
        'player',
        atk.toPlayer * FEEL.summonAttackHpMult,
        {
          applyCurse: false,
          source: 'summon',
        }
      );
      this.flashWardIfMitigated(r.mitigated, d.playerPool.wardAbsorb);
      d.feedback.flashHurt();
      if (r.wardShattered) {
        void import('../audio/wardSfx').then((a) => a.wardShatterChannel());
        d.feedback.toast(
          r.applied > 0.05
            ? `Summon · ward shattered · -${r.applied.toFixed(0)} HP`
            : 'Summon · ward shattered'
        );
      }
    }
    if (atk.toEnemy > 0) {
      d.damage.applyHp('enemy', atk.toEnemy * FEEL.summonAttackHpMult, {
        applyCurse: false,
        source: 'summon',
      });
    }

    d.playerPool.update(dt);
    d.enemyPool.update(dt);

    if (d.playerPool.isHpDefeated()) d.match.onPlayerHpZero();
    if (d.enemyPool.isHpDefeated()) d.match.onEnemyHpZero();
  }

  /** 6. Smoke FOW + enemy visual (player visual already in bodies). */
  private phasePresent(
    _dt: number,
    player: PlayerController,
    enemy: EnemyController
  ): void {
    const d = this.d;
    const vis = Math.min(
      d.abilities.smokeVisibility(player.position, enemy.position),
      d.rivalAbilities.smokeVisibility(player.position, enemy.position)
    );
    enemy.setMeshOpacity?.(vis);
    const playerInSmoke =
      d.abilities.isInsideSmoke(player.position) ||
      d.rivalAbilities.isInsideSmoke(player.position);
    player.setSmokeOutline(playerInSmoke);
    enemy.tickVisual(_dt);
  }

  /** Side-symmetric burn DoT via DamageService. */
  private applyBurnTick(dt: number, side: 'player' | 'enemy'): void {
    const dps = this.d.statuses.burnDps(side) * dt;
    if (dps <= 0) return;
    const r = this.d.damage.applyHp(side, dps, {
      applyCurse: false,
      source: 'burn',
    });
    if (side === 'player') {
      this.flashWardIfMitigated(r.mitigated, this.d.playerPool.wardAbsorb);
    }
  }

  /**
   * Air fling + continuous lift/pull for both fighters.
   * Zone.owner vs bodySide decides Air+Void feeder (foe of planter) vs loft (caster).
   */
  private applyAirFlingAndField(
    player: PlayerController,
    enemy: EnemyController
  ): void {
    const d = this.d;
    const flingP =
      d.abilities.tryAirFling(player.position, 'player') ??
      d.rivalAbilities.tryAirFling(player.position, 'player');
    if (flingP) {
      player.fling(null, flingP.strength);
      d.statuses.apply('player', 'haste', 2.2, 1.28);
      d.feedback.toast('Tornado loft!');
    }
    const flingE =
      d.abilities.tryAirFling(enemy.position, 'rival') ??
      d.rivalAbilities.tryAirFling(enemy.position, 'rival');
    if (flingE) {
      enemy.fighterBody.fling(null, flingE.strength);
    }
    this.applyAirField(player.position, player.velocity, (v) => {
      player.velocity.y = v;
      if (player.grounded) player.grounded = false;
    }, 'player');
    this.applyAirField(
      enemy.position,
      enemy.fighterBody.velocity,
      (v) => {
        enemy.fighterBody.velocity.y = v;
        enemy.fighterBody.grounded = false;
      },
      'rival'
    );
  }

  /** Air lift + XZ pull from both casters' zone stores for one body side. */
  private applyAirField(
    pos: { x: number; y: number; z: number },
    vel: { x: number; y: number; z: number },
    setLiftY: (y: number) => void,
    bodySide: 'player' | 'rival'
  ): void {
    const d = this.d;
    const p = pos as import('three').Vector3;
    const liftA = d.abilities.airLift(p, bodySide);
    const liftB = d.rivalAbilities.airLift(p, bodySide);
    const lift =
      liftA != null && liftB != null
        ? Math.max(liftA, liftB)
        : (liftA ?? liftB);
    if (lift != null) setLiftY(Math.max(vel.y, lift));
    const pullA = d.abilities.airPull(p, bodySide);
    const pullB = d.rivalAbilities.airPull(p, bodySide);
    if (pullA && pullB) {
      vel.x += (pullA.x + pullB.x) * 0.05;
      vel.z += (pullA.z + pullB.z) * 0.05;
    } else {
      const pull = pullA ?? pullB;
      if (pull) {
        vel.x += pull.x * 0.05;
        vel.z += pull.z * 0.05;
      }
    }
  }

  /** Solid water-pool rim: block grounded traversal through the annulus. */
  private applyPoolWallCollision(
    pos: { x: number; y: number; z: number },
    vel?: { x: number; z: number }
  ): boolean {
    const walls = [
      ...this.d.abilities.getPoolWalls(),
      ...this.d.rivalAbilities.getPoolWalls(),
    ];
    if (!walls.length) return false;
    const fixed = resolveActorAgainstPoolWalls(pos.x, pos.y, pos.z, walls);
    if (!fixed.blocked) return false;
    pos.x = fixed.x;
    pos.z = fixed.z;
    if (vel) {
      vel.x *= 0.35;
      vel.z *= 0.35;
    }
    return true;
  }

  /**
   * Apply structured combat events (rival AI + tests).
   * Class ability HP/mana is not event-routed — lives in ClassAbilitySystem.
   */
  applyCombatEvents(
    events: readonly CombatEvent[],
    enemy: EnemyController
  ): void {
    const d = this.d;
    for (const ev of events) {
      switch (ev.type) {
        case 'enemy_melee':
          d.melee.applyRivalStrike({
            player: d.getPlayer(),
            enemy,
            rituals: d.rituals,
            enemyRituals: d.enemyRituals,
            summons: d.summons,
            playerPool: d.playerPool,
            enemyPool: d.enemyPool,
            match: d.match,
            chase: d.chase,
            feedback: d.feedback,
            damage: d.damage,
            wardChannel: d.wardChannel,
            enemyWardChannel: d.enemyWardChannel,
            combatLog: d.combatLog,
          });
          break;
        case 'enemy_cleave': {
          // Legacy event — summon cleanse now lives in applyRivalStrike.
          const cleave = d.summons.meleeHitSummons(
            'enemy',
            enemy.position,
            enemy.facing,
            {
              range: ev.range,
              halfCone: ev.halfCone,
              damage: ev.damage,
            }
          );
          if (cleave.killed.length) {
            d.feedback.toast(
              cleave.killed.length === 1
                ? `Rival slew ${cleave.killed[0]}`
                : `Rival slew ${cleave.killed.length} summons`
            );
          }
          break;
        }
        case 'enemy_cast': {
          const label = (ev.label || 'CAST').replace(/\s+/g, '');
          d.combatLog?.action(
            'enemy',
            'spell',
            spellToken(0, label.slice(0, 6)),
            { color: '#c8a0ff' }
          );
          d.feedback.toast(ev.label);
          d.pingEnemyMap();
          break;
        }
        default: {
          const _x: never = ev;
          void _x;
        }
      }
    }
  }
}
