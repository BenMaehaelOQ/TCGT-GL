import { describe, expect, it, vi } from 'vitest';
import { INTERPLAY } from '../interplay/balance';
import type { ActiveVoid } from './activeVoid';
import {
  stepSuctionPull,
  suctionCatchRadius,
  suctionHorizonRadius,
} from './suctionField';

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
    suctionMult: INTERPLAY.suctionCatchMult,
    blackHole: false,
    pullMode: 'suction',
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

describe('suctionField Air+Void horizon', () => {
  it('horizon is blackHoleEventHorizonFrac of catch R', () => {
    const cur = voidAt({ cx: 0, cz: 0, portalRadius: 2 });
    const catchR = suctionCatchRadius(cur);
    expect(suctionHorizonRadius(cur)).toBeCloseTo(
      catchR * INTERPLAY.blackHoleEventHorizonFrac,
      5
    );
  });

  it('latches horizon and clamps place when foe tries to leave', () => {
    const cur = voidAt({ cx: 0, cz: 0, portalRadius: 2 });
    const horizon = suctionHorizonRadius(cur);
    const place = vi.fn();
    const knock = vi.fn();

    // Enter horizon
    stepSuctionPull(cur, { x: horizon * 0.5, z: 0 }, {
      onKnockFoe: knock,
      onPlaceFoeXZ: place,
    });
    expect(cur.horizonCaptured).toBe(true);

    // Attempt escape past horizon
    place.mockClear();
    stepSuctionPull(cur, { x: horizon * 1.4, z: 0 }, {
      onKnockFoe: knock,
      onPlaceFoeXZ: place,
    });
    expect(place).toHaveBeenCalled();
    const [nx] = place.mock.calls[0]!;
    expect(Math.abs(nx as number)).toBeLessThanOrEqual(horizon * 0.99);
  });

  it('no pull when suction not armed', () => {
    const cur = voidAt({
      cx: 0,
      cz: 0,
      portalRadius: 2,
      suctionMult: 1,
      pullMode: 'none',
    });
    const knock = vi.fn();
    stepSuctionPull(cur, { x: 1, z: 0 }, { onKnockFoe: knock });
    expect(knock).not.toHaveBeenCalled();
    expect(cur.horizonCaptured).toBe(false);
  });
});
