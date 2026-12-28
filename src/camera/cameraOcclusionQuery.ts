/**
 * Pure camera→player-model LOS query for dungeon see-through.
 * Wall/pillar AABBs + walkable floor slabs (hy5 decks block cam below).
 * No Three.js — grid AABBs match ArenaMesh placement.
 */
import {
  CELL_SIZE,
  GRID_H,
  GRID_W,
  HALF_D,
  HALF_W,
  WALL_HEIGHT,
  Tile,
  cellIndex,
  isWalkableTile,
  type DungeonMap,
  type TileId,
} from '../world/dungeonTypes';

/** Residual opacity at full fade weight (direct LOS) — ~80% transparent. */
export const GHOST_FLOOR = 0.2;
/** Fade weights by orthogonal ring distance from primary. */
export const FADE_WEIGHT_D0 = 1.0;
export const FADE_WEIGHT_D1 = 0.75;
export const FADE_WEIGHT_D2 = 0.5;
export const DILATE_RADIUS = 2;
export const MAX_OCCLUDERS = 96;
/** Torso height on player model (feet origin + this). */
export const MODEL_LOS_HEIGHT = 1.55;

export type Vec3 = { x: number; y: number; z: number };

export interface OccluderHit {
  cellIndex: number;
  gx: number;
  gz: number;
  /** Orthogonal ring distance from nearest primary (0 = LOS contact). */
  dist: number;
  /** Fade strength 0..1 (1 = most see-through). */
  weight: number;
  /** Residual instance opacity in [GHOST_FLOOR, 1]. */
  targetOpacity: number;
}

export interface QueryCameraOccludersOpts {
  cameraPos: Vec3;
  playerModelPoint: Vec3;
  dungeon: DungeonMap;
  dilateRadius?: number;
  maxOccluders?: number;
  ghostFloor?: number;
}

export function fadeWeightForDist(dist: number): number {
  if (dist <= 0) return FADE_WEIGHT_D0;
  if (dist === 1) return FADE_WEIGHT_D1;
  if (dist === 2) return FADE_WEIGHT_D2;
  return 0;
}

/** mix(1, ghostFloor, weight) — weight 1 → ghostFloor, weight 0 → 1. */
export function targetOpacityForWeight(
  weight: number,
  ghostFloor = GHOST_FLOOR
): number {
  const w = Math.max(0, Math.min(1, weight));
  return 1 + (ghostFloor - 1) * w;
}

export function isOccluderTile(t: TileId): boolean {
  return t === Tile.Wall || t === Tile.Pillar;
}

/** Walkable decks participate as thin floor slabs (not wall dilate targets). */
export function isFloorOccluderTile(t: TileId): boolean {
  return isWalkableTile(t);
}

/**
 * Deck thickness for LOS floor slabs (meters).
 * Thick enough to catch cam→player segments through multi-story floors.
 */
export const FLOOR_OCCLUDER_THICKNESS = 0.4;

/** Walkable floor height, or null if not a floor/pillar cell. Mirrors ArenaMesh.heightAt. */
function heightAt(dungeon: DungeonMap, gx: number, gz: number): number | null {
  if (gx < 0 || gz < 0 || gx >= GRID_W || gz >= GRID_H) return null;
  const i = cellIndex(gx, gz);
  const t = dungeon.tiles[i] as TileId;
  if (!isWalkableTile(t) && t !== Tile.Pillar) return null;
  return dungeon.floorHeights[i] ?? 0;
}

/**
 * World AABB for a wall/pillar cell — matches ArenaMesh placement.
 * Wall: full cell XZ, Y from terrace-adjusted base→top.
 * Pillar: cylinder bounds as AABB (radius ~0.26*CELL_SIZE).
 */
