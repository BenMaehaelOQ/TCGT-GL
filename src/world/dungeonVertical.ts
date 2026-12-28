/**
 * Vertical terrace layer — stories, edge-owned heights, stairs, drops, validate.
 * Layout is fixed; this only mutates a tiles copy + floorHeights + room.story.
 */
import {
  DROP_MIN,
  GRID_H,
  GRID_W,
  JUMP_DOWN_SAFE_MAX,
  MAX_WALK_STEP_UP,
  SLOPE_STEP_MAX,
  HEIGHT_OUTLIER_DELTA,
  MIN_DROP_EDGES,
  MULTI_STORY_CHANCE,
  STAIR_CELLS,
  STORY_COUNT_MAX,
  STORY_RISE,
  THIRD_STORY_CHANCE,
  Tile,
  cellIndex,
  isWalkableTile,
  type Room,
  type TileId,
  type VerticalConnector,
} from './dungeonTypes';
import { digCorridor, type Rng } from './dungeonLayout';
import { canStep, classifyEdge, walkConnected } from './walkable';

export { walkConnected };

const DIRS: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

export type { Rng };

/**
 * Assign terrace stories on existing rooms (mutates room.story).
 * MULTI_STORY_CHANCE=1 → always ≥2; THIRD_STORY_CHANCE → 2 vs 3.
 */
export function assignStories(
  rooms: Room[],
  rng: Rng,
  opts?: {
    multiChance?: number;
    maxStories?: number;
    thirdStoryChance?: number;
    forceStoryCount?: number;
  }
): number {
  for (const r of rooms) r.story = 0;
  if (rooms.length === 0) return 1;

  const multiChance = opts?.multiChance ?? MULTI_STORY_CHANCE;
  const maxStories = Math.min(opts?.maxStories ?? STORY_COUNT_MAX, STORY_COUNT_MAX);
  const thirdChance = opts?.thirdStoryChance ?? THIRD_STORY_CHANCE;

  let storyCount: number;
  if (opts?.forceStoryCount != null) {
    storyCount = Math.max(1, Math.min(maxStories, opts.forceStoryCount | 0));
  } else if (maxStories < 2 || (multiChance < 1 && rng() >= multiChance)) {
    return 1;
  } else {
    const wantThird = maxStories >= 3 && rng() < thirdChance;
    storyCount = wantThird ? Math.min(3, maxStories) : Math.min(2, maxStories);
  }
  if (storyCount < 2) return 1;

  const byX = [...rooms].sort((a, b) => a.cx - b.cx || a.cz - b.cz);
  const n = byX.length;
  const westEnd = Math.max(1, Math.floor(n / 3));
  const eastStart = Math.min(n - 1, Math.ceil((2 * n) / 3));
  const top = storyCount - 1;

  const arena =
    rooms.find((r) => r.kind === 'hall' && r.w >= 10) ??
    rooms[rooms.length - 1]!;

  for (let i = 0; i < n; i++) {
    const r = byX[i]!;
    if (r.id === arena.id) {
      r.story = 0;
      continue;
    }
    if (i < westEnd) r.story = 0;
    else if (i >= eastStart) r.story = top;
    else if (storyCount === 2) r.story = rng() < 0.45 ? 1 : 0;
    else {
      const u = rng();
      r.story = u < 0.3 ? 0 : u < 0.75 ? 1 : 2;
    }
  }

  for (let s = 0; s < storyCount; s++) {
    if (rooms.some((r) => r.story === s)) continue;
    const pool = byX.filter((r) => r.id !== arena.id);
    if (!pool.length) continue;
    if (s === 0) pool[0]!.story = 0;
    else if (s === top) pool[pool.length - 1]!.story = top;
    else pool[Math.floor(pool.length / 2)]!.story = s;
  }

  return storyCount;
}

