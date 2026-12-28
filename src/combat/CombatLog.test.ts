import { describe, expect, it } from 'vitest';
import { CombatLog } from './CombatLog';

describe('CombatLog', () => {
  it('keeps at most cap entries per side (drops oldest)', () => {
    const log = new CombatLog(8);
    for (let i = 0; i < 10; i++) {
      log.action('player', 'state', `P${i}`);
    }
    const snap = log.snapshot('player');
    expect(snap).toHaveLength(8);
    expect(snap[0]!.token).toBe('P2');
    expect(snap[7]!.token).toBe('P9');
  });

  it('isolates player and enemy rings (actor split, not kind split)', () => {
    const log = new CombatLog(8);
    log.action('player', 'melee', 'MLY');
    log.action('player', 'spell', 'Q·FB');
    log.action('enemy', 'spell', 'BOLT');
    expect(log.snapshot('player').map((e) => e.token)).toEqual([
      'MLY',
      'Q·FB',
    ]);
    expect(log.snapshot('enemy').map((e) => e.token)).toEqual(['BOLT']);
  });

  it('truncates tokens to 8 chars', () => {
    const log = new CombatLog(3);
    const e = log.action('player', 'card', 'LONGTOKEN99');
    expect(e.token).toBe('LONGTOKE');
  });

  it('clear(side) only wipes one ring', () => {
    const log = new CombatLog(4);
    log.action('player', 'move', '↑');
    log.action('enemy', 'move', '↑');
    log.clear('player');
    expect(log.snapshot('player')).toHaveLength(0);
    expect(log.snapshot('enemy')).toHaveLength(1);
  });

  it('assigns increasing ids', () => {
    const log = new CombatLog(8);
    const a = log.action('player', 'state', 'A', { t: 1 });
    const b = log.action('player', 'state', 'B', { t: 2 });
    expect(b.id).toBeGreaterThan(a.id);
  });
});
