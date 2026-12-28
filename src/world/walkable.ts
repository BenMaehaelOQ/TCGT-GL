import {
  CELL_SIZE,
  DROP_MIN,
  GRID_H,
  GRID_W,
  MAX_WALK_STEP_UP,
  SLOPE_STEP_MAX,
  cellIndex,
  isWalkableTile,
  type DungeonMap,
  Tile,
  type TileId,
  worldToGrid,
} from './dungeonTypes';
import {
  cellCenterHeight,
  sampleHeightField,
} from './floorHeightField';
import {
  getActiveSurfaceCollision,
  resolveAgainstSurfaceWalls,
  sampleFloorMeshY,
} from './surfaceCollision';
import { meshSampleFloorYBelow, meshSlideMove } from './meshCollision';
import { meshSampleFloorYDisk } from './meshVertical';

export { MAX_WALK_STEP_UP, DROP_MIN, SLOPE_STEP_MAX };

export type EdgeKind = 'walk' | 'drop' | 'climb' | 'half' | 'blocked';

/** True if |ΔY| is within grounded step budget. */
export function canStep(
  fromY: number,
  toY: number,
  maxStep = MAX_WALK_STEP_UP
): boolean {
  return Math.abs(toY - fromY) <= maxStep;
}

const WALK_DIRS: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/**
 * BFS over canStep-connected walkable cells (grounded ramp graph).
 * Canonical home for mapGen ship + vertical validation.
 */
export function walkConnected(
  tiles: Uint8Array,
  floorHeights: Float32Array,
  startGx: number,
  startGz: number,
  width = GRID_W,
  height = GRID_H
): Set<number> {
  const start = cellIndex(startGx, startGz, width);
  const reached = new Set<number>();
  if (!isWalkableTile(tiles[start] as TileId)) return reached;
  const q = [start];
  reached.add(start);
  let head = 0;
  while (head < q.length) {
    const i = q[head++]!;
    const gx = i % width;
    const gz = (i / width) | 0;
    const hy = floorHeights[i]!;
    for (const [dx, dz] of WALK_DIRS) {
      const nx = gx + dx;
      const nz = gz + dz;
      if (nx < 0 || nz < 0 || nx >= width || nz >= height) continue;
      const ni = cellIndex(nx, nz, width);
      if (reached.has(ni)) continue;
      if (!isWalkableTile(tiles[ni] as TileId)) continue;
      if (!canStep(hy, floorHeights[ni]!)) continue;
      reached.add(ni);
      q.push(ni);
    }
  }
  return reached;
}

/**
 * Classify edge from height A to height B (B null / non-walkable → blocked).
 * - walk: |ΔY| ≤ MAX_WALK_STEP_UP
 * - drop: high → low by ≥ DROP_MIN
 * - climb: low → high beyond step (blocked without stair)
 * - half: ugly band between step and drop (generator should snap)
 */
export function classifyEdge(
  fromY: number,
  toY: number | null,
  toWalkable: boolean
): EdgeKind {
  if (!toWalkable || toY == null || !Number.isFinite(toY)) return 'blocked';
  const dy = toY - fromY;
  if (Math.abs(dy) <= MAX_WALK_STEP_UP) return 'walk';
  if (dy <= -DROP_MIN) return 'drop';
  if (dy >= DROP_MIN) return 'climb';
  return 'half';
}

/**
 * Height traversal for movement.
 * Grounded: both up and down must canStep (edge-stop at drops).
 * Airborne: block only step-ups beyond max; large falls allowed.
 */
export function canTraverseHeight(
  fromY: number,
  toY: number,
  opts?: { grounded?: boolean; maxStep?: number }
): boolean {
  const maxStep = opts?.maxStep ?? MAX_WALK_STEP_UP;
  const grounded = opts?.grounded ?? true;
  const dy = toY - fromY;
  if (dy > maxStep) return false;
  if (grounded && dy < -maxStep) return false;
  return true;
}

/**
 * Cell-center height (walkable only). Used for grid queries / path.
 */
export function sampleFloorHeightCell(
  dungeon: Pick<DungeonMap, 'width' | 'height' | 'tiles' | 'floorHeights'>,
  x: number,
  z: number
): number | null {
  const { gx, gz } = worldToGrid(x, z);
  return cellCenterHeight(dungeon, gx, gz);
}