export function roomAt(rooms: Room[], gx: number, gz: number): Room | null {
  for (const r of rooms) {
    if (gx >= r.x && gx < r.x + r.w && gz >= r.z && gz < r.z + r.h) return r;
  }
  return null;
}

/**
 * Paint **room footprints only** — halls stay unmarked until stairs / fill.
 * Edge-owned height model (no nearest-room flood of corridors).
 */
export function paintRoomHeights(
  tiles: Uint8Array,
  floorHeights: Float32Array,
  rooms: Room[],
  storyRise: number,
  marked: Uint8Array,
  width = GRID_W,
  height = GRID_H
): void {
  const alcoveStep = Math.min(0.5, SLOPE_STEP_MAX * 0.85);
  floorHeights.fill(0);
  marked.fill(0);

  for (const room of rooms) {
    const base = room.story * storyRise;
    const y = room.kind === 'alcove' ? base - alcoveStep : base;
    for (let dz = 0; dz < room.h; dz++) {
      for (let dx = 0; dx < room.w; dx++) {
        const gx = room.x + dx;
        const gz = room.z + dz;
        if (gx < 0 || gz < 0 || gx >= width || gz >= height) continue;
        const i = cellIndex(gx, gz, width);
        const t = tiles[i] as TileId;
        if (!isWalkableTile(t)) continue;
        floorHeights[i] = y;
        marked[i] = 1;
      }
    }
  }
}

/** 4-connected BFS on walkable tiles. */
export function findWalkPath(
  tiles: Uint8Array,
  fromGx: number,
  fromGz: number,
  toGx: number,
  toGz: number,
  width = GRID_W,
  height = GRID_H
): { gx: number; gz: number }[] | null {
  const start = cellIndex(fromGx, fromGz, width);
  const goal = cellIndex(toGx, toGz, width);
  if (!isWalkableTile(tiles[start] as TileId)) return null;
  if (!isWalkableTile(tiles[goal] as TileId)) return null;
  if (start === goal) return [{ gx: fromGx, gz: fromGz }];

  const prev = new Int32Array(width * height);
  prev.fill(-1);
  const q = [start];
  prev[start] = start;
  let head = 0;
  while (head < q.length) {
    const i = q[head++]!;
    if (i === goal) break;
    const gx = i % width;
    const gz = (i / width) | 0;
    for (const [dx, dz] of DIRS) {
      const nx = gx + dx;
      const nz = gz + dz;
      if (nx < 0 || nz < 0 || nx >= width || nz >= height) continue;
      const ni = cellIndex(nx, nz, width);
      if (prev[ni] !== -1) continue;
      if (!isWalkableTile(tiles[ni] as TileId)) continue;
      prev[ni] = i;
      q.push(ni);
    }
  }
  if (prev[goal] === -1) return null;

  const path: { gx: number; gz: number }[] = [];
  let cur = goal;
  while (true) {
    path.push({ gx: cur % width, gz: (cur / width) | 0 });
    if (cur === start) break;
    cur = prev[cur]!;
  }
  path.reverse();
  return path;
}

export interface CarveStairResult {
  connector: VerticalConnector;
  cells: { gx: number; gz: number }[];
}

/**
 * Write a **full-path** height gradient low→high (edge-owned corridor).
 * Step count scales with story delta so |ΔY| per cell stays ≤ SLOPE_STEP_MAX
 * (same pointer as MAX_WALK_STEP_UP / feet smoothener).
 *
 * Lead-in / lead-out: endpoints lock to story flats; intermediate cells lerp.
 * Paths that cannot stay within SLOPE_STEP_MAX are rejected (null) so caller
 * can dig a longer corridor — never ships an unwalkable “stair cliff”.
 */
