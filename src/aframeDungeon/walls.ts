/**
 * Multi-level wall ownership (all layers) — column-based.
 *
 * Rules:
 * 1. Default wall height reaches the floor of the story above (or PARAPET on top).
 * 2. Jump-up rims: if a player can run under / approach this upper landing from
 *    lower walkable (under the cell, or lower solid on any side), this upper cell
 *    emits **no** walls — open ledge for jump-up (every layer).
 * 3. Vertical neighbor: if a lower exterior exists on the same face column
 *    (gx,gz,facing) — even across void stories — the lower owns one continuous
 *    wall and higher exteriors on that face are suppressed.
 * 4. Void climb: no floor above → wall rises through every empty story to the
 *    top of the dungeon (or until a non-pierced floor).
 * 5. Stacked pierce: owner pierces every higher exterior in its face column so
 *    the continuous wall includes those stories' wall bands (max rise).
 */
import { FACE_DX, FACE_DZ } from './modules';
import {
  buildSolidMap,
  cellKey,
  edgeKey,
  exteriorWallEdges,
  type SolidMap,
} from './shapes';
import { FLOOR_H, PARAPET_H } from './extrude';
import type { Dungeon, Facing, Module, StoryBand } from './types';
import { moduleStory, storyFloorY } from './types';

export type WallEdge = {
  story: StoryBand;
  gx: number;
  gz: number;
  facing: Facing;
  moduleId: number;
  yMid: number;
  height: number;
  /** Multi-story continuous span (void climb and/or stacked facade). */
  stacked: boolean;
};

/**
 * Convex outer corner of the footprint (90° exterior turn).
 * corner: 0=NE (+X+Z), 1=SE (+X−Z), 2=SW (−X−Z), 3=NW (−X+Z)
 */
export type WallCorner = {
  gx: number;
  gz: number;
  corner: 0 | 1 | 2 | 3;
  moduleId: number;
  yMid: number;
  height: number;
};

/** Per-corner: the two exterior facings that meet, outer offsets, rotY for joint mesh. */
export const CORNER_DEFS: readonly {
  corner: 0 | 1 | 2 | 3;
  fa: Facing;
  fb: Facing;
  ox: number;
  oz: number;
  rotY: number;
}[] = [
  { corner: 0, fa: 0, fb: 1, ox: 1, oz: 1, rotY: 0 }, // NE
  { corner: 1, fa: 1, fb: 2, ox: 1, oz: -1, rotY: 90 }, // SE
  { corner: 2, fa: 2, fb: 3, ox: -1, oz: -1, rotY: 180 }, // SW
  { corner: 3, fa: 3, fb: 0, ox: -1, oz: 1, rotY: 270 }, // NW
];

/**
 * For a wall facing, which corners sit at the −axis / +axis ends of its run.
 * Facing 0/2 run along +X; facing 1/3 run along +Z.
 */
export function wallEndCorners(
  facing: Facing
): { neg: 0 | 1 | 2 | 3; pos: 0 | 1 | 2 | 3 } {
  switch (facing) {
    case 0:
      return { neg: 3, pos: 0 }; // −X=NW, +X=NE
    case 1:
      return { neg: 1, pos: 0 }; // −Z=SE, +Z=NE
    case 2:
      return { neg: 2, pos: 1 }; // −X=SW, +X=SE
    case 3:
    default:
      return { neg: 2, pos: 3 }; // −Z=SW, +Z=NW
  }
}

function yRange(e: { yMid: number; height: number }): {
  yBot: number;
  yTop: number;
} {
  return {
    yBot: e.yMid - e.height * 0.5,
    yTop: e.yMid + e.height * 0.5,
  };
}

/**
 * Convex outer corners where two emitted wall edges meet on the same cell.
 * Joint height = vertical overlap of the two edges.
 */
