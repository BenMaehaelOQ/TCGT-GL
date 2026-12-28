/**
 * Hy4 generate — corridor-first:
 *   1. Place junctions per story
 *   2. Grow open rooms at junctions
 *   3. Connect with flat + sloped corridors (spines between junctions)
 *   4. Densify rims / mesh as hy3
 *
 * Rooms sit at intersections; slopes never have to route around pre-placed pads.
 */
import { mulberry32 } from '../world/rng';
import {
  CELL_SIZE,
  HY4_H,
  HY4_W,
  OUTLINE_OVERSAMPLE,
  SALT_BASEMENT,
  SALT_GRAPH,
  SALT_LINKS,
  SALT_UPPER,
  STORY_RISE,
} from './config';
import { buildCorridors } from './corridors';
import { ensureWallRateRim } from './densify';
import { placeJunctions } from './junctions';
import { denseCorridorOutline, denseOpenOutline } from './outline';
import { placeRoomsAtJunctions } from './rooms';
import type { Hy4Dungeon, Room, StoryBand } from './types';
import { worldX as wxOf, worldZ as wzOf } from './types';

export type GenOpts = {
  /** 2 = ground+upper; 3 = basement+ground+upper. Default 3. */
  levels?: 2 | 3;
};

function toWorldFns() {
  return {
    worldX: (gx: number) => wxOf(HY4_W, CELL_SIZE, gx),
    worldZ: (gz: number) => wzOf(HY4_H, CELL_SIZE, gz),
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
      // Same densify as hy5: tailsLinear for center tails + free-rim wind.
      const mode =
        s.waypoints && s.waypoints.length >= 4
          ? ('tailsLinear' as const)
          : false;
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
        s.waypoints,
        mode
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

export function generateHy4Dungeon(seed: number, opts?: GenOpts): Hy4Dungeon {
  const s = seed >>> 0 || 1;
  const levels = opts?.levels ?? 3;
  const stories: StoryBand[] =
    levels === 2 ? [0, 1] : ([-1, 0, 1] as StoryBand[]);
  const storyY: Partial<Record<StoryBand, number>> = {};
  for (const st of stories) {
    storyY[st] = (st as number) * STORY_RISE;
  }

  const nextId = { id: 0 };
  const nextJunc = { id: 0 };
  const allJunctions = [];

  // 1) Junctions per story
  for (const st of stories) {
    const salt =
      st === -1 ? SALT_BASEMENT : st === 1 ? SALT_UPPER : SALT_GRAPH;
    const rng = mulberry32((s ^ salt) >>> 0 || 1);
    allJunctions.push(
      ...placeJunctions(rng, st, storyY[st] ?? 0, nextJunc)
    );
  }

  // 2) Open rooms at every junction (assigns junction.roomId)
  const roomRng = mulberry32((s ^ SALT_GRAPH ^ 0x51ed) >>> 0 || 1);
  const opens = placeRoomsAtJunctions(allJunctions, nextId, roomRng);

  // 3) Corridors on the junction graph (flat + slopes)
  const linkRng = mulberry32((s ^ SALT_LINKS ^ 0xc0ffee) >>> 0 || 1);
  const corridors = buildCorridors(allJunctions, nextId, linkRng);

  const all: Room[] = [...opens, ...corridors];
  fillOutlines(all, toWorldFns());

  let open = 0;
  let corridorN = 0;
  let sloped = 0;
  for (const r of all) {
    if (r.kind === 'corridor') {
      corridorN++;
      if (r.yEnd != null) sloped++;
    } else open++;
  }

  const meta =
    `hy4 · corridor-first · stories ${stories.length} · open ${open} · ` +
    `corridors ${corridorN} · sloped ${sloped} · seed ${s}`;

  return {
    seed: s,
    width: HY4_W,
    height: HY4_H,
    cellSize: CELL_SIZE,
    stories,
    storyY,
    rooms: all,
    meta,
    stats: {
      open,
      corridors: corridorN,
      sloped,
      roomCount: all.length,
    },
  };
}
