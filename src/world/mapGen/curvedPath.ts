/**
 * Plan-scale curved hallways — not cell-edge wall cosplay.
 *
 * Quadratic Bezier centerlines span room→room distance (tens of cells),
 * rasterized to a 4-connected grid path for stamp ribbons.
 */
import { GRID_H, GRID_W, inInnerBounds } from '../dungeonTypes';

export type Rng = () => number;
export type Cell = { gx: number; gz: number };

/**
 * Lateral curve amplitude as fraction of chord length.
 * Only applied when chord ≥ CURVE_MIN_CELLS (plan-scale wavelength).
 */
export const CURVE_AMP_MIN = 0.22;
export const CURVE_AMP_MAX = 0.42;
/** Min hall chord (cells) before Bezier arc — matches wall 8× wavelength floor. */
export const CURVE_MIN_CELLS = 8;

/** Samples along Bezier before grid snap (dense enough to not skip cells). */
export function bezierSampleCount(chordLen: number, minSteps: number): number {
  return Math.max(minSteps + 4, Math.ceil(chordLen * 2.2), 16);
}

/** Quadratic Bezier: (1−t)²P0 + 2(1−t)t C + t²P1 */
export function quadBezier(
  t: number,
  p0x: number,
  p0z: number,
  cx: number,
  cz: number,
  p1x: number,
  p1z: number
): { x: number; z: number } {
  const o = 1 - t;
  return {
    x: o * o * p0x + 2 * o * t * cx + t * t * p1x,
    z: o * o * p0z + 2 * o * t * cz + t * t * p1z,
  };
}

/** Bresenham-ish 4-connected dig between two cells. */
export function digCardinal(sx: number, sz: number, ex: number, ez: number): Cell[] {
  const out: Cell[] = [];
  let x = sx;
  let z = sz;
  out.push({ gx: x, gz: z });
  let guard = 0;
  while ((x !== ex || z !== ez) && guard++ < 500) {
    if (x !== ex) x += Math.sign(ex - x);
    else if (z !== ez) z += Math.sign(ez - z);
    if (inInnerBounds(x, z)) out.push({ gx: x, gz: z });
  }
  return out;
}

function clampCell(gx: number, gz: number): Cell {
  return {
    gx: Math.max(1, Math.min(GRID_W - 2, gx)),
    gz: Math.max(1, Math.min(GRID_H - 2, gz)),
  };
}

export type CurvedPathOpts = {
  /** Scale curve amplitude (1 = normal hall; 0.35 = gentle repair path). */
  ampScale?: number;
};

/**
 * Curved hall path A→B in cell space.
 * Control point sits off the chord so the corridor arcs across ~¼–⅖ of the span.
 */
