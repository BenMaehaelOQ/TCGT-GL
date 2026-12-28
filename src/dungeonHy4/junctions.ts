/**
 * Junction graph nodes — corridor endpoints; open rooms grow here later.
 */
import {
  HY4_H,
  HY4_W,
  JUNCTION_GAP,
  JUNCTION_MARGIN,
  JUNCTION_MAX,
  JUNCTION_MIN,
} from './config';
import type { StoryBand } from './types';

export type Junction = {
  /** Stable index in the full junction list. */
  id: number;
  story: StoryBand;
  x: number;
  z: number;
  y: number;
  /** Filled when open room is grown at this node. */
  roomId: number;
  /** Open-room ellipse (cells) — set with roomId for rim mouths. */
  rx: number;
  rz: number;
  rot: number;
};

type Rng = () => number;

const PLACE_ATTEMPTS = 90;

function tooClose(
  x: number,
  z: number,
  others: { x: number; z: number }[],
  gap: number
): boolean {
  const g2 = gap * gap;
  for (const o of others) {
    const dx = x - o.x;
    const dz = z - o.z;
    if (dx * dx + dz * dz < g2) return true;
  }
  return false;
}

/**
 * Scatter junctions per story with min gap.
 * These become room centers + corridor terminals.
 */
export function placeJunctions(
  rng: Rng,
  story: StoryBand,
  storyY: number,
  nextJuncId: { id: number }
): Junction[] {
  const n =
    JUNCTION_MIN + Math.floor(rng() * (JUNCTION_MAX - JUNCTION_MIN + 1));
  const out: Junction[] = [];
  const pool: { x: number; z: number }[] = [];

  for (let i = 0; i < n; i++) {
    let placed: Junction | null = null;
    for (let t = 0; t < PLACE_ATTEMPTS; t++) {
      const x =
        JUNCTION_MARGIN +
        rng() * Math.max(1, HY4_W - 2 * JUNCTION_MARGIN);
      const z =
        JUNCTION_MARGIN +
        rng() * Math.max(1, HY4_H - 2 * JUNCTION_MARGIN);
      if (tooClose(x, z, pool, JUNCTION_GAP)) continue;
      placed = {
        id: nextJuncId.id++,
        story,
        x,
        z,
        y: storyY,
        roomId: -1,
        rx: 0,
        rz: 0,
        rot: 0,
      };
      break;
    }
    if (placed) {
      out.push(placed);
      pool.push(placed);
    }
  }

  // Always at least one node so the story is reachable
  if (!out.length) {
    out.push({
      id: nextJuncId.id++,
      story,
      x: HY4_W * 0.5 + (story as number) * 2.5,
      z: HY4_H * 0.5,
      y: storyY,
      roomId: -1,
      rx: 0,
      rz: 0,
      rot: 0,
    });
  }
  return out;
}
