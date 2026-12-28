/**
 * Multi-story wall policy for hybrid freeform cells.
 *
 * - Room rims from floor outlines with door cuts
 * - Jump-up skip on upper landings
 * - Hall side rails from floor ribbon (long edges)
 * - Cliff paths for ledge connectors
 * - XYZ seating via seating.ts
 */
import { insideRoomShape } from '../world/mapGen/roomShapes';
import {
  HYBRID_H,
  HYBRID_W,
  PARAPET_H,
} from './config';
import { wallRunsFromFloorRim } from './doors';
import { ensureWallRateRim } from './footprint';
import { wallSeatY } from './seating';
import type {
  HybridClearing,
  HybridDungeon,
  HybridWallPath,
  Pt,
  StoryBand,
} from './types';
import { storyFloorY } from './types';

export type CellKey = string;
export type SolidMap = Set<CellKey>;

export function cellKey(gx: number, gz: number): CellKey {
  return `${gx},${gz}`;
}

function sortedStories(d: Pick<HybridDungeon, 'stories'>): StoryBand[] {
  return (d.stories?.length ? d.stories : ([0] as StoryBand[]))
    .slice()
    .sort((a, b) => a - b) as StoryBand[];
}

export function storyBelow(
  d: Pick<HybridDungeon, 'stories'>,
  story: StoryBand
): StoryBand | null {
  const stories = sortedStories(d);
  const idx = stories.indexOf(story);
  if (idx <= 0) return null;
  return stories[idx - 1]!;
}

function markShapeCells(
  solid: SolidMap,
  c: Pick<HybridClearing, 'cx' | 'cz' | 'rx' | 'rz' | 'shape' | 'id'>,
  width: number,
  height: number
): void {
  const x0 = Math.max(0, Math.floor(c.cx - c.rx - 1));
  const x1 = Math.min(width - 1, Math.ceil(c.cx + c.rx + 1));
  const z0 = Math.max(0, Math.floor(c.cz - c.rz - 1));
  const z1 = Math.min(height - 1, Math.ceil(c.cz + c.rz + 1));
  for (let gz = z0; gz <= z1; gz++) {
    for (let gx = x0; gx <= x1; gx++) {
      if (
        insideRoomShape(gx, gz, c.cx, c.cz, c.rx, c.rz, c.shape, c.id)
      ) {
        solid.add(cellKey(gx, gz));
      }
    }
  }
}

export function buildSolidMaps(
  d: Pick<
    HybridDungeon,
    'clearings' | 'corridors' | 'stories' | 'width' | 'height' | 'cellSize'
  >
): Map<StoryBand, SolidMap> {
  const width = d.width || HYBRID_W;
  const height = d.height || HYBRID_H;
  const out = new Map<StoryBand, SolidMap>();
  for (const s of sortedStories(d)) out.set(s, new Set());

  for (const c of d.clearings) {
    const solid = out.get(c.story);
    if (!solid) continue;
    // Prefer outline stamp so tilted corridor rooms register correctly
    if (c.outline.length >= 3) {
      stampOutlineCells(solid, c.outline, d, c.story);
    } else {
      markShapeCells(solid, c, width, height);
    }
    for (const p of c.pillars) {
      if (p.outline.length >= 3) {
        stampOutlineCells(solid, p.outline, d, p.story);
      } else {
        markShapeCells(solid, p, width, height);
      }
    }
  }

  return out;
}

function stampOutlineCells(
  solid: SolidMap | undefined,
  outline: readonly Pt[],
  d: Pick<HybridDungeon, 'width' | 'height' | 'cellSize'>,
  _story: StoryBand
): void {
  if (!solid || outline.length < 3) return;
  const W = d.width || HYBRID_W;
  const H = d.height || HYBRID_H;
  const cs = d.cellSize || 1;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of outline) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }
  const gx0 = Math.max(0, Math.floor(minX / cs + W * 0.5 - 0.5) - 1);
  const gx1 = Math.min(W - 1, Math.ceil(maxX / cs + W * 0.5 - 0.5) + 1);
  const gz0 = Math.max(0, Math.floor(minZ / cs + H * 0.5 - 0.5) - 1);
  const gz1 = Math.min(H - 1, Math.ceil(maxZ / cs + H * 0.5 - 0.5) + 1);

  for (let gz = gz0; gz <= gz1; gz++) {
    for (let gx = gx0; gx <= gx1; gx++) {
      const wx = (gx - W * 0.5 + 0.5) * cs;
      const wz = (gz - H * 0.5 + 0.5) * cs;
      if (pointInPoly(wx, wz, outline)) solid.add(cellKey(gx, gz));
    }
  }
}

