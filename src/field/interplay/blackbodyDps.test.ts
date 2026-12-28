import { describe, expect, it } from 'vitest';
import { blackbodyExtraDps } from './blackbodyDps';

describe('blackbodyExtraDps', () => {
  it('uses residual fuel after fire is consumed', () => {
    expect(
      blackbodyExtraDps({ patchAtFoe: 0, nearFire: 0, fuel: 3 })
    ).toBe(3);
  });

  it('does not stack additive sources — max only', () => {
    expect(
      blackbodyExtraDps({ patchAtFoe: 3, nearFire: 3, fuel: 3 })
    ).toBe(3);
  });

  it('never includes burn (caller must not pass it)', () => {
    // Documented contract: only presence channels. Burn is CombatLoop.
    const dps = blackbodyExtraDps({
      patchAtFoe: 0,
      nearFire: 0,
      fuel: 3,
    });
    // If someone re-adds burn into this, instakill returns
    expect(dps).toBeLessThanOrEqual(3);
  });

  it('zero when uncharged empty fuel and no patches', () => {
    expect(
      blackbodyExtraDps({ patchAtFoe: 0, nearFire: 0, fuel: 0 })
    ).toBe(0);
  });
});
