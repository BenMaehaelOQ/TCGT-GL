import { describe, expect, it } from 'vitest';
import {
  COMBAT_ICON_CATALOG,
  COMBAT_ICON_IDS,
  combatIconGlyph,
  combatIconUrl,
  getCombatIcon,
  isCombatIconId,
  listCombatIcons,
  type CombatIconId,
} from './combatIconCatalog';

const V1_REQUIRED: CombatIconId[] = [
  'haste',
  'slow',
  'burn',
  'curse',
  'lift',
  'lift2x',
  'ward',
  'stun',
];

const V1_OPTIONAL: CombatIconId[] = ['sprint', 'air'];

describe('combatIconCatalog', () => {
  it('includes all v1 required + optional ids', () => {
    for (const id of [...V1_REQUIRED, ...V1_OPTIONAL]) {
      expect(isCombatIconId(id)).toBe(true);
      const e = getCombatIcon(id);
      expect(e).toBeDefined();
      expect(e!.id).toBe(id);
      expect(e!.label.length).toBeGreaterThan(0);
      expect(e!.glyph.length).toBeGreaterThan(0);
    }
  });

  it('every catalog entry has id/label/glyph and matching key', () => {
    for (const id of COMBAT_ICON_IDS) {
      const e = COMBAT_ICON_CATALOG[id];
      expect(e.id).toBe(id);
      expect(e.label.trim()).not.toBe('');
      expect(e.glyph.trim()).not.toBe('');
    }
  });

  it('url points at combat-icons dir when present', () => {
    for (const e of listCombatIcons()) {
      if (e.url == null) continue;
      expect(e.url.startsWith('/images/combat-icons/')).toBe(true);
      expect(e.url.endsWith('.svg') || e.url.endsWith('.png')).toBe(true);
    }
  });

  it('helpers degrade on unknown ids', () => {
    expect(isCombatIconId('nope')).toBe(false);
    expect(getCombatIcon('nope')).toBeUndefined();
    expect(combatIconGlyph('nope')).toBe('');
    expect(combatIconUrl('nope')).toBeUndefined();
  });

  it('helpers resolve known icons', () => {
    expect(combatIconGlyph('burn')).toBe(COMBAT_ICON_CATALOG.burn.glyph);
    expect(combatIconUrl('ward')).toBe('/images/combat-icons/ward.png');
    expect(getCombatIcon('lift2x')?.label).toMatch(/lift/i);
  });
});
