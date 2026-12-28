import { describe, expect, it } from 'vitest';
import {
  MAP_PALETTE_IDS,
  getMapPalette,
  isMapPaletteId,
  paletteForSeed,
  tileColor,
} from './mapPalette';
import { Tile } from './dungeonTypes';

describe('mapPalette', () => {
  it('exports four packs', () => {
    expect(MAP_PALETTE_IDS).toHaveLength(4);
    for (const id of MAP_PALETTE_IDS) {
      expect(isMapPaletteId(id)).toBe(true);
      const p = getMapPalette(id);
      expect(p.id).toBe(id);
      expect(p.label.length).toBeGreaterThan(0);
      expect(p.tiles.hall).toBeTypeOf('number');
      expect(p.scene.fog).toBeTypeOf('number');
      expect(p.skybox).toContain(`/images/map-palettes/${id}/`);
    }
  });

  it('paletteForSeed is stable and covers all packs', () => {
    const a = paletteForSeed(0);
    const b = paletteForSeed(0);
    expect(a.id).toBe(b.id);
    const seen = new Set(MAP_PALETTE_IDS.map((_, i) => paletteForSeed(i).id));
    expect(seen.size).toBe(4);
  });

  it('tileColor maps enums', () => {
    const p = getMapPalette('abyss_tide');
    expect(tileColor(p, Tile.Water)).toBe(p.tiles.water);
    expect(tileColor(p, Tile.Wall)).toBe(p.tiles.wall);
  });

  it('exposes grass/dirt/sand/water texture urls and flora', () => {
    const p = getMapPalette('coral_shoal');
    expect(p.textures?.grass).toContain('grass.png');
    expect(p.textures?.dirt).toContain('dirt.png');
    expect(p.textures?.sand).toContain('sand.png');
    expect(p.textures?.water).toContain('water.png');
    expect(p.flora.canopy).toBeTypeOf('number');
    expect(p.surfaceBias).toBe('coast');
  });
});
