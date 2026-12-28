import { FEEL } from '../data/feel';

export type MatchPhase =
  | 'menu'
  | 'playing'
  | 'round_end'
  | 'respawning'
  | 'match_end';

export interface MatchSnapshot {
  playerScore: number;
  enemyScore: number;
  round: number;
  roundsToWin: number;
  phase: MatchPhase;
  respawnCountdown: number;
  winner: 'player' | 'enemy' | null;
  lastDefeated: 'player' | 'enemy' | null;
}

export interface MatchStateOpts {
  roundsToWin?: number;
  roundEndPause?: number;
  respawnDuration?: number;
  onRoundStart?: () => void;
  onMatchEnd?: (winner: 'player' | 'enemy') => void;
  onPhaseChange?: (phase: MatchPhase) => void;
}

/**
 * First-to-N rounds. Both sides lose the round on HP-zero
 * (callers invoke onPlayerHpZero / onEnemyHpZero).
 * Mana is a cast resource only.
 */
export class MatchState {
  playerScore = 0;
  enemyScore = 0;
  round = 1;
  readonly roundsToWin: number;
  phase: MatchPhase = 'menu';
  respawnCountdown = 0;
  lastDefeated: 'player' | 'enemy' | null = null;
  winner: 'player' | 'enemy' | null = null;

  private roundEndPauseLeft = 0;
  private readonly roundEndPause: number;
  private readonly respawnDuration: number;
  private readonly onRoundStart?: () => void;
  private readonly onMatchEnd?: (winner: 'player' | 'enemy') => void;
  private readonly onPhaseChange?: (phase: MatchPhase) => void;

  constructor(opts: MatchStateOpts = {}) {
    this.roundsToWin = opts.roundsToWin ?? FEEL.roundsToWin;
    this.roundEndPause = opts.roundEndPause ?? FEEL.roundEndPause;
    this.respawnDuration = opts.respawnDuration ?? FEEL.respawnDuration;
    this.onRoundStart = opts.onRoundStart;
    this.onMatchEnd = opts.onMatchEnd;
    this.onPhaseChange = opts.onPhaseChange;
  }

  isPlaying(): boolean {
    return this.phase === 'playing';
  }

  /** Combat/regen/AI should run. */
  isLive(): boolean {
    return this.phase === 'playing';
  }

  private setPhase(phase: MatchPhase): void {
    if (this.phase === phase) return;
    this.phase = phase;
    this.onPhaseChange?.(phase);
  }

  update(delta: number): void {
    if (this.phase === 'round_end') {
      this.roundEndPauseLeft -= delta;
      if (this.roundEndPauseLeft <= 0) {
        this.respawnCountdown = this.respawnDuration;
        this.setPhase('respawning');
      }
      return;
    }

    if (this.phase === 'respawning') {
      this.respawnCountdown -= delta;
      if (this.respawnCountdown <= 0) {
        this.beginNextRound();
      }
    }
  }

  onPlayerHpZero(): void {
    if (this.phase !== 'playing') return;
    this.handleDefeat('player');
  }

  onEnemyHpZero(): void {
    if (this.phase !== 'playing') return;
    this.handleDefeat('enemy');
  }

  forceNewRound(): void {
    this.winner = null;
    this.lastDefeated = null;
    this.roundEndPauseLeft = 0;
    this.respawnCountdown = 0;
    this.setPhase('playing');
    this.onRoundStart?.();
  }

  forceNewMatch(): void {
    this.playerScore = 0;
    this.enemyScore = 0;
    this.round = 1;
    this.winner = null;
    this.lastDefeated = null;
    this.roundEndPauseLeft = 0;
    this.respawnCountdown = 0;
    this.setPhase('playing');
    this.onRoundStart?.();
  }

  suspendToMenu(): void {
    this.playerScore = 0;
    this.enemyScore = 0;
    this.round = 1;
    this.winner = null;
    this.lastDefeated = null;
    this.roundEndPauseLeft = 0;
    this.respawnCountdown = 0;
    this.setPhase('menu');
  }

  beginFromMenu(): void {
    this.forceNewMatch();
  }

  getSnapshot(): MatchSnapshot {
    return {
      playerScore: this.playerScore,
      enemyScore: this.enemyScore,
      round: this.round,
      roundsToWin: this.roundsToWin,
      phase: this.phase,
      respawnCountdown: Math.max(0, this.respawnCountdown),
      winner: this.winner,
      lastDefeated: this.lastDefeated,
    };
  }

  private handleDefeat(defeated: 'player' | 'enemy'): void {
    this.lastDefeated = defeated;
    if (defeated === 'player') this.enemyScore += 1;
    else this.playerScore += 1;

    if (this.playerScore >= this.roundsToWin) {
      this.winner = 'player';
      this.setPhase('match_end');
      this.onMatchEnd?.('player');
      return;
    }
    if (this.enemyScore >= this.roundsToWin) {
      this.winner = 'enemy';
      this.setPhase('match_end');
      this.onMatchEnd?.('enemy');
      return;
    }

    this.roundEndPauseLeft = this.roundEndPause;
    this.respawnCountdown = 0;
    this.setPhase('round_end');
  }

  private beginNextRound(): void {
    this.round += 1;
    this.respawnCountdown = 0;
    this.roundEndPauseLeft = 0;
    this.lastDefeated = null;
    this.setPhase('playing');
    this.onRoundStart?.();
  }
}
