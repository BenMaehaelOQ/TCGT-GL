import * as THREE from 'three';
import type { EnemyController } from '../actor/EnemyController';
import type { PlayerController } from '../actor/PlayerController';
import type { ThirdPersonCamera } from '../camera/ThirdPersonCamera';
import {
  ClassAbilitySystem,
  getClassDef,
  type AbilitySlot,
} from '../ability/ClassAbilitySystem';
import type { HandSystem } from '../hand/HandSystem';
import type { Combatant } from '../match/Combatant';
import type { MatchEpoch } from '../match/MatchEpoch';
import type { MatchState } from '../match/MatchState';
import {
  settleEnemyHandoff,
  settlePlayerHandoff,
} from '../ritual/ritualHandoff';
import {
  RitualSystem,
  ritualDurationMultiplier,
} from '../ritual/RitualSystem';
import type { SummonSystem } from '../summon/SummonSystem';
import type { CombatLog } from './CombatLog';
import type { DamageService } from './DamageService';
import { buildCasterCallbacks } from './buildCasterCallbacks';
import { cardToken, classColorHex, spellToken } from './combatLogTokens';
import type { GearLoadout } from './GearLoadout';
import type { StatusBag } from './StatusBag';
import {
  canBeginAbility,
  canBeginRitual,
  canReleaseAbility,
  type CastGateInput,
} from './CastGate';
import { manifestEnemyRitual } from '../actor/EnemyController';
import type { MatchFeedback } from '../ui/MatchFeedback';
import type { BodyLockRequest } from '../actor/BodyLock';
import type { AbilityCallbacks } from '../ability/abilityTypes';

export interface CastControllerHost {
  getPlayer: () => PlayerController | null;
  getEnemy: () => EnemyController | null;
  getPaused: () => boolean;
  getMenuOpen: () => boolean;
  isTableReady: () => boolean;
  match: MatchState;
  matchEpoch: MatchEpoch;
  hand: HandSystem;
  rituals: RitualSystem;
  enemyRituals: RitualSystem;
  abilities: ClassAbilitySystem;
  summons: SummonSystem;
  playerPool: Combatant;
  enemyPool: Combatant;
  gear: GearLoadout;
  statuses: StatusBag;
  /** ARCH-007: ability HP / execute go through sink. */
  damage: DamageService;
  chase: ThirdPersonCamera;
  feedback: MatchFeedback;
  /** World lock on rival body (foe for player caster). */
  onFoeBodyLock: (req: BodyLockRequest) => void;
  onPingEnemyMap: (seconds?: number) => void;
  /** Hold-R ward channel active (mutual exclusion with Q/E / ritual). */
  isWardChanneling: () => boolean;
  /** FG input chain (optional). */
  combatLog?: CombatLog;
  /** Mana spend popout / telemetry (optional). */
  onManaSpent?: (side: 'player' | 'enemy', amount: number, reason: string) => void;
}

/**
 * Q/E class abilities + ritual 1–3. Owns held slot + ritual handoff wiring.
 */
export class PlayerCastController {
  private heldSlot: AbilitySlot | null = null;
  private readonly host: CastControllerHost;

  constructor(host: CastControllerHost) {
    this.host = host;
    this.wireRituals();
  }

  get abilityHeldSlot(): AbilitySlot | null {
    return this.heldSlot;
  }

  clearHeld(): void {
    this.heldSlot = null;
    this.stopCastAnim();
  }

  cancelChannel(): void {
    this.host.abilities.cancelChannel();
    this.clearHeld();
  }

  castGateInput(): CastGateInput {
    const h = this.host;
    return {
      matchLive: h.match.isLive(),
      paused: h.getPaused(),
      menuOpen: h.getMenuOpen(),
      abilityChanneling: h.abilities.isChanneling,
      abilityHeld: this.heldSlot != null,
      ritualBusy: h.rituals.isBusy,
      handBusy: h.hand.isBusy,
      wardChanneling: h.isWardChanneling(),
    };
  }

