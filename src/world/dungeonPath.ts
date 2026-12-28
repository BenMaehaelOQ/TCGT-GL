/**
 * Grid pathfinding for grounded movers.
 * Walk edges: canStep. Seek graph also allows jump up/down between adjacent cells.
 */
import { xzDist } from '../util/chaseXZ';
import {
  CELL_SIZE,
  cellIndex,
  gridToWorld,
  isWalkableTile,
  type DungeonMap,
  type TileId,
  worldToGrid,
} from './dungeonTypes';
import { canJumpDown, canJumpUp } from './heightJump';
import { canStep } from './walkable';

const DIRS: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** Module BFS scratch — avoid Int32Array(w*h) + queue alloc per seek. */
let _pathPrev: Int32Array | null = null;
const pathQueueScratch: number[] = [];
function pathPrevScratch(n: number): Int32Array {
  if (!_pathPrev || _pathPrev.length < n) {
    _pathPrev = new Int32Array(n);
  }
  return _pathPrev;
}

export interface GridCell {
  gx: number;
  gz: number;
}

export interface WorldWaypoint {
  x: number;
  y: number;
  z: number;
  gx: number;
  gz: number;
}

export interface PathfindSeekResult {
  path: WorldWaypoint[];
  /** True when path ends on the goal cell (full multi-tool path). */
  reachedGoal: boolean;
}

export interface PathfindGridOpts {
  /** Include jump-up / jump-down edges between adjacent cells (AI seek). */
  allowJump?: boolean;
}

/** Walk step or jumpable story edge between adjacent floors. */
export function canTraverseEdge(fromY: number, toY: number): boolean {
  return (
    canStep(fromY, toY) || canJumpUp(fromY, toY) || canJumpDown(fromY, toY)
  );
}

function edgeOk(
  fromY: number,
  toY: number,
  allowJump: boolean
): boolean {
  return allowJump ? canTraverseEdge(fromY, toY) : canStep(fromY, toY);
}

/**
 * BFS path on walkable cells.
 * Default: canStep only. `allowJump` adds vertical jump edges (same XZ-adjacency).
 */
export function pathfindGrid(
  dungeon: Pick<DungeonMap, 'width' | 'height' | 'tiles' | 'floorHeights'>,
  fromGx: number,
  fromGz: number,
  toGx: number,
  toGz: number,
  opts: PathfindGridOpts = {}
): GridCell[] | null {
  const allowJump = opts.allowJump === true;
  const { width: w, height: h, tiles, floorHeights } = dungeon;
  if (
    fromGx < 0 ||
    fromGz < 0 ||
    toGx < 0 ||
    toGz < 0 ||
    fromGx >= w ||
    fromGz >= h ||
    toGx >= w ||
    toGz >= h
  ) {
    return null;
  }

  const start = cellIndex(fromGx, fromGz, w);
  const goal = cellIndex(toGx, toGz, w);
  if (!isWalkableTile(tiles[start] as TileId)) return null;
  if (!isWalkableTile(tiles[goal] as TileId)) return null;
  if (start === goal) return [{ gx: fromGx, gz: fromGz }];

  const prev = new Int32Array(w * h);
  prev.fill(-1);
  const q = [start];
  prev[start] = start;
  let head = 0;

  while (head < q.length) {
    const i = q[head++]!;
    if (i === goal) break;
    const gx = i % w;
    const gz = (i / w) | 0;
    const hy = floorHeights[i]!;
    for (const [dx, dz] of DIRS) {
      const nx = gx + dx;
      const nz = gz + dz;
      if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
      const ni = cellIndex(nx, nz, w);
      if (prev[ni] !== -1) continue;
      if (!isWalkableTile(tiles[ni] as TileId)) continue;
      if (!edgeOk(hy, floorHeights[ni]!, allowJump)) continue;
      prev[ni] = i;
      q.push(ni);
    }
  }

  if (prev[goal] === -1) return null;
  return reconstructCells(prev, start, goal, w);
}

function reconstructCells(
  prev: Int32Array,
  start: number,
  end: number,
  w: number
): GridCell[] {
  const path: GridCell[] = [];
  let cur = end;
  while (true) {
    path.push({ gx: cur % w, gz: (cur / w) | 0 });
    if (cur === start) break;
    cur = prev[cur]!;
  }
  path.reverse();
  return path;
}

