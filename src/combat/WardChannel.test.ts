import { describe, expect, it } from 'vitest';
import { Combatant } from '../match/Combatant';
import { FEEL } from '../data/feel';
import { WardChannel } from './WardChannel';

function makePool(mana = 10): Combatant {
  const c = new Combatant({
    id: 'player',
    maxHp: 100,
    maxMana: 10,
    manaRegen: 0,
  });
  c.mana = mana;
  return c;
}

describe('WardChannel (live bank)', () => {
  it('charges into wardAbsorb and spends mana 1:1', () => {
    const ch = new WardChannel();
    const p = makePool(10);
    expect(ch.begin(p)).toBe(true);
    ch.tick(1, p);
    expect(p.wardAbsorb).toBeCloseTo(FEEL.wardChargePerSec, 5);
    expect(p.mana).toBeCloseTo(10 - FEEL.wardChargePerSec, 5);
  });

  it('emits ring on integer crossing', () => {
    const ch = new WardChannel();
    const p = makePool(10);
    ch.begin(p);
    // 0.4s at 2/s → 0.8 (no new integer from 0)
    expect(ch.tick(0.4, p)).toBe('none');
    // another 0.2s → 1.2
    expect(ch.tick(0.2, p)).toBe('ring');
  });

  it('full charge auto-commits', () => {
    const ch = new WardChannel();
    const p = makePool(10);
    ch.begin(p);
    const fullTime = FEEL.wardMaxCharges / FEEL.wardChargePerSec;
    expect(ch.tick(fullTime + 0.01, p)).toBe('auto_committed');
    expect(ch.isChanneling).toBe(false);
    expect(p.wardAbsorb).toBe(FEEL.wardMaxCharges);
  });

  it('re-channel tops up existing absorb', () => {
    const ch = new WardChannel();
    const p = makePool(10);
    p.setWardAbsorb(1);
    ch.begin(p);
    ch.tick(0.5, p);
    expect(p.wardAbsorb).toBeCloseTo(2, 5);
    ch.release(p);
    expect(p.wardAbsorb).toBeCloseTo(2, 5);
  });

  it('soft cancel strips only gains above baseline', () => {
    const ch = new WardChannel();
    const p = makePool(10);
    p.setWardAbsorb(3);
    ch.begin(p);
    ch.tick(1, p); // +2 → 5
    expect(ch.cancel(p, true)).toBe(true);
    expect(p.wardAbsorb).toBeCloseTo(3, 5);
    expect(p.mana).toBeCloseTo(10, 5);
  });

  it('hit after partial absorb: damage sticks, only leftover gains strip', () => {
    const ch = new WardChannel();
    const p = makePool(10);
    p.setWardAbsorb(3);
    ch.begin(p);
    ch.tick(1, p); // baseline 3, absorb 5
    p.absorbDamage(3); // absorb 2
    ch.cancel(p, false);
    // 2 < baseline 3 → keep 2 (damage stuck; no over-claw)
    expect(p.wardAbsorb).toBeCloseTo(2, 5);
    expect(p.mana).toBeCloseTo(8, 5);
  });

  it('hit that zeros bank leaves zero after cancel', () => {
    const ch = new WardChannel();
    const p = makePool(10);
    p.setWardAbsorb(2);
    ch.begin(p);
    ch.tick(1, p); // 4
    p.absorbDamage(10); // 0
    ch.cancel(p, false);
    expect(p.wardAbsorb).toBe(0);
  });

  it('begin fails at max', () => {
    const ch = new WardChannel();
    const p = makePool(10);
    p.setWardAbsorb(FEEL.wardMaxCharges);
    expect(ch.begin(p)).toBe(false);
  });
});
