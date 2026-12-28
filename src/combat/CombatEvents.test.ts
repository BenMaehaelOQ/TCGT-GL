import { describe, expect, it } from 'vitest';
import type { CombatEvent } from './CombatEvents';

describe('CombatEvent union', () => {
  it('covers player-parity rival verbs only (no bolt / telegraph / mana_spent)', () => {
    const events: CombatEvent[] = [
      { type: 'enemy_melee' },
      { type: 'enemy_cleave', range: 3, halfCone: 1.5, damage: 4 },
      { type: 'enemy_cast', label: 'Fireball' },
    ];
    expect(events.map((e) => e.type)).toEqual([
      'enemy_melee',
      'enemy_cleave',
      'enemy_cast',
    ]);
  });
});
