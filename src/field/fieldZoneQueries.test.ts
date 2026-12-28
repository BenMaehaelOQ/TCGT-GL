import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { ActiveZone } from '../ability/abilityTypes';
import {
  airLiftFromZones,
  inZoneVolume,
  playerSlowMultFromZones,
  tornadoColumnHeight,
  tryAirFlingFromZones,
} from './fieldZoneQueries';
import { INTERPLAY } from './interplay/balance';

function zone(
  partial: Partial<ActiveZone> &
    Pick<ActiveZone, 'kind' | 'pos' | 'radius'> & { id?: number }
): ActiveZone {
  return {
    id: partial.id ?? 1,
    ttl: 10,
    mesh: new THREE.Object3D(),
    ...partial,
  };
}

describe('fieldZoneQueries', () => {
  it('water alone does not slow', () => {
    const zones = [
      zone({
        id: 1,
        kind: 'water',
        pos: new THREE.Vector3(0, 0, 0),
        radius: 3,
      }),
    ];
    expect(playerSlowMultFromZones(zones, new THREE.Vector3(0, 0, 0))).toBe(1);
  });

  it('bog zone applies 20% slow (spec 5.4)', () => {
    const zones = [
      zone({
        id: 2,
        kind: 'bog',
        pos: new THREE.Vector3(0, 0, 0),
        radius: 6,
      }),
    ];
    expect(playerSlowMultFromZones(zones, new THREE.Vector3(0, 0, 0))).toBe(0.8);
  });

  it('marks air fling once', () => {
    const zones = [
      zone({
        id: 3,
        kind: 'air',
        pos: new THREE.Vector3(0, 0, 0),
        radius: 2,
        columnHeight: 4.5,
        fling: 6,
        flung: false,
      }),
    ];
    expect(tryAirFlingFromZones(zones, new THREE.Vector3(0, 0, 0))?.strength).toBe(
      6
    );
    expect(tryAirFlingFromZones(zones, new THREE.Vector3(0, 0, 0))).toBeNull();
  });

  it('Air+Void suctionFeed: rival bodySide no fling, player owner still flings', () => {
    const zones = [
      zone({
        id: 31,
        kind: 'air',
        pos: new THREE.Vector3(0, 0, 0),
        radius: 2,
        columnHeight: 4.5,
        fling: 6,
        flung: false,
        suctionFeed: true,
        owner: 'player',
      }),
    ];
    expect(
      tryAirFlingFromZones(zones, new THREE.Vector3(0, 0, 0), 'rival')
    ).toBeNull();
    expect(zones[0]!.flung).toBe(false);

    const casterZones = [
      zone({
        id: 32,
        kind: 'air',
        pos: new THREE.Vector3(0, 0, 0),
        radius: 2,
        columnHeight: 4.5,
        fling: 6,
        flung: false,
        suctionFeed: true,
        owner: 'player',
      }),
    ];
    expect(
      tryAirFlingFromZones(casterZones, new THREE.Vector3(0, 0, 0), 'player')
        ?.strength
    ).toBe(6);
    expect(casterZones[0]!.flung).toBe(true);
  });

  it('returns air lift inside tornado', () => {
    const zones = [
      zone({
        id: 4,
        kind: 'air',
        pos: new THREE.Vector3(0, 0, 0),
        radius: 2,
        columnHeight: 4.5,
        pull: 1,
      }),
    ];
    expect(airLiftFromZones(zones, new THREE.Vector3(0, 0, 0))).toBeGreaterThan(5);
  });

  it('suction-feed: foe mild lift, owner full pillar loft', () => {
    const zones = [
      zone({
        id: 41,
        kind: 'air',
        pos: new THREE.Vector3(0, 0, 0),
        radius: 2,
        columnHeight: 4.5,
        pull: 1,
        suctionFeed: true,
        owner: 'player',
      }),
    ];
    const foeLift = airLiftFromZones(zones, new THREE.Vector3(0, 0, 0), 'rival');
    expect(foeLift).toBe(INTERPLAY.suctionFeedLift);
    expect(foeLift!).toBeLessThan(3);
    const casterLift = airLiftFromZones(
      zones,
      new THREE.Vector3(0, 0, 0),
      'player'
    );
    expect(casterLift).toBeGreaterThan(5);
  });

  it('tornado column height reaches full pillar (not sphere radius)', () => {
    const r = 2.5;
    const h = tornadoColumnHeight(r);
    expect(h).toBeGreaterThanOrEqual(INTERPLAY.tornadoMinHeight);
    expect(h).toBeCloseTo(
      Math.max(r * INTERPLAY.tornadoHeightMult, INTERPLAY.tornadoMinHeight)
    );
    // Elevated body still in volume — old 3D sphere would fail at y > r
    const z = zone({
      kind: 'air',
      pos: new THREE.Vector3(0, 0, 0),
      radius: r,
      columnHeight: h,
    });
    expect(inZoneVolume(new THREE.Vector3(0, r + 0.5, 0), z)).toBe(true);
    expect(inZoneVolume(new THREE.Vector3(0, h * 0.9, 0), z)).toBe(true);
    expect(inZoneVolume(new THREE.Vector3(0, h + 2, 0), z)).toBe(false);
    // Outside XZ still out even at mid height
    expect(inZoneVolume(new THREE.Vector3(r + 1, 1, 0), z)).toBe(false);
  });

  it('air lift works at mid-pillar height', () => {
    const h = tornadoColumnHeight(2.5);
    const zones = [
      zone({
        kind: 'air',
        pos: new THREE.Vector3(0, 0, 0),
        radius: 2.5,
        columnHeight: h,
        pull: 1.2,
      }),
    ];
    // y=3 is above old sphere r=2.5 — must still lift
    expect(
      airLiftFromZones(zones, new THREE.Vector3(0.5, 3.0, 0))
    ).toBeGreaterThan(5);
  });
});