export function carveStair(
  tiles: Uint8Array,
  floorHeights: Float32Array,
  marked: Uint8Array,
  low: { gx: number; gz: number; story: number },
  high: { gx: number; gz: number; story: number },
  storyRise: number,
  width = GRID_W,
  height = GRID_H
): CarveStairResult | null {
  const path = findWalkPath(tiles, low.gx, low.gz, high.gx, high.gz, width, height);
  if (!path || path.length < 2) return null;

  const lowY = low.story * storyRise;
  const highY = high.story * storyRise;
  const rise = Math.abs(highY - lowY);
  const storyDiff = Math.max(1, Math.abs(high.story - low.story));
  const minCells = STAIR_CELLS * storyDiff;
  // Need enough cells so each step ≤ SLOPE_STEP_MAX (denom = path.length - 1)
  const minPathLen = Math.max(minCells, Math.ceil(rise / SLOPE_STEP_MAX) + 1);
  if (path.length < minPathLen) return null;

  const denom = Math.max(1, path.length - 1);
  if (rise / denom > SLOPE_STEP_MAX + 1e-6) return null;

  for (let k = 0; k < path.length; k++) {
    const c = path[k]!;
    const i = cellIndex(c.gx, c.gz, width);
    const t = tiles[i] as TileId;
    const yLin = lowY + ((highY - lowY) * k) / denom;

    if (
      t === Tile.Room ||
      t === Tile.Hall ||
      t === Tile.Stair ||
      t === Tile.Slope
    ) {
      tiles[i] = Tile.Stair;
    }
    floorHeights[i] = yLin;
    marked[i] = 1;
  }

  // Soft apron: one ring of walkable neighbors off each end, pulled toward flat
  // so rooms/halls don't sit a half-ledge off the ramp mouth.
  blendStairApron(tiles, floorHeights, path[0]!, lowY, width, height, marked);
  blendStairApron(
    tiles,
    floorHeights,
    path[path.length - 1]!,
    highY,
    width,
    height,
    marked
  );

  return {
    connector: {
      kind: 'stair',
      from: { gx: path[0]!.gx, gz: path[0]!.gz, story: low.story },
      to: {
        gx: path[path.length - 1]!.gx,
        gz: path[path.length - 1]!.gz,
        story: high.story,
      },
      path,
    },
    cells: path,
  };
}

/** Pull walkable neighbors of a stair mouth toward the flat so entry is walkable. */
function blendStairApron(
  tiles: Uint8Array,
  floorHeights: Float32Array,
  mouth: { gx: number; gz: number },
  flatY: number,
  width: number,
  height: number,
  marked?: Uint8Array
): void {
  for (const [dx, dz] of DIRS) {
    const nx = mouth.gx + dx;
    const nz = mouth.gz + dz;
    if (nx < 0 || nz < 0 || nx >= width || nz >= height) continue;
    const ni = cellIndex(nx, nz, width);
    if (!isWalkableTile(tiles[ni] as TileId)) continue;
    const hy = floorHeights[ni]!;
    if (canStep(flatY, hy)) continue;
    // Soft-ledge band only — real drops stay intentional
    if (classifyEdge(flatY, hy, true) !== 'half') continue;
    floorHeights[ni] = hy * 0.4 + flatY * 0.6;
    if (marked && ni < marked.length) marked[ni] = 1;
  }
}

/**
 * Re-lerp stair path heights after outliers / hall fill so consecutive cells
 * always canStep, and mouths match story flats.
 *
 * Overlapping ramps: short paths first, long last (last-write wins on shared
 * cells), then relax any remaining stair↔stair edges over SLOPE_STEP_MAX.
 */