function pointInPoly(x: number, z: number, poly: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const pi = poly[i]!;
    const pj = poly[j]!;
    const intersect =
      pi.z > z !== pj.z > z &&
      x <
        ((pj.x - pi.x) * (z - pi.z)) / (pj.z - pi.z + 1e-12) + pi.x;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function isJumpUpLanding(
  solidHi: SolidMap,
  solidLo: SolidMap,
  gx: number,
  gz: number
): boolean {
  if (!solidHi.has(cellKey(gx, gz))) return false;
  if (solidLo.has(cellKey(gx, gz))) return true;
  for (const [dx, dz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    if (solidLo.has(cellKey(gx + dx, gz + dz))) return true;
  }
  return false;
}

export function shouldSkipUpperWall(
  solidHi: SolidMap,
  solidLo: SolidMap,
  gx: number,
  gz: number
): boolean {
  return isJumpUpLanding(solidHi, solidLo, gx, gz);
}

/**
 * Wall height is always parapet — not limited to the floor above.
 * Open multi-story decks + corridors need full-height walls.
 */
export function wallHeightForStory(
  _d: Pick<HybridDungeon, 'stories' | 'storyY'>,
  _story: StoryBand
): number {
  return PARAPET_H;
}

export function resolveWallRise(
  d: Pick<HybridDungeon, 'stories' | 'storyY'>,
  baseStory: StoryBand,
  gx: number,
  gz: number,
  solidByStory: Map<StoryBand, SolidMap>,
  pierceStories: ReadonlySet<StoryBand> | StoryBand[] | null = null
): { yBot: number; yTop: number; height: number; yMid: number; stacked: boolean } {
  const stories = sortedStories(d);
  const idx = stories.indexOf(baseStory);
  const floorTop = storyFloorY(d, baseStory);
  const yBot = wallSeatY(floorTop);
  const hLocal = wallHeightForStory(d, baseStory);
  let yTop = yBot + hLocal;
  let stacked = false;

  const pierce = new Set<StoryBand>();
  if (pierceStories) {
    for (const s of pierceStories) pierce.add(s);
  }

  if (idx < 0) {
    return { yBot, yTop, height: hLocal, yMid: (yBot + yTop) * 0.5, stacked };
  }

  let i = idx + 1;
  while (i < stories.length) {
    const s = stories[i]!;
    const solid = solidByStory.get(s);
    const hasFloor = solid?.has(cellKey(gx, gz)) ?? false;

    if (hasFloor) {
      if (pierce.has(s)) {
        const ft = storyFloorY(d, s);
        yTop = wallSeatY(ft) + Math.min(PARAPET_H, wallHeightForStory(d, s));
        stacked = true;
        i++;
        continue;
      }
      yTop = wallSeatY(storyFloorY(d, s));
      break;
    }

    const ft = storyFloorY(d, s);
    yTop = wallSeatY(ft) + Math.min(PARAPET_H, wallHeightForStory(d, s));
    stacked = true;
    i++;
  }

  const height = Math.max(0.5, yTop - yBot);
  return { yBot, yTop, height, yMid: (yBot + yTop) * 0.5, stacked };
}

function inwardNormal(outline: readonly Pt[]): { intoX: number; intoZ: number } {
  if (outline.length < 2) return { intoX: 0, intoZ: 1 };
  let area = 0;
  for (let i = 0; i < outline.length; i++) {
    const p = outline[i]!;
    const q = outline[(i + 1) % outline.length]!;
    area += p.x * q.z - q.x * p.z;
  }
  const ccw = area >= 0;
  let sx = 0;
  let sz = 0;
  for (let i = 0; i < outline.length; i++) {
    const p = outline[i]!;
    const q = outline[(i + 1) % outline.length]!;
    const dx = q.x - p.x;
    const dz = q.z - p.z;
    const len = Math.hypot(dx, dz) || 1;
    const nx = ccw ? -dz / len : dz / len;
    const nz = ccw ? dx / len : -dx / len;
    sx += nx;
    sz += nz;
  }
  const L = Math.hypot(sx, sz) || 1;
  return { intoX: sx / L, intoZ: sz / L };
}



/**
 * Walls from each room's densified floor rim (open pads + corridor rooms).
 * Door gaps open mouths — same spec for every walkable room kind.
 */
export function collectExteriorWallPaths(
  d: Pick<
    HybridDungeon,
    | 'clearings'
    | 'floors'
    | 'corridors'
    | 'doors'
    | 'stories'
    | 'storyY'
    | 'width'
    | 'height'
    | 'cellSize'
  >
): HybridWallPath[] {
  const walls: HybridWallPath[] = [];
  let id = 0;
  const h = PARAPET_H;

  for (const c of d.clearings) {
    if (c.outline.length < 3) continue;
    // Floor rim densified at wall rate — wall paths are exact rim subsequences
    const rim = ensureWallRateRim(c.outline, true);
    c.outline = rim;

    // No mid-room pillar shells — flat open floors only
    if (c.kind === 'pillar') continue;

    // Seat walls on mean floor top (sloped corridors use mid of y→yEnd;
    // unified mesh samples per-edge Y for the real extrude).
    const floorTop =
      c.yEnd != null ? (c.y + c.yEnd) * 0.5 : c.y;
    const yBot = wallSeatY(floorTop);
    const roomDoors = (d.doors ?? []).filter((dr) => dr.clearingId === c.id);
    const into = inwardNormal(rim);
    const { runs, closedFull } = wallRunsFromFloorRim(rim, roomDoors);

    if (closedFull || !roomDoors.length) {
      walls.push({
        id: id++,
        story: c.story,
        path: rim.map((p) => ({ x: p.x, z: p.z })),
        closed: true,
        yBot,
        yTop: yBot + h,
        floorTopY: floorTop,
        section: 'wall',
        intoX: into.intoX,
        intoZ: into.intoZ,
      });
    } else {
      for (const run of runs) {
        if (run.length < 2) continue;
        walls.push({
          id: id++,
          story: c.story,
          path: run.map((p) => ({ x: p.x, z: p.z })),
          closed: false,
          yBot,
          yTop: yBot + h,
          floorTopY: floorTop,
          section: 'wall',
          intoX: into.intoX,
          intoZ: into.intoZ,
          doorIds: roomDoors.map((dr) => dr.id),
        });
      }
    }

    // Nested pillar pockets: no wall extrudes (mid-room plateaus banned)
  }

  return walls;
}
