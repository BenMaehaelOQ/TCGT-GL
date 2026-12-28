import { describe, expect, it } from 'vitest';
import { resolveLocoClip, type LocoNormState } from './locoGraph';
import type { AnimClipKey } from './types';

const ALL: AnimClipKey[] = [
  'Idle',
  'Walking',
  'Running',
  'RunFast',
  'CrouchIdle',
  'CrouchWalkForward',
  'CrouchWalkBackward',
  'Jump',
  'Fall',
  'DiveLand',
  'AirDodge',
  'RollDodge',
  'JumpOver',
  'Attack',
  'SpellCast3',
  'SpellCast6',
  'SpellCast8',
  'RitualCast',
];

function base(over: Partial<LocoNormState> = {}): LocoNormState {
  return {
    grounded: true,
    crouching: false,
    fastFalling: false,
    rolling: false,
    attacking: false,
    casting: false,
    moving: false,
    sprinting: false,
    hasMoveInput: false,
    horizontalSpeed: 0,
    verticalVelocity: 0,
    airTime: 0,
    timeToLanding: 1,
    jumpSeq: 0,
    crouchDir: 0,
    airClip: null,
    lastJumpSeq: 0,
    usingDiveLand: false,
    hasClip: (k) => ALL.includes(k),
    ...over,
  };
}

describe('resolveLocoClip', () => {
  it('rest → Idle', () => {
    const r = resolveLocoClip(base());
    expect(r.request.key).toBe('Idle');
  });

  it('sprint → RunFast', () => {
    const r = resolveLocoClip(
      base({ hasMoveInput: true, sprinting: true, horizontalSpeed: 10, moving: true })
    );
    expect(r.request.key).toBe('RunFast');
  });

  it('normal move input → Walking (not Alert-as-Running)', () => {
    const r = resolveLocoClip(
      base({ hasMoveInput: true, horizontalSpeed: 2.5, moving: true })
    );
    expect(r.request.key).toBe('Walking');
  });

  it('mid speed prefers RunFast over Running when both exist', () => {
    const r = resolveLocoClip(
      base({ hasMoveInput: true, horizontalSpeed: 5.5, moving: true })
    );
    expect(r.request.key).toBe('RunFast');
  });

  it('walk still plays when Running is the only other loco', () => {
    const r = resolveLocoClip(
      base({
        hasMoveInput: true,
        horizontalSpeed: 2.5,
        moving: true,
        hasClip: (k) => k === 'Idle' || k === 'Walking' || k === 'Running',
      })
    );
    expect(r.request.key).toBe('Walking');
  });

  it('roll beats loco', () => {
    const r = resolveLocoClip(
      base({ rolling: true, hasMoveInput: true, horizontalSpeed: 13 })
    );
    expect(r.request.key).toBe('RollDodge');
  });

  it('air rise → Jump (plays forward, not scrub-freeze)', () => {
    const r = resolveLocoClip(
      base({
        grounded: false,
        jumpSeq: 1,
        lastJumpSeq: 0,
        verticalVelocity: 5,
        airTime: 0.1,
      })
    );
    expect(r.request.key).toBe('Jump');
    expect(r.airClip).toBe('jump');
    expect(r.request.timeScale).toBeGreaterThan(0);
    expect(r.request.scrubTime).toBeUndefined();
  });

  it('air fall → Fall with blend out of jump', () => {
    const r = resolveLocoClip(
      base({
        grounded: false,
        jumpSeq: 1,
        lastJumpSeq: 1,
        airClip: 'jump',
        verticalVelocity: -2,
        airTime: 0.5,
      })
    );
    expect(r.request.key).toBe('Fall');
    expect(r.request.blend).toBeGreaterThanOrEqual(0.14);
  });

  it('air dodge blends in from air latch', () => {
    const r = resolveLocoClip(
      base({
        grounded: false,
        jumpSeq: 1,
        lastJumpSeq: 1,
        airClip: 'airDodge',
        verticalVelocity: -1,
        airTime: 0.3,
      })
    );
    expect(r.request.key).toBe('AirDodge');
    expect(r.request.blend).toBeGreaterThanOrEqual(0.12);
  });

  it('air / fling beats attack latch (melee cannot own air frames)', () => {
    const r = resolveLocoClip(
      base({
        grounded: false,
        attacking: true,
        airClip: 'airDodge',
        jumpSeq: 1,
        lastJumpSeq: 1,
        verticalVelocity: 4,
        airTime: 0.05,
      })
    );
    expect(r.request.key).toBe('AirDodge');
  });

  it('fast fall → DiveLand once with startTime, then hold', () => {
    const first = resolveLocoClip(
      base({
        grounded: false,
        fastFalling: true,
        verticalVelocity: -8,
        airClip: 'fall',
        lastJumpSeq: 1,
        jumpSeq: 1,
        usingDiveLand: false,
      })
    );
    expect(first.request.key).toBe('DiveLand');
    expect(first.request.startTime).toBe(0.35);
    expect(first.request.oneShot).toBe(true);

    const hold = resolveLocoClip(
      base({
        grounded: false,
        fastFalling: true,
        verticalVelocity: -8,
        airClip: 'fall',
        lastJumpSeq: 1,
        jumpSeq: 1,
        usingDiveLand: true,
      })
    );
    expect(hold.request.key).toBe('DiveLand');
    expect(hold.request.startTime).toBeUndefined();
  });

  it('crouch idle', () => {
    const r = resolveLocoClip(base({ crouching: true }));
    expect(r.request.key).toBe('CrouchIdle');
  });
});
