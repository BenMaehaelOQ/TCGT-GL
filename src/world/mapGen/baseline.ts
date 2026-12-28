/**
 * Reverse-engineered mapGen baseline — offline mapGen + free-plan only.
 * Ship path is hy5 (see DungeonGenerator). These floors freeze mapGen A/B.
 *
 * Topology (generator):
 *   place clearings on height bands → MST+chords → stamp pads/ribbons → DungeonMap
 * Presentation (shell):
 *   free-plan walls + freefall cliffs + walk pads in wall bucket
 */
import {
  DROP_MIN,
  GRID_H,
  GRID_W,
  SLOPE_STEP_MAX,
  STORY_RISE,
  isWalkableTile,
  type DungeonMap,
  type TileId,
} from '../dungeonTypes';
import { shipOk } from '../DungeonGenerator';

/** Seeds frozen as presentation baseline. */
export const BASELINE_SEEDS = [1, 7, 42, 99, 123] as const;

/**
 * Floors reverse-engineered from ship runs (seed set above, 2026-07-16).
 * These are **minimum** acceptance — not averages. Tighten only with proof.
 */
export const BASELINE = {
  /** Multi-level or basement — shipOk already; keep explicit. */
  minStoryCount: 2,
  /** Walk cells — smallest freeze seed sits ~491. */
  minWalkable: 400,
  /** Rooms (clearings + halls + specials) — smallest freeze ~15. */
  minRooms: 12,
  /** Wall shell must exist when walk exists. */
  minWallTris: 500,
  /** Freefall present → cliff shell must exist (seed 42 mid ~1k). */
  minCliffTrisWhenFreefall: 200,
  /** Walk centers covered by pad tris (plan). */
  minWalkCenterCoverage: 0.98,
  /** Max fraction of freefall lips with zero nearby shell verts. */
  maxMissingFreefallLip: 0.02,
  /** Max coplanar double-wall face pairs allowed (near-zero). */
  maxDoubleWallPairs: 0,
  /** Plan quantize for double-wall hash (m). */
  doubleWallPlanEps: 0.12,
  /** Vertical face: |ny| below this counts as wall-like. */
  verticalNyMax: 0.35,
} as const;

export type BaselineReport = {
  seed: number;
  walkable: number;
  storyCount: number;
  rooms: number;
  hasFreefall: boolean;
  shipOk: boolean;
  violations: string[];
};

/** Count walkable tiles. */
export function countWalkable(d: DungeonMap): number {
  let n = 0;
  for (let i = 0; i < d.tiles.length; i++) {
    if (isWalkableTile(d.tiles[i] as TileId)) n++;
  }
  return n;
}

/**
 * Topology-only baseline (no mesh). Hard fails via thrown Error list.
 */
export function auditTopologyBaseline(d: DungeonMap): BaselineReport {
  const violations: string[] = [];
  const walkable = countWalkable(d);
  const rooms = d.rooms?.length ?? 0;
  const storyCount = d.storyCount ?? 1;

  if (!shipOk(d)) {
    violations.push('shipOk failed (multi-level + spawn connectivity)');
  }
  if (storyCount < BASELINE.minStoryCount && !d.hasBasement) {
    violations.push(
      `storyCount ${storyCount} < ${BASELINE.minStoryCount} and no basement`
    );
  }
  if (walkable < BASELINE.minWalkable) {
    violations.push(`walkable ${walkable} < ${BASELINE.minWalkable}`);
  }
  if (rooms < BASELINE.minRooms) {
    violations.push(`rooms ${rooms} < ${BASELINE.minRooms}`);
  }
  if (d.width !== GRID_W || d.height !== GRID_H) {
    violations.push(`grid ${d.width}x${d.height} ≠ ${GRID_W}x${GRID_H}`);
  }

  // Freefall exists if any adjacent walk pair exceeds slope budget
  let hasFreefall = false;
  for (let gz = 1; gz < GRID_H - 1 && !hasFreefall; gz++) {
    for (let gx = 1; gx < GRID_W - 1 && !hasFreefall; gx++) {
      const i = gz * GRID_W + gx;
      if (!isWalkableTile(d.tiles[i] as TileId)) continue;
      const y = d.floorHeights[i]!;
      for (const [dx, dz] of [
        [1, 0],
        [0, 1],
      ] as const) {
        const ni = (gz + dz) * GRID_W + gx + dx;
        if (!isWalkableTile(d.tiles[ni] as TileId)) continue;
        const dy = Math.abs(y - d.floorHeights[ni]!);
        if (dy >= SLOPE_STEP_MAX + 1e-3) {
          hasFreefall = true;
          if (dy < DROP_MIN * 0.5 && dy > SLOPE_STEP_MAX + 0.05) {
            // half-ledge mush — not baseline (real freefall or slope only)
            violations.push(
              `mush ledge dy=${dy.toFixed(2)} at (${gx},${gz})→(${gx + dx},${gz + dz})`
            );
          }
          break;
        }
      }
    }
  }

  return {
    seed: d.seed,
    walkable,
    storyCount,
    rooms,
    hasFreefall,
    shipOk: shipOk(d),
    violations,
  };
}

/** Throw if topology baseline broken. */
export function assertTopologyBaseline(d: DungeonMap): BaselineReport {
  const r = auditTopologyBaseline(d);
  if (r.violations.length) {
    throw new Error(
      `mapGen topology baseline failed seed=${d.seed}:\n  - ${r.violations.join('\n  - ')}`
    );
  }
  return r;
}

/** Story rise identity (generator uses STORY_RISE bands). */
export function assertBaselineKnobs(): void {
  if (STORY_RISE !== 3) {
    throw new Error(`baseline: STORY_RISE must be 3 (got ${STORY_RISE})`);
  }
  if (Math.abs(SLOPE_STEP_MAX - 2.4) > 1e-6) {
    throw new Error(
      `baseline: SLOPE_STEP_MAX must be 2.4 (45°) (got ${SLOPE_STEP_MAX})`
    );
  }
}