export function occluderAabb(
  dungeon: DungeonMap,
  gx: number,
  gz: number
): { minX: number; minY: number; minZ: number; maxX: number; maxY: number; maxZ: number } | null {
  if (gx < 0 || gz < 0 || gx >= GRID_W || gz >= GRID_H) return null;
  const i = cellIndex(gx, gz);
  const tile = dungeon.tiles[i] as TileId;
  if (!isOccluderTile(tile)) return null;

  const x = -HALF_W + (gx + 0.5) * CELL_SIZE;
  const z = -HALF_D + (gz + 0.5) * CELL_SIZE;
  const fy = dungeon.floorHeights[i] ?? 0;

  if (tile === Tile.Wall) {
    let base = fy;
    let top = fy + WALL_HEIGHT;
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const nh = heightAt(dungeon, gx + dx, gz + dz);
      if (nh == null) continue;
      base = Math.min(base, nh);
      top = Math.max(top, nh + WALL_HEIGHT);
    }
    const h = Math.max(WALL_HEIGHT * 0.5, top - base);
    const half = CELL_SIZE * 0.5;
    return {
      minX: x - half,
      maxX: x + half,
      minY: base,
      maxY: base + h,
      minZ: z - half,
      maxZ: z + half,
    };
  }

  // Pillar
  const ph = WALL_HEIGHT * 0.95;
  const r = CELL_SIZE * 0.26;
  return {
    minX: x - r,
    maxX: x + r,
    minY: fy,
    maxY: fy + ph,
    minZ: z - r,
    maxZ: z + r,
  };
}

/**
 * Thin world AABB for a walkable floor cell (deck top ± thickness).
 * Used so multi-story floors occlude camera below the player.
 */
export function floorOccluderAabb(
  dungeon: DungeonMap,
  gx: number,
  gz: number
): { minX: number; minY: number; minZ: number; maxX: number; maxY: number; maxZ: number } | null {
  if (gx < 0 || gz < 0 || gx >= GRID_W || gz >= GRID_H) return null;
  const i = cellIndex(gx, gz);
  const tile = dungeon.tiles[i] as TileId;
  if (!isFloorOccluderTile(tile)) return null;

  const x = -HALF_W + (gx + 0.5) * CELL_SIZE;
  const z = -HALF_D + (gz + 0.5) * CELL_SIZE;
  const fy = dungeon.floorHeights[i] ?? 0;
  const half = CELL_SIZE * 0.5;
  const t = FLOOR_OCCLUDER_THICKNESS;
  // Deck sits mostly above walk height; include slight underside for approach from below.
  return {
    minX: x - half,
    maxX: x + half,
    minY: fy - t * 0.35,
    maxY: fy + t * 0.65,
    minZ: z - half,
    maxZ: z + half,
  };
}

/** 3D segment vs AABB (slab method). Inclusive on boundaries. */
export function segmentIntersectsAabb(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number
): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  let t0 = 0;
  let t1 = 1;

  const clip = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-12) {
      // Parallel to slab
      return q >= 0;
    }
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };

  if (!clip(-dx, ax - minX)) return false;
  if (!clip(dx, maxX - ax)) return false;
  if (!clip(-dy, ay - minY)) return false;
  if (!clip(dy, maxY - ay)) return false;
  if (!clip(-dz, az - minZ)) return false;
  if (!clip(dz, maxZ - az)) return false;
  return t0 <= t1;
}

/**
 * Primary occluders: Wall/Pillar **or** walkable floor slabs whose AABB
 * intersects the cam→model segment. Scans XZ bbox of the segment (±1 cell).
 * Dilate still only expands across Wall/Pillar (floors enable shell LOS only).
 */