/** World-space waypoints (cell centers) for a grid path. */
export function gridPathToWorld(
  dungeon: Pick<DungeonMap, 'width' | 'floorHeights'>,
  path: GridCell[]
): WorldWaypoint[] {
  const w = dungeon.width;
  return path.map((c) => {
    const y = dungeon.floorHeights[c.gz * w + c.gx] ?? 0;
    const p = gridToWorld(c.gx, c.gz, y);
    return { x: p.x, y: p.y, z: p.z, gx: c.gx, gz: c.gz };
  });
}

/**
 * Walk-only path (canStep). Used for connectivity checks / tests.
 */
export function pathfindWalk(
  dungeon: Pick<DungeonMap, 'width' | 'height' | 'tiles' | 'floorHeights'>,
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number
): WorldWaypoint[] | null {
  const from = worldToGrid(fromX, fromZ);
  const to = worldToGrid(toX, toZ);
  const cells = pathfindGrid(dungeon, from.gx, from.gz, to.gx, to.gz, {
    allowJump: false,
  });
  if (!cells) return null;
  return gridPathToWorld(dungeon, cells);
}

/**
 * Single flood for AI seek: multi-tool graph (walk + jump edges).
 * - If goal reachable → path to goal, reachedGoal true
 * - Else → path to best approach cell (jumpable ledge preferred), reachedGoal false
 */
export function pathfindSeek(
  dungeon: Pick<DungeonMap, 'width' | 'height' | 'tiles' | 'floorHeights'>,
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number
): PathfindSeekResult | null {
  const { width: w, height: h, tiles, floorHeights } = dungeon;
  const from = worldToGrid(fromX, fromZ);
  const to = worldToGrid(toX, toZ);
  if (from.gx < 0 || from.gz < 0 || from.gx >= w || from.gz >= h) {
    return null;
  }
  const start = cellIndex(from.gx, from.gz, w);
  if (!isWalkableTile(tiles[start] as TileId)) return null;

  const goalInBounds =
    to.gx >= 0 && to.gz >= 0 && to.gx < w && to.gz < h;
  const goal = goalInBounds ? cellIndex(to.gx, to.gz, w) : -1;
  const goalWalkable =
    goal >= 0 && isWalkableTile(tiles[goal] as TileId);
  const goalY =
    goalWalkable ? floorHeights[goal]! : 0;

  // Reuse BFS scratch across seeks — 52×41 flood was free GC/CPU on thrash.
  const cellsN = w * h;
  const prev = pathPrevScratch(cellsN);
  prev.fill(-1);
  const q = pathQueueScratch;
  q.length = 0;
  q.push(start);
  prev[start] = start;
  let head = 0;
  let goalReached = false;

  let best = start;
  let bestScore = Infinity;

  const scoreApproach = (i: number): number => {
    const gx = i % w;
    const gz = (i / w) | 0;
    const p = gridToWorld(gx, gz, 0);
    const xz = xzDist(p.x, p.z, toX, toZ);
    const hy = floorHeights[i]!;
    let s = xz + Math.abs(hy - goalY) * 0.35;
    // Prefer cells that can jump toward the goal story (ledge lips)
    if (isJumpableTowardStory(dungeon, gx, gz, hy, goalY)) {
      s -= 2.8;
    }
    return s;
  };

  bestScore = scoreApproach(start);

  while (head < q.length) {
    const i = q[head++]!;
    if (goalWalkable && i === goal) {
      goalReached = true;
      // still flood rest for nothing — can break for perf once goal found
      // keep going only if we want approach unused; early exit is fine
      break;
    }
    if (!goalReached) {
      const sc = scoreApproach(i);
      if (sc < bestScore) {
        bestScore = sc;
        best = i;
      }
    }
    const gx = i % w;
    const gz = (i / w) | 0;
    const hy = floorHeights[i]!;
    for (const [dx, dz] of DIRS) {
      const nx = gx + dx;
      const nz = gz + dz;
      if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
      const ni = cellIndex(nx, nz, w);
      if (prev[ni] !== -1) continue;
      if (!isWalkableTile(tiles[ni] as TileId)) continue;
      if (!canTraverseEdge(hy, floorHeights[ni]!)) continue;
      prev[ni] = i;
      q.push(ni);
    }
  }

  // If we broke early on goal, ensure prev is complete to goal (it is).
  // If goal was reached mid-flood without break on first visit — handled.
  if (goalWalkable && prev[goal] !== -1) {
    goalReached = true;
  }

  const end = goalReached ? goal : best;
  const cells = reconstructCells(prev, start, end, w);
  return {
    path: gridPathToWorld(dungeon, cells),
    reachedGoal: goalReached,
  };
}

