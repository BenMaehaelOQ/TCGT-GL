/**
 * Shared heightfield math for continuous floor mesh + feet sampling.
 * Mesh verts and sampleHeightField use the same cellTopSurface() so feet
 * plant on the triangles you see (no dual-rep hover).
 *
 * **Total mesh integrity (slopes):** every walk/under-wall corner Y is
 * `meshCornerY` — slope-connected component mean. Pads, apron B, and feet
 * share that surface so continuous ramps never grow a second lip height.
 *
 * Walk tops and under-wall tops share corner Y when within slope budget so
 * non-cliff wall skirts land on continuous faces (no walk/wall floor crack).
 */
import {
  CELL_SIZE,
  HALF_D,
  HALF_W,
  SLOPE_STEP_MAX,
  Tile,
  type DungeonMap,
  isBlockingTile,
  isWalkableTile,
  type TileId,
} from './dungeonTypes';

type DungeonH = Pick<
  DungeonMap,
  'width' | 'height' | 'tiles' | 'floorHeights'
>;

/** Walkable cell-center height, or null if blocked/off-map. */
export function cellCenterHeight(
  dungeon: DungeonH,
  gx: number,
  gz: number
): number | null {
  if (gx < 0 || gz < 0 || gx >= dungeon.width || gz >= dungeon.height)
    return null;
  const i = gz * dungeon.width + gx;
  const tile = dungeon.tiles[i] as TileId;
  if (isBlockingTile(tile)) return null;
  return dungeon.floorHeights[i] ?? 0;
}

/** Wall/pillar that touches walk — only these contribute surface for welding. */
function wallBordersWalk(dungeon: DungeonH, gx: number, gz: number): boolean {
  for (const [dx, dz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    if (cellCenterHeight(dungeon, gx + dx, gz + dz) != null) return true;
  }
  return false;
}

/**
 * Surface height for mesh welding: walk cells + wall/pillar cells that border
 * walk (under-wall floor panels). Deep solid walls and void stay out of averages
 * so ramps aren't flattened by a sea of zero-height wall cells.
 */
export function cellSurfaceHeight(
  dungeon: DungeonH,
  gx: number,
  gz: number
): number | null {
  if (gx < 0 || gz < 0 || gx >= dungeon.width || gz >= dungeon.height)
    return null;
  const i = gz * dungeon.width + gx;
  const tile = dungeon.tiles[i] as TileId;
  if (tile === Tile.Void) return null;
  if (isWalkableTile(tile)) return dungeon.floorHeights[i] ?? 0;
  if (tile === Tile.Wall || tile === Tile.Pillar) {
    if (!wallBordersWalk(dungeon, gx, gz)) return null;
    const h = dungeon.floorHeights[i] ?? 0;
    // Weld only when wall floor matches a walk neighbor (same band).
    // Full SLOPE_STEP would let default-zero walls pull ramps flat in toys/legacy.
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const nh = cellCenterHeight(dungeon, gx + dx, gz + dz);
      if (nh == null) continue;
      if (Math.abs(h - nh) <= 0.08) return h;
    }
    return null;
  }
  return null;
}

/**
 * Corner height (cx,cz) — average of adjacent surface cells (walk + wall).
 * Same (cx,cz) → same Y for continuous walk and under-wall tops that share the
 * corner (welded edge for wall-skirt sampling).
 */