export type FloorSampleOpts = {
  bodyY?: number;
  /**
   * `auto` (default): mesh plant when arena is mesh-authoritative.
   * `mesh`: force Rapier mesh plant.
   * `heightfield`: nav raster only — for AI/minions (cheap).
   */
  source?: 'auto' | 'mesh' | 'heightfield';
  /**
   * When true, mesh plant uses short chain + skip useless wall casts.
   * Pass from grounded locomotion (FighterBody).
   */
  grounded?: boolean;
};

function meshWorldOf(
  world: NonNullable<ReturnType<typeof getActiveSurfaceCollision>>
) {
  return world.mesh ?? world.cannon ?? null;
}

/**
 * Floor / support height under feet.
 *
 * **Mesh-only (hy5 + Rapier):** pure Trimesh plant — any traversible face
 * above lowest floor. Heightfield is nav only for AI unless forced.
 * **Toys:** heightfield + optional mesh blend.
 */
export function sampleFloorHeight(
  dungeon: Pick<DungeonMap, 'width' | 'height' | 'tiles' | 'floorHeights'>,
  x: number,
  z: number,
  opts?: FloorSampleOpts
): number | null {
  const world = getActiveSurfaceCollision();
  const source = opts?.source ?? 'auto';

  // AI / minions: nav heightfield only — no mesh rays
  if (source === 'heightfield') {
    return sampleHeightField(dungeon, x, z);
  }

  // —— Mesh-only traversal (Rapier Trimesh) ——
  const mw =
    world?.meshIsAuthoritative && (source === 'mesh' || source === 'auto')
      ? meshWorldOf(world)
      : null;
  if (mw) {
    // Feet disk plant — wall-top corners miss a single needle ray.
    const bodyY =
      opts?.bodyY != null && Number.isFinite(opts.bodyY) ? opts.bodyY : undefined;
    // With bodyY: cast from just above feet. Without: high cast must still
    // reach lowestFloorY — maxDrop=14 from y=40 only searches down to 26 and
    // missed ground-level decks (rituals / callers without bodyY).
    const fromY = bodyY != null ? bodyY + 3 : 40;
    const maxDrop =
      bodyY != null
        ? 14
        : Math.max(14, fromY - (mw.lowestFloorY - 1));
    return meshSampleFloorYDisk(mw, x, z, fromY, maxDrop, {
      bodyY,
      grounded: opts?.grounded === true,
    });
  }

  const field = sampleHeightField(dungeon, x, z);
  if (!world) return field;
  const hasMesh = world.floorTriCount > 0;
  if (!hasMesh) return field;

  const fromY = field != null ? field + 4 : 40;
  const meshY = sampleFloorMeshY(world, dungeon, x, z, fromY);

  if (field == null) return meshY;
  if (meshY == null) return field;
  if (Math.abs(meshY - field) <= 0.35) return Math.max(field, meshY);
  return field;
}

/**
 * Closest floor **below** bodyY (or null = void). Stun/zap plant only —
 * never snaps up to a higher crown / wrong story through a hole.
 */
export function sampleFloorHeightBelow(
  dungeon: Pick<DungeonMap, 'width' | 'height' | 'tiles' | 'floorHeights'>,
  x: number,
  z: number,
  bodyY: number,
  maxDrop = 14
): number | null {
  const world = getActiveSurfaceCollision();
  const mw =
    world?.meshIsAuthoritative && meshWorldOf(world)
      ? meshWorldOf(world)
      : null;
  if (mw) {
    // Disk: nearest-below among ring samples
    const r = 0.32;
    const offs: [number, number][] = [
      [0, 0],
      [r, 0],
      [-r, 0],
      [0, r],
      [0, -r],
    ];
    let best: number | null = null;
    for (const [ox, oz] of offs) {
      const y = meshSampleFloorYBelow(mw, x + ox, z + oz, bodyY, maxDrop);
      if (y == null) continue;
      if (best == null || y > best) best = y;
    }
    return best;
  }
  const field = sampleHeightField(dungeon, x, z);
  if (field == null) return null;
  // Heightfield: only accept if not far above feet
  if (field > bodyY + 0.35) return null;
  return field;
}