/** True if any 4-neighbor is a jump edge toward goal story height. */
function isJumpableTowardStory(
  dungeon: Pick<DungeonMap, 'width' | 'height' | 'tiles' | 'floorHeights'>,
  gx: number,
  gz: number,
  hy: number,
  goalY: number
): boolean {
  const { width: w, height: h, tiles, floorHeights } = dungeon;
  const wantUp = goalY > hy + 0.5;
  const wantDown = goalY < hy - 0.5;
  if (!wantUp && !wantDown) return false;
  for (const [dx, dz] of DIRS) {
    const nx = gx + dx;
    const nz = gz + dz;
    if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
    const ni = cellIndex(nx, nz, w);
    if (!isWalkableTile(tiles[ni] as TileId)) continue;
    const ny = floorHeights[ni]!;
    if (wantUp && canJumpUp(hy, ny)) return true;
    if (wantDown && canJumpDown(hy, ny)) return true;
  }
  return false;
}

/**
 * @deprecated Prefer pathfindSeek for AI. Compat: path only, jump-enabled.
 */
export function pathfindWalkPrefer(
  dungeon: Pick<DungeonMap, 'width' | 'height' | 'tiles' | 'floorHeights'>,
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number
): WorldWaypoint[] | null {
  const r = pathfindSeek(dungeon, fromX, fromZ, toX, toZ);
  return r?.path ?? null;
}

/**
 * Approach-only (never requires goal). Jump-aware scoring.
 * @deprecated Prefer pathfindSeek.
 */
export function pathfindApproach(
  dungeon: Pick<DungeonMap, 'width' | 'height' | 'tiles' | 'floorHeights'>,
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number
): WorldWaypoint[] | null {
  const r = pathfindSeek(dungeon, fromX, fromZ, toX, toZ);
  if (!r) return null;
  return r.path;
}

/**
 * True if a single grounded step toward (tx,tz) is legal.
 * **Only same cell or 4-adjacent canStep** — multi-cell greeds walk through walls.
 * (Jump is not "direct step" — pathfinder owns multi-cell / jump routes.)
 */
export function canDirectStep(
  dungeon: Pick<DungeonMap, 'width' | 'height' | 'tiles' | 'floorHeights'>,
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number
): boolean {
  const a = worldToGrid(fromX, fromZ);
  const b = worldToGrid(toX, toZ);
  if (a.gx === b.gx && a.gz === b.gz) return true;
  const w = dungeon.width;
  const ai = cellIndex(a.gx, a.gz, w);
  const bi = cellIndex(b.gx, b.gz, w);
  if (!isWalkableTile(dungeon.tiles[ai] as TileId)) return false;
  if (!isWalkableTile(dungeon.tiles[bi] as TileId)) return false;
  const manh = Math.abs(a.gx - b.gx) + Math.abs(a.gz - b.gz);
  if (manh !== 1) return false;
  return canStep(dungeon.floorHeights[ai]!, dungeon.floorHeights[bi]!);
}

/**
 * True if from and to are in the same canStep-connected component (walk only).
 */
export function sameWalkComponent(
  dungeon: Pick<DungeonMap, 'width' | 'height' | 'tiles' | 'floorHeights'>,
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number
): boolean {
  const a = worldToGrid(fromX, fromZ);
  const b = worldToGrid(toX, toZ);
  const path = pathfindGrid(dungeon, a.gx, a.gz, b.gx, b.gz, {
    allowJump: false,
  });
  return path != null;
}

/** Advance along waypoints: index of first waypoint still ahead of (x,z). */
export function advanceWaypointIndex(
  waypoints: readonly WorldWaypoint[],
  x: number,
  z: number,
  fromIndex: number,
  reachRadius = CELL_SIZE * 0.55
): number {
  let i = Math.max(0, fromIndex);
  while (i < waypoints.length - 1) {
    const wp = waypoints[i]!;
    if (xzDist(wp.x, wp.z, x, z) <= reachRadius) i++;
    else break;
  }
  return i;
}

export function pathLengthCells(path: GridCell[] | null): number {
  return path?.length ?? 0;
}