export function cornerHeight(
  dungeon: DungeonH,
  cx: number,
  cz: number
): number | null {
  const samples: number[] = [];
  for (const [dx, dz] of [
    [0, 0],
    [-1, 0],
    [0, -1],
    [-1, -1],
  ] as const) {
    const h = cellSurfaceHeight(dungeon, cx + dx, cz + dz);
    if (h != null) samples.push(h);
  }
  if (!samples.length) return null;
  if (samples.length <= 2) {
    return samples.reduce((a, b) => a + b, 0) / samples.length;
  }

  const sorted = samples.slice().sort((a, b) => a - b);
  const med =
    sorted.length % 2 === 1
      ? sorted[(sorted.length / 2) | 0]!
      : (sorted[sorted.length / 2 - 1]! + sorted[sorted.length / 2]!) * 0.5;

  const kept: number[] = [];
  for (const h of samples) {
    if (Math.abs(h - med) > SLOPE_STEP_MAX * 0.55 && samples.length >= 3) {
      let agree = 0;
      for (const o of samples) {
        if (Math.abs(o - med) <= SLOPE_STEP_MAX * 0.35) agree++;
      }
      if (agree >= samples.length - 1) continue;
    }
    kept.push(h);
  }
  const use = kept.length >= 1 ? kept : samples;
  return use.reduce((a, b) => a + b, 0) / use.length;
}

/**
 * True if any walkable 4-neighbor differs by more than slope budget.
 * Walk-only: wall tiles do not force cliff pads (non-cliff wall edges stay continuous).
 */
export function cellNearDiscontinuity(
  dungeon: DungeonH,
  gx: number,
  gz: number,
  cellH: number
): boolean {
  for (const [dx, dz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    const nx = gx + dx;
    const nz = gz + dz;
    if (nx < 0 || nz < 0 || nx >= dungeon.width || nz >= dungeon.height) {
      continue;
    }
    const nh = cellCenterHeight(dungeon, nx, nz);
    if (nh == null) continue;
    if (Math.abs(nh - cellH) > SLOPE_STEP_MAX + 1e-4) return true;
  }
  return false;
}

/** Top-face corner heights for one cell — shared by mesh + feet. */
export interface CellTopSurface {
  y00: number;
  y10: number;
  y11: number;
  y01: number;
  cellH: number;
  flat: boolean;
}

export function sharedCornerY(
  dungeon: DungeonH,
  cx: number,
  cz: number
): number | null {
  return cornerHeight(dungeon, cx, cz);
}

const SOFT_SLOPE_DY = SLOPE_STEP_MAX + 1e-4;

/**
 * Canonical mesh corner Y at world grid corner (cx, cz) for story `bandH`.
 *
 * Partition adjacent surface heights (walk + weldable wall floors) into
 * slope-connected components (|Δh| ≤ SLOPE_STEP_MAX). Return the mean of the
 * component that contains `bandH`. Same corner + same freefall class → exact
 * shared Y for every neighbor panel (zero T-junction, zero lifted lip).
 *
 * Freefall story drops form separate components so cliff tops stay on story.
 */
export function meshCornerY(
  dungeon: DungeonH,
  cx: number,
  cz: number,
  bandH: number
): number {
  const hs: number[] = [];
  for (const [dx, dz] of [
    [0, 0],
    [-1, 0],
    [0, -1],
    [-1, -1],
  ] as const) {
    const h = cellSurfaceHeight(dungeon, cx + dx, cz + dz);
    if (h != null) hs.push(h);
  }
  if (!hs.length) return bandH;

  const n = hs.length;
  const parent = hs.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  const unite = (i: number, j: number) => {
    const ri = find(i);
    const rj = find(j);
    if (ri !== rj) parent[rj] = ri;
  };
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (Math.abs(hs[i]! - hs[j]!) <= SOFT_SLOPE_DY) unite(i, j);
    }
  }

  let seed = 0;
  let best = Infinity;
  for (let i = 0; i < n; i++) {
    const d = Math.abs(hs[i]! - bandH);
    if (d < best) {
      best = d;
      seed = i;
    }
  }
  const root = find(seed);
  let sum = 0;
  let count = 0;
  for (let i = 0; i < n; i++) {
    if (find(i) === root) {
      sum += hs[i]!;
      count++;
    }
  }
  return count > 0 ? sum / count : bandH;
}

