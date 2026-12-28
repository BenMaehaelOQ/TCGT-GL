import { describe, expect, it } from 'vitest';
import { AbilityLoadout } from './AbilityLoadout';

describe('AbilityLoadout', () => {
  it('blocks begin while channeling or on CD', () => {
    const a = new AbilityLoadout();
    expect(a.canBegin(0)).toBe(true);
    a.startChannel(0, 'water', 2);
    expect(a.canBegin(0)).toBe(false);
    expect(a.canBegin(1)).toBe(false);
    a.clearChannel();
    a.setCooldown(0, 1.5);
    expect(a.canBegin(0)).toBe(false);
    expect(a.canBegin(1)).toBe(true);
  });

  it('ticks channel fraction and auto_ready for autoRelease', () => {
    const a = new AbilityLoadout();
    a.startChannel(0, 'electric', 1, { autoRelease: true });
    expect(a.tickChannel(0.5)).toBe('none');
    expect(a.channelFraction).toBeCloseTo(0.5, 5);
    expect(a.tickChannel(0.6)).toBe('auto_ready');
  });

  it('caps holdAtMax charge at max without auto_ready', () => {
    const a = new AbilityLoadout();
    a.startChannel(1, 'fire', 2, { holdAtMax: true });
    expect(a.tickChannel(5)).toBe('none');
    expect(a.channelFraction).toBe(1);
  });

  it('loadout getter returns immutable snapshot', () => {
    const a = new AbilityLoadout();
    a.setLoadout(0, 'death');
    a.setLoadout(1, 'electric');
    const snap = a.loadout;
    expect(snap).toEqual(['death', 'electric']);
    // Mutating the snapshot must not affect internal state
    (snap as [string, string])[0] = 'fire';
    expect(a.loadout[0]).toBe('death');
    expect(a.classAt(0)).toBe('death');
  });
});
