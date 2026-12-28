/**
 * Shared plan-space geometry helpers for hy5 (XZ floor plane).
 */
import type { Pt } from './types';

/** Ray-cast point-in-polygon on the XZ plan. */
export function pointInPoly(
  x: number,
  z: number,
  poly: readonly Pt[]
): boolean {
  let inside = false;
  const n = poly.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i]!.x;
    const zi = poly[i]!.z;
    const xj = poly[j]!.x;
    const zj = poly[j]!.z;
    const hit =
      zi > z !== zj > z &&
      x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-30) + xi;
    if (hit) inside = !inside;
  }
  return inside;
}