/**
 * Surface definition for walk or wall cell.
 *
 * **All corners** use `meshCornerY(bandH)` — one policy for continuous ramps
 * and freefall discs. Neighbor panels on the same slope component share exact
 * corner Y (pad mesh ≡ heightfield ≡ apron B).
 *
 * `flat` still marks freefall discs so feet sample cellH (no bilinear dig
 * into the cliff face); mesh corners remain meshCornerY for weld integrity.
 */
export function cellTopSurface(
  dungeon: DungeonH,
  gx: number,
  gz: number
): CellTopSurface | null {
  if (gx < 0 || gz < 0 || gx >= dungeon.width || gz >= dungeon.height)
    return null;
  const i = gz * dungeon.width + gx;
  const tile = dungeon.tiles[i] as TileId;

  // Walkable
  const walkH = cellCenterHeight(dungeon, gx, gz);
  if (walkH != null) {
    const disc = cellNearDiscontinuity(dungeon, gx, gz, walkH);
    return {
      y00: meshCornerY(dungeon, gx, gz, walkH),
      y10: meshCornerY(dungeon, gx + 1, gz, walkH),
      y11: meshCornerY(dungeon, gx + 1, gz + 1, walkH),
      y01: meshCornerY(dungeon, gx, gz + 1, walkH),
      cellH: walkH,
      flat: disc,
    };
  }

  // Under-wall floor panel (non-cliff wall mass)
  if (tile !== Tile.Wall && tile !== Tile.Pillar) return null;
  const cellH = cellSurfaceHeight(dungeon, gx, gz);
  if (cellH == null) return null;

  // Only panels that touch walk matter for skirts; interior solid walls skip
  let bordersWalk = false;
  for (const [dx, dz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    if (cellCenterHeight(dungeon, gx + dx, gz + dz) != null) {
      bordersWalk = true;
      break;
    }
  }
  if (!bordersWalk) return null;

  const disc = cellNearDiscontinuity(dungeon, gx, gz, cellH);
  return {
    y00: meshCornerY(dungeon, gx, gz, cellH),
    y10: meshCornerY(dungeon, gx + 1, gz, cellH),
    y11: meshCornerY(dungeon, gx + 1, gz + 1, cellH),
    y01: meshCornerY(dungeon, gx, gz + 1, cellH),
    cellH,
    flat: disc,
  };
}

/**
 * Feet / mesh height under world (x,z).
 * Bilinear over the same cellTopSurface the mesh emits (walk + under-wall).
 */
export function sampleHeightField(
  dungeon: DungeonH,
  x: number,
  z: number
): number | null {
  const fx = (x + HALF_W) / CELL_SIZE;
  const fz = (z + HALF_D) / CELL_SIZE;
  const gx0 = Math.floor(fx);
  const gz0 = Math.floor(fz);

  let gx = gx0;
  let gz = gz0;
  let surf = cellTopSurface(dungeon, gx, gz);

  if (!surf) {
    for (const [ox, oz] of [
      [-1, 0],
      [0, -1],
      [-1, -1],
      [1, 0],
      [0, 1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ] as const) {
      const cx = gx0 + ox;
      const cz = gz0 + oz;
      const s = cellTopSurface(dungeon, cx, cz);
      if (!s) continue;
      if (
        fx >= cx - 1e-6 &&
        fx <= cx + 1 + 1e-6 &&
        fz >= cz - 1e-6 &&
        fz <= cz + 1 + 1e-6
      ) {
        surf = s;
        gx = cx;
        gz = cz;
        break;
      }
    }
  }

  if (!surf) return null;
  if (surf.flat) return surf.cellH;

  const tx = clamp01(fx - gx);
  const tz = clamp01(fz - gz);
  const y0 = surf.y00 * (1 - tx) + surf.y10 * tx;
  const y1 = surf.y01 * (1 - tx) + surf.y11 * tx;
  return y0 * (1 - tz) + y1 * tz;
}

function clamp01(t: number): number {
  return t < 0 ? 0 : t > 1 ? 1 : t;
}
