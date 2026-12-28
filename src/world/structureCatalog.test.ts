import { describe, expect, it } from 'vitest';
import {
  floraAllowed,
  structuresForBias,
} from './structureCatalog';

describe('thematic prop filters', () => {
  it('disallows temperate trees on coast and ash', () => {
    expect(floraAllowed('lush')).toBe(true);
    expect(floraAllowed('coast')).toBe(false);
    expect(floraAllowed('ash')).toBe(false);
    expect(floraAllowed('arid')).toBe(false);
  });

  it('filters crates and ruins by bias', () => {
    const ash = structuresForBias('ash').map((e) => e.id);
    expect(ash).toContain('rock_cluster');
    expect(ash).toContain('ruin_pillar');
    expect(ash).not.toContain('crate_stack');

    const coast = structuresForBias('coast').map((e) => e.id);
    expect(coast).toContain('rock_cluster');
    expect(coast).toContain('shrine_small');
    expect(coast).not.toContain('ruin_pillar');
  });
});
