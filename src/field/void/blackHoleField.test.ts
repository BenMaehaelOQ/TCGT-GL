import { describe, expect, it, vi } from 'vitest';
import { INTERPLAY } from '../interplay/balance';
import type { ActiveVoid } from './activeVoid';
import { blackHoleOuterRadius } from './activeVoid';
import { stepBlackHoleField } from './blackHoleField';

function voidAt(
  partial: Partial<ActiveVoid> & Pick<ActiveVoid, 'cx' | 'cz' | 'portalRadius'>
): ActiveVoid {
  return {
    group: null as unknown as ActiveVoid['group'],
    topPortal: null as unknown as ActiveVoid['topPortal'],
    bottomPortal: null as unknown as ActiveVoid['bottomPortal'],
    ttl: 10,
    portalGap: 6,
    seedFallSpeed: 8,
    locked: false,
    pressureSeal: false,
    waterfall: false,
    hostWaterId: null,
    electricNear: false,
    suctionMult: 1,
    blackHole: true,
    pullMode: 'blackHole',
    horizonCaptured: false,
    wasLocked: false,
    blackbodyCharged: false,
    blackbodyFuelDps: 0,
    blackbodyToastShown: false,
    blackbodyDrainToast: false,
    blackHoleExecuted: false,
    blackHoleT: 0,
    ...partial,
  };
}

describe('stepBlackHoleField event horizon', () => {
  it('latches horizon and clamps place when foe tries to leave', () => {
    const cur = voidAt({ cx: 0, cz: 0, portalRadius: 1.5 });
    const outer = blackHoleOuterRadius();
    const horizon = outer * INTERPLAY.blackHoleEventHorizonFrac;
    const place = vi.fn();
    const knock = vi.fn();
    const catch_ = vi.fn();

    // Enter horizon band
    stepBlackHoleField(
      cur,
      { x: horizon * 0.5, y: 0, z: 0 },
      { onKnockFoe: knock, onPlaceFoeXZ: place, onBeginCatch: catch_ }
    );
    expect(cur.horizonCaptured).toBe(true);

    // Escape attempt past horizon → XZ clamp
    place.mockClear();
    stepBlackHoleField(
      cur,
      { x: horizon * 1.35, y: 0, z: 0 },
      { onKnockFoe: knock, onPlaceFoeXZ: place, onBeginCatch: catch_ }
    );
    expect(place).toHaveBeenCalled();
    const [nx] = place.mock.calls[0]!;
    expect(Math.abs(nx as number)).toBeLessThanOrEqual(horizon * 0.99);
  });

  it('no-ops when pullMode is not blackHole', () => {
    const cur = voidAt({
      cx: 0,
      cz: 0,
      portalRadius: 1.5,
      pullMode: 'none',
      blackHole: false,
    });
    const knock = vi.fn();
    stepBlackHoleField(
      cur,
      { x: 1, y: 0, z: 0 },
      { onKnockFoe: knock, onBeginCatch: vi.fn() }
    );
    expect(knock).not.toHaveBeenCalled();
    expect(cur.horizonCaptured).toBe(false);
  });
});
