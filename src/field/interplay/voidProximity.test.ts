import { describe, expect, it } from 'vitest';
import { INTERPLAY } from './balance';
import type { ZoneSnap } from './types';
import {
  airNearVoid,
  blackHoleOuterRadius,
  blackHoleWantsFromZones,
  deathNearVoid,
  fireNearVoid,
  suctionWantsFromZones,
} from './voidProximity';

const voidAt = (cx = 0, cz = 0, radius = 1.15) => ({ cx, cz, radius });

const zone = (
  kind: ZoneSnap['kind'],
  x: number,
  z: number,
  radius: number,
  id = 1
): ZoneSnap => ({
  id,
  kind,
  x,
  z,
  y: 0,
  radius,
});

describe('voidProximity', () => {
  it('airNearVoid matches detect suction formula', () => {
    const v = voidAt(0, 0, 1.1);
    const near = { x: 1, z: 0, radius: 2 };
    const far = { x: 50, z: 0, radius: 2 };
    expect(airNearVoid(near, v)).toBe(true);
    expect(airNearVoid(far, v)).toBe(false);
    // Point sample (radius 0): reach = void.r × mult + slack
    const pointReach =
      v.radius * INTERPLAY.suctionCatchMult + INTERPLAY.zoneOverlapSlack;
    expect(
      airNearVoid({ x: pointReach - 0.05, z: 0, radius: 0 }, v)
    ).toBe(true);
    expect(
      airNearVoid({ x: pointReach + 0.05, z: 0, radius: 0 }, v)
    ).toBe(false);
  });

  it('deathNearVoid uses blackHoleOuter + 0.35×death r', () => {
    const v = voidAt(0, 0, 1.15);
    const outer = blackHoleOuterRadius();
    expect(outer).toBeCloseTo(3.5 * 2.5, 5);
    // Death at origin with small r — center is inside outer
    expect(deathNearVoid({ x: 0, z: 0, radius: 2.8 }, v)).toBe(true);
    // Far past outer + death r * 0.35 + slack
    const lim = outer + 2.8 * 0.35 + INTERPLAY.zoneOverlapSlack;
    expect(deathNearVoid({ x: lim + 1, z: 0, radius: 2.8 }, v)).toBe(false);
  });

  it('fireNearVoid matches blackbody fire-near mult', () => {
    const v = voidAt(0, 0, 1.15);
    expect(fireNearVoid({ x: 0.5, z: 0, radius: 2 }, v)).toBe(true);
    expect(fireNearVoid({ x: 40, z: 0, radius: 2 }, v)).toBe(false);
  });

  it('suctionWantsFromZones / blackHoleWantsFromZones', () => {
    const v = voidAt(0, 0, 1.1);
    const zones: ZoneSnap[] = [
      zone('air', 1, 0, 2, 1),
      zone('death', 0, 0, 2.8, 2),
      zone('water', 0, 0, 3, 3),
    ];
    expect(suctionWantsFromZones(zones, v)).toBe(true);
    expect(blackHoleWantsFromZones(zones, v)).toBe(true);
    expect(suctionWantsFromZones([zone('fire', 0, 0, 2)], v)).toBe(false);
    expect(blackHoleWantsFromZones([zone('air', 0, 0, 2)], v)).toBe(false);
  });
});
