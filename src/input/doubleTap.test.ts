import { describe, expect, it } from 'vitest';
import { InputMap } from './InputMap';

describe('InputMap double-tap', () => {
  it('fires double-tap after release + second press within window', () => {
    const map = new InputMap();
    map.handleKeyDown('KeyD', { now: 1.0 });
    map.handleKeyUp('KeyD');
    map.handleKeyDown('KeyD', { now: 1.1 });
    expect(map.consumeDoubleTap()?.code).toBe('KeyD');
  });

  it('does not fire without release between', () => {
    const map = new InputMap();
    map.handleKeyDown('KeyD', { now: 1.0 });
    map.handleKeyDown('KeyD', { now: 1.05 });
    expect(map.consumeDoubleTap()).toBeNull();
  });

  it('expires after window', () => {
    const map = new InputMap();
    map.handleKeyDown('KeyD', { now: 1.0 });
    map.handleKeyUp('KeyD');
    map.handleKeyDown('KeyD', { now: 1.5 });
    expect(map.consumeDoubleTap()).toBeNull();
  });
});

describe('InputMap Shift dodge', () => {
  it('consumes edge press on ShiftLeft', () => {
    const map = new InputMap();
    map.handleKeyDown('ShiftLeft', { now: 1.0 });
    expect(map.consumeDodgeTap()).toBe(true);
    expect(map.consumeDodgeTap()).toBe(false);
  });
});

describe('InputMap jump edge', () => {
  it('queues jump tap even after key up before poll', () => {
    const map = new InputMap();
    map.handleKeyDown('Space', { now: 1.0 });
    map.handleKeyUp('Space');
    expect(map.jump).toBe(false);
    expect(map.consumeJumpTap()).toBe(true);
    expect(map.consumeJumpTap()).toBe(false);
  });

  it('clears pending jump on clearStuck', () => {
    const map = new InputMap();
    map.handleKeyDown('Space', { now: 1.0 });
    map.clearStuck();
    expect(map.consumeJumpTap()).toBe(false);
  });
});
