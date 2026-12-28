import type { InputMap } from '../input/InputMap';
import type { MatchState } from '../match/MatchState';
import type { MatchFeedback } from '../ui/MatchFeedback';
import type { MatchChrome } from '../ui/MatchChrome';
import type { CharSelect } from '../ui/CharSelect';
import type { PauseMenu } from '../ui/PauseMenu';
import type { ClassAbilitySystem } from '../ability/ClassAbilitySystem';
import type { PlayerCastController } from '../combat/PlayerCastController';
import {
  resolveInputPhase,
  type InputPhase,
} from '../input/InputPhase';
import { enterToastLabel } from './matchEnter';

const ENEMY_MAP_LINGER = 2.25;

const TUTORIAL = [
  'Shift to roll / air-dodge · double-tap WASD still works · run is default',
  '1–3 plant a ritual · F cancels ritual or ward channel (refund)',
  'Hold R ward (0.5s=1 absorb, max 10) · hit while charging dumps this hold',
  'Q/E cast · ward pips under your bars show absorb bank',
];

export interface MatchLifecycleDeps {
  input: InputMap;
  match: MatchState;
  feedback: MatchFeedback;
  matchChrome: MatchChrome;
  charSelect: CharSelect;
  pauseMenu: PauseMenu;
  abilities: ClassAbilitySystem;
  casts: PlayerCastController;
  canvas: HTMLCanvasElement;
  overlayEl: HTMLElement | null;
  isTableReady: () => boolean;
  softReset: () => void;
  gearName: () => string;
  rivalGearName: () => string;
}

/**
 * Entered / paused / tutorial / overlay + ARCH-014 input phase ownership.
 * Single source for select | playing | paused | rebind.
 */
export class MatchLifecycle {
  entered = false;
  enteringMatch = false;
  paused = false;
  enemyMapRevealT = 0;
  wasAbilityChanneling = false;
  private tutorialStep = 0;
  private readonly d: MatchLifecycleDeps;

  constructor(deps: MatchLifecycleDeps) {
    this.d = deps;
  }

  /**
   * ARCH-014: canonical input phase for routers / MiniMap / CharSelect.
   */
  getInputPhase(): InputPhase {
    return resolveInputPhase({
      entered: this.entered,
      paused: this.paused,
      pauseMenuOpen: this.d.pauseMenu.isOpen,
      rebinding: this.d.pauseMenu.isRebinding,
    });
  }

  pingEnemyMap(seconds = ENEMY_MAP_LINGER): void {
    this.enemyMapRevealT = Math.max(this.enemyMapRevealT, seconds);
  }

  setPaused(on: boolean): void {
    const d = this.d;
    if (on) {
      if (d.abilities.isChanneling || d.casts.abilityHeldSlot != null) {
        d.casts.cancelChannel();
      }
      this.paused = true;
      d.pauseMenu.show();
      document.exitPointerLock();
      d.feedback.toast('Paused');
    } else {
      this.paused = false;
      d.pauseMenu.hide();
      if (this.entered && d.match.isLive()) {
        void d.canvas.requestPointerLock();
      }
      d.feedback.toast('Resumed');
    }
  }

  forceUnpause(): void {
    this.paused = false;
    this.d.pauseMenu.hide();
  }

  returnToCharSelect(): void {
    const d = this.d;
    this.setPaused(false);
    d.pauseMenu.hide();
    this.entered = false;
    this.enteringMatch = false;
    d.matchChrome.setPhase('select');
    document.exitPointerLock();
    d.input.clearStuck();
    d.softReset();
    d.charSelect.show();
    d.overlayEl?.classList.remove('hidden');
    d.feedback.setStatus('Character select · Space to enter when ready');
    d.feedback.toast('Character select');
  }

  dismissOverlay(): void {
    const d = this.d;
    if (this.entered) return;
    if (!d.isTableReady()) {
      d.feedback.toast('Still loading…');
      this.enteringMatch = false;
      return;
    }
    this.entered = true;
    this.enteringMatch = false;
    d.charSelect.hide();
    d.overlayEl?.classList.add('hidden');
    d.pauseMenu.hide();
    d.input.clearStuck();
    d.matchChrome.setPhase('playing');
    d.match.beginFromMenu();
    void d.canvas.requestPointerLock();
    const s = d.charSelect.getState();
    d.feedback.toast(enterToastLabel(s, d.gearName(), d.rivalGearName()));
    this.tutorialStep = 0;
    this.pushTutorial();
  }

  /** Clear fog / channel edge flags on soft-reset. */
  resetMapFlags(): void {
    this.enemyMapRevealT = 0;
    this.wasAbilityChanneling = false;
  }

  private pushTutorial(): void {
    if (this.tutorialStep >= TUTORIAL.length) return;
    const msg = TUTORIAL[this.tutorialStep++]!;
    const d = this.d;
    setTimeout(() => {
      if (this.entered && d.match.isLive()) d.feedback.toast(msg);
      if (this.tutorialStep < TUTORIAL.length) {
        setTimeout(() => this.pushTutorial(), 3200);
      }
    }, this.tutorialStep === 1 ? 900 : 0);
  }
}
