/**
 * S-curve height profiles for mapGen ramps + terrace ledges.
 * Pure math — stamp + tests only (no mesh).
 */

/** smootherstep S-curve on [0,1] → [0,1]. */
export function sCurve01(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  return u * u * u * (u * (u * 6 - 15) + 10);
}

/** Height at normalized run parameter t∈[0,1]. */
export function heightAlongRun(y0: number, y1: number, t: number): number {
  return y0 + (y1 - y0) * sCurve01(t);
}

/**
 * Minimum sample count so consecutive |ΔY| on an S-curve of |rise|
 * never exceeds maxStep (walk-safe ramp).
 */
export function minSamplesForWalkSCurve(
  rise: number,
  maxStep: number
): number {
  const R = Math.abs(rise);
  if (R <= maxStep + 1e-9) return 3;
  const step = Math.max(1e-6, maxStep);
  for (let n = 4; n < 256; n++) {
    let ok = true;
    let prev = 0;
    for (let s = 0; s < n; s++) {
      const y = sCurve01(s / (n - 1)) * R;
      if (s > 0 && Math.abs(y - prev) > step + 1e-6) {
        ok = false;
        break;
      }
      prev = y;
    }
    if (ok) return n;
  }
  return Math.ceil(R / step) * 4 + 4;
}

/** Fill centerline heights with S-curve (optionally walk-safe checked). */
export function fillSCurveHeights(
  y0: number,
  y1: number,
  n: number,
  out: Float32Array
): void {
  const m = Math.max(2, n);
  for (let s = 0; s < m; s++) {
    out[s] = heightAlongRun(y0, y1, s / (m - 1));
  }
}
