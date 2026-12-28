import { describe, expect, it } from 'vitest';
import { decideDodge, dodgeDirFromMode } from './enemyDodge';
import { ENEMY_RANGE } from './enemyRanges';

const base = {
  grounded: true,
  canDodge: true,
  dPlayer: 5,
  playerChanneling: false,
  attackLatch: false,
  meleeOnCd: false,
  allowOpportunisticJuke: false,
  falling: false,
};

describe('decideDodge (ground)', () => {
  it('returns null when cannot dodge', () => {
    expect(decideDodge({ ...base, canDodge: false })).toBeNull();
  });

  it('never dodges mid-swing (attackLatch)', () => {
    expect(
      decideDodge({
        ...base,
        attackLatch: true,
        dPlayer: 2,
        playerChanneling: true,
      })
    ).toBeNull();
  });

  it('jukes on player channel nearby', () => {
    expect(
      decideDodge({
        ...base,
        playerChanneling: true,
        dPlayer: ENEMY_RANGE.channelAway + 0.5,
      })
    ).toEqual({ mode: 'side', kind: 'channel' });
    expect(
      decideDodge({
        ...base,
        playerChanneling: true,
        dPlayer: ENEMY_RANGE.channelAway - 0.2,
      })
    ).toEqual({ mode: 'away', kind: 'channel' });
  });

  it('spaces out after melee while face-hugging', () => {
    expect(
      decideDodge({
        ...base,
        meleeOnCd: true,
        dPlayer: ENEMY_RANGE.meleeFaceHug - 0.2,
      })
    ).toEqual({ mode: 'away', kind: 'disengage' });
  });

  it('side juke only when caller allows opportunistic', () => {
    expect(
      decideDodge({ ...base, dPlayer: ENEMY_RANGE.juke - 0.1 })
    ).toBeNull();
    expect(
      decideDodge({
        ...base,
        dPlayer: ENEMY_RANGE.juke - 0.1,
        allowOpportunisticJuke: true,
      })
    ).toEqual({ mode: 'side', kind: 'juke' });
  });

  it('null when far and idle', () => {
    expect(decideDodge({ ...base, dPlayer: 8 })).toBeNull();
  });
});

describe('decideDodge (air / PR5)', () => {
  const air = {
    ...base,
    grounded: false,
    falling: true,
  };

  it('null when not falling close and no channel', () => {
    expect(
      decideDodge({ ...air, falling: false, dPlayer: 6 })
    ).toBeNull();
  });

  it('air-dodges on channel pressure', () => {
    expect(
      decideDodge({
        ...air,
        playerChanneling: true,
        dPlayer: ENEMY_RANGE.channelAirAway + 0.5,
      })
    ).toEqual({ mode: 'side', kind: 'air' });
    expect(
      decideDodge({
        ...air,
        playerChanneling: true,
        dPlayer: ENEMY_RANGE.channelAirAway - 0.2,
      })
    ).toEqual({ mode: 'away', kind: 'air' });
  });

  it('air-dodges away when falling into brawl', () => {
    expect(
      decideDodge({
        ...air,
        falling: true,
        dPlayer: ENEMY_RANGE.fallBrawl - 0.2,
      })
    ).toEqual({ mode: 'away', kind: 'air' });
  });

  it('no air-dodge mid-swing even while falling', () => {
    expect(
      decideDodge({
        ...air,
        attackLatch: true,
        falling: true,
        dPlayer: 2,
      })
    ).toBeNull();
  });
});

describe('dodgeDirFromMode', () => {
  it('away is opposite player vector', () => {
    const d = dodgeDirFromMode('away', 3, 0);
    expect(d.x).toBeCloseTo(-1);
    expect(d.z).toBeCloseTo(0);
  });

  it('side is perpendicular', () => {
    const d = dodgeDirFromMode('side', 1, 0);
    expect(d.x).toBeCloseTo(0);
    expect(d.z).toBeCloseTo(1);
  });
});