const PROBE = 0.12;

/**
 * Floor sample with optional neighbor blend.
 * Mesh-authoritative: single plant (smooth×5 was a free-plan flicker hack
 * and multiplies mesh ray cost). Free-plan: average nearby samples.
 */
export function sampleFloorHeightSmooth(
  dungeon: Pick<DungeonMap, 'width' | 'height' | 'tiles' | 'floorHeights'>,
  x: number,
  z: number,
  opts?: FloorSampleOpts
): number | null {
  const world = getActiveSurfaceCollision();
  const source = opts?.source ?? 'auto';
  // Cheap path: heightfield or single mesh plant
  if (source === 'heightfield') {
    return sampleHeightField(dungeon, x, z);
  }
  if (
    source === 'auto' &&
    world?.meshIsAuthoritative &&
    meshWorldOf(world)
  ) {
    return sampleFloorHeight(dungeon, x, z, opts);
  }

  const offsets: [number, number][] = [
    [0, 0],
    [PROBE, 0],
    [-PROBE, 0],
    [0, PROBE],
    [0, -PROBE],
  ];
  let sum = 0;
  let n = 0;
  let min = Infinity;
  let max = -Infinity;
  for (const [ox, oz] of offsets) {
    const h = sampleFloorHeight(dungeon, x + ox, z + oz, opts);
    if (h == null) continue;
    sum += h;
    n++;
    min = Math.min(min, h);
    max = Math.max(max, h);
  }
  if (n === 0) return null;
  const avg = sum / n;
  // Story/drop edges: fall back to primary sample when span exceeds slope budget.
  if (max - min > SLOPE_STEP_MAX) {
    return sampleFloorHeight(dungeon, x, z, opts) ?? avg;
  }
  return avg;
}

export function isWorldWalkable(
  dungeon: Pick<DungeonMap, 'width' | 'height' | 'tiles'>,
  x: number,
  z: number
): boolean {
  return sampleFloorHeight(
    dungeon as Pick<DungeonMap, 'width' | 'height' | 'tiles' | 'floorHeights'>,
    x,
    z
  ) != null;
}

export interface SlideMoveOpts {
  radius?: number;
  /**
   * When true (default), block large step-downs (edge-stop).
   * When false (airborne), allow fall-offs onto lower walkable cells.
   */
  grounded?: boolean;
  /**
   * Mover body Y. Used as airborne height reference for step-up gates.
   * When grounded, center floor sample is preferred; bodyY is fallback.
   */
  bodyY?: number;
  /**
   * When false, skip mesh slide even on mesh-authoritative arenas
   * (AI/minions use nav tile slide). Default true.
   */
  meshCollision?: boolean;
}

/**
 * Height reference owned by walkable — callers only pass grounded + bodyY.
 * Grounded: floor under feet (edge-stop vs drops).
 * Airborne: body Y (jump-up onto terraces once high enough).
 */
export function heightRefForMove(
  dungeon: Pick<DungeonMap, 'width' | 'height' | 'tiles' | 'floorHeights'>,
  x: number,
  z: number,
  opts: { grounded: boolean; bodyY?: number }
): number {
  if (opts.grounded) {
    return sampleFloorHeight(dungeon, x, z) ?? opts.bodyY ?? 0;
  }
  return opts.bodyY ?? sampleFloorHeight(dungeon, x, z) ?? 0;
}

/**
 * Move from (x,z) by (dx,dz) with axis-separated wall slide.
 * Respects walk tiles and height step rules.
 *
 * @param radiusOrOpts radius number (legacy) or opts. Prefer opts with grounded+bodyY.
 */
