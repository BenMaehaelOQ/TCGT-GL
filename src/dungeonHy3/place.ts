/**
 * Place open blob pads per story.
 */
import {
  CLEARING_MAX,
  CLEARING_MIN,
  HY3_H,
  HY3_W,
} from './config';
import type { Room, StoryBand } from './types';

type Rng = () => number;

const PLAY_MARGIN = 3;
const CLEARING_GAP = 1.4 * (2 / 3);
const PLACE_ATTEMPTS = 80;

function overlaps(
  cx: number,
  cz: number,
  rx: number,
  rz: number,
  others: { cx: number; cz: number; rx: number; rz: number }[]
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

export function placeStoryOpens(
  rng: Rng,
  story: StoryBand,
  storyY: number,
  nextId: { id: number }
): Room[] {
  const n =
    CLEARING_MIN + Math.floor(rng() * (CLEARING_MAX - CLEARING_MIN + 1));
  const out: Room[] = [];
  const pool: Room[] = [];
  const minR = 1.6;

  for (let i = 0; i < n; i++) {
    let placed: Room | null = null;
    for (let t = 0; t < PLACE_ATTEMPTS; t++) {
      const base = minR + rng() * 2.2;
      const aspect = 0.5 + rng() * 1.0;
      let rx = base;
      let rz = Math.max(minR * 0.9, base * aspect);
      if (rng() < 0.5) {
        const swap = rx;
        rx = rz;
        rz = swap;
      }
      const cx =
        PLAY_MARGIN +
        rx +
        rng() * Math.max(1, HY3_W - 2 * PLAY_MARGIN - 2 * rx);
      const cz =
        PLAY_MARGIN +
        rz +
        rng() * Math.max(1, HY3_H - 2 * PLAY_MARGIN - 2 * rz);
      if (overlaps(cx, cz, rx, rz, pool)) continue;
      placed = {
        id: nextId.id++,
        kind: 'open',
        story,
        cx,
        cz,
        rx,
        rz,
        rot: rng() * Math.PI * 2,
        y: storyY,
        outline: [],
      };
      break;
    }
    if (placed) {
      out.push(placed);
      pool.push(placed);
    }
  }

  if (!out.length) {
    out.push({
      id: nextId.id++,
      kind: 'open',
      story,
      cx: HY3_W * 0.5 + (story as number) * 3,
      cz: HY3_H * 0.5,
      rx: 2.4,
      rz: 2.0,
      rot: 0,
      y: storyY,
      outline: [],
    });
  }
  return out;
}
