import { describe, expect, it, vi } from 'vitest';
import { MatchState } from './MatchState';

describe('MatchState', () => {
  it('player HP-zero awards enemy a round then respawns', () => {
    const onRound = vi.fn();
    const m = new MatchState({
      roundsToWin: 3,
      roundEndPause: 0.5,
      respawnDuration: 1,
      onRoundStart: onRound,
    });
    m.forceNewMatch();
    expect(m.phase).toBe('playing');
    expect(onRound).toHaveBeenCalledTimes(1);

    m.onPlayerHpZero();
    expect(m.phase).toBe('round_end');
    expect(m.enemyScore).toBe(1);
    expect(m.lastDefeated).toBe('player');

    m.update(0.6);
    expect(m.phase).toBe('respawning');
    expect(m.respawnCountdown).toBeGreaterThan(0);

    m.update(1.1);
    expect(m.phase).toBe('playing');
    expect(m.round).toBe(2);
    expect(onRound).toHaveBeenCalledTimes(2);
  });

  it('first to 3 ends the match', () => {
    const onEnd = vi.fn();
    const m = new MatchState({ roundsToWin: 3, onMatchEnd: onEnd });
    m.forceNewMatch();
    m.onEnemyHpZero();
    m.forceNewRound(); // skip pause
    m.onEnemyHpZero();
    m.forceNewRound();
    m.onEnemyHpZero();
    expect(m.phase).toBe('match_end');
    expect(m.winner).toBe('player');
    expect(m.playerScore).toBe(3);
    expect(onEnd).toHaveBeenCalledWith('player');
  });

  it('ignores defeat outside playing', () => {
    const m = new MatchState();
    m.suspendToMenu();
    m.onPlayerHpZero();
    expect(m.enemyScore).toBe(0);
    expect(m.phase).toBe('menu');
  });
});
