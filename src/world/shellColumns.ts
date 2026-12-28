/**
 * @deprecated Wall weld column factory — presentation uses free-plan dual-easement only.
 * Kept as a thin adapter for any remaining weld-based tests.
 */
import { JOIN_RISE } from './shellJoin';
import { shellFaceRings, type ShellColumn } from './shellExtrude';
import type { WeldColumn } from './shellJoin';
import { SHELL_V_Y } from './shellMesh';

/** Map weld columns into dual-easement shell columns when rise allows. */
export function wallColumnsFromWeld(
  weldCols: readonly WeldColumn[],
  colU: readonly number[]
): ShellColumn[] {
  const out: ShellColumn[] = [];
  for (let i = 0; i < weldCols.length; i++) {
    const c = weldCols[i]!;
    const yLo = Math.min(c.baseY, c.oY);
    const yHi = Math.max(c.topY, c.oY + JOIN_RISE * 2);
    const sec = shellFaceRings(yLo, yHi, 4, SHELL_V_Y);
    if (!sec) continue;
    out.push({
      x: c.x,
      z: c.z,
      nx: c.nx,
      nz: c.nz,
      u: colU[i] ?? 0,
      ys: sec.ys,
      vs: sec.vs,
      taper: 1,
      oYLow: yLo,
      oYHigh: yHi,
      joinLowRing: sec.joinLowRing,
      joinHighRing: sec.joinHighRing,
    });
  }
  return out;
}
