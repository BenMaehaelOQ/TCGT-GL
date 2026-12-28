import { describe, expect, it, vi } from 'vitest';
import type { CombatEvent } from '../combat/CombatEvents';
import { MELEE } from '../combat/meleeResolve';
import { DamageService } from '../combat/DamageService';
import { StatusBag } from '../combat/StatusBag';
import { CombatLoop } from './CombatLoop';
import { MatchState } from './MatchState';
import { createEnemyCombatant, createPlayerCombatant } from './Combatant';

/** Minimal stub loop to exercise applyCombatEvents. */
function makeLoop() {
  const playerPool = createPlayerCombatant();
  const enemyPool = createEnemyCombatant();
  const match = new MatchState();
  match.forceNewMatch();
  const statuses = new StatusBag();
  const damage = new DamageService({
    playerPool,
    enemyPool,
    statuses,
    onDefeated: (t) => {
      if (t === 'player') match.onPlayerHpZero();
      else match.onEnemyHpZero();
    },
  });
  const feedback = {
    toast: vi.fn(),
    flashHurt: vi.fn(),
    setStatus: vi.fn(),
    update: vi.fn(),
    toastActive: false,
    toastText: '',
  };
  const summons = {
    meleeHitSummons: vi.fn(() => ({ hit: 0, killed: [] as string[] })),
  };
  const player = {
    position: { x: 0, y: 0, z: 1.5 },
    knockLinear: vi.fn(),
  };
  const melee = {
    update: () => {},
    reset: () => {},
    applyRivalStrike: vi.fn((ctx: { damage: DamageService }) => {
      ctx.damage.applyHp('player', MELEE.hpChip, {
        applyCurse: false,
        source: 'melee',
      });
    }),
  };
  const pingEnemyMap = vi.fn();
  const loop = new CombatLoop({
    getPlayer: () => player as never,
    getRig: () => null,
    getEnemy: () => null,
    ensureEnemy: () => {},
    getEntered: () => true,
    getPaused: () => false,
    match,
    hand: {} as never,
    rituals: { getActive: () => null, interrupt: vi.fn() } as never,
    enemyRituals: {} as never,
    abilities: {} as never,
    rivalAbilities: {} as never,
    fieldWorld: { tick: () => {}, clear: () => {} } as never,
    casts: {} as never,
    summons: summons as never,
    statuses,
    damage,
    playerPool,
    enemyPool,
    wardChannel: {
      isChanneling: false,
      tick: () => 'none',
      clear: () => {},
      cancel: () => false,
    } as never,
    enemyWardChannel: {
      isChanneling: false,
      tick: () => 'none',
      clear: () => {},
      cancel: () => false,
    } as never,
    minionRuntime: {
      beginFrame: () => 1,
      clear: () => {},
    } as never,
    wardShield: {
      update: () => {},
    } as never,
    melee: melee as never,
    chase: { shake: vi.fn(), update: vi.fn() } as never,
    feedback: feedback as never,
    pingEnemyMap,
  });
  return {
    loop,
    playerPool,
    enemyPool,
    match,
    feedback,
    summons,
    melee,
    pingEnemyMap,
  };
}

const stubEnemy = {
  position: { x: 0, y: 0, z: 0 },
  facing: 0,
};

describe('CombatLoop.applyCombatEvents', () => {
  it('routes enemy_melee through shared applyRivalStrike (MELEE.hpChip)', () => {
    const { loop, playerPool, melee } = makeLoop();
    const hp0 = playerPool.hp;
    const events: CombatEvent[] = [{ type: 'enemy_melee' }];
    loop.applyCombatEvents(events, stubEnemy as never);
    expect(melee.applyRivalStrike).toHaveBeenCalled();
    expect(playerPool.hp).toBeCloseTo(hp0 - MELEE.hpChip, 5);
  });

  it('enemy_cast toasts and pings map', () => {
    const { loop, feedback, pingEnemyMap } = makeLoop();
    loop.applyCombatEvents(
      [{ type: 'enemy_cast', label: 'Fireball' }],
      stubEnemy as never
    );
    expect(feedback.toast).toHaveBeenCalledWith('Fireball');
    expect(pingEnemyMap).toHaveBeenCalled();
  });
});