  tryBeginAbility(slot: AbilitySlot): void {
    const h = this.host;
    const player = h.getPlayer();
    if (!player) return;
    const gate = canBeginAbility(this.castGateInput());
    if (!gate.ok) {
      if (gate.reason) h.feedback.toast(gate.reason);
      return;
    }
    const cd = h.abilities.cooldown(slot);
    if (cd > 0) {
      const d = getClassDef(h.abilities.loadout[slot]);
      h.feedback.toast(`${d.ability} CD ${cd.toFixed(1)}s`);
      return;
    }
    const aim = this.abilityTarget();
    const ok = h.abilities.begin(slot, this.abilityCallbacks(), aim);
    if (!ok) return;
    const def = getClassDef(h.abilities.loadout[slot]);
    const spell = def.spell;
    const color =
      typeof def.color === 'number' ? classColorHex(def.color) : '#7ec8ff';
    // Instant: log action on fire. Channel: log on successful release.
    if (spell.cast === 'instant') {
      h.combatLog?.action(
        'player',
        'spell',
        spellToken(slot, def.ability || def.id),
        { color }
      );
      this.heldSlot = null;
      this.stopCastAnim();
      h.onPingEnemyMap();
    } else {
      this.heldSlot = slot;
      player.setCasting(true);
      h.onPingEnemyMap(0.35);
    }
  }

  tryReleaseAbility(slot?: AbilitySlot): void {
    const h = this.host;
    if (!canReleaseAbility(this.castGateInput())) return;
    if (slot != null && this.heldSlot != null && this.heldSlot !== slot) return;
    if (this.heldSlot == null && !h.abilities.isChanneling) return;
    const releaseSlot = slot ?? this.heldSlot;
    if (!h.abilities.isChanneling) {
      this.heldSlot = null;
      this.stopCastAnim();
      return;
    }
    // B7: only clear held/anim after a successful release (mana fail keeps charge)
    let fired = false;
    if (releaseSlot != null) {
      fired = h.abilities.releaseSlot(releaseSlot, this.abilityTarget());
    } else {
      fired = h.abilities.release(this.abilityTarget());
    }
    if (fired) {
      const s = (releaseSlot ?? 0) as 0 | 1;
      const def = getClassDef(h.abilities.loadout[s]);
      h.combatLog?.action(
        'player',
        'spell',
        spellToken(s, def.ability || def.id),
        {
          color:
            typeof def.color === 'number'
              ? classColorHex(def.color)
              : '#7ec8ff',
        }
      );
      this.heldSlot = null;
      this.stopCastAnim();
      h.onPingEnemyMap();
    } else if (!h.abilities.isChanneling) {
      this.heldSlot = null;
      this.stopCastAnim();
    } else {
      // Still channeling (e.g. not enough mana) — keep hold for retry
      this.heldSlot = releaseSlot ?? this.heldSlot;
    }
  }

  tryBeginRitual(slot: number): void {
    const h = this.host;
    const player = h.getPlayer();
    if (!player || !h.isTableReady()) return;
    const gate = canBeginRitual(this.castGateInput());
    if (!gate.ok) {
      if (gate.reason) h.feedback.toast(gate.reason);
      return;
    }
    if (!h.summons.canManifest('player')) {
      h.feedback.toast('Max summons (3)');
      return;
    }
    if (!h.hand.canCast(slot, h.playerPool.mana)) {
      h.feedback.toast('Cannot cast — mana or empty slot');
      return;
    }
    const card = h.hand.takeForRitual(slot, h.playerPool.mana);
    if (!card) return;

    if (!h.playerPool.tryDrainMana(card.cost)) {
      h.hand.refundRitual();
      return;
    }
    // Action feed: card play only. Mana cost → head popout.
    h.combatLog?.action(
      'player',
      'card',
      cardToken(slot, card.slug || card.name),
      { color: '#e080ff' }
    );
    h.onManaSpent?.('player', card.cost, 'ritual');

    const enemy = h.getEnemy();
    const threat = enemy
      ? player.position.distanceTo(enemy.position)
      : 10;
    const mult = ritualDurationMultiplier(threat);
    const ok = h.rituals.start(
      'player',
      card,
      player.position.clone(),
      mult,
      h.gear.mods().ritualRadiusMult
    );
    if (!ok) {
      const cost = h.hand.refundRitual();
      h.playerPool.grantMana(cost);
      h.feedback.toast('Cannot place ritual here');
      return;
    }

    player.setCasting(true);
    h.feedback.toast(`Channeling ${card.name}…`);
  }