export function repairStairGradients(
  tiles: Uint8Array,
  floorHeights: Float32Array,
  connectors: VerticalConnector[],
  stairCells: Set<number>,
  width = GRID_W,
  height = GRID_H
): number {
  let fixed = 0;
  const ramps = connectors
    .filter(
      (c) =>
        (c.kind === 'stair' || c.kind === 'slope') &&
        c.path &&
        c.path.length >= 2
    )
    .sort((a, b) => (a.path?.length ?? 0) - (b.path?.length ?? 0));

  const paintPath = (c: VerticalConnector) => {
    const path = c.path!;
    const yStart = c.from.story * STORY_RISE;
    const yEnd = c.to.story * STORY_RISE;
    const denom = path.length - 1;
    for (let k = 0; k < path.length; k++) {
      const p = path[k]!;
      const i = cellIndex(p.gx, p.gz, width);
      const y = yStart + ((yEnd - yStart) * k) / denom;
      if (Math.abs(floorHeights[i]! - y) > 1e-4) fixed++;
      floorHeights[i] = y;
      stairCells.add(i);
      const t = tiles[i] as TileId;
      if (
        t === Tile.Room ||
        t === Tile.Hall ||
        t === Tile.Stair ||
        t === Tile.Slope
      ) {
        tiles[i] = Tile.Stair;
      }
    }
    blendStairApron(tiles, floorHeights, path[0]!, yStart, width, height);
    blendStairApron(
      tiles,
      floorHeights,
      path[path.length - 1]!,
      yEnd,
      width,
      height
    );
  };

  for (const c of ramps) paintPath(c);
  // Second pass long→short so mouths stay story-true if short path stomped ends
  for (let i = ramps.length - 1; i >= 0; i--) paintPath(ramps[i]!);

  // Relax stair↔stair edges that still exceed walk budget (overlap scars)
  for (let iter = 0; iter < 10; iter++) {
    let moved = 0;
    for (const i of stairCells) {
      const gx = i % width;
      const gz = (i / width) | 0;
      const hy = floorHeights[i]!;
      for (const [dx, dz] of DIRS) {
        const nx = gx + dx;
        const nz = gz + dz;
        if (nx < 0 || nz < 0 || nx >= width || nz >= height) continue;
        const ni = cellIndex(nx, nz, width);
        if (!stairCells.has(ni)) continue;
        const ny = floorHeights[ni]!;
        if (canStep(hy, ny)) continue;
        // Pull the higher down / lower up by half the excess
        const dy = ny - hy;
        const excess = Math.abs(dy) - SLOPE_STEP_MAX;
        if (excess <= 0) continue;
        const pull = excess * 0.5 + 1e-4;
        if (dy > 0) {
          floorHeights[ni] = ny - pull;
          floorHeights[i] = hy + pull;
        } else {
          floorHeights[i] = hy - pull;
          floorHeights[ni] = ny + pull;
        }
        moved++;
        fixed++;
      }
    }
    if (!moved) break;
  }

  // Stair-adjacent soft edges: pull half-ledges toward the ramp, leave true drops
  for (const i of stairCells) {
    const gx = i % width;
    const gz = (i / width) | 0;
    const hy = floorHeights[i]!;
    for (const [dx, dz] of DIRS) {
      const nx = gx + dx;
      const nz = gz + dz;
      if (nx < 0 || nz < 0 || nx >= width || nz >= height) continue;
      const ni = cellIndex(nx, nz, width);
      if (stairCells.has(ni)) continue;
      if (!isWalkableTile(tiles[ni] as TileId)) continue;
      const ny = floorHeights[ni]!;
      if (canStep(hy, ny)) continue;
      if (classifyEdge(hy, ny, true) !== 'half') continue;
      floorHeights[ni] = ny * 0.35 + hy * 0.65;
      fixed++;
    }
  }
  return fixed;
}

/** Fill unmarked walkable cells by inheriting parent height (BFS). */
export function fillHallHeights(
  tiles: Uint8Array,
  floorHeights: Float32Array,
  marked: Uint8Array,
  width = GRID_W,
  height = GRID_H
): void {
  const q: number[] = [];
  for (let i = 0; i < marked.length; i++) {
    if (marked[i]) q.push(i);
  }
  let head = 0;
  while (head < q.length) {
    const i = q[head++]!;
    const gx = i % width;
    const gz = (i / width) | 0;
    const h = floorHeights[i]!;
    for (const [dx, dz] of DIRS) {
      const nx = gx + dx;
      const nz = gz + dz;
      if (nx < 0 || nz < 0 || nx >= width || nz >= height) continue;
      const ni = cellIndex(nx, nz, width);
      if (marked[ni]) continue;
      if (!isWalkableTile(tiles[ni] as TileId)) continue;
      floorHeights[ni] = h;
      marked[ni] = 1;
      q.push(ni);
    }
  }
}

