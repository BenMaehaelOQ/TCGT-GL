import { describe, expect, it } from 'vitest';
import {
  lockBlocksControl,
  lockHudLabel,
  noneLock,
  wrapVoidY,
} from './BodyLock';

describe('wrapVoidY', () => {
  const bottom = 0;
  const top = 4;

  it('wraps falling past bottom to top with overshoot preserved', () => {
    const r = wrapVoidY(-0.3, -5, bottom, top);
    expect(r.wrapped).toBe(true);
    expect(r.y).toBeCloseTo(3.7, 5);
  });

  it('no wrap when above bottom while falling', () => {
    const r = wrapVoidY(1.2, -2, bottom, top);
    expect(r.wrapped).toBe(false);
    expect(r.y).toBe(1.2);
  });

  it('wraps rising past top to bottom', () => {
    const r = wrapVoidY(4.2, 3, bottom, top);
    expect(r.wrapped).toBe(true);
    expect(r.y).toBeCloseTo(0.2, 5);
  });

  it('rejects inverted portal span', () => {
    const r = wrapVoidY(-1, -1, 5, 1);
    expect(r.wrapped).toBe(false);
    expect(r.y).toBe(-1);
  });
});

describe('lock helpers', () => {
  it('blocks control for stun, void, and crunch', () => {
    expect(lockBlocksControl(noneLock())).toBe(false);
    expect(lockBlocksControl({ kind: 'stun', ttl: 1 })).toBe(true);
    expect(
      lockBlocksControl({
        kind: 'void_loop',
        ttl: 1,
        cx: 0,
        cz: 0,
        portalBottomY: 0,
        portalTopY: 4,
      })
    ).toBe(true);
    expect(
      lockBlocksControl({
        kind: 'limb_crunch',
        ttl: 1,
        cx: 0,
        cz: 0,
        coreY: 1,
        age: 0.2,
      })
    ).toBe(true);
  });

  it('hud labels', () => {
    expect(lockHudLabel(noneLock())).toBeNull();
    expect(lockHudLabel({ kind: 'stun', ttl: 1.25 })).toBe('stun1.3');
  });
});
