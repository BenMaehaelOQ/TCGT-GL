import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  createEnemyCombatant,
  createPlayerCombatant,
} from '../match/Combatant';
import { buildCasterCallbacks } from './buildCasterCallbacks';
import { DamageService } from './DamageService';
import { StatusBag } from './StatusBag';

function makeBody() {
  return {
    applyFoeBodyLock: vi.fn(),
    flingCaster: vi.fn(),
    knockFoe: vi.fn(),
    flingFoe: vi.fn(),
    placeFoeXZ: vi.fn(),
  };
}

function make(side: 'player' | 'enemy') {
  const playerPool = createPlayerCombatant();
  const enemyPool = createEnemyCombatant();
  const statuses = new StatusBag();
  const matchCalls: string[] = [];
  const damage = new DamageService({
    playerPool,
    enemyPool,
    statuses,
    onDefeated: (t) => matchCalls.push(t),
  });
  const body = makeBody();
  const toast = vi.fn();
  const cbs = buildCasterCallbacks({
    side,
    playerPool,
    enemyPool,
    statuses,
    damage,
    body,
    casterPos: () =>
      side === 'player'
        ? new THREE.Vector3(1, 0, 0)
        : new THREE.Vector3(9, 0, 0),
    foePos: () =>
      side === 'player'
        ? new THREE.Vector3(9, 0, 0)
        : new THREE.Vector3(1, 0, 0),
    castAim: () => new THREE.Vector3(5, 0, 0),
    toast,
    toastPrefix: side === 'enemy' ? 'Rival · ' : '',
    sourceTag: side === 'player' ? 'ability' : 'rival_ability',
  });
  return {
    cbs,
    playerPool,
    enemyPool,
    statuses,
    body,
    toast,
    matchCalls,
  };
}

describe('buildCasterCallbacks', () => {
  it('player caster: foe damage hits enemy pool', () => {
    const { cbs, enemyPool } = make('player');
    const hp0 = enemyPool.hp;
    cbs.onDamageFoeHp(12);
    expect(enemyPool.hp).toBe(hp0 - 12);
  });

  it('rival caster: foe damage hits player pool', () => {
    const { cbs, playerPool } = make('enemy');
    const hp0 = playerPool.hp;
    cbs.onDamageFoeHp(12);
    expect(playerPool.hp).toBe(hp0 - 12);
  });

  it('player caster: caster self-damage hits player', () => {
    const { cbs, playerPool } = make('player');
    const hp0 = playerPool.hp;
    cbs.onDamageCasterHp(5);
    expect(playerPool.hp).toBe(hp0 - 5);
  });

  it('rival caster: caster self-damage hits enemy', () => {
    const { cbs, enemyPool } = make('enemy');
    const hp0 = enemyPool.hp;
    cbs.onDamageCasterHp(5);
    expect(enemyPool.hp).toBe(hp0 - 5);
  });

  it('applies curse mult on foe damage via sink', () => {
    const { cbs, enemyPool, statuses } = make('player');
    statuses.apply('enemy', 'curse', 3, 1.5);
    const hp0 = enemyPool.hp;
    cbs.onDamageFoeHp(10);
    expect(enemyPool.hp).toBeCloseTo(hp0 - 15, 5);
  });

  it('onStatus maps caster/foe to world sides for rival', () => {
    const { cbs, statuses } = make('enemy');
    cbs.onStatus?.('foe', 'curse', 2, 1.2);
    expect(statuses.has('player', 'curse')).toBe(true);
    cbs.onStatus?.('caster', 'burn', 1, 3);
    expect(statuses.has('enemy', 'burn')).toBe(true);
  });

  it('body lock and knock target foe ports', () => {
    const { cbs, body } = make('player');
    cbs.onFoeBodyLock({ kind: 'stun', duration: 1.2 });
    expect(body.applyFoeBodyLock).toHaveBeenCalledWith({
      kind: 'stun',
      duration: 1.2,
    });
    cbs.onKnockFoe?.(1, 0, 8);
    expect(body.knockFoe).toHaveBeenCalledWith(1, 0, 8);
    cbs.onPlaceFoeXZ?.(3, 4);
    expect(body.placeFoeXZ).toHaveBeenCalledWith(3, 4);
  });

  it('execute kills foe and notifies defeat', () => {
    const { cbs, enemyPool, matchCalls } = make('player');
    cbs.onExecuteFoe?.();
    expect(enemyPool.hp).toBe(0);
    expect(matchCalls).toContain('enemy');
  });

  it('rival execute kills player', () => {
    const { cbs, playerPool, matchCalls } = make('enemy');
    cbs.onExecuteFoe?.();
    expect(playerPool.hp).toBe(0);
    expect(matchCalls).toContain('player');
  });

  it('mana spend hits caster pool only', () => {
    const { cbs, playerPool, enemyPool } = make('player');
    const pm = playerPool.mana;
    const em = enemyPool.mana;
    expect(cbs.trySpendCasterMana(2)).toBe(true);
    expect(playerPool.mana).toBe(pm - 2);
    expect(enemyPool.mana).toBe(em);
  });

  it('toast prefix for rival', () => {
    const { cbs, toast } = make('enemy');
    cbs.toast('Suction gate!');
    expect(toast).toHaveBeenCalledWith('Rival · Suction gate!');
  });

  it('positions flip for rival caster', () => {
    const { cbs } = make('enemy');
    expect(cbs.casterPos().x).toBe(9);
    expect(cbs.foePos().x).toBe(1);
  });
});
