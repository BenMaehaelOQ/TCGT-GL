import type { PlayerController } from '../actor/PlayerController';
import type { EnemyController } from '../actor/EnemyController';
import type { ThirdPersonCamera } from '../camera/ThirdPersonCamera';
import type { Combatant } from '../match/Combatant';
import type { MatchState } from '../match/MatchState';
import type { RitualSystem } from '../ritual/RitualSystem';
import type { SummonSystem } from '../summon/SummonSystem';
import type { MatchFeedback } from '../ui/MatchFeedback';
import type { CombatLog } from './CombatLog';
import type { DamageService } from './DamageService';
import {
  inMeleeArc,
  knockDirFromTo,
  MELEE,
  xzDistance,
} from './meleeResolve';
import type { WardChannel } from './WardChannel';

export interface MeleeContext {
  player: PlayerController | null;
  enemy: EnemyController | null;
  rituals: RitualSystem;
  enemyRituals: RitualSystem;
  summons: SummonSystem;
  playerPool: Combatant;
  enemyPool: Combatant;
  match: MatchState;
  chase: ThirdPersonCamera;
  feedback: MatchFeedback;
  damage: DamageService;
  /** Soft-cancel ward channel (refund), same family as ritual F-cancel. */
  wardChannel?: WardChannel;
  /** Rival ward (if dual channel wired). */
  enemyWardChannel?: WardChannel;
  combatLog?: CombatLog;
}

/**
 * Melee swing + ritual/ward soft-cancel.
 * Player owns CD here; rival AI owns its own meleeCd and calls applyRivalStrike.
 */
export class MeleeSystem {
  private playerCd = 0;

  reset(): void {
    this.playerCd = 0;
  }

  update(dt: number): void {
    this.playerCd = Math.max(0, this.playerCd - dt);
  }

  /** Player F / melee input. */
  trySwing(ctx: MeleeContext): void {
    const {
      player,
      enemy,
      rituals,
      enemyRituals,
      summons,
      playerPool,
      enemyPool,
      match,
      chase,
      feedback,
    } = ctx;

    if (!player || !match.isLive()) {
      feedback.toast('Melee blocked — match not live');
      return;
    }
    if (this.playerCd > 0) return;
    if (player.rolling) return;

    if (rituals.isChanneling) {
      rituals.interrupt('melee');
      this.playerCd = MELEE.cd * MELEE.cancelCdMult;
      player.playMeleeAttack(MELEE.attackAnim);
      ctx.combatLog?.action('player', 'melee', 'MLY', { color: '#f0b060' });
      return;
    }

    const ward = ctx.wardChannel;
    if (ward?.isChanneling) {
      ward.cancel(playerPool, true);
      this.playerCd = MELEE.cd * MELEE.cancelCdMult;
      player.playMeleeAttack(MELEE.attackAnim);
      ctx.combatLog?.action('player', 'ward', 'WRD×', { color: '#e0c060' });
      feedback.toast('Ward cancel · refund');
      void import('../audio/wardSfx').then((a) => a.wardCancelSoft());
      return;
    }

    this.playerCd = MELEE.cd;
    player.playMeleeAttack(MELEE.attackAnim);
    if (!player.hasAnim('Attack')) {
      feedback.toast('No Attack clip on this model');
      return;
    }

    const summonHits = summons.meleeHitSummons(
      'player',
      player.position,
      player.facing,
      {
        range: MELEE.range + MELEE.summonRangeBonus,
        halfCone: MELEE.halfCone,
        damage: Math.max(3, MELEE.hpChip),
      }
    );
    if (summonHits.killed.length) {
      chase.shake(0.14, 0.16);
      feedback.toast(
        summonHits.killed.length === 1
          ? `Slew ${summonHits.killed[0]}`
          : `Slew ${summonHits.killed.length} summons`
      );
    } else if (summonHits.hit > 0) {
      chase.shake(0.1, 0.12);
      feedback.toast(`Struck summon · ${summonHits.hit} hit`);
    }

    let interrupted = false;
    const er = enemyRituals.getActive();
    if (
      er &&
      xzDistance(player.position.x, player.position.z, er.position.x, er.position.z) <=
        er.radius + MELEE.ritualInterruptPad
    ) {
      enemyRituals.interrupt('melee');
      interrupted = true;
    }

    if (!enemy) {
      // One action token per swing
      ctx.combatLog?.action(
        'player',
        interrupted ? 'interrupt' : 'melee',
        interrupted ? '×RIT' : summonHits.hit > 0 ? 'MLY✓' : 'MLY',
        { color: interrupted ? '#ff6b6b' : '#f0b060' }
      );
      return;
    }
    const to = enemy.aimPoint;
    if (
      !inMeleeArc(
        {
          x: player.position.x,
          z: player.position.z,
          facing: player.facing,
        },
        { x: to.x, z: to.z }
      )
    ) {
      const dist = xzDistance(
        player.position.x,
        player.position.z,
        to.x,
        to.z
      );
      if (!summonHits.hit && !interrupted) {
        if (dist > MELEE.range) {
          feedback.toast(`Whiff · ${dist.toFixed(1)}m (need ≤${MELEE.range}m)`);
        } else {
          feedback.toast('Whiff · face the rival');
        }
      }
      ctx.combatLog?.action(
        'player',
        interrupted ? 'interrupt' : 'melee',
        interrupted ? '×RIT' : summonHits.hit > 0 ? 'MLY✓' : 'MLY×',
        { color: interrupted ? '#ff6b6b' : '#a08060' }
      );
      return;
    }

    const drained = enemyPool.drainMana(MELEE.manaSiphon);
    playerPool.grantMana(drained);
    ctx.damage.applyHp('enemy', MELEE.hpChip, {
      applyCurse: false,
      source: 'melee',
    });
    enemy.flashHit();
    enemy.applyKnockback(player.position, MELEE.knockStrength);
    chase.shake(0.22, 0.2);
    // Single truncated attack token (outcomes → head popouts)
    if (interrupted) {
      ctx.combatLog?.action('player', 'interrupt', '×RIT', {
        color: '#ff6b6b',
      });
    }
    ctx.combatLog?.action('player', 'melee', 'MLY✓', { color: '#f0b060' });
    feedback.toast(
      `Hit · +${drained.toFixed(1)} MP · rival HP ${Math.ceil(enemyPool.hp)}`
    );
  }

