/**
 * Cave pocket entrances — loop until surface canStep into underground
 * with at least one real mouth (height step from cave floor up a ramp/hall).
 *
 * Same product language as walls: open curvy pockets + choke entrances.
 */
import {
  GRID_H,
  GRID_W,
  SLOPE_STEP_MAX,
  cellIndex,
  isWalkableTile,
  type TileId,
  Tile,
} from '../dungeonTypes';
import { canStep, walkConnected } from '../walkable';
import { makeCaveSurfaceLink } from './connect';
import { HALL_HALF } from './config';
import { digCardinal } from './curvedPath';
import { stampGraph, type StampResult } from './stamp';
import type { MapGraph } from './types';

/** Cave floor threshold (caveFloorY ≈ −STORY_RISE). */
export const CAVE_Y_MAX = -0.5;

/** Max repair iterations — spend the RAM, keep looping. */
export const CAVE_ENTRANCE_LOOP_MAX = 12;

function walkMaskAsTiles(walk: Uint8Array): Uint8Array {
  const tiles = new Uint8Array(walk.length);
  for (let i = 0; i < walk.length; i++) {
    tiles[i] = walk[i] ? Tile.Room : Tile.Wall;
  }
  return tiles;
}

function surfaceStart(
  stamp: StampResult,
  graph: MapGraph
): { gx: number; gz: number } | null {
  const surface =
    graph.clearings.find((c) => c.kind === 'clearing' && c.band === 0) ??
    graph.clearings.find((c) => c.kind === 'clearing');
  if (surface) {
    const sgx = Math.round(surface.cx);
    const sgz = Math.round(surface.cz);
    if (stamp.walk[cellIndex(sgx, sgz)]) return { gx: sgx, gz: sgz };
  }
  for (let i = 0; i < stamp.walk.length; i++) {
    if (!stamp.walk[i]) continue;
    if (stamp.floorHeights[i]! < CAVE_Y_MAX) continue;
    return { gx: i % GRID_W, gz: (i / GRID_W) | 0 };
  }
  return null;
}

/** Surface walk component reaches any cave-height walk cell. */
export function caveReachableFromSurface(
  stamp: StampResult,
  graph: MapGraph
): boolean {
  if (!graph.clearings.some((c) => c.kind === 'cave')) return true;
  const start = surfaceStart(stamp, graph);
  if (!start) return false;
  const tiles = walkMaskAsTiles(stamp.walk);
  const reached = walkConnected(
    tiles,
    stamp.floorHeights,
    start.gx,
    start.gz,
    GRID_W,
    GRID_H
  );
  for (const i of reached) {
    if (stamp.floorHeights[i]! < CAVE_Y_MAX) return true;
  }
  return false;
}

/**
 * Count canStep mouths: cave-height walk next to higher walk (ramp/hall step up).
 * This is the entrance lip — equally the place wall mesh treats as curve mouth.
 */
export function countCaveEntranceSteps(stamp: StampResult): number {
  let n = 0;
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const;
  for (let gz = 1; gz < GRID_H - 1; gz++) {
    for (let gx = 1; gx < GRID_W - 1; gx++) {
      const i = cellIndex(gx, gz);
      if (!stamp.walk[i]) continue;
      const y = stamp.floorHeights[i]!;
      if (y >= CAVE_Y_MAX) continue;
      for (const [dx, dz] of dirs) {
        const ni = cellIndex(gx + dx, gz + dz);
        if (!stamp.walk[ni]) continue;
        const ny = stamp.floorHeights[ni]!;
        // Up-step from cave pocket onto entrance ramp / higher walk
        if (ny > y + 0.35 && canStep(y, ny)) {
          n++;
          break;
        }
      }
    }
  }
  return n;
}

/**
 * True when cave is reachable AND has ≥1 canStep entrance lip.
 */
export function caveEntranceOk(stamp: StampResult, graph: MapGraph): boolean {
  if (!graph.clearings.some((c) => c.kind === 'cave')) return true;
  return (
    caveReachableFromSurface(stamp, graph) && countCaveEntranceSteps(stamp) >= 1
  );
}

/**
 * Loop: stamp → check reachability + entrance mouths → force wider cave ramps
 * until OK or attempts exhausted. Deterministic from graph.seed + attempt.
 */
