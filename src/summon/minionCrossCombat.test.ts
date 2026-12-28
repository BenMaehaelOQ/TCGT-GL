import { describe, expect, it } from 'vitest';
import { MinionDamageBus } from './minionDamageBus';
import { makeRisenId, makeSummonId } from './minionIds';

/**
 * Host-agnostic simulation of D0 cross-host damage.
 * Mirrors SummonSystem.damageUnit + GraveSystem.damageUnit registration order.
 */
describe('minion cross-host combat (D0)', () => {
  it('deck hit damages risen; risen hit damages deck; peer risen hits peer', () => {
    const summons = new Map<string, number>([[makeSummonId(1), 10]]);
    const risenPlayer = new Map<string, number>([[makeRisenId(1), 4]]);
    const risenEnemy = new Map<string, number>([[makeRisenId(2), 4]]);

    const bus = new MinionDamageBus();
    bus.add((id, dmg) => {
      const hp = summons.get(id);
      if (hp == null) return false;
      summons.set(id, hp - dmg);
      return true;
    });
    bus.add((id, dmg) => {
      const hp = risenPlayer.get(id);
      if (hp == null) return false;
      risenPlayer.set(id, hp - dmg);
      return true;
    });
    bus.add((id, dmg) => {
      const hp = risenEnemy.get(id);
      if (hp == null) return false;
      risenEnemy.set(id, hp - dmg);
      return true;
    });

    // Deck → enemy risen
    expect(bus.tryDamage(makeRisenId(2), 3)).toBe(true);
    expect(risenEnemy.get(makeRisenId(2))).toBe(1);

    // Enemy risen → deck
    expect(bus.tryDamage(makeSummonId(1), 2.2)).toBe(true);
    expect(summons.get(makeSummonId(1))).toBeCloseTo(7.8, 5);

    // Risen → peer risen (not fighter)
    expect(bus.tryDamage(makeRisenId(1), 4)).toBe(true);
    expect(risenPlayer.get(makeRisenId(1))).toBe(0);

    // Unknown id: no claim (caller must NOT fall through to fighter)
    expect(bus.tryDamage(makeRisenId(99), 1)).toBe(false);
  });
});
