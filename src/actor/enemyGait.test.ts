import { describe, expect, it } from 'vitest';
import { FEEL } from '../data/feel';
import { decideGait, gaitIntentFlags } from './enemyGait';
import { ENEMY_RANGE } from './enemyRanges';

const base = {
  grounded: true,
  dodging: false,
  distTarget: 6,
  dPlayer: 6,
  pathLen: null as number | null,
  playerChanneling: false,
  attackLatch: false,
  meleeOnCd: false,
};

describe('decideGait', () => {
  it('walk when airborne or dodging', () => {
    expect(decideGait({ ...base, grounded: false, distTarget: 20 })).toBe(
      'walk'
    );
    expect(decideGait({ ...base, dodging: true, distTarget: 20 })).toBe(
      'walk'
    );
  });

  it('sprints when far', () => {
    expect(
      decideGait({
        ...base,
        distTarget: FEEL.rangeFarMin + 1,
        dPlayer: FEEL.rangeFarMin + 1,
      })
    ).toBe('sprint');
  });

  it('sprints on long path even mid-range', () => {
    expect(
      decideGait({
        ...base,
        distTarget: 5,
        dPlayer: 5,
        pathLen: ENEMY_RANGE.longPath + 1,
      })
    ).toBe('sprint');
  });

  it('does not sprint in brawl range', () => {
    expect(
      decideGait({
        ...base,
        distTarget: FEEL.rangeBrawlMax - 0.1,
        dPlayer: 2,
        pathLen: 99,
      })
    ).toBe('walk');
  });

  it('channel mid band crouches; closer channel walks', () => {
    expect(
      decideGait({
        ...base,
        distTarget: 12,
        dPlayer: ENEMY_RANGE.channelAway + 0.5,
        playerChanneling: true,
      })
    ).toBe('crouch');
    expect(
      decideGait({
        ...base,
        distTarget: 12,
        dPlayer: ENEMY_RANGE.channelAway - 0.2,
        playerChanneling: true,
      })
    ).toBe('walk');
  });

  it('crouches during attack latch while close', () => {
    expect(
      decideGait({
        ...base,
        attackLatch: true,
        dPlayer: ENEMY_RANGE.latchCrouch - 0.5,
        distTarget: 2.5,
      })
    ).toBe('crouch');
  });

  it('crouches after melee while face-hugging', () => {
    expect(
      decideGait({
        ...base,
        meleeOnCd: true,
        dPlayer: ENEMY_RANGE.meleeFaceHug - 0.2,
        distTarget: 2,
      })
    ).toBe('crouch');
  });

  it('crouch outranks sprint', () => {
    expect(
      decideGait({
        ...base,
        attackLatch: true,
        dPlayer: 2,
        distTarget: 20,
        pathLen: 20,
      })
    ).toBe('crouch');
  });

  it('walk mid-range with short/no path', () => {
    expect(
      decideGait({
        ...base,
        distTarget: 5,
        dPlayer: 5,
        pathLen: null,
      })
    ).toBe('walk');
  });
});

describe('gaitIntentFlags', () => {
  it('maps exclusive ground gait', () => {
    expect(gaitIntentFlags('sprint', true, false)).toEqual({
      sprintHeld: true,
      crouchHeld: false,
    });
    expect(gaitIntentFlags('crouch', true, false)).toEqual({
      sprintHeld: false,
      crouchHeld: true,
    });
  });

  it('air: sprint never; crouchHeld only via fast-fall', () => {
    expect(gaitIntentFlags('sprint', false, true)).toEqual({
      sprintHeld: false,
      crouchHeld: true,
    });
    expect(gaitIntentFlags('walk', false, true)).toEqual({
      sprintHeld: false,
      crouchHeld: true,
    });
  });
});
