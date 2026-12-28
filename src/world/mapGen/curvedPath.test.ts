import { describe, expect, it } from 'vitest';
import {
  CURVE_AMP_MIN,
  curvedPathBetween,
  pathChordBulge,
  quadBezier,
} from './curvedPath';

describe('curvedPath plan-scale halls', () => {
  it('quadratic Bezier mid is off the chord when control is offset', () => {
    const p = quadBezier(0.5, 0, 0, 5, 8, 10, 0);
    expect(p.x).toBeCloseTo(5, 5);
    expect(p.z).toBeCloseTo(4, 5); // average pulls toward control z=8
  });

  it('room-to-room path bulges at plan scale (not a one-cell kink)', () => {
    const rng = () => 0.37;
    // ~35 cell span (≥ 8-cell wavelength)
    const path = curvedPathBetween(5, 10, 40, 28, rng, 8);
    expect(path.length).toBeGreaterThan(12);
    const bulge = pathChordBulge(path, 5, 10, 40, 28);
    // Amp ≥ ~0.22 of chord ⇒ multi-cell bulge, not a Pepe-width kink
    expect(bulge).toBeGreaterThan(CURVE_AMP_MIN * 20 * 0.35);
    expect(bulge).toBeGreaterThan(3);
  });

  it('short chords stay nearly straight (no sub-8-cell waves)', () => {
    const path = curvedPathBetween(10, 10, 14, 12, () => 0.5, 3);
    const bulge = pathChordBulge(path, 10, 10, 14, 12);
    expect(bulge).toBeLessThan(2);
  });

  it('path is 4-connected', () => {
    const path = curvedPathBetween(8, 8, 30, 20, () => 0.61, 6);
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]!;
      const b = path[i]!;
      const manh = Math.abs(a.gx - b.gx) + Math.abs(a.gz - b.gz);
      expect(manh).toBe(1);
    }
  });
});
