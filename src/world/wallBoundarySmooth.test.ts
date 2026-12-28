import { describe, expect, it } from 'vitest';
import { CELL_SIZE } from './dungeonTypes';
import { chaikinSmooth, smoothWallSilhouette } from './wallBoundarySmooth';

/** Legacy helper still exists; wall mesh no longer depends on it. */
describe('wallBoundarySmooth (legacy)', () => {
  it('still exports smooth helpers', () => {
    const s = CELL_SIZE;
    const stair = [
      { x: 0, z: 0 },
      { x: s, z: 0 },
      { x: s, z: s },
      { x: 2 * s, z: s },
    ];
    expect(chaikinSmooth(stair, 2).length).toBeGreaterThan(0);
    expect(smoothWallSilhouette(stair).length).toBeGreaterThan(1);
  });
});
