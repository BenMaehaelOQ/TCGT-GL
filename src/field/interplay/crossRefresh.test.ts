import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { ActiveZone } from '../../ability/abilityTypes';
import { INTERPLAY } from './balance';
import {
  PLAYER_HEIGHT_M,
  refreshZoneTtl,
  refreshZonesTtl,
} from './crossRefresh';

function zone(ttl: number): ActiveZone {
  return {
    id: 1,
    kind: 'water',
    pos: new THREE.Vector3(),
    radius: 3,
    ttl,
    mesh: new THREE.Object3D(),
  };
}

describe('crossRefresh', () => {
  it('floors short TTL up to crossRefreshSec', () => {
    const z = zone(1.2);
    refreshZoneTtl(z);
    expect(z.ttl).toBe(INTERPLAY.crossRefreshSec);
  });

  it('does not shrink longer TTL', () => {
    const z = zone(12);
    refreshZoneTtl(z);
    expect(z.ttl).toBe(12);
  });

  it('batch refresh skips nulls', () => {
    const a = zone(0.5);
    const b = zone(9);
    refreshZonesTtl([a, null, b, undefined], 4);
    expect(a.ttl).toBe(4);
    expect(b.ttl).toBe(9);
  });
});

describe('cross scale vibe-check vs player (~1.7m)', () => {
  const tornadoR = 2.5;
  const tornadoH = tornadoR * 1.4; // makeHelix height

  it('smoke dome is large FOW after 25% shrink (3.9× tornado)', () => {
    const smokeR = tornadoR * INTERPLAY.smokeRadiusMult;
    expect(smokeR).toBeCloseTo(tornadoR * 3.9, 5);
    expect(smokeR).toBeGreaterThan(tornadoR * 3);
    expect(smokeR).toBeGreaterThan(PLAYER_HEIGHT_M * 4);
  });

  it('smoke dome height still clears players after 25% shrink', () => {
    const smokeH = Math.max(
      tornadoR * INTERPLAY.smokeHeightFromTornado,
      INTERPLAY.smokeMinHeight
    );
    expect(smokeH).toBeGreaterThan(tornadoH);
    expect(smokeH).toBeGreaterThan(PLAYER_HEIGHT_M * 3.5);
  });

  it('bog spill matches chain splash expand (2.5× pool)', () => {
    const poolR = 3.5;
    expect(INTERPLAY.bogRadiusMult).toBe(INTERPLAY.chainSplashRadiusMult);
    expect(poolR * INTERPLAY.bogRadiusMult).toBe(8.75);
  });

  it('cross refresh outlives short fire patch residual on fuse start', () => {
    // Rising-edge floor only — enough to outlive a late fire residual once
    expect(INTERPLAY.crossRefreshSec).toBeGreaterThan(4);
  });
});
