/**
 * Shared wall face panels — single source for mesh stations + collision slabs.
 *
 * Review #8: emit once from finalized shell columns; do not re-sample free-plan
 * for collision. Each panel is one vertical face segment between consecutive
 * columns after resolve + finalize.
 *
 * Slope segments: gravity-aware upright into-walk (shellFrames) so face normals
 * stay horizontal rather than tipping with the 3D chord.
 */
import { WALL_HEIGHT } from './dungeonTypes';
import {
  isCliffSection,
  type ShellColumn,
} from './shellExtrude';
import {
  gravityAwareFrames,
  intoWalkXZFromFrame,
  v3,
} from './shellFrames';

/** One vertical face facet (mesh edge + collision slab). */
export type WallPanel = {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  /**
   * Unit normal:
   * - mode 'one' (wall): into walk
   * - mode 'two' (freefall): face normal (two-sided resolve uses |s|)
   */
  nx: number;
  nz: number;
  yLo: number;
  yHi: number;
  mode: 'one' | 'two';
};

function colTopY(c: ShellColumn): number {
  if (c.ys.length) return c.ys[c.ys.length - 1]!;
  return c.oYHigh + WALL_HEIGHT;
}

function colBotY(c: ShellColumn): number {
  if (c.ys.length) return c.ys[0]!;
  return c.oYLow;
}

/**
 * Emit collision/mesh face panels from finalized column paths.
 * Endpoints are column face XZ (already face-pulled in resolve).
 */
export function wallPanelsFromColumnPaths(
  pathCols: readonly (readonly ShellColumn[])[],
  pathClosed: readonly boolean[]
): WallPanel[] {
  const out: WallPanel[] = [];
  for (let pi = 0; pi < pathCols.length; pi++) {
    const cols = pathCols[pi]!;
    if (cols.length < 2) continue;
    const closed = pathClosed[pi] ?? false;
    const segN = closed ? cols.length : cols.length - 1;

    // 3D centers at walk floor for gravity frames (slope-aware into-walk)
    const centers = cols.map((c) => v3(c.x, c.oYHigh, c.z));
    const frames =
      centers.length >= 2 ? gravityAwareFrames(centers) : [];

    for (let i = 0; i < segN; i++) {
      const c0 = cols[i]!;
      const c1 = cols[(i + 1) % cols.length]!;
      const tx = c1.x - c0.x;
      const tz = c1.z - c0.z;
      const tLen = Math.hypot(tx, tz);
      if (tLen < 1e-4) continue;

      const cliff =
        isCliffSection(c0.section) || isCliffSection(c1.section);

      // Preferred into-walk from columns
      let preferNx = c0.nx + c1.nx;
      let preferNz = c0.nz + c1.nz;
      let pl = Math.hypot(preferNx, preferNz);
      if (pl < 1e-8) {
        preferNx = -tz / tLen;
        preferNz = tx / tLen;
        pl = 1;
      } else {
        preferNx /= pl;
        preferNz /= pl;
      }

      let nx = preferNx;
      let nz = preferNz;

      // Walls on slopes: gravity-aware upright side (review #8 Bishop path)
      if (!cliff && frames.length === cols.length) {
        const f0 = frames[i]!;
        const f1 = frames[(i + 1) % frames.length]!;
        const s0 = intoWalkXZFromFrame(f0, preferNx, preferNz);
        const s1 = intoWalkXZFromFrame(f1, preferNx, preferNz);
        nx = s0.nx + s1.nx;
        nz = s0.nz + s1.nz;
        const nl = Math.hypot(nx, nz) || 1;
        nx /= nl;
        nz /= nl;
        if (nx * preferNx + nz * preferNz < 0) {
          nx = -nx;
          nz = -nz;
        }
      }

      if (cliff) {
        // Freefall: keep column outward convention (two-sided resolve)
        nx = preferNx;
        nz = preferNz;
        if (isCliffSection(c0.section) || isCliffSection(c1.section)) {
          // Columns store outward for cliffs — prefer that for mode 'two'
          nx = c0.nx + c1.nx;
          nz = c0.nz + c1.nz;
          const nl = Math.hypot(nx, nz) || 1;
          nx /= nl;
          nz /= nl;
        }
        out.push({
          ax: c0.x,
          az: c0.z,
          bx: c1.x,
          bz: c1.z,
          nx,
          nz,
          yLo: Math.min(c0.oYLow, c1.oYLow, colBotY(c0), colBotY(c1)) - 0.15,
          yHi: Math.max(c0.oYHigh, c1.oYHigh, colTopY(c0), colTopY(c1)) + 0.15,
          mode: 'two',
        });
      } else {
        const floorY = Math.min(c0.oYHigh, c1.oYHigh);
        out.push({
          ax: c0.x,
          az: c0.z,
          bx: c1.x,
          bz: c1.z,
          nx,
          nz,
          yLo: floorY - 0.2,
          yHi: Math.max(colTopY(c0), colTopY(c1)) + 0.25,
          mode: 'one',
        });
      }
    }
  }
  return out;
}