export function ensureCaveEntrances(
  graph: MapGraph,
  initial: StampResult
): StampResult {
  if (!graph.clearings.some((c) => c.kind === 'cave')) return initial;

  let stamp = initial;
  if (caveEntranceOk(stamp, graph)) return stamp;

  const caves = graph.clearings.filter((c) => c.kind === 'cave');
  const surfaces = graph.clearings.filter((c) => c.kind === 'clearing');
  if (!caves.length || !surfaces.length) return stamp;

  let linkId = graph.links.reduce((m, l) => Math.max(m, l.id), 0) + 1;

  for (let attempt = 0; attempt < CAVE_ENTRANCE_LOOP_MAX; attempt++) {
    if (caveEntranceOk(stamp, graph)) return stamp;

    // Prefer band-0, then nearest; widen halfWidth on later attempts
    const halfW = HALL_HALF + Math.min(2, 1 + (attempt / 3) | 0);

    for (const cave of caves) {
      const ranked = surfaces.slice().sort((a, b) => {
        const ba = a.band === 0 ? 0 : 1;
        const bb = b.band === 0 ? 0 : 1;
        if (ba !== bb) return ba - bb;
        const da = (a.cx - cave.cx) ** 2 + (a.cz - cave.cz) ** 2;
        const db = (b.cx - cave.cx) ** 2 + (b.cz - cave.cz) ** 2;
        return da - db;
      });

      for (const surf of ranked) {
        // Late attempts: nearly-straight dig so entrance always lands
        const nuclear = attempt >= CAVE_ENTRANCE_LOOP_MAX - 3;
        let link = makeCaveSurfaceLink(graph, cave.id, surf.id, linkId++, {
          ampScale: nuclear ? 0.12 : Math.max(0.2, 0.55 - attempt * 0.04),
          halfWidth: halfW,
        });
        if (nuclear || !link) {
          const path = digCardinal(
            Math.round(cave.cx),
            Math.round(cave.cz),
            Math.round(surf.cx),
            Math.round(surf.cz)
          );
          // Stretch path for full rise under step budget
          const rise = Math.abs(cave.y - surf.y);
          const need =
            Math.ceil(rise / Math.max(1e-6, SLOPE_STEP_MAX)) + 4;
          while (path.length < need && path.length >= 2) {
            const mid = path.length >> 1;
            const c = path[mid]!;
            path.splice(mid + 1, 0, {
              gx: Math.max(2, Math.min(GRID_W - 3, c.gx + 1)),
              gz: c.gz,
            });
          }
          link = {
            id: linkId++,
            kind: 'ramp',
            a: cave.id,
            b: surf.id,
            path,
            halfWidth: halfW + 1,
          };
        }
        // Extra path length so stamp can step full story under SLOPE_STEP_MAX
        const rise = Math.abs(cave.y - surf.y);
        const need =
          Math.ceil(rise / Math.max(1e-6, SLOPE_STEP_MAX)) + 3 + attempt;
        while (link.path.length < need && link.path.length >= 2) {
          const mid = link.path.length >> 1;
          const c = link.path[mid]!;
          const cand = [
            { gx: c.gx + 1, gz: c.gz },
            { gx: c.gx - 1, gz: c.gz },
            { gx: c.gx, gz: c.gz + 1 },
            { gx: c.gx, gz: c.gz - 1 },
          ];
          let added = false;
          for (const p of cand) {
            if (p.gx < 2 || p.gz < 2 || p.gx >= GRID_W - 2 || p.gz >= GRID_H - 2)
              continue;
            if (link.path.some((q) => q.gx === p.gx && q.gz === p.gz)) continue;
            link.path.splice(mid + 1, 0, p);
            added = true;
            break;
          }
          if (!added) break;
        }
        graph.links.push(link);
        stamp = stampGraph(graph);
        if (caveEntranceOk(stamp, graph)) return stamp;
      }
    }
  }

  return stamp;
}

/**
 * After tiles painted: hall cell is a "mouth" if it touches a pocket room
 * (surface clearing or cave) — used by wall mesh for curve entrance language.
 */
export function isHallMouthCell(
  tiles: Uint8Array,
  floorHeights: Float32Array,
  gx: number,
  gz: number,
  w = GRID_W,
  h = GRID_H
): boolean {
  const i = gz * w + gx;
  const t = tiles[i] as TileId;
  if (t !== Tile.Hall) return false;
  const y = floorHeights[i] ?? 0;
  for (const [dx, dz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    const nx = gx + dx;
    const nz = gz + dz;
    if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
    const ni = nz * w + nx;
    const nt = tiles[ni] as TileId;
    if (!isWalkableTile(nt) || nt === Tile.Hall) continue;
    // Pocket: room/ritual/etc. at any band (surface open or cave)
    if (
      nt === Tile.Room ||
      nt === Tile.Ritual ||
      nt === Tile.Water ||
      nt === Tile.Fire
    ) {
      return true;
    }
    // Height discontinuity mouth (ramp lip into pocket)
    const ny = floorHeights[ni] ?? 0;
    if (Math.abs(ny - y) > 0.25) return true;
  }
  return false;
}