/** @deprecated use paintRoomHeights + fillHallHeights — kept for tests */
export function paintStoryHeights(
  tiles: Uint8Array,
  floorHeights: Float32Array,
  rooms: Room[],
  storyRise: number,
  width = GRID_W,
  height = GRID_H
): void {
  const marked = new Uint8Array(width * height);
  paintRoomHeights(tiles, floorHeights, rooms, storyRise, marked, width, height);
  fillHallHeights(tiles, floorHeights, marked, width, height);
}

export function markDropEdges(
  tiles: Uint8Array,
  floorHeights: Float32Array,
  stairCells: Set<number>,
  width = GRID_W,
  height = GRID_H
): VerticalConnector[] {
  const drops: VerticalConnector[] = [];
  const seen = new Set<string>();

  for (let gz = 0; gz < height; gz++) {
    for (let gx = 0; gx < width; gx++) {
      const i = cellIndex(gx, gz, width);
      if (!isWalkableTile(tiles[i] as TileId)) continue;
      if (stairCells.has(i)) continue;
      const hy = floorHeights[i]!;
      for (const [dx, dz] of DIRS) {
        const nx = gx + dx;
        const nz = gz + dz;
        if (nx < 0 || nz < 0 || nx >= width || nz >= height) continue;
        const ni = cellIndex(nx, nz, width);
        if (!isWalkableTile(tiles[ni] as TileId)) continue;
        if (stairCells.has(ni)) continue;
        const ny = floorHeights[ni]!;
        if (classifyEdge(hy, ny, true) !== 'drop') continue;
        const key = `${gx},${gz}>${nx},${nz}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (hy - ny > JUMP_DOWN_SAFE_MAX) continue;
        drops.push({
          kind: 'drop',
          from: { gx, gz, story: Math.max(0, Math.round(hy / STORY_RISE)) },
          to: { gx: nx, gz: nz, story: Math.max(0, Math.round(ny / STORY_RISE)) },
          dropEdge: { fromGx: gx, fromGz: gz, toGx: nx, toGz: nz },
        });
      }
    }
  }
  return drops;
}

export function snapHalfLedges(
  tiles: Uint8Array,
  floorHeights: Float32Array,
  width = GRID_W,
  height = GRID_H,
  /** Stair/slope cells — never flatten a ramp into a half-ledge mid. */
  protectCells?: Set<number>
): number {
  let fixed = 0;
  for (let gz = 0; gz < height; gz++) {
    for (let gx = 0; gx < width; gx++) {
      const i = cellIndex(gx, gz, width);
      if (!isWalkableTile(tiles[i] as TileId)) continue;
      if (protectCells?.has(i)) continue;
      const hy = floorHeights[i]!;
      for (const [dx, dz] of DIRS) {
        const nx = gx + dx;
        const nz = gz + dz;
        if (nx < 0 || nz < 0 || nx >= width || nz >= height) continue;
        const ni = cellIndex(nx, nz, width);
        if (!isWalkableTile(tiles[ni] as TileId)) continue;
        if (protectCells?.has(ni)) continue;
        if (classifyEdge(hy, floorHeights[ni]!, true) !== 'half') continue;
        const mid = (hy + floorHeights[ni]!) * 0.5;
        floorHeights[i] = mid;
        floorHeights[ni] = mid;
        fixed++;
      }
    }
  }
  return fixed;
}


export function roomDoor(
  tiles: Uint8Array,
  room: Room,
  width = GRID_W
): { gx: number; gz: number } {
  const candidates: { gx: number; gz: number }[] = [{ gx: room.cx, gz: room.cz }];
  for (let dz = 0; dz < room.h; dz++) {
    for (let dx = 0; dx < room.w; dx++) {
      candidates.push({ gx: room.x + dx, gz: room.z + dz });
    }
  }
  for (const c of candidates) {
    if (c.gx < 0 || c.gz < 0) continue;
    if (isWalkableTile(tiles[cellIndex(c.gx, c.gz, width)] as TileId)) return c;
  }
  return { gx: room.cx, gz: room.cz };
}

export interface VerticalValidation {
  ok: boolean;
  walkConnected: boolean;
  stairCount: number;
  dropCount: number;
  hasStairIfMulti: boolean;
  hasDropsIfMulti: boolean;
  spawnsConnected: boolean;
  issues: string[];
}

export function validateVertical(
  tiles: Uint8Array,
  floorHeights: Float32Array,
  connectors: VerticalConnector[],
  storyCount: number,
  playerGx: number,
  playerGz: number,
  opponentGx: number,
  opponentGz: number,
  width = GRID_W,
  height = GRID_H
): VerticalValidation {
  const issues: string[] = [];
  const stairs = connectors.filter((c) => c.kind === 'stair' || c.kind === 'slope');
  const drops = connectors.filter((c) => c.kind === 'drop');
  const hasStairIfMulti = storyCount <= 1 || stairs.length >= 1;
  const hasDropsIfMulti = storyCount <= 1 || drops.length >= MIN_DROP_EDGES;
  if (!hasStairIfMulti) issues.push('multi-story missing stair');
  if (!hasDropsIfMulti) issues.push(`multi-story has <${MIN_DROP_EDGES} drops`);

  const reached = walkConnected(
    tiles,
    floorHeights,
    playerGx,
    playerGz,
    width,
    height
  );
  const oppI = cellIndex(opponentGx, opponentGz, width);
  const spawnsConnected = reached.has(oppI);
  if (!spawnsConnected) issues.push('spawns not walk-connected via stairs');

  let walkables = 0;
  for (let i = 0; i < tiles.length; i++) {
    if (isWalkableTile(tiles[i] as TileId)) walkables++;
  }
  const walkConnectedOk =
    walkables === 0 || reached.size >= Math.min(walkables, 20);
  if (!walkConnectedOk) issues.push('walk graph too small');

  return {
    ok: hasStairIfMulti && spawnsConnected,
    walkConnected: walkConnectedOk,
    stairCount: stairs.length,
    dropCount: drops.length,
    hasStairIfMulti,
    hasDropsIfMulti,
    spawnsConnected,
    issues,
  };
}

export type DigCorridorFn = (
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  width: number
) => void;

export interface BuildVerticalOpts {
  /** Mutable tile buffer (typically a copy of layout.tiles). */
  tiles: Uint8Array;
  rooms: Room[];
  mstEdges: readonly [number, number][];
  storyCount: number;
  storyRise?: number;
  rng: Rng;
  /** Dig extra corridors for consecutive story pairs before carving. */
  ensureLinks?: boolean;
}

export interface BuildVerticalResult {
  floorHeights: Float32Array;
  connectors: VerticalConnector[];
  storyCount: number;
  stairCount: number;
  /** True if ≥1 stair when multi-story. */
  hasStair: boolean;
}

/**
 * Single vertical build contract:
 * paint rooms → (optional dig story links) → full-path stairs on MST edges →
 * fill halls → snap half-ledges → mark drops.
 *
 * No nested repair loops. Caller re-assigns stories or sets ensureLinks and rebuilds.
 */
export function buildVertical(opts: BuildVerticalOpts): BuildVerticalResult {
  const {
    tiles,
    rooms,
    mstEdges,
    storyCount,
    rng,
    ensureLinks = false,
  } = opts;
  const storyRise = opts.storyRise ?? STORY_RISE;
  const width = GRID_W;
  const height = GRID_H;
  const floorHeights = new Float32Array(width * height);
  const marked = new Uint8Array(width * height);
  const connectors: VerticalConnector[] = [];
  const stairCellSet = new Set<number>();

  const dig: DigCorridorFn = (x0, z0, x1, z1, w) =>
    digCorridor(tiles, rng, x0, z0, x1, z1, w);

  if (ensureLinks && storyCount > 1) {
    for (let s = 0; s < storyCount - 1; s++) {
      const lowR = rooms.find((r) => r.story === s);
      const highR = rooms.find((r) => r.story === s + 1);
      if (lowR && highR) dig(lowR.cx, lowR.cz, highR.cx, highR.cz, 3);
    }
  }

  paintRoomHeights(tiles, floorHeights, rooms, storyRise, marked, width, height);

  const pushStair = (carved: CarveStairResult | null) => {
    if (!carved) return;
    connectors.push(carved.connector);
    for (const c of carved.cells) stairCellSet.add(cellIndex(c.gx, c.gz, width));
  };

  if (storyCount > 1) {
    // Longer story-diff edges first so short same-band stairs win last-write on overlaps
    const edges = [...mstEdges].sort((e1, e2) => {
      const d1 = Math.abs(rooms[e1[0]]!.story - rooms[e1[1]]!.story);
      const d2 = Math.abs(rooms[e2[0]]!.story - rooms[e2[1]]!.story);
      return d2 - d1;
    });

    for (const [ai, bi] of edges) {
      const a = rooms[ai]!;
      const b = rooms[bi]!;
      if (Math.abs(a.story - b.story) < 1) continue;
      const lowRoom = a.story < b.story ? a : b;
      const highRoom = a.story < b.story ? b : a;
      const lowDoor = roomDoor(tiles, lowRoom, width);
      const highDoor = roomDoor(tiles, highRoom, width);
      let carved = carveStair(
        tiles,
        floorHeights,
        marked,
        { gx: lowDoor.gx, gz: lowDoor.gz, story: lowRoom.story },
        { gx: highDoor.gx, gz: highDoor.gz, story: highRoom.story },
        storyRise,
        width,
        height
      );
      // Short corridors fail the step budget — dig wider then retry once
      if (!carved) {
        dig(lowRoom.cx, lowRoom.cz, highRoom.cx, highRoom.cz, 3);
        carved = carveStair(
          tiles,
          floorHeights,
          marked,
          { gx: lowDoor.gx, gz: lowDoor.gz, story: lowRoom.story },
          { gx: highDoor.gx, gz: highDoor.gz, story: highRoom.story },
          storyRise,
          width,
          height
        );
      }
      pushStair(carved);
    }

    // Guaranteed link if MST produced no multi-story edges with paths
    if (!connectors.some((c) => c.kind === 'stair')) {
      for (let s = 0; s < storyCount - 1; s++) {
        const lowR = rooms.find((r) => r.story === s);
        const highR = rooms.find((r) => r.story === s + 1);
        if (!lowR || !highR) continue;
        dig(lowR.cx, lowR.cz, highR.cx, highR.cz, 3);
        paintRoomHeights(tiles, floorHeights, rooms, storyRise, marked, width, height);
        const lowDoor = roomDoor(tiles, lowR, width);
        const highDoor = roomDoor(tiles, highR, width);
        pushStair(
          carveStair(
            tiles,
            floorHeights,
            marked,
            { gx: lowDoor.gx, gz: lowDoor.gz, story: lowR.story },
            { gx: highDoor.gx, gz: highDoor.gz, story: highR.story },
            storyRise,
            width,
            height
          )
        );
      }
    }
  }

  fillHallHeights(tiles, floorHeights, marked, width, height);
  // Never mid-snap stair cells — that was flattening ramp lead-ins into ledges
  snapHalfLedges(tiles, floorHeights, width, height, stairCellSet);

  // After snap: intentional plateaus/valleys as continuity outliers
  applyHeightOutliers(tiles, floorHeights, rooms, stairCellSet, rng, width, height);

  // Outliers / hall flood can break ramp mouths — re-lerp stairs + soft apron
  repairStairGradients(
    tiles,
    floorHeights,
    connectors,
    stairCellSet,
    width,
    height
  );

  if (storyCount > 1) {
    connectors.push(...markDropEdges(tiles, floorHeights, stairCellSet, width, height));
  } else {
    // Single-story maps still get outlier drop ledges for cliffs / AI
    connectors.push(...markDropEdges(tiles, floorHeights, stairCellSet, width, height));
  }

  const stairCount = connectors.filter((c) => c.kind === 'stair').length;
  return {
    floorHeights,
    connectors,
    storyCount,
    stairCount,
    hasStair: storyCount <= 1 || stairCount >= 1,
  };
}

/**
 * Raise / lower a few room footprints by HEIGHT_OUTLIER_DELTA so they sit
 * outside SLOPE_STEP_MAX — intentional plateaus (up) and valleys (down).
 * Edges become real drops (cliff skirts + non-smooth feet sampling).
 */
export function applyHeightOutliers(
  tiles: Uint8Array,
  floorHeights: Float32Array,
  rooms: Room[],
  stairCells: Set<number>,
  rng: Rng,
  width = GRID_W,
  height = GRID_H
): { plateaus: number; valleys: number } {
  const delta = HEIGHT_OUTLIER_DELTA;
  let plateaus = 0;
  let valleys = 0;

  // Prefer mid-size chambers/vaults; skip huge arena halls and tiny alcoves for plateaus
  const candidates = rooms.filter((r) => {
    const area = r.w * r.h;
    return area >= 12 && area <= 80 && r.kind !== 'hall';
  });
  if (!candidates.length) return { plateaus, valleys };

  // Shuffle
  const order = [...candidates];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }

  const wantPlateau = 1 + (rng() < 0.45 ? 1 : 0);
  const wantValley = 1 + (rng() < 0.35 ? 1 : 0);
  let pLeft = wantPlateau;
  let vLeft = wantValley;
  const used = new Set<number>();

  const paintRoom = (room: Room, dy: number) => {
    for (let dz = 0; dz < room.h; dz++) {
      for (let dx = 0; dx < room.w; dx++) {
        const gx = room.x + dx;
        const gz = room.z + dz;
        if (gx < 0 || gz < 0 || gx >= width || gz >= height) continue;
        const i = cellIndex(gx, gz, width);
        if (stairCells.has(i)) continue;
        if (!isWalkableTile(tiles[i] as TileId)) continue;
        floorHeights[i] = Math.max(0, floorHeights[i]! + dy);
      }
    }
  };

  for (const room of order) {
    if (used.has(room.id)) continue;
    if (pLeft <= 0 && vLeft <= 0) break;

    // Prefer plateau for vault/chamber, valley for alcove-ish small rooms
    const preferValley = room.kind === 'alcove' || room.w * room.h < 20;
    if (preferValley && vLeft > 0) {
      paintRoom(room, -delta);
      valleys++;
      vLeft--;
      used.add(room.id);
      continue;
    }
    if (pLeft > 0) {
      paintRoom(room, +delta);
      plateaus++;
      pLeft--;
      used.add(room.id);
      continue;
    }
    if (vLeft > 0) {
      paintRoom(room, -delta);
      valleys++;
      vLeft--;
      used.add(room.id);
    }
  }

  return { plateaus, valleys };
}

export {
  DROP_MIN,
  HEIGHT_OUTLIER_DELTA,
  MAX_WALK_STEP_UP,
  SLOPE_STEP_MAX,
  STORY_RISE,
  STAIR_CELLS,
};