export function collectWallCorners(edges: WallEdge[]): WallCorner[] {
  const byCellFace = new Map<string, WallEdge[]>();
  for (const e of edges) {
    const k = `${e.gx},${e.gz},${e.facing}`;
    const list = byCellFace.get(k);
    if (list) list.push(e);
    else byCellFace.set(k, [e]);
  }

  const out: WallCorner[] = [];
  const seen = new Set<string>();

  for (const e of edges) {
    for (const def of CORNER_DEFS) {
      if (def.fa !== e.facing && def.fb !== e.facing) continue;
      const otherFacing = def.fa === e.facing ? def.fb : def.fa;
      const others = byCellFace.get(`${e.gx},${e.gz},${otherFacing}`);
      if (!others?.length) continue;

      const a = yRange(e);
      for (const o of others) {
        const b = yRange(o);
        const yBot = Math.max(a.yBot, b.yBot);
        const yTop = Math.min(a.yTop, b.yTop);
        const height = yTop - yBot;
        if (height < 0.15) continue;

        const key = `${e.gx},${e.gz},${def.corner}:${yBot.toFixed(3)}`;
        if (seen.has(key)) continue;
        seen.add(key);

        out.push({
          gx: e.gx,
          gz: e.gz,
          corner: def.corner,
          moduleId: e.moduleId,
          yMid: (yBot + yTop) * 0.5,
          height,
        });
      }
    }
  }
  return out;
}

/** True if a corner covers this wall's vertical span (for end-trim). */
export function cornerCoversEdge(
  corner: WallCorner,
  edge: { gx: number; gz: number; yMid: number; height: number },
  cornerId: 0 | 1 | 2 | 3
): boolean {
  if (corner.gx !== edge.gx || corner.gz !== edge.gz) return false;
  if (corner.corner !== cornerId) return false;
  const a = yRange(corner);
  const b = yRange(edge);
  const overlap = Math.min(a.yTop, b.yTop) - Math.max(a.yBot, b.yBot);
  return overlap > edge.height * 0.5;
}

function sortedStories(d: Dungeon): StoryBand[] {
  return (d.stories?.length ? d.stories : ([0] as StoryBand[]))
    .slice()
    .sort((a, b) => a - b) as StoryBand[];
}

function storyBelow(d: Dungeon, story: StoryBand): StoryBand | null {
  const stories = sortedStories(d);
  const idx = stories.indexOf(story);
  if (idx <= 0) return null;
  return stories[idx - 1]!;
}

/**
 * True if the story immediately below has solid/walkable floor here.
 * Applies on every layer (basement→ground, ground→upper, …).
 */
export function hasWalkableBeneath(
  d: Dungeon,
  story: StoryBand,
  gx: number,
  gz: number
): boolean {
  const lo = storyBelow(d, story);
  if (lo == null) return false;
  return buildSolidMap(d, lo).has(cellKey(gx, gz));
}

/**
 * Jump-up landing: upper solid cell a player can reach from lower walkable.
 * - Lower solid **under** the cell (run under the platform), or
 * - Lower solid on **any cardinal side** (approach the rim and jump up).
 */
export function isJumpUpLanding(
  solidHi: SolidMap,
  solidLo: SolidMap,
  gx: number,
  gz: number
): boolean {
  if (!solidHi.has(cellKey(gx, gz))) return false;
  if (solidLo.has(cellKey(gx, gz))) return true;
  for (const f of [0, 1, 2, 3] as Facing[]) {
    const nx = gx + FACE_DX[f]!;
    const nz = gz + FACE_DZ[f]!;
    if (solidLo.has(cellKey(nx, nz))) return true;
  }
  return false;
}

/** Skip this upper exterior edge — jump-up rim / run-under landing. */
export function shouldSkipUpperWall(
  solidHi: SolidMap,
  solidLo: SolidMap,
  gx: number,
  gz: number,
  _facing: Facing
): boolean {
  return isJumpUpLanding(solidHi, solidLo, gx, gz);
}

/**
 * Wall height for a single story band (to next floor top, or parapet).
 */
export function wallHeightForStory(
  d: Dungeon,
  story: StoryBand
): number {
  const stories = sortedStories(d);
  const idx = stories.indexOf(story);
  if (idx < 0) return PARAPET_H;
  const next = stories[idx + 1];
  if (next == null) return PARAPET_H;
  const yThisTop = storyFloorY(d, story) + FLOOR_H;
  const yNextTop = storyFloorY(d, next) + FLOOR_H;
  return Math.max(0.5, yNextTop - yThisTop);
}

/**
 * Resolve how high a wall from `baseStory` at (gx,gz) should rise.
 *
 * - Climbs through every **void** story above (no solid floor at cell).
 * - Stops at the top of the first floor it hits — unless that floor is in
 *   `pierceStories` (stacked facade / vertical neighbor), in which case it
 *   includes that story's wall height and keeps climbing.
 * - `pierceFloorStory` (legacy single) is merged into the pierce set.
 */
