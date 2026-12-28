import { describe, expect, it } from 'vitest';
import {
  charSelectKeysAllowed,
  combatKeysAllowed,
  minimapKeysAllowed,
  pauseToggleAllowed,
  resolveInputPhase,
} from './InputPhase';

describe('resolveInputPhase', () => {
  it('select when not entered', () => {
    expect(
      resolveInputPhase({
        entered: false,
        paused: false,
        pauseMenuOpen: false,
        rebinding: false,
      })
    ).toBe('select');
  });

  it('rebind wins over paused', () => {
    expect(
      resolveInputPhase({
        entered: true,
        paused: true,
        pauseMenuOpen: true,
        rebinding: true,
      })
    ).toBe('rebind');
  });

  it('paused when menu open', () => {
    expect(
      resolveInputPhase({
        entered: true,
        paused: true,
        pauseMenuOpen: true,
        rebinding: false,
      })
    ).toBe('paused');
  });

  it('playing when live and unpaused', () => {
    expect(
      resolveInputPhase({
        entered: true,
        paused: false,
        pauseMenuOpen: false,
        rebinding: false,
      })
    ).toBe('playing');
  });
});

describe('phase key gates', () => {
  it('combat only in playing', () => {
    expect(combatKeysAllowed('playing')).toBe(true);
    expect(combatKeysAllowed('paused')).toBe(false);
    expect(combatKeysAllowed('select')).toBe(false);
    expect(combatKeysAllowed('rebind')).toBe(false);
  });

  it('minimap only in playing', () => {
    expect(minimapKeysAllowed('playing')).toBe(true);
    expect(minimapKeysAllowed('select')).toBe(false);
  });

  it('char select only in select', () => {
    expect(charSelectKeysAllowed('select')).toBe(true);
    expect(charSelectKeysAllowed('playing')).toBe(false);
  });

  it('pause toggle in playing and paused not rebind', () => {
    expect(pauseToggleAllowed('playing')).toBe(true);
    expect(pauseToggleAllowed('paused')).toBe(true);
    expect(pauseToggleAllowed('rebind')).toBe(false);
    expect(pauseToggleAllowed('select')).toBe(false);
  });
});