export function slideMove(
  dungeon: Pick<DungeonMap, 'width' | 'height' | 'tiles' | 'floorHeights'>,
  x: number,
  z: number,
  dx: number,
  dz: number,
  radiusOrOpts: number | SlideMoveOpts = 0.35
): { x: number; z: number } {
  const opts: SlideMoveOpts =
    typeof radiusOrOpts === 'number'
      ? { radius: radiusOrOpts }
      : radiusOrOpts;
  const radius = opts.radius ?? 0.35;
  const grounded = opts.grounded ?? true;
  const surf = getActiveSurfaceCollision();

  // —— Mesh-only (hy5): Rapier Trimesh is sole solid; no tile gates ——
  // Minions/AI pass meshCollision: false → cheap nav slide.
  const mw =
    opts.meshCollision !== false && surf?.meshIsAuthoritative
      ? meshWorldOf(surf)
      : null;
  if (mw) {
    const bodyY = opts.bodyY ?? 0;
    return meshSlideMove(mw, x, z, dx, dz, bodyY, radius, grounded);
  }

  const fromY = heightRefForMove(dungeon, x, z, {
    grounded,
    bodyY: opts.bodyY,
  });

  let nx = x;
  let nz = z;

  if (dx !== 0) {
    const tryX = x + dx;
    if (clearCircle(dungeon, tryX, nz, radius, fromY, grounded)) nx = tryX;
  }
  if (dz !== 0) {
    const tryZ = z + dz;
    if (clearCircle(dungeon, nx, tryZ, radius, fromY, grounded)) nz = tryZ;
  }

  // Free-plan wall panels
  if (surf && surf.walls.length) {
    const bodyY = opts.bodyY ?? fromY + 0.9;
    const fixed = resolveAgainstSurfaceWalls(surf, nx, nz, bodyY, radius);
    if (
      clearCircle(dungeon, fixed.x, fixed.z, radius * 0.5, fromY, grounded)
    ) {
      nx = fixed.x;
      nz = fixed.z;
    } else {
      if (clearCircle(dungeon, fixed.x, nz, radius * 0.5, fromY, grounded)) {
        nx = fixed.x;
      }
      if (clearCircle(dungeon, nx, fixed.z, radius * 0.5, fromY, grounded)) {
        nz = fixed.z;
      }
    }
  }

  return { x: nx, z: nz };
}

/**
 * Collision probe for a candidate feet position.
 *
 * Height / drop rules apply to the **center** only.
 * Radius: hard walls/pillars block; open void overhang is allowed so thin
 * balconies don't softlock (center still can't walk into void).
 */
function clearCircle(
  dungeon: Pick<DungeonMap, 'width' | 'height' | 'tiles' | 'floorHeights'>,
  x: number,
  z: number,
  radius: number,
  fromY: number,
  grounded: boolean
): boolean {
  const centerH = sampleFloorHeight(dungeon, x, z);
  if (centerH == null) return false;
  if (!canTraverseHeight(fromY, centerH, { grounded })) return false;

  const pts: [number, number][] = [
    [x + radius, z],
    [x - radius, z],
    [x, z + radius],
    [x, z - radius],
  ];
  for (const [px, pz] of pts) {
    if (isHardWallAt(dungeon, px, pz)) return false;
  }
  return true;
}

/** Wall / pillar / OOB — not open void (void may overhang a terrace). */
function isHardWallAt(
  dungeon: Pick<DungeonMap, 'width' | 'height' | 'tiles'>,
  x: number,
  z: number
): boolean {
  const { gx, gz } = worldToGrid(x, z);
  if (gx < 0 || gz < 0 || gx >= dungeon.width || gz >= dungeon.height) {
    return true;
  }
  const t = dungeon.tiles[gz * dungeon.width + gx] as TileId;
  return t === Tile.Wall || t === Tile.Pillar;
}

export function tileAtWorld(
  dungeon: Pick<DungeonMap, 'width' | 'height' | 'tiles'>,
  x: number,
  z: number
): TileId | null {
  const { gx, gz } = worldToGrid(x, z);
  if (gx < 0 || gz < 0 || gx >= dungeon.width || gz >= dungeon.height) return null;
  return dungeon.tiles[gz * dungeon.width + gx] as TileId;
}

export function isOnWater(dungeon: DungeonMap, x: number, z: number): boolean {
  return tileAtWorld(dungeon, x, z) === Tile.Water;
}

export function isOnFire(dungeon: DungeonMap, x: number, z: number): boolean {
  return tileAtWorld(dungeon, x, z) === Tile.Fire;
}

export function isOnRitual(dungeon: DungeonMap, x: number, z: number): boolean {
  return tileAtWorld(dungeon, x, z) === Tile.Ritual;
}

/** Debug helper — cell size exposed for tests. */
export const WALK_CELL = CELL_SIZE;
