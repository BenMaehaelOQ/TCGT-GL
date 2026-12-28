import { describe, expect, it, vi } from 'vitest';
import {
  createEnemyCombatant,
  createPlayerCombatant,
} from '../match/Combatant';
import { DamageService } from './DamageService';
import { StatusBag } from './StatusBag';

function make(opts: { onPlayerTagged?: () => boolean } = {}) {
  const playerPool = createPlayerCombatant();
  const enemyPool = createEnemyCombatant();
  const statuses = new StatusBag();
  const onDefeated = vi.fn();
  const onPlayerTagged = opts.onPlayerTagged
    ? vi.fn(opts.onPlayerTagged)
    : undefined;
  let invuln = false;
  const dmg = new DamageService({
    playerPool,
    enemyPool,
    statuses,
    isInvulnerable: (t) => (t === 'player' ? invuln : false),
    onDefeated,
    onPlayerTagged,
  });
  return {
    dmg,
    playerPool,
    enemyPool,
    statuses,
    onDefeated,
    onPlayerTagged,
    setInvuln: (v: boolean) => {
      invuln = v;
    },
  };
}

describe('DamageService', () => {
  it('applies raw HP and reports applied amount', () => {
    const { dmg, enemyPool } = make();
    const hp0 = enemyPool.hp;
    const r = dmg.applyHp('enemy', 10, { applyCurse: false, source: 'test' });
    expect(r.applied).toBe(10);
    expect(r.scaled).toBe(10);
    expect(r.defeated).toBe(false);
    expect(enemyPool.hp).toBe(hp0 - 10);
  });

  it('multiplies by curse when applyCurse default true', () => {
    const { dmg, enemyPool, statuses } = make();
    statuses.apply('enemy', 'curse', 3, 1.3);
    const hp0 = enemyPool.hp;
    const r = dmg.applyHp('enemy', 10);
    expect(r.scaled).toBeCloseTo(13, 5);
    expect(r.applied).toBeCloseTo(13, 5);
    expect(enemyPool.hp).toBeCloseTo(hp0 - 13, 5);
  });

  it('skips curse when applyCurse false (burn / melee path)', () => {
    const { dmg, enemyPool, statuses } = make();
    statuses.apply('enemy', 'curse', 3, 1.5);
    const hp0 = enemyPool.hp;
    dmg.applyHp('enemy', 10, { applyCurse: false, source: 'burn' });
    expect(enemyPool.hp).toBe(hp0 - 10);
  });

  it('blocks when respectsIFrames and invulnerable', () => {
    const { dmg, playerPool, setInvuln, onDefeated } = make();
    setInvuln(true);
    const hp0 = playerPool.hp;
    const r = dmg.applyHp('player', 20, {
      applyCurse: false,
      respectsIFrames: true,
      source: 'telegraph',
    });
    expect(r.blocked).toBe(true);
    expect(r.applied).toBe(0);
    expect(playerPool.hp).toBe(hp0);
    expect(onDefeated).not.toHaveBeenCalled();
  });

  it('notifies defeat once when HP reaches zero', () => {
    const { dmg, enemyPool, onDefeated } = make();
    dmg.applyHp('enemy', enemyPool.hp + 5, { applyCurse: false });
    expect(enemyPool.isHpDefeated()).toBe(true);
    expect(onDefeated).toHaveBeenCalledTimes(1);
    expect(onDefeated).toHaveBeenCalledWith('enemy');
  });

  it('execute forces kill without curse mult', () => {
    const { dmg, enemyPool, statuses, onDefeated } = make();
    statuses.apply('enemy', 'curse', 3, 2);
    enemyPool.damageHp(enemyPool.hp - 5); // leave 5 HP via pool (test setup)
    const r = dmg.execute('enemy', { source: 'cursed_execute' });
    expect(r.defeated).toBe(true);
    expect(enemyPool.hp).toBe(0);
    expect(onDefeated).toHaveBeenCalledWith('enemy');
  });

  it('burn-style dt chip path (applyCurse false)', () => {
    const { dmg, playerPool } = make();
    const dps = 3;
    const dt = 0.5;
    const hp0 = playerPool.hp;
    dmg.applyHp('player', dps * dt, { applyCurse: false, source: 'burn' });
    expect(playerPool.hp).toBeCloseTo(hp0 - 1.5, 5);
  });

  it('ward absorb mitigates before HP', () => {
    const { dmg, playerPool } = make();
    playerPool.setWardAbsorb(10);
    const hp0 = playerPool.hp;
    const r = dmg.applyHp('player', 15, { applyCurse: false, source: 'bolt' });
    expect(r.mitigated).toBe(10);
    expect(r.applied).toBe(5);
    expect(playerPool.hp).toBe(hp0 - 5);
    expect(playerPool.wardAbsorb).toBe(0);
  });

  it('partial ward leaves remaining bank', () => {
    const { dmg, playerPool } = make();
    playerPool.setWardAbsorb(8);
    const hp0 = playerPool.hp;
    const r = dmg.applyHp('player', 3, { applyCurse: false });
    expect(r.mitigated).toBe(3);
    expect(r.applied).toBe(0);
    expect(playerPool.hp).toBe(hp0);
    expect(playerPool.wardAbsorb).toBe(5);
  });

  it('execute ignores ward', () => {
    const { dmg, playerPool, onDefeated } = make();
    playerPool.setWardAbsorb(10);
    playerPool.damageHp(playerPool.hp - 20);
    const r = dmg.execute('player', { source: 'test_execute' });
    expect(r.defeated).toBe(true);
    expect(playerPool.hp).toBe(0);
    expect(r.mitigated).toBe(0);
    expect(r.wardShattered).toBe(false);
    expect(onDefeated).toHaveBeenCalledWith('player');
  });

  it('tags player for ward shatter on discrete hits', () => {
    const { dmg, onPlayerTagged } = make({ onPlayerTagged: () => true });
    const r = dmg.applyHp('player', 5, { applyCurse: false, source: 'bolt' });
    expect(onPlayerTagged).toHaveBeenCalled();
    expect(r.wardShattered).toBe(true);
  });

  it('burn does not notify ward shatter (soft chip)', () => {
    const { dmg, onPlayerTagged } = make({ onPlayerTagged: () => true });
    const r = dmg.applyHp('player', 2, { applyCurse: false, source: 'burn' });
    expect(onPlayerTagged).not.toHaveBeenCalled();
    expect(r.wardShattered).toBe(false);
  });

  it('i-frame block does not notify ward shatter', () => {
    const { dmg, setInvuln, onPlayerTagged } = make({
      onPlayerTagged: () => true,
    });
    setInvuln(true);
    const r = dmg.applyHp('player', 20, {
      applyCurse: false,
      respectsIFrames: true,
      source: 'telegraph',
    });
    expect(r.blocked).toBe(true);
    expect(onPlayerTagged).not.toHaveBeenCalled();
    expect(r.wardShattered).toBe(false);
  });
});
