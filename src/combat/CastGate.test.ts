import { describe, expect, it } from 'vitest';
import {
  canBeginAbility,
  canBeginRitual,
  canBeginWard,
  canMelee,
  canReleaseAbility,
  combatInputBlocked,
  type CastGateInput,
} from './CastGate';

const live: CastGateInput = {
  matchLive: true,
  paused: false,
  menuOpen: false,
  abilityChanneling: false,
  abilityHeld: false,
  ritualBusy: false,
  handBusy: false,
  wardChanneling: false,
};

describe('CastGate', () => {
  it('blocks combat input when paused or menu open', () => {
    expect(combatInputBlocked({ paused: true, menuOpen: false })).toBe(true);
    expect(combatInputBlocked({ paused: false, menuOpen: true })).toBe(true);
    expect(combatInputBlocked({ paused: false, menuOpen: false })).toBe(false);
  });

  it('ability and ritual mutually exclude', () => {
    expect(canBeginAbility({ ...live, ritualBusy: true }).ok).toBe(false);
    expect(canBeginRitual({ ...live, abilityChanneling: true })).toEqual({
      ok: false,
      reason: 'Already casting',
    });
    expect(canBeginRitual({ ...live, abilityHeld: true }).ok).toBe(false);
  });

  it('ward mutually excludes ability and ritual', () => {
    expect(canBeginAbility({ ...live, wardChanneling: true }).ok).toBe(false);
    expect(canBeginRitual({ ...live, wardChanneling: true }).ok).toBe(false);
    expect(canBeginWard({ ...live, abilityChanneling: true }).ok).toBe(false);
    expect(canBeginWard({ ...live, ritualBusy: true }).ok).toBe(false);
    expect(canBeginWard(live)).toEqual({ ok: true });
  });

  it('allows begin when free', () => {
    expect(canBeginAbility(live)).toEqual({ ok: true });
    expect(canBeginRitual(live)).toEqual({ ok: true });
  });

  it('release allowed while paused; blocked by menu; melee still pause-gated', () => {
    expect(canReleaseAbility({ menuOpen: false })).toBe(true);
    expect(canReleaseAbility({ menuOpen: true })).toBe(false);
    expect(canMelee({ matchLive: true, paused: true, menuOpen: false })).toBe(
      false
    );
    expect(canMelee({ matchLive: true, paused: false, menuOpen: false })).toBe(
      true
    );
  });
});
