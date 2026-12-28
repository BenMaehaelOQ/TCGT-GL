/**
 * Scatter clearings: free XY, discrete height bands, no plan overlap.
 * Upper decks are just shifted on the horizontal plane — not stacked dual-walk.
 */
import {
  CLEARING_MIN,
  GRID_H,
  GRID_W,
} from '../dungeonTypes';
import { mulberry32 } from '../rng';
import {
  BAND_Y,
  CAVE_COUNT_MAX,
  CAVE_COUNT_MIN,
  CLEARING_COUNT_MAX,
  CLEARING_COUNT_MIN,
  CLEARING_GAP,
  PLACE_ATTEMPTS,
  PLAY_MARGIN,
  bandToY,
} from './config';
import { pickRoomShape } from './roomShapes';
import type { Clearing, HeightBand, MapGraph } from './types';

export type Rng = () => number;

function rxMin(): number {
  return CLEARING_MIN / 2;
}

function overlaps(
  cx: number,
  cz: number,
  rx: number,
  rz: number,
  others: Clearing[]
): boolean {
  for (const o of others) {
    const dx = cx - o.cx;
    const dz = cz - o.cz;
    const mx = rx + o.rx + CLEARING_GAP;
    const mz = rz + o.rz + CLEARING_GAP;
    if ((dx * dx) / (mx * mx) + (dz * dz) / (mz * mz) < 1) return true;
  }
  return false;
}

function tryPlaceCave(
  rng: Rng,
  out: Clearing[],
  margin: number,
  minR: number,
  gapScale: number
): Clearing | null {
  const gapMul = gapScale;
  for (let t = 0; t < PLACE_ATTEMPTS; t++) {
    const rx = minR + rng() * 1.5;
    const rz = minR + rng() * 1.2;
    const cx =
      margin + rx + rng() * Math.max(1, GRID_W - 2 * margin - 2 * rx);
    const cz =
      margin + rz + rng() * Math.max(1, GRID_H - 2 * margin - 2 * rz);
    // Temporary gap scale via synthetic others radii inflate
    if (gapMul < 0.99) {
      let hit = false;
      for (const o of out) {
        const dx = cx - o.cx;
        const dz = cz - o.cz;
        const mx = rx + o.rx + CLEARING_GAP * gapMul;
        const mz = rz + o.rz + CLEARING_GAP * gapMul;
        if ((dx * dx) / (mx * mx) + (dz * dz) / (mz * mz) < 1) {
          hit = true;
          break;
        }
      }
      if (hit) continue;
    } else if (overlaps(cx, cz, rx, rz, out)) {
      continue;
    }
    return {
      id: out.length,
      kind: 'cave',
      cx,
      cz,
      rx,
      rz,
      band: -1,
      y: bandToY(-1),
      shape: pickRoomShape(rng, 'cave'),
    };
  }
  return null;
}

/**
 * Place clearings + ≥1 open sunken cave. Forces ≥2 surface bands when possible.
 */
export function placeClearings(seed: number): Clearing[] {
  const rng = mulberry32(seed >>> 0 || 1);
  const n =
    CLEARING_COUNT_MIN +
    Math.floor(rng() * (CLEARING_COUNT_MAX - CLEARING_COUNT_MIN + 1));
  const out: Clearing[] = [];
  const margin = PLAY_MARGIN;
  const minR = rxMin();

  // Bias: ensure band 0 and at least one elevated band
  const forceBands: HeightBand[] = [0, rng() < 0.55 ? 1 : 2];
  if (rng() < 0.4) forceBands.push(forceBands[1] === 1 ? 2 : 1);

  for (let i = 0; i < n; i++) {
    let placed: Clearing | null = null;
    for (let t = 0; t < PLACE_ATTEMPTS; t++) {
      const rx = minR + rng() * 2.2;
      const rz = minR + rng() * 1.8;
      const cx =
        margin + rx + rng() * Math.max(1, GRID_W - 2 * margin - 2 * rx);
      const cz =
        margin + rz + rng() * Math.max(1, GRID_H - 2 * margin - 2 * rz);
      if (overlaps(cx, cz, rx, rz, out)) continue;

      let band: HeightBand;
      if (i < forceBands.length) {
        band = forceBands[i]!;
      } else {
        const roll = rng();
        band = roll < 0.45 ? 0 : roll < 0.8 ? 1 : 2;
      }

      placed = {
        id: i,
        kind: 'clearing',
        cx,
        cz,
        rx,
        rz,
        band,
        y: bandToY(band),
        shape: pickRoomShape(rng, 'clearing'),
      };
      break;
    }
    if (placed) out.push(placed);
  }

  // Always place CAVE_COUNT_MIN..MAX open sunken caves (non-overlap XY)
  const caves =
    CAVE_COUNT_MIN +
    Math.floor(rng() * (CAVE_COUNT_MAX - CAVE_COUNT_MIN + 1));
  for (let c = 0; c < caves; c++) {
    let cave =
      tryPlaceCave(rng, out, margin, minR, 1) ??
      tryPlaceCave(rng, out, margin, minR, 0.55) ??
      tryPlaceCave(rng, out, margin, minR, 0.25);
    if (!cave) {
      // Last resort: farthest free sample from surface pads (tiny footprint)
      let best: Clearing | null = null;
      let bestD = -1;
      for (let t = 0; t < 120; t++) {
        const rx = minR * 0.85;
        const rz = minR * 0.75;
        const cx =
          margin + rx + rng() * Math.max(1, GRID_W - 2 * margin - 2 * rx);
        const cz =
          margin + rz + rng() * Math.max(1, GRID_H - 2 * margin - 2 * rz);
        let minDist = Infinity;
        let hit = false;
        for (const o of out) {
          const d = Math.hypot(cx - o.cx, cz - o.cz) - o.rx - rx;
          minDist = Math.min(minDist, d);
          const mx = rx + o.rx + 0.4;
          const mz = rz + o.rz + 0.4;
          const dx = cx - o.cx;
          const dz = cz - o.cz;
          if ((dx * dx) / (mx * mx) + (dz * dz) / (mz * mz) < 1) hit = true;
        }
        if (hit) continue;
        if (minDist > bestD) {
          bestD = minDist;
          best = {
            id: out.length,
            kind: 'cave',
            cx,
            cz,
            rx,
            rz,
            band: -1,
            y: bandToY(-1),
            shape: pickRoomShape(rng, 'cave'),
          };
        }
      }
      cave = best;
    }
    if (cave) out.push(cave);
  }

  // Guarantee multi-level if we only got band 0
  const bands = new Set(out.filter((v) => v.kind === 'clearing').map((v) => v.band));
  if (bands.size < 2 && out.length >= 2) {
    const elev = out.find((v) => v.kind === 'clearing' && v.id > 0) ?? out[1]!;
    elev.band = 1;
    elev.y = bandToY(1);
  }

  void BAND_Y;
  return out;
}

export function graphFromClearings(
  seed: number,
  clearings: Clearing[]
): MapGraph {
  return { seed: seed >>> 0 || 1, clearings, links: [] };
}
