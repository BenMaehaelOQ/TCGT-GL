import { describe, expect, it } from 'vitest';
import {
  channelManaCost,
  channelSeconds,
  graveCountFromFrac,
  parseSpell,
  raincloudStrikesFromFrac,
  resolveSpellPropUrl,
} from './spellTypes';

describe('parseSpell', () => {
  it('parses water zone without slow/hpCost', () => {
    const s = parseSpell(
      {
        type: 'zone',
        element: 'water',
        radius: 3.5,
        duration: 8,
        channelMaxSeconds: 2,
        manaRestoreMin: 0.2,
        manaRestoreMax: 0.5,
      },
      'water'
    );
    expect(s.system).toBe('water_pool');
    expect(s.cast).toBe('channel');
    expect(s.type).toBe('zone');
    if (s.system === 'water_pool') {
      expect(s.radius).toBe(3.5);
      expect(s.manaRestoreMin).toBe(0.2);
      expect(s.manaRestoreMax).toBe(0.5);
    }
    expect(channelSeconds(s)).toBe(2);
  });

  it('parses fire projectile as hold_charge fireball', () => {
    const s = parseSpell(
      { type: 'projectile', element: 'fire', patchRadius: 2, patchTtl: 4 },
      'fire'
    );
    expect(s.system).toBe('fireball');
    expect(s.cast).toBe('hold_charge');
    expect(channelSeconds(s)).toBe(2);
  });

  it('parses electric as channel raincloud', () => {
    const s = parseSpell(
      { type: 'raincloud', element: 'electric', channelMaxSeconds: 2 },
      'electric'
    );
    expect(s.system).toBe('raincloud');
    expect(s.cast).toBe('channel');
    expect(channelSeconds(s)).toBe(2);
  });

  it('parses death as channel grave', () => {
    const s = parseSpell(
      { type: 'grave', element: 'death', riseDelay: 2.5, channelMaxSeconds: 2 },
      'death'
    );
    expect(s.system).toBe('grave');
    expect(s.cast).toBe('channel');
    expect(channelSeconds(s)).toBe(2);
  });

  it('parses void as instant void_portal', () => {
    const s = parseSpell(
      {
        type: 'void_portal',
        element: 'void',
        duration: 5,
        portalGap: 4.5,
        trackSpeed: 9,
      },
      'void'
    );
    expect(s.system).toBe('void_portal');
    expect(s.cast).toBe('instant');
    expect(channelSeconds(s)).toBe(0);
    if (s.system === 'void_portal') {
      expect(s.duration).toBe(5);
      expect(s.portalGap).toBe(4.5);
      expect(s.trackSpeed).toBe(9);
    }
  });

  it('honors explicit propUrl over defaults', () => {
    const s = parseSpell(
      {
        type: 'zone',
        element: 'water',
        propUrl: '/models/abilities/custom.glb',
      },
      'water'
    );
    expect(resolveSpellPropUrl(s)).toBe('/models/abilities/custom.glb');
  });

  it('resolves default prop for water LOD (not _hi)', () => {
    const s = parseSpell(
      { type: 'zone', element: 'water', radius: 3.5, duration: 8 },
      'water'
    );
    expect(resolveSpellPropUrl(s)).toBe(
      '/models/abilities/water_basin_ring.glb'
    );
  });

  it('resolves default prop for tornado', () => {
    const s = parseSpell(
      { type: 'zone', element: 'air', radius: 2.5, duration: 6 },
      'air'
    );
    expect(s.system).toBe('tornado');
    expect(resolveSpellPropUrl(s)).toBe(
      '/models/abilities/tornado_totem.glb'
    );
  });
});

describe('channel scaling helpers', () => {
  it('grave count 1/2/3 by frac', () => {
    expect(graveCountFromFrac(0)).toBe(1);
    expect(graveCountFromFrac(0.4)).toBe(2);
    expect(graveCountFromFrac(1)).toBe(3);
  });

  it('raincloud strikes 1 per channel second', () => {
    expect(raincloudStrikesFromFrac(0, 2)).toBe(1);
    expect(raincloudStrikesFromFrac(0.5, 2)).toBe(1);
    expect(raincloudStrikesFromFrac(1, 2)).toBe(2);
  });
});

describe('channelManaCost', () => {
  it('scales with hold fraction and rounds to whole mana', () => {
    expect(channelManaCost(2.5, 0, 'hold_charge')).toBe(3);
    expect(channelManaCost(2.5, 0.5, 'hold_charge')).toBe(4);
    expect(channelManaCost(2.5, 1, 'hold_charge')).toBe(5);
  });

  it('water channel base 3: tap 3, full 6', () => {
    expect(channelManaCost(3, 0, 'channel')).toBe(3);
    expect(channelManaCost(3, 1, 'channel')).toBe(6);
  });

  it('auto_channel / instant are flat rounded', () => {
    expect(channelManaCost(3, 0.9, 'auto_channel')).toBe(3);
    expect(channelManaCost(4, 1, 'instant')).toBe(4);
    expect(channelManaCost(2.4, 1, 'instant')).toBe(2);
  });
});