export function resolveWallRise(
  d: Dungeon,
  baseStory: StoryBand,
  gx: number,
  gz: number,
  solidByStory: Map<StoryBand, SolidMap>,
  pierceFloorStory: StoryBand | null = null,
  pierceStories: ReadonlySet<StoryBand> | StoryBand[] | null = null
): { yBot: number; yTop: number; height: number; yMid: number; stacked: boolean } {
  const stories = sortedStories(d);
  const idx = stories.indexOf(baseStory);
  const yBot = storyFloorY(d, baseStory) + FLOOR_H;
  const hLocal = wallHeightForStory(d, baseStory);
  let yTop = yBot + hLocal;
  let stacked = false;

  const pierce = new Set<StoryBand>();
  if (pierceFloorStory != null) pierce.add(pierceFloorStory);
  if (pierceStories) {
    for (const s of pierceStories) pierce.add(s);
  }

  if (idx < 0) {
    return { yBot, yTop, height: hLocal, yMid: (yBot + yTop) * 0.5, stacked };
  }

  let i = idx + 1;
  while (i < stories.length) {
    const s = stories[i]!;
    const solid = solidByStory.get(s)!;
    const hasFloor = solid.has(cellKey(gx, gz));

    if (hasFloor) {
      if (pierce.has(s)) {
        // Stacked facade / vertical neighbor: own this story's wall band too
        yTop = storyFloorY(d, s) + FLOOR_H + wallHeightForStory(d, s);
        stacked = true;
        i++;
        continue;
      }
      // Hit a floor we don't pierce — stop at that floor top
      yTop = storyFloorY(d, s) + FLOOR_H;
      break;
    }

    // Void on this story — rise through its full wall height and continue
    yTop = storyFloorY(d, s) + FLOOR_H + wallHeightForStory(d, s);
    stacked = true;
    i++;
  }

  const height = Math.max(0.5, yTop - yBot);
  return { yBot, yTop, height, yMid: (yBot + yTop) * 0.5, stacked };
}

/** @deprecated use resolveWallRise — kept for call-site clarity in tests */
export function continuousWallSpan(
  d: Dungeon,
  lo: StoryBand,
  hi: StoryBand
): { yBot: number; yTop: number; height: number; yMid: number } {
  const yBot = storyFloorY(d, lo) + FLOOR_H;
  const hUpper = wallHeightForStory(d, hi);
  const yTop = storyFloorY(d, hi) + FLOOR_H + hUpper;
  const height = yTop - yBot;
  return { yBot, yTop, height, yMid: (yBot + yTop) * 0.5 };
}

/**
 * Stacked facade / jump-up plan (kept for tests + diagnostics).
 *
 * Column rule (authoritative in collectWallEdges):
 * - Lowest exterior on a face owns the continuous wall.
 * - Higher exteriors on the same face are suppressed (vertical neighbor).
 * - Jump-up landings suppress walls even without a lower exterior on that face.
 */
export function buildStackedFacadePlan(d: Dungeon): {
  /** key = edgeKey(hi, gx, gz, facing) — lower pierces this upper floor */
  lowerOwns: Set<string>;
  /** key = edgeKey(story, gx, gz, facing) — skip this story's local wall */
  noUpper: Set<string>;
} {
  const lowerOwns = new Set<string>();
  const noUpper = new Set<string>();
  const stories = sortedStories(d);
  const solidByStory = new Map<StoryBand, SolidMap>();
  for (const s of stories) solidByStory.set(s, buildSolidMap(d, s));

  // Index exterior candidates per face column
  type Cand = { story: StoryBand; gx: number; gz: number; facing: Facing };
  const cols = new Map<string, Cand[]>();

  for (const story of stories) {
    const solid = solidByStory.get(story)!;
    for (const m of d.modules) {
      if (moduleStory(m) !== story) continue;
      for (const e of exteriorWallEdges(m, d, solid)) {
        const col = `${e.gx},${e.gz},${e.facing}`;
        const list = cols.get(col) ?? [];
        list.push({ story, gx: e.gx, gz: e.gz, facing: e.facing });
        cols.set(col, list);
      }
    }
  }

  for (const [, cands] of cols) {
    cands.sort((a, b) => a.story - b.story);

    const jumpUp = new Set<StoryBand>();
    for (const c of cands) {
      const lo = storyBelow(d, c.story);
      if (lo == null) continue;
      if (
        shouldSkipUpperWall(
          solidByStory.get(c.story)!,
          solidByStory.get(lo)!,
          c.gx,
          c.gz,
          c.facing
        )
      ) {
        jumpUp.add(c.story);
        noUpper.add(edgeKey(c.story, c.gx, c.gz, c.facing));
      }
    }

    for (const c of cands) {
      if (jumpUp.has(c.story)) continue;
      // Suppressed by a lower non-jump-up exterior owner
      if (cands.some((o) => o.story < c.story && !jumpUp.has(o.story))) {
        lowerOwns.add(edgeKey(c.story, c.gx, c.gz, c.facing));
        noUpper.add(edgeKey(c.story, c.gx, c.gz, c.facing));
      }
    }
  }

  return { lowerOwns, noUpper };
}

