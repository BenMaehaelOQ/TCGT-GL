/**
 * Apply hy5 world scale to a baked IR (meters only; cell indices stay).
 * Plan (XZ / half-widths) and heights (Y) can differ — wider floors without
 * taller stories.
 */
import { HY5_XZ_SCALE, HY5_Y_SCALE, CELL_SIZE } from './config';
import type { Hy5Dungeon } from './types';
import type { CorridorPath, PathStation } from './path/types';

function scalePt(
  p: { x: number; z: number; t?: number },
  xz: number
): void {
  p.x *= xz;
  p.z *= xz;
}

function scaleStation(st: PathStation, xz: number, y: number): void {
  scalePt(st.c, xz);
  scalePt(st.L, xz);
  scalePt(st.R, xz);
  st.y *= y;
  st.hw *= xz;
  // st.s is arc fraction 0…1 — leave (gradeT0/T1 are fractions too)
  // nx,nz,tx,tz are unit / direction — leave
}

function scalePath(path: CorridorPath, xz: number, y: number): void {
  for (const st of path.stations) scaleStation(st, xz, y);
  for (const st of path.gradeStations) scaleStation(st, xz, y);
  for (const p of path.outline) scalePt(p, xz);
  for (const p of path.gradeOutline) scalePt(p, xz);
  path.hw *= xz;
  path.centerRun *= xz;
  // gradeT0/T1 are fractions — leave
}

export type Hy5ScaleOpts = {
  xz?: number;
  y?: number;
};

/**
 * Scale all world-meter fields in-place. Call once after path bake.
 * Sets `d.cellSize` to the live (scaled) cell size.
 *
 * @param sOrOpts uniform scale (legacy) **or** `{ xz, y }` anisotropic.
 */
export function applyHy5WorldScale(
  d: Hy5Dungeon,
  sOrOpts: number | Hy5ScaleOpts = {
    xz: HY5_XZ_SCALE,
    y: HY5_Y_SCALE,
  }
): Hy5Dungeon {
  let xz: number;
  let y: number;
  if (typeof sOrOpts === 'number') {
    xz = sOrOpts;
    y = sOrOpts;
  } else {
    xz = sOrOpts.xz ?? HY5_XZ_SCALE;
    y = sOrOpts.y ?? HY5_Y_SCALE;
  }

  if (!(xz > 0) || !(y > 0)) {
    d.cellSize = CELL_SIZE;
    return d;
  }
  const identity =
    Math.abs(xz - 1) < 1e-12 && Math.abs(y - 1) < 1e-12;
  if (identity) {
    d.cellSize = CELL_SIZE;
    return d;
  }

  for (const k of [-1, 0, 1] as const) {
    const v = d.storyY[k];
    if (v != null) d.storyY[k] = v * y;
  }

  for (const r of d.rooms) {
    r.y *= y;
    if (r.yEnd != null) r.yEnd *= y;
    for (const p of r.outline) scalePt(p, xz);
    // cx,cz,rx,rz,spine are cell-space — leave; outlines/paths own meters
  }

  if (d.paths) {
    for (const path of d.paths.values()) scalePath(path, xz, y);
  }

  d.cellSize = CELL_SIZE; // live scaled cell (plan)
  return d;
}
