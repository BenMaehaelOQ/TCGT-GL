import { describe, expect, it } from 'vitest';
import { hashUnitId, shouldDecideBrain } from './minionStagger';

describe('minionStagger', () => {
  it('always decides when close', () => {
    expect(
      shouldDecideBrain({
        unitId: 'summon_1',
        frame: 0,
        distToFighter: 3,
        farDist: 14,
        period: 3,
      })
    ).toBe(true);
  });

  it('far units only decide on their phase', () => {
    const id = 'summon_7';
    const period = 3;
    const phase = hashUnitId(id) % period;
    let hits = 0;
    for (let f = 0; f < 12; f++) {
      if (
        shouldDecideBrain({
          unitId: id,
          frame: f,
          distToFighter: 20,
          farDist: 14,
          period,
        })
      ) {
        hits += 1;
        expect(f % period).toBe(phase);
      }
    }
    expect(hits).toBe(4); // 12/3
  });
});
