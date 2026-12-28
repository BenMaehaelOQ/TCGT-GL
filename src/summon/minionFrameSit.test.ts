import { describe, expect, it } from 'vitest';
import { buildMinionFrameSit } from './minionFrameSit';

describe('buildMinionFrameSit', () => {
  it('foeUnitsFor merges opposite deck + opposite risen once', () => {
    const sit = buildMinionFrameSit({
      fighters: {
        player: { x: 0, y: 0, z: 0 },
        enemy: { x: 10, y: 0, z: 0 },
      },
      deckByOwner: {
        player: [{ id: 'summon_1', x: 1, y: 0, z: 0 }],
        enemy: [{ id: 'summon_2', x: 9, y: 0, z: 0 }],
      },
      risenByOwner: {
        player: [{ id: 'risen_1', x: 2, y: 0, z: 0 }],
        enemy: [{ id: 'risen_2', x: 8, y: 0, z: 0 }],
      },
    });

    const foeP = sit.foeUnitsFor('player');
    expect(foeP.map((u) => u.id).sort()).toEqual(['risen_2', 'summon_2']);
    expect(sit.fighterFoe('player').x).toBe(10);

    const foeE = sit.foeUnitsFor('enemy');
    expect(foeE.map((u) => u.id).sort()).toEqual(['risen_1', 'summon_1']);
  });
});
