/**
 * Single owner for in-match HUD chrome visibility.
 * Prevents each widget inventing its own show/hide + z-index corner.
 */
export type MatchChromePhase = 'select' | 'playing';

export interface MatchChromeWidgets {
  setMatchHudVisible: (v: boolean) => void;
  setMiniMapVisible: (v: boolean) => void;
  setHandVisible: (v: boolean) => void;
  /** Optional: re-bind dungeon when entering play */
  onEnterPlay?: () => void;
}

export class MatchChrome {
  private phase: MatchChromePhase = 'select';
  private readonly widgets: MatchChromeWidgets;

  constructor(widgets: MatchChromeWidgets) {
    this.widgets = widgets;
    this.apply();
  }

  getPhase(): MatchChromePhase {
    return this.phase;
  }

  setPhase(phase: MatchChromePhase): void {
    if (this.phase === phase) return;
    this.phase = phase;
    this.apply();
    if (phase === 'playing') this.widgets.onEnterPlay?.();
  }

  private apply(): void {
    const play = this.phase === 'playing';
    this.widgets.setMatchHudVisible(play);
    this.widgets.setMiniMapVisible(play);
    this.widgets.setHandVisible(play);
  }
}
