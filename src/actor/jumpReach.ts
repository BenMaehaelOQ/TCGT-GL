/**
 * Pure jump reachability + terrain jump policy for rival AI.
 * Height edge math lives in world/heightJump (path graph uses it too).
 */
import { MAX_WALK_STEP_UP } from '../world/dungeonTypes';
import {
  canJumpDown,
  canJumpUp,
  jumpApexHeight,
} from '../world/heightJump';

export { canJumpDown, canJumpUp, jumpApexHeight };

/**
 * Horizontal gap (m) still reasonable for a **direct** jump-to-target commit.
 * ~1.5 cells at CELL_SIZE 2.4.
 */
export const JUMP_COMMIT_XZ_MAX = 4.2;
/** Outer band for primary vertical chase (slightly looser than max). */
export const JUMP_COMMIT_XZ_MAX_SOFT = JUMP_COMMIT_XZ_MAX * 1.35;
/** Same-floor edge juke / local probe — avoid micro-jumps in place. */
export const JUMP_COMMIT_XZ_MIN = 0.85;
/**
 * When chasing a jumpable height gap (story terrace), allow tighter XZ
 * so “player is almost above me on the ledge” still commits.
 */
export const JUMP_COMMIT_XZ_MIN_VERTICAL = 0.12;

/**
 * Fast-fall (player crouch past apex): commit when airborne, falling, and
 * the goal floor is meaningfully below feet.
 */
export function shouldFastFall(opts: {
  grounded: boolean;
  velocityY: number;
  bodyY: number;
  /** Floor Y under the chase target (or player). */
  targetFloorY: number;
}): boolean {
  if (opts.grounded) return false;
  if (opts.velocityY > 0.05) return false; // still rising
  return opts.bodyY - opts.targetFloorY > MAX_WALK_STEP_UP * 0.45;
}

/**
 * World samples for terrain jump policy (filled by EnemyLocomotion).
 * Pure decision — no dungeon / body access.
 */
export interface TerrainJumpInput {
  /** XZ distance to chase target (not to local ledge). */
  gapToTarget: number;
  myFloorY: number;
  targetFloorY: number;
  /**
   * True if a multi-tool path reaches the goal cell (walk and/or jump edges),
   * or the target is in an adjacent canStep cell.
   * **Not** “adjacent only” — that broke jump vs stair preference.
   */
  hasWalkPath: boolean;
  /** Unit wish; local ledge probes only run when non-zero. */
  wishX: number;
  wishZ: number;
  /** Floor Y ~0.75 cell along wish (null = void/off-map). */
  wishProbeY: number | null;
  /** Floor Y ~0.85 cell along wish. */
  wishProbeFarY: number | null;
  /** canDirectStep (walk) to far probe sample. */
  canWalkToWishFar: boolean;
  /** Path waypoint count, or null if no active path. */
  pathLen: number | null;
  /**
   * Approx straight-line cell distance to target (gap / cell size).
   * Long-detour jumps require pathLen ≫ this.
   */
  straightCells: number;
  longPathThreshold: number;
  longPathJumpDownThreshold: number;
}

/**
 * Should the rival commit a jump this frame?
 *
 * Two independent paths (do **not** early-out the second on large gapToTarget):
 * 1. **Primary** — no full path, target on jumpable story within XZ commit band.
 * 2. **Local edge** — wish has jumpable rise/drop; path missing, long detour,
 *    or far-probe blocked for walk.
 */
export function shouldCommitTerrainJump(i: TerrainJumpInput): boolean {
  const chaseUp = canJumpUp(i.myFloorY, i.targetFloorY);
  const chaseDown = canJumpDown(i.myFloorY, i.targetFloorY);

  // --- Primary: no full path + height gap + in commit band ---
  if (!i.hasWalkPath && (chaseUp || chaseDown)) {
    const g = i.gapToTarget;
    if (g >= JUMP_COMMIT_XZ_MIN_VERTICAL && g <= JUMP_COMMIT_XZ_MAX_SOFT) {
      if (chaseUp && g <= JUMP_COMMIT_XZ_MAX) return true;
      if (chaseDown) return true;
    }
  }

  // --- Local ledge (terrain nav) — independent of how far the target is ---
  const wishLen = Math.hypot(i.wishX, i.wishZ);
  if (wishLen < 1e-4) return false;

  // Same-floor face-hug: no micro-jumps
  if (
    i.gapToTarget < JUMP_COMMIT_XZ_MIN &&
    !chaseUp &&
    !chaseDown
  ) {
    return false;
  }

  const pathLen = i.pathLen ?? 0;
  const hasPath = i.pathLen != null && i.pathLen > 0;
  const straight = Math.max(1, i.straightCells);
  // Long detour: path exists but is much longer than straight XZ
  const longDetourDown =
    hasPath &&
    i.hasWalkPath &&
    pathLen > i.longPathJumpDownThreshold &&
    pathLen > straight * 1.6;
  const longDetourUp =
    hasPath &&
    i.hasWalkPath &&
    pathLen > i.longPathThreshold &&
    pathLen > straight * 1.6;

  const edgeDrop =
    i.wishProbeY != null && canJumpDown(i.myFloorY, i.wishProbeY);
  const edgeRise =
    i.wishProbeY != null && canJumpUp(i.myFloorY, i.wishProbeY);

  // Local ledge: only when no full path, or path is a true long detour.
  // Do NOT jump solely because chaseUp/Down — that skipped short stair routes.
  if (edgeDrop && (!i.hasWalkPath || longDetourDown)) {
    return true;
  }
  if (edgeRise && (!i.hasWalkPath || longDetourUp)) {
    return true;
  }

  // Farther probe: jumpable band that blocks a walk step
  if (i.wishProbeFarY != null) {
    const farJump =
      canJumpDown(i.myFloorY, i.wishProbeFarY) ||
      canJumpUp(i.myFloorY, i.wishProbeFarY);
    if (farJump && !i.canWalkToWishFar) return true;
  }

  return false;
}