export function findPrimaryOccluders(
  cameraPos: Vec3,
  playerModelPoint: Vec3,
  dungeon: DungeonMap
): { gx: number; gz: number; cellIndex: number }[] {
  const gx0 = Math.floor((cameraPos.x + HALF_W) / CELL_SIZE);
  const gz0 = Math.floor((cameraPos.z + HALF_D) / CELL_SIZE);
  const gx1 = Math.floor((playerModelPoint.x + HALF_W) / CELL_SIZE);
  const gz1 = Math.floor((playerModelPoint.z + HALF_D) / CELL_SIZE);

  const minGx = Math.max(0, Math.min(gx0, gx1) - 1);
  const maxGx = Math.min(GRID_W - 1, Math.max(gx0, gx1) + 1);
  const minGz = Math.max(0, Math.min(gz0, gz1) - 1);
  const maxGz = Math.min(GRID_H - 1, Math.max(gz0, gz1) + 1);

  const out: { gx: number; gz: number; cellIndex: number }[] = [];
  for (let gz = minGz; gz <= maxGz; gz++) {
    for (let gx = minGx; gx <= maxGx; gx++) {
      const i = cellIndex(gx, gz);
      const t = dungeon.tiles[i] as TileId;

      let box: ReturnType<typeof occluderAabb> = null;
      if (isOccluderTile(t)) {
        box = occluderAabb(dungeon, gx, gz);
      } else if (isFloorOccluderTile(t)) {
        box = floorOccluderAabb(dungeon, gx, gz);
      }
      if (!box) continue;

      if (
        segmentIntersectsAabb(
          cameraPos.x,
          cameraPos.y,
          cameraPos.z,
          playerModelPoint.x,
          playerModelPoint.y,
          playerModelPoint.z,
          box.minX,
          box.minY,
          box.minZ,
          box.maxX,
          box.maxY,
          box.maxZ
        )
      ) {
        out.push({ gx, gz, cellIndex: i });
      }
    }
  }
  return out;
}

/**
 * BFS dilate primary hits over Wall/Pillar tiles only (4-neigh).
 * Returns map cellIndex → min orthogonal dist from any primary.
 */
export function dilateOccluders(
  primary: readonly { gx: number; gz: number; cellIndex: number }[],
  dungeon: DungeonMap,
  radius = DILATE_RADIUS
): Map<number, { gx: number; gz: number; dist: number }> {
  const distMap = new Map<number, { gx: number; gz: number; dist: number }>();
  const queue: { gx: number; gz: number; dist: number }[] = [];

  for (const p of primary) {
    if (distMap.has(p.cellIndex)) continue;
    distMap.set(p.cellIndex, { gx: p.gx, gz: p.gz, dist: 0 });
    queue.push({ gx: p.gx, gz: p.gz, dist: 0 });
  }

  let qi = 0;
  while (qi < queue.length) {
    const cur = queue[qi++]!;
    if (cur.dist >= radius) continue;
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const ngx = cur.gx + dx;
      const ngz = cur.gz + dz;
      if (ngx < 0 || ngz < 0 || ngx >= GRID_W || ngz >= GRID_H) continue;
      const ni = cellIndex(ngx, ngz);
      if (distMap.has(ni)) continue;
      const t = dungeon.tiles[ni] as TileId;
      if (!isOccluderTile(t)) continue;
      const nd = cur.dist + 1;
      distMap.set(ni, { gx: ngx, gz: ngz, dist: nd });
      queue.push({ gx: ngx, gz: ngz, dist: nd });
    }
  }

  return distMap;
}

/**
 * Full query: primary LOS hits + daisy-chain dilation + graduated weights.
 * Sorted: lower dist first, then cellIndex. Capped at maxOccluders.
 */
export function queryCameraOccluders(opts: QueryCameraOccludersOpts): OccluderHit[] {
  const {
    cameraPos,
    playerModelPoint,
    dungeon,
    dilateRadius = DILATE_RADIUS,
    maxOccluders = MAX_OCCLUDERS,
    ghostFloor = GHOST_FLOOR,
  } = opts;

  const primary = findPrimaryOccluders(cameraPos, playerModelPoint, dungeon);
  if (!primary.length) return [];

  const dilated = dilateOccluders(primary, dungeon, dilateRadius);
  const hits: OccluderHit[] = [];
  for (const [ci, v] of dilated) {
    const weight = fadeWeightForDist(v.dist);
    if (weight <= 0) continue;
    hits.push({
      cellIndex: ci,
      gx: v.gx,
      gz: v.gz,
      dist: v.dist,
      weight,
      targetOpacity: targetOpacityForWeight(weight, ghostFloor),
    });
  }

  hits.sort((a, b) => a.dist - b.dist || a.cellIndex - b.cellIndex);
  if (hits.length > maxOccluders) hits.length = maxOccluders;
  return hits;
}
