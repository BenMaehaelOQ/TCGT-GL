/**
 * Hy3 generate: open rooms + corridors (same plane + adjacent story).
 */
import { mulberry32 } from '../world/rng';
import {
  CELL_SIZE,
  HY3_H,
  HY3_W,
  OUTLINE_OVERSAMPLE,
  SALT_BASEMENT,
  SALT_LINKS,
  SALT_UPPER,
  STORY_RISE,
} from './config';
import { connectRooms } from './connect';
import { ensureWallRateRim } from './densify';
import { denseCorridorOutline, denseOpenOutline } from './outline';
import { placeStoryOpens } from './place';
import type { Hy3Dungeon, Room, StoryBand } from './types';
import { worldX as wxOf, worldZ as wzOf } from './types';

export type GenOpts = {
  /** 2 = ground+upper; 3 = basement+ground+upper. Default 3. */
  levels?: 2 | 3;
};

function toWorldFns() {
  return {
    worldX: (gx: number) => wxOf(HY3_W, CELL_SIZE, gx),
    worldZ: (gz: number) => wzOf(HY3_H, CELL_SIZE, gz),
  };
}

function fillOutlines(
  rooms: Room[],
  wfn: { worldX: (gx: number) => number; worldZ: (gz: number) => number }
): void {
  for (const c of rooms) {
    let raw: typeof c.outline;
    if (c.kind === 'corridor' && c.spine) {
      const s = c.spine;
      raw = denseCorridorOutline(
        s.ax,
        s.az,
        s.bx,
        s.bz,
        s.cx,
        s.cz,
        s.halfW,
        c.id,
        wfn.worldX,
        wfn.worldZ,
        CELL_SIZE,
        OUTLINE_OVERSAMPLE,
        s.waypoints
      );
    } else {
      raw = denseOpenOutline(
        c.cx,
        c.cz,
        c.rx,
        c.rz,
        c.id,
        wfn.worldX,
        wfn.worldZ,
        CELL_SIZE,
        OUTLINE_OVERSAMPLE,
        c.rot
      );
    }
    c.outline = ensureWallRateRim(raw, true);
  }
}

export function generateHy3Dungeon(seed: number, opts?: GenOpts): Hy3Dungeon {
  const s = seed >>> 0 || 1;
  const levels = opts?.levels ?? 3;
  const stories: StoryBand[] =
    levels === 2 ? [0, 1] : ([-1, 0, 1] as StoryBand[]);
  const storyY: Partial<Record<StoryBand, number>> = {};
  for (const st of stories) {
    storyY[st] = (st as number) * STORY_RISE;
  }

  const nextId = { id: 0 };
  const all: Room[] = [];

  for (const st of stories) {
    const salt =
      st === -1 ? SALT_BASEMENT : st === 1 ? SALT_UPPER : 0;
    const rng = mulberry32((s ^ salt) >>> 0 || 1);
    all.push(...placeStoryOpens(rng, st, storyY[st] ?? 0, nextId));
  }

  {
    const opens = all.filter((r) => r.kind === 'open');
    const linkRng = mulberry32((s ^ SALT_LINKS ^ 0xc0ffee) >>> 0 || 1);
    all.push(...connectRooms(opens, nextId, linkRng));
  }

  fillOutlines(all, toWorldFns());

  let open = 0;
  let corridors = 0;
  let sloped = 0;
  for (const r of all) {
    if (r.kind === 'corridor') {
      corridors++;
      if (r.yEnd != null) sloped++;
    } else open++;
  }

  const meta =
    `hy3 · stories ${stories.length} · open ${open} · ` +
    `corridors ${corridors} · sloped ${sloped} · seed ${s}`;

  return {
    seed: s,
    width: HY3_W,
    height: HY3_H,
    cellSize: CELL_SIZE,
    stories,
    storyY,
    rooms: all,
    meta,
    stats: {
      open,
      corridors,
      sloped,
      roomCount: all.length,
    },
  };
}