  private stopCastAnim(): void {
    this.host.getPlayer()?.setCasting(false);
  }

  private abilityTarget(): THREE.Vector3 {
    const player = this.host.getPlayer();
    if (!player) return new THREE.Vector3();
    const f = this.host.chase.forwardFlat;
    const t = player.position.clone().addScaledVector(f, 5.5);
    t.y = player.position.y;
    return t;
  }

  /** Player-side caster callbacks (ARCH-003 factory). */
  private abilityCallbacks(): AbilityCallbacks {
    const h = this.host;
    return buildCasterCallbacks({
      side: 'player',
      playerPool: h.playerPool,
      enemyPool: h.enemyPool,
      statuses: h.statuses,
      damage: h.damage,
      body: {
        applyFoeBodyLock: (req) => h.onFoeBodyLock(req),
        flingCaster: (dir, strength) => {
          h.getPlayer()?.fling(dir, strength);
        },
        knockFoe: (dirX, dirZ, speed) => {
          h.getEnemy()?.applyBlastKnock(dirX, dirZ, speed);
        },
        flingFoe: (dirX, dirZ, strength) => {
          h.getEnemy()?.applyBlastFling(dirX, dirZ, strength);
        },
        placeFoeXZ: (x, z) => {
          const e = h.getEnemy();
          if (!e) return;
          e.fighterBody.placeXZ(x, z);
          e.syncRoot?.();
        },
      },
      casterPos: () =>
        h.getPlayer()?.position.clone() ?? new THREE.Vector3(),
      foePos: () => h.getEnemy()?.aimPoint ?? new THREE.Vector3(),
      castAim: () => this.abilityTarget(),
      casterRitualPos: () => h.rituals.getActivePosition(),
      onFoeDamaged: () => h.getEnemy()?.flashHit(),
      onCasterDamaged: () => {
        h.feedback.flashHurt();
        h.chase.shake(0.12, 0.14);
      },
      toast: (msg) => h.feedback.toast(msg),
      sourceTag: 'ability',
    });
  }

  private wireRituals(): void {
    const h = this.host;
    h.rituals.setCallbacks({
      onComplete: (ritual) => {
        const token = h.matchEpoch.capture();
        this.stopCastAnim();
        void settlePlayerHandoff(ritual, token, {
          epoch: h.matchEpoch,
          hand: h.hand,
          playerPool: h.playerPool,
          summons: h.summons,
          rituals: h.rituals,
          toast: (msg) => h.feedback.toast(msg),
          rivalPos: () => h.getEnemy()?.position.clone() ?? null,
        });
      },
      onInterrupt: (_ritual, reason) => {
        const cost = h.hand.refundRitual();
        if (cost > 0) h.playerPool.grantMana(cost);
        this.stopCastAnim();
        h.feedback.toast(`Ritual shattered (${reason}) · +${cost} MP`);
      },
    });

    h.enemyRituals.setCallbacks({
      onComplete: (ritual) => {
        const token = h.matchEpoch.capture();
        void settleEnemyHandoff(ritual, token, {
          epoch: h.matchEpoch,
          enemyPool: h.enemyPool,
          summons: h.summons,
          enemyRituals: h.enemyRituals,
          toast: (msg) => h.feedback.toast(msg),
          manifestEnemy: manifestEnemyRitual,
          casterPos: () => h.getPlayer()?.position.clone() ?? null,
        });
      },
      onInterrupt: (_ritual, reason) => {
        h.feedback.toast(`Rival ritual broken (${reason})`);
      },
    });
  }
}