type FaceCand = {
  story: StoryBand;
  gx: number;
  gz: number;
  facing: Facing;
  moduleId: number;
};

/**
 * Collect wall panels with column ownership:
 *
 * 1. Group exterior edges by (gx, gz, facing).
 * 2. Jump-up landings never own walls (open rim).
 * 3. If a lower exterior exists on the same face, higher stories are suppressed
 *    (vertical neighbor disables upper walls).
 * 4. Each remaining owner emits one wall: void-climbs empties, pierces every
 *    higher exterior in the column (full continuous facade / max rise).
 */
export function collectWallEdges(d: Dungeon): WallEdge[] {
  const stories = sortedStories(d);
  const solidByStory = new Map<StoryBand, SolidMap>();
  for (const s of stories) solidByStory.set(s, buildSolidMap(d, s));

  const cols = new Map<string, FaceCand[]>();

  for (const story of stories) {
    const solid = solidByStory.get(story)!;
    for (const m of d.modules) {
      if (moduleStory(m) !== story) continue;
      for (const e of exteriorWallEdges(m, d, solid)) {
        const col = `${e.gx},${e.gz},${e.facing}`;
        const list = cols.get(col) ?? [];
        list.push({
          story,
          gx: e.gx,
          gz: e.gz,
          facing: e.facing,
          moduleId: m.id,
        });
        cols.set(col, list);
      }
    }
  }

  const out: WallEdge[] = [];

  for (const [, cands] of cols) {
    cands.sort((a, b) => a.story - b.story);

    // Which stories in this column are jump-up open rims?
    const jumpUp = new Set<StoryBand>();
    for (const c of cands) {
      const lo = storyBelow(d, c.story);
      if (lo == null) continue;
      const solidHi = solidByStory.get(c.story)!;
      const solidLo = solidByStory.get(lo)!;
      if (shouldSkipUpperWall(solidHi, solidLo, c.gx, c.gz, c.facing)) {
        jumpUp.add(c.story);
      }
    }

    // Owners: not jump-up, and no lower *non-jump-up* exterior on this face.
    // Jump-up lowers don't own (open rim) and must not block a higher owner.
    // A real lower owner suppresses every higher exterior (vertical neighbor).
    const owners: FaceCand[] = [];
    for (const c of cands) {
      if (jumpUp.has(c.story)) continue;
      const lowerOwner = cands.some(
        (o) => o.story < c.story && !jumpUp.has(o.story)
      );
      if (lowerOwner) continue;
      owners.push(c);
    }

    for (const owner of owners) {
      // Pierce every higher exterior in this column (vertical neighbors).
      // resolveWallRise still stops at intermediate solids that aren't pierced
      // (floor extends past this face — not a continuous stacked facade).
      const pierce = new Set<StoryBand>();
      for (const c of cands) {
        if (c.story > owner.story) pierce.add(c.story);
      }

      const rise = resolveWallRise(
        d,
        owner.story,
        owner.gx,
        owner.gz,
        solidByStory,
        null,
        pierce
      );

      out.push({
        story: owner.story,
        gx: owner.gx,
        gz: owner.gz,
        facing: owner.facing,
        moduleId: owner.moduleId,
        yMid: rise.yMid,
        height: rise.height,
        stacked: rise.stacked,
      });
    }
  }

  return out;
}

/** Shared surface colors — rooms, halls, walls, joins all match. */
export const SURFACE_FLOOR = '#8b92a4';
export const SURFACE_WALL = '#8b92a4';

export function wallColorForModule(_m?: Module | undefined): string {
  return SURFACE_WALL;
}

export function floorColorForModule(_m: Module): string {
  return SURFACE_FLOOR;
}
