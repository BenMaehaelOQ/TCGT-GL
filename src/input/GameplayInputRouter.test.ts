import { describe, expect, it, vi } from 'vitest';
import type { CastGateInput } from '../combat/CastGate';
import { MatchState } from '../match/MatchState';
import {
  GameplayInputRouter,
  type GameplayInputHost,
} from './GameplayInputRouter';

function gate(overrides: Partial<CastGateInput> = {}): CastGateInput {
  return {
    matchLive: true,
    paused: false,
    menuOpen: false,
    abilityChanneling: false,
    abilityHeld: false,
    ritualBusy: false,
    handBusy: false,
    wardChanneling: false,
    ...overrides,
  };
}

function mockHost(
  overrides: Partial<GameplayInputHost> & {
    castGate?: CastGateInput;
    entered?: boolean;
    matchPhase?: MatchState['phase'];
  } = {}
): GameplayInputHost {
  const match = new MatchState();
  if (overrides.matchPhase === 'playing' || overrides.matchPhase == null) {
    // MatchState starts at menu; force live for combat key tests.
    (match as { phase: MatchState['phase'] }).phase =
      overrides.matchPhase ?? 'playing';
  } else {
    (match as { phase: MatchState['phase'] }).phase = overrides.matchPhase;
  }

  const castGate = overrides.castGate ?? gate();

  const entered = overrides.entered ?? true;
  const phase =
    !entered
      ? ('select' as const)
      : castGate.paused || castGate.menuOpen
        ? ('paused' as const)
        : ('playing' as const);

  return {
    getEntered: () => entered,
    getPaused: () => castGate.paused,
    setPaused: vi.fn(),
    getInputPhase: () => phase,
    pauseMenu: {
      isOpen: castGate.menuOpen,
      isRebinding: false,
      handleKey: () => false,
    } as never,
    match,
    casts: {
      castGateInput: () => castGate,
      tryBeginAbility: vi.fn(),
      tryReleaseAbility: vi.fn(),
      tryBeginRitual: vi.fn(),
    } as never,
    hand: {} as never,
    feedback: { toast: vi.fn(), flashHurt: vi.fn() } as never,
    playerPool: { damageHp: vi.fn(), isHpDefeated: () => false } as never,
    enemyPool: { damageHp: vi.fn(), isHpDefeated: () => false } as never,
    damage: {
      applyHp: vi.fn(() => ({
        applied: 0,
        scaled: 0,
        mitigated: 0,
        blocked: false,
        defeated: false,
        wardShattered: false,
      })),
      execute: vi.fn(),
    } as never,
    getEnemy: () => null,
    softReset: vi.fn(),
    forceNewMatch: vi.fn(),
    rebuildDungeonRandom: vi.fn(),
    tryMelee: vi.fn(),
    tryBeginWard: vi.fn(),
    tryReleaseWard: vi.fn(),
    ...overrides,
  };
}

function key(
  code: string,
  opts: { shiftKey?: boolean } = {}
): KeyboardEvent {
  return {
    code,
    shiftKey: opts.shiftKey ?? false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    preventDefault: vi.fn(),
  } as unknown as KeyboardEvent;
}

describe('GameplayInputRouter.mapKeyDown', () => {
  it('maps Q/E to cast_begin on live match', () => {
    const router = new GameplayInputRouter(mockHost());
    expect(router.mapKeyDown(key('KeyQ'))).toEqual({
      type: 'cast_begin',
      slot: 0,
    });
    expect(router.mapKeyDown(key('KeyE'))).toEqual({
      type: 'cast_begin',
      slot: 1,
    });
  });

  it('maps Digit1–3 to ritual slots when live (Shift is sprint — still ritual)', () => {
    const router = new GameplayInputRouter(mockHost());
    expect(router.mapKeyDown(key('Digit1'))).toEqual({
      type: 'ritual',
      slot: 0,
    });
    expect(router.mapKeyDown(key('Digit2'))).toEqual({
      type: 'ritual',
      slot: 1,
    });
    expect(router.mapKeyDown(key('Digit3'))).toEqual({
      type: 'ritual',
      slot: 2,
    });
    // Sprint + 2 used to load_fighter → mumu. Model swap is char-select only.
    expect(router.mapKeyDown(key('Digit2', { shiftKey: true }))).toEqual({
      type: 'ritual',
      slot: 1,
    });
  });

  it('maps P to pause_toggle when entered and live', () => {
    const router = new GameplayInputRouter(mockHost());
    expect(router.mapKeyDown(key('KeyP'))).toEqual({ type: 'pause_toggle' });
  });

  it('blocks combat keys while paused (except Escape path)', () => {
    const router = new GameplayInputRouter(
      mockHost({ castGate: gate({ paused: true }) })
    );
    expect(router.mapKeyDown(key('KeyQ'))).toBeNull();
    expect(router.mapKeyDown(key('Digit1'))).toBeNull();
    expect(router.mapKeyDown(key('KeyF'))).toBeNull(); // melee
  });

  it('allows pause_toggle while paused (resume)', () => {
    const router = new GameplayInputRouter(
      mockHost({ castGate: gate({ paused: true }) })
    );
    expect(router.mapKeyDown(key('KeyP'))).toEqual({ type: 'pause_toggle' });
  });

  it('maps melee binding when canMelee', () => {
    const router = new GameplayInputRouter(mockHost());
    expect(router.mapKeyDown(key('KeyF'))).toEqual({ type: 'melee' });
  });

  it('maps R to ward_begin when live', () => {
    const router = new GameplayInputRouter(mockHost());
    expect(router.mapKeyDown(key('KeyR'))).toEqual({ type: 'ward_begin' });
  });

  it('maps Shift+R to ward_begin while live (sprint must not soft-reset)', () => {
    const router = new GameplayInputRouter(mockHost());
    expect(router.mapKeyDown(key('KeyR', { shiftKey: true }))).toEqual({
      type: 'ward_begin',
    });
  });

  it('maps Shift+R to force_new_match only at match_end', () => {
    const router = new GameplayInputRouter(
      mockHost({ matchPhase: 'match_end' })
    );
    // match_end is not live — KeyR alone is null; Shift+R force new
    expect(router.mapKeyDown(key('KeyR'))).toBeNull();
    expect(router.mapKeyDown(key('KeyR', { shiftKey: true }))).toEqual({
      type: 'force_new_match',
    });
  });

  it('maps N to rebuild_dungeon_random', () => {
    const router = new GameplayInputRouter(mockHost());
    expect(router.mapKeyDown(key('KeyN'))).toEqual({
      type: 'rebuild_dungeon_random',
    });
  });

  it('returns null when not entered (except nothing maps)', () => {
    const router = new GameplayInputRouter(mockHost({ entered: false }));
    expect(router.mapKeyDown(key('KeyQ'))).toBeNull();
    expect(router.mapKeyDown(key('KeyR'))).toBeNull();
  });
});

describe('GameplayInputRouter.dispatch', () => {
  it('routes cast_begin, ward, and melee to host', () => {
    const host = mockHost();
    const router = new GameplayInputRouter(host);
    router.dispatch({ type: 'cast_begin', slot: 0 });
    expect(host.casts.tryBeginAbility).toHaveBeenCalledWith(0);
    router.dispatch({ type: 'ward_begin' });
    expect(host.tryBeginWard).toHaveBeenCalled();
    router.dispatch({ type: 'ward_release' });
    expect(host.tryReleaseWard).toHaveBeenCalled();
    router.dispatch({ type: 'melee' });
    expect(host.tryMelee).toHaveBeenCalled();
  });
});
