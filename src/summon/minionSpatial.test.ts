import { describe, expect, it } from 'vitest';
import { buildSpatialGrid, queryNear } from './minionSpatial';

describe('minionSpatial', () => {
  it('queryNear returns only units in radius', () => {
    const units = [
      { id: 'a', x: 0, y: 0, z: 0 },
      { id: 'b', x: 5, y: 0, z: 0 },
      { id: 'c', x: 50, y: 0, z: 0 },
    ];
    const g = buildSpatialGrid(units, 4);
    const near = queryNear(g, 0, 0, 6);
    const ids = near.map((u) => u.id).sort();
    expect(ids).toEqual(['a', 'b']);
  });
});
