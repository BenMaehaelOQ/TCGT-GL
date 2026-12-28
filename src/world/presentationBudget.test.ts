import { describe, expect, it } from 'vitest';
import { generateDungeon } from './DungeonGenerator';
import { buildContinuousFloor } from './arenaFloorMesh';
import { getMapPalette } from './mapPalette';
import {
  ARENA_SHELL_TRI_BUDGET,
  BIOME_ALBEDO_CHUNK_MAX,
  FIGHTER_TRI_CLASS,
  countArenaTris,
} from './presentationBudget';

describe('presentationBudget', () => {
  it('map polygon budget is removed (no hard shell cap)', () => {
    expect(FIGHTER_TRI_CLASS).toBe(10_000);
    expect(ARENA_SHELL_TRI_BUDGET).toBe(Number.POSITIVE_INFINITY);
    expect(BIOME_ALBEDO_CHUNK_MAX).toBe(32);
  });

  it(
    'walk pads build on sample seeds (no tri cap)',
    () => {
      const pal = getMapPalette('abyss_tide');
      const d = generateDungeon(42);
      const floor = buildContinuousFloor(d, pal, () => null);
      expect(floor.triCount).toBeGreaterThanOrEqual(d.walkableCount);
      expect(Number.isFinite(floor.triCount)).toBe(true);
    },
    30_000
  );

  it('countArenaTris returns finite counts', () => {
    const root = {
      traverse: (fn: (o: unknown) => void) => {
        fn({
          isMesh: true,
          name: 'arena-floor',
          geometry: {
            index: { count: 6 },
            attributes: { position: { count: 3 } },
          },
        });
      },
    };
    const c = countArenaTris(root);
    expect(c.floor).toBe(2);
    expect(c.shell).toBe(2);
  });
});
