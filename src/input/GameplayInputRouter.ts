import {
  canMelee,
  combatInputBlocked,
} from '../combat/CastGate';
import type { PlayerCastController } from '../combat/PlayerCastController';
import { BINDINGS } from './bindings';
import type { AbilitySlot } from '../ability/abilityTypes';
import type { MatchState } from '../match/MatchState';
import type { HandSystem } from '../hand/HandSystem';
import type { MatchFeedback } from '../ui/MatchFeedback';
import type { PauseMenu } from '../ui/PauseMenu';
import type { Combatant } from '../match/Combatant';
import type { EnemyController } from '../actor/EnemyController';
import type { DamageService } from '../combat/DamageService';
import type { GameIntent } from './GameIntent';
import {
  combatKeysAllowed,
  pauseToggleAllowed,
  type InputPhase,
} from './InputPhase';

export interface GameplayInputHost {
  getEntered: () => boolean;
  getPaused: () => boolean;
  setPaused: (on: boolean) => void;
  /** ARCH-014: select | playing | paused | rebind */
  getInputPhase: () => InputPhase;
  pauseMenu: PauseMenu;
  match: MatchState;
  casts: PlayerCastController;
  hand: HandSystem;
  feedback: MatchFeedback;
  playerPool: Combatant;
  enemyPool: Combatant;
  damage: DamageService;
  getEnemy: () => EnemyController | null;
  softReset: () => void;
  forceNewMatch: () => void;
  rebuildDungeonRandom: () => void;
  tryMelee: () => void;
  tryBeginWard: () => void;
  tryReleaseWard: () => void;
}

/**
 * Gameplay key routing: KeyboardEvent → GameIntent → host.
 */
export class GameplayInputRouter {
  private detach: (() => void) | null = null;
  private readonly host: GameplayInputHost;

  constructor(host: GameplayInputHost) {
    this.host = host;
  }

  attach(target: Window = window): () => void {
    const onKeyUp = (e: KeyboardEvent) => {
      const intent = mapKeyUp(e.code);
      if (!intent) return;
      // Always allow cast/ward release so pause/rebind can't trap a hold-R/Q/E.
      // Begin intents still gated on keydown via combatKeysAllowed.
      this.dispatch(intent);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const intent = this.mapKeyDown(e);
      if (intent) this.dispatch(intent);
    };

    // Capture: rebind / pause menu keys first (isolated from combat bubble)
    const onCapture = (e: KeyboardEvent) => {
      if (this.host.pauseMenu.isOpen && this.host.pauseMenu.handleKey(e.code)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    target.addEventListener('keyup', onKeyUp);
    target.addEventListener('keydown', onKeyDown);
    target.addEventListener('keydown', onCapture, true);

    this.detach = () => {
      target.removeEventListener('keyup', onKeyUp);
      target.removeEventListener('keydown', onKeyDown);
      target.removeEventListener('keydown', onCapture, true);
    };
    return this.detach;
  }

  dispose(): void {
    this.detach?.();
    this.detach = null;
  }

  /** Map keydown → intent (null = ignore). Phase-gated (ARCH-014). */
  mapKeyDown(e: KeyboardEvent): GameIntent | null {
    const h = this.host;
    const phase = h.getInputPhase();
    const entered = h.getEntered();
    const match = h.match;
    const playing = combatKeysAllowed(phase);

    // Pause toggle: playing or paused only (not select / rebind)
    if (
      e.code === 'KeyP' &&
      pauseToggleAllowed(phase) &&
      (match.isLive() ||
        match.phase === 'round_end' ||
        match.phase === 'respawning')
    ) {
      return { type: 'pause_toggle' };
    }

    // Select / rebind / paused: no combat mapping (rebind handled in capture)
    if (!playing) {
      if (
        phase === 'paused' &&
        e.code === 'Escape' &&
        document.pointerLockElement
      ) {
        return { type: 'escape_pointer' };
      }
      return null;
    }

    if (combatInputBlocked(h.casts.castGateInput())) {
      if (e.code === 'Escape' && document.pointerLockElement) {
        return { type: 'escape_pointer' };
      }
      return null;
    }

    // Digits / Q / E / R ignore Shift (sprint). Mid-match model swap is gone —
    // char select owns fighter pick only.
    if (match.isLive()) {
      if (e.code === 'Digit1') return { type: 'ritual', slot: 0 };
      if (e.code === 'Digit2') return { type: 'ritual', slot: 1 };
      if (e.code === 'Digit3') return { type: 'ritual', slot: 2 };
      if (e.code === 'KeyQ') return { type: 'cast_begin', slot: 0 };
      if (e.code === 'KeyE') return { type: 'cast_begin', slot: 1 };
      // R wards while live even with Shift (sprint). Soft-reset is pause menu.
      if (e.code === 'KeyR') return { type: 'ward_begin' };
    }

    if (e.code === 'Escape' && document.pointerLockElement) {
      return { type: 'escape_pointer' };
    }
    if (!entered) return null;

    // Soft reset lives in the pause menu only (Shift is sprint — never chord R).
    if (e.code === 'KeyR' && e.shiftKey && match.phase === 'match_end') {
      return { type: 'force_new_match' };
    }
    if (e.code === 'KeyN') return { type: 'rebuild_dungeon_random' };
    if (e.code === BINDINGS.melee) {
      if (canMelee(h.casts.castGateInput())) return { type: 'melee' };
    }
    if (e.code === 'KeyM' && match.phase === 'match_end') {
      return { type: 'force_new_match' };
    }
    if (e.code === 'KeyK' && match.isLive()) return { type: 'test_drain_player' };
    if (e.code === 'KeyJ' && match.isLive()) return { type: 'test_drain_enemy' };
    return null;
  }

  dispatch(intent: GameIntent): void {
    const h = this.host;
    switch (intent.type) {
      case 'pause_toggle':
        h.setPaused(!h.getPaused());
        break;
      case 'escape_pointer':
        document.exitPointerLock();
        break;
      case 'cast_begin':
        h.casts.tryBeginAbility(intent.slot);
        break;
      case 'cast_release':
        h.casts.tryReleaseAbility(intent.slot);
        break;
      case 'ward_begin':
        h.tryBeginWard();
        break;
      case 'ward_release':
        h.tryReleaseWard();
        break;
      case 'ritual':
        h.casts.tryBeginRitual(intent.slot);
        break;
      case 'melee':
        h.tryMelee();
        break;
      case 'soft_reset':
        h.softReset();
        break;
      case 'force_new_match':
        h.forceNewMatch();
        break;
      case 'rebuild_dungeon_random':
        h.rebuildDungeonRandom();
        break;
      case 'test_drain_player':
        h.damage.applyHp('player', 15, {
          applyCurse: false,
          source: 'debug',
        });
        h.feedback.flashHurt();
        break;
      case 'test_drain_enemy':
        h.damage.applyHp('enemy', 15, {
          applyCurse: false,
          source: 'debug',
        });
        h.getEnemy()?.flashHit();
        break;
      default: {
        const _exhaustive: never = intent;
        void _exhaustive;
      }
    }
  }
}

function mapKeyUp(code: string): GameIntent | null {
  if (code === 'KeyQ') return { type: 'cast_release', slot: 0 as AbilitySlot };
  if (code === 'KeyE') return { type: 'cast_release', slot: 1 as AbilitySlot };
  if (code === 'KeyR') return { type: 'ward_release' };
  return null;
}