  /**
   * Rival AI melee resolve (brain already gated CD / latch / facing).
   * Same verbs + numbers as player: summon cleave, ritual interrupt, siphon, HP, knock.
   */
  applyRivalStrike(ctx: MeleeContext): void {
    const {
      player,
      enemy,
      rituals,
      summons,
      playerPool,
      enemyPool,
      chase,
      feedback,
    } = ctx;
    if (!player || !enemy || !ctx.match.isLive()) return;

    // Soft-cancel own ward / ritual if brain chose melee over hold
    if (ctx.enemyWardChannel?.isChanneling) {
      ctx.enemyWardChannel.cancel(enemyPool, true);
    }

    const summonHits = summons.meleeHitSummons(
      'enemy',
      enemy.position,
      enemy.facing,
      {
        range: MELEE.range + MELEE.summonRangeBonus,
        halfCone: MELEE.halfCone,
        damage: Math.max(3, MELEE.hpChip),
      }
    );
    if (summonHits.killed.length) {
      feedback.toast(
        summonHits.killed.length === 1
          ? `Rival slew ${summonHits.killed[0]}`
          : `Rival slew ${summonHits.killed.length} summons`
      );
    }

    let interrupted = false;
    const pr = rituals.getActive();
    if (
      pr &&
      xzDistance(enemy.position.x, enemy.position.z, pr.position.x, pr.position.z) <=
        pr.radius + MELEE.ritualInterruptPad
    ) {
      rituals.interrupt('melee');
      interrupted = true;
      feedback.toast('Rival shattered your ritual');
    }

    const to = player.position;
    if (
      !inMeleeArc(
        {
          x: enemy.position.x,
          z: enemy.position.z,
          facing: enemy.facing,
        },
        { x: to.x, z: to.z }
      )
    ) {
      ctx.combatLog?.action(
        'enemy',
        interrupted ? 'interrupt' : 'melee',
        interrupted ? '×RIT' : summonHits.hit > 0 ? 'MLY✓' : 'MLY×',
        { color: interrupted ? '#ff6b6b' : '#a08060' }
      );
      return;
    }

    const drained = playerPool.drainMana(MELEE.manaSiphon);
    enemyPool.grantMana(drained);
    const r = ctx.damage.applyHp('player', MELEE.hpChip, {
      applyCurse: false,
      source: 'melee',
    });
    const dir = knockDirFromTo(
      enemy.position.x,
      enemy.position.z,
      player.position.x,
      player.position.z
    );
    player.knockLinear(dir.x, dir.z, MELEE.knockStrength);
    chase.shake(0.18, 0.18);
    feedback.flashHurt();
    if (interrupted) {
      ctx.combatLog?.action('enemy', 'interrupt', '×RIT', {
        color: '#ff6b6b',
      });
    }
    ctx.combatLog?.action('enemy', 'melee', 'MLY✓', { color: '#f0b060' });
    if (r.applied > 0.05) {
      feedback.toast(
        drained > 0.05
          ? `Rival melee · -${r.applied.toFixed(0)} HP · -${drained.toFixed(1)} MP`
          : `Rival melee · -${r.applied.toFixed(0)} HP`
      );
    } else if (r.mitigated > 0) {
      feedback.toast('Rival melee · warded');
    }
  }
}
