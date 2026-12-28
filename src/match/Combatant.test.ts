import { describe, expect, it } from 'vitest';
import { Combatant } from './Combatant';

describe('Combatant', () => {
  it('regens mana over time up to max', () => {
    const c = new Combatant({
      id: 'player',
      maxHp: 100,
      maxMana: 10,
      manaRegen: 2,
    });
    c.mana = 5;
    c.update(1);
    expect(c.mana).toBeCloseTo(7, 5);
    c.update(10);
    expect(c.mana).toBe(10);
  });

  it('drainMana floors at 0', () => {
    const c = new Combatant({
      id: 'player',
      maxHp: 100,
      maxMana: 10,
      manaRegen: 0,
    });
    expect(c.drainMana(3)).toBe(3);
    expect(c.mana).toBe(7);
    expect(c.drainMana(100)).toBe(7);
    expect(c.mana).toBe(0);
    expect(c.isManaDefeated()).toBe(true);
  });

  it('damageHp to zero', () => {
    const c = new Combatant({
      id: 'enemy',
      maxHp: 100,
      maxMana: 12,
      manaRegen: 0,
    });
    c.damageHp(40);
    expect(c.hp).toBe(60);
    c.damageHp(100);
    expect(c.hp).toBe(0);
    expect(c.isHpDefeated()).toBe(true);
  });

  it('tryDrainMana fails closed without partial spend', () => {
    const c = new Combatant({
      id: 'player',
      maxHp: 100,
      maxMana: 10,
      manaRegen: 0,
    });
    c.mana = 3;
    expect(c.tryDrainMana(5)).toBe(false);
    expect(c.mana).toBe(3);
    expect(c.tryDrainMana(3)).toBe(true);
    expect(c.mana).toBe(0);
  });

  it('tryDrainMana ignores ward absorb (cast costs are exact)', () => {
    const c = new Combatant({
      id: 'player',
      maxHp: 100,
      maxMana: 10,
      manaRegen: 0,
    });
    c.mana = 5;
    c.setWardAbsorb(10);
    expect(c.tryDrainMana(3)).toBe(true);
    expect(c.mana).toBe(2);
    expect(c.wardAbsorb).toBe(10);
  });

  it('absorbDamage subtracts flat bank and leaves remainder', () => {
    const c = new Combatant({
      id: 'player',
      maxHp: 100,
      maxMana: 10,
      manaRegen: 0,
    });
    c.setWardAbsorb(10);
    const a = c.absorbDamage(4);
    expect(a.mitigated).toBe(4);
    expect(a.remaining).toBe(0);
    expect(c.wardAbsorb).toBe(6);

    const b = c.absorbDamage(20);
    expect(b.mitigated).toBe(6);
    expect(b.remaining).toBe(14);
    expect(c.wardAbsorb).toBe(0);
  });

  it('resetPools clears ward absorb', () => {
    const c = new Combatant({
      id: 'player',
      maxHp: 100,
      maxMana: 10,
      manaRegen: 0,
    });
    c.setWardAbsorb(7);
    c.hp = 50;
    c.resetPools();
    expect(c.wardAbsorb).toBe(0);
    expect(c.hp).toBe(100);
    expect(c.mana).toBe(10);
  });
});
