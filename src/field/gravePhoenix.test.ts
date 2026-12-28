import { describe, expect, it } from 'vitest';
import { detectPhoenix } from './interplay/detect';
import { INTERPLAY } from './interplay/balance';
import { PHOENIX_RISE_PENDING_BURN } from './GraveSystem';

describe('phoenix re-rise fire-risen contract', () => {
  it('exports pendingBurn = true (ash → body fire cloak)', () => {
    expect(PHOENIX_RISE_PENDING_BURN).toBe(true);
  });

  it('detects phoenix when unit was burning even without fire zone', () => {
    const r = detectPhoenix(0, 0, false, true, []);
    expect(r?.kind).toBe('phoenix_fail');
  });

  it('does not phoenix a second time (phoenixUsed)', () => {
    expect(detectPhoenix(0, 0, true, true, [])).toBeNull();
  });

  it('sequences ash hold after corpse (not simultaneous with death anim)', () => {
    // Ash only after Dead finishes; hold alone before re-rise
    expect(INTERPLAY.phoenixAshHoldSec).toBeGreaterThan(0.5);
    expect(INTERPLAY.phoenixAshHoldSec).toBeLessThan(2.5);
  });
});
