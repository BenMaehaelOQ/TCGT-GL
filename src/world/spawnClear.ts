/**
 * After mesh collision exists: push fighter spawns out of wall keep-out.
 * Grid pick only knows tiles — wall thickness / endcaps can still embed centers.
 */
import {
  CELL_SIZE,
  GRID_H,
  GRID_W,
  cellIndex,
  gridToWorld,
  isWalkableTile,
  type DungeonMap,
  type TileId,
  worldToGrid,
} from './dungeonTypes';
import {
  meshCanOccupy,
  type MeshCollisionWorld,
} from './meshCollision';
import { sampleFloorHeight } from './walkable';

const BODY_R = 0.4;
/** Prefer a little extra clearance so first steps aren't pressed into rim. */
const CLEAR_R = BODY_R + 0.06;

function plantY(
  dungeon: DungeonMap,
  x: number,
  z: number,
  hintY: number
): number {
  return (
    sampleFloorHeight(dungeon, x, z, {
      bodyY: hintY + 1,
      grounded: true,
    }) ?? hintY
  );
}

function freeAt(
  dungeon: DungeonMap,
  cw: MeshCollisionWorld,
  x: number,
  z: number,
  hintY: number
): { x: number; y: number; z: number } | null {
  const y = plantY(dungeon, x, z, hintY);
  if (!meshCanOccupy(cw, x, z, y, CLEAR_R, true)) return null;
  return { x, y, z };
}

/**
 * Find nearest walkable cell center that mesh lateral accepts.
 * Mutates nothing — returns new point (or original if already free / no fix).
 */
export function clearSpawnOfMesh(
  dungeon: DungeonMap,
  cw: MeshCollisionWorld,
  spawn: { x: number; y: number; z: number }
): { x: number; y: number; z: number } {
  const here = freeAt(dungeon, cw, spawn.x, spawn.z, spawn.y);
  if (here) return here;

  const { gx: ogx, gz: ogz } = worldToGrid(spawn.x, spawn.z);
  // Spiral by chebyshev ring — prefer open cells away from void edges.
  for (let ring = 1; ring <= 12; ring++) {
    let best: { x: number; y: number; z: number; score: number } | null = null;
    for (let dz = -ring; dz <= ring; dz++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
        const gx = ogx + dx;
        const gz = ogz + dz;
        if (gx < 1 || gz < 1 || gx >= GRID_W - 1 || gz >= GRID_H - 1) continue;
        const i = cellIndex(gx, gz);
        const t = dungeon.tiles[i] as TileId;
        if (!isWalkableTile(t)) continue;
        // Soft prefer interior: skip if 2+ void/wall neighbors on first rings
        let edge = 0;
        for (const [ox, oz] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const nt = dungeon.tiles[cellIndex(gx + ox, gz + oz)] as TileId;
          if (!isWalkableTile(nt)) edge++;
        }
        if (ring <= 3 && edge >= 2) continue;

        const w = gridToWorld(gx, gz, dungeon.floorHeights[i] ?? spawn.y);
        const hit = freeAt(dungeon, cw, w.x, w.z, w.y);
        if (!hit) continue;
        // Prefer closer to original + fewer edge neighbors
        const score =
          -Math.hypot(hit.x - spawn.x, hit.z - spawn.z) - edge * 0.5;
        if (!best || score > best.score) {
          best = { ...hit, score };
        }
      }
    }
    if (best) return { x: best.x, y: best.y, z: best.z };
  }

  // Last resort: stay put (better than leaving map)
  return {
    x: spawn.x,
    y: plantY(dungeon, spawn.x, spawn.z, spawn.y),
    z: spawn.z,
  };
}

/** Mutate dungeon spawns so respawn / HUD use mesh-clear feet. */
export function ensureDungeonSpawnsClear(
  dungeon: DungeonMap,
  cw: MeshCollisionWorld | null | undefined
): void {
  if (!cw) return;
  const p = clearSpawnOfMesh(dungeon, cw, dungeon.playerSpawn);
  const o = clearSpawnOfMesh(dungeon, cw, dungeon.opponentSpawn);
  dungeon.playerSpawn.x = p.x;
  dungeon.playerSpawn.y = p.y;
  dungeon.playerSpawn.z = p.z;
  dungeon.opponentSpawn.x = o.x;
  dungeon.opponentSpawn.y = o.y;
  dungeon.opponentSpawn.z = o.z;
  // Keep a touch of plan spacing if both landed same cell
  if (
    Math.hypot(p.x - o.x, p.z - o.z) < CELL_SIZE * 0.4
  ) {
    // Nudge opponent one ring out if free
    const alt = clearSpawnOfMesh(dungeon, cw, {
      x: o.x + CELL_SIZE,
      y: o.y,
      z: o.z,
    });
    dungeon.opponentSpawn.x = alt.x;
    dungeon.opponentSpawn.y = alt.y;
    dungeon.opponentSpawn.z = alt.z;
  }
}