export function curvedPathBetween(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  rng: Rng,
  minSteps: number,
  opts: CurvedPathOpts = {}
): Cell[] {
  const x0 = ax;
  const z0 = az;
  const x1 = bx;
  const z1 = bz;
  const dx = x1 - x0;
  const dz = z1 - z0;
  const chord = Math.hypot(dx, dz) || 1;
  const ux = dx / chord;
  const uz = dz / chord;
  // Perp in plan
  const px = -uz;
  const pz = ux;

  const midX = (x0 + x1) * 0.5;
  const midZ = (z0 + z1) * 0.5;
  const ampScale = opts.ampScale ?? 1;
  // Short spans: nearly straight (no Pepe-wavelength kinks)
  const spanOk = chord >= CURVE_MIN_CELLS;
  const ampFrac = spanOk
    ? (CURVE_AMP_MIN + rng() * (CURVE_AMP_MAX - CURVE_AMP_MIN)) * ampScale
    : 0.04 * ampScale;
  const sign = rng() < 0.5 ? 1 : -1;
  let amp = ampFrac * chord * sign;

  // Keep control point inside playable margin
  let cx = midX + px * amp;
  let cz = midZ + pz * amp;
  const margin = 3;
  if (cx < margin || cx > GRID_W - 1 - margin || cz < margin || cz > GRID_H - 1 - margin) {
    // Flip to other side or shrink
    amp = -amp * 0.65;
    cx = midX + px * amp;
    cz = midZ + pz * amp;
    cx = Math.max(margin, Math.min(GRID_W - 1 - margin, cx));
    cz = Math.max(margin, Math.min(GRID_H - 1 - margin, cz));
  }

  const n = bezierSampleCount(chord, minSteps);
  const raw: Cell[] = [];
  const seen = new Set<string>();
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = quadBezier(t, x0, z0, cx, cz, x1, z1);
    const c = clampCell(Math.round(p.x), Math.round(p.z));
    const k = `${c.gx},${c.gz}`;
    if (seen.has(k)) continue;
    seen.add(k);
    raw.push(c);
  }

  // Ensure 4-connected: fill gaps between successive samples
  const path: Cell[] = [];
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i]!;
    if (!path.length) {
      path.push(c);
      continue;
    }
    const prev = path[path.length - 1]!;
    const manh = Math.abs(c.gx - prev.gx) + Math.abs(c.gz - prev.gz);
    if (manh <= 1) {
      if (manh === 1) path.push(c);
      continue;
    }
    const bridge = digCardinal(prev.gx, prev.gz, c.gx, c.gz);
    for (let j = 1; j < bridge.length; j++) {
      const b = bridge[j]!;
      const last = path[path.length - 1]!;
      if (last.gx === b.gx && last.gz === b.gz) continue;
      path.push(b);
    }
  }

  // Pad length for ramp rise — densify Bezier samples, then lateral inserts
  if (path.length < minSteps) {
    const n2 = Math.max(n * 2, minSteps * 3);
    const denser: Cell[] = [];
    const seen2 = new Set<string>();
    for (let i = 0; i <= n2; i++) {
      const t = i / n2;
      const p = quadBezier(t, x0, z0, cx, cz, x1, z1);
      const c = clampCell(Math.round(p.x), Math.round(p.z));
      const k = `${c.gx},${c.gz}`;
      if (seen2.has(k)) continue;
      seen2.add(k);
      if (!denser.length) {
        denser.push(c);
        continue;
      }
      const prev = denser[denser.length - 1]!;
      if (Math.abs(c.gx - prev.gx) + Math.abs(c.gz - prev.gz) <= 1) {
        if (c.gx !== prev.gx || c.gz !== prev.gz) denser.push(c);
      } else {
        for (const b of digCardinal(prev.gx, prev.gz, c.gx, c.gz).slice(1)) {
          denser.push(b);
        }
      }
    }
    if (denser.length > path.length) {
      path.length = 0;
      path.push(...denser);
      for (const p of denser) seen.add(`${p.gx},${p.gz}`);
    }
  }
  let guard = 0;
  while (path.length < minSteps && guard++ < 40 && path.length >= 2) {
    const mid = path.length >> 1;
    const c = path[mid]!;
    // Bias insert toward curve control point
    const toward = [
      { gx: Math.sign(Math.round(cx) - c.gx), gz: 0 },
      { gx: 0, gz: Math.sign(Math.round(cz) - c.gz) },
      { gx: 1, gz: 0 },
      { gx: -1, gz: 0 },
      { gx: 0, gz: 1 },
      { gx: 0, gz: -1 },
    ];
    let inserted = false;
    for (const d of toward) {
      if (!d.gx && !d.gz) continue;
      const ncell = clampCell(c.gx + d.gx, c.gz + d.gz);
      const k = `${ncell.gx},${ncell.gz}`;
      if (seen.has(k)) continue;
      seen.add(k);
      path.splice(mid + 1, 0, ncell);
      inserted = true;
      break;
    }
    if (!inserted) break;
  }

  const clean: Cell[] = [];
  for (const p of path) {
    const last = clean[clean.length - 1];
    if (last && last.gx === p.gx && last.gz === p.gz) continue;
    if (!inInnerBounds(p.gx, p.gz)) continue;
    clean.push(p);
  }

  if (clean.length >= 2) return clean;
  const a = clampCell(Math.round(x0), Math.round(z0));
  const b = clampCell(Math.round(x1), Math.round(z1));
  return digCardinal(a.gx, a.gz, b.gx, b.gz);
}

/**
 * Max lateral distance of path from the straight chord A→B (cells).
 * Used in tests to prove halls actually curve at plan scale.
 */
export function pathChordBulge(
  path: Cell[],
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz) || 1;
  const ux = dx / len;
  const uz = dz / len;
  let max = 0;
  for (const p of path) {
    const vx = p.gx + 0.5 - ax;
    const vz = p.gz + 0.5 - az;
    // Cross product magnitude = lateral offset
    const lat = Math.abs(vx * uz - vz * ux);
    if (lat > max) max = lat;
  }
  return max;
}
