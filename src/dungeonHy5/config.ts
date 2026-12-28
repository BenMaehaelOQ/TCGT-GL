/**
 * Hy5 — corridor-first IR + single-deck mesh.
 * Plan is generated at hy4 cell units then scaled anisotropically
 * (HY5_XZ_SCALE plan / HY5_Y_SCALE heights).
 */
export {
  BEVEL_SEGMENTS,
  CELL_SIZE as HY5_BASE_CELL,
  CURVE_AMP_MAX,
  CURVE_AMP_MIN,
  CURVE_MIN_CELLS,
  FLOOR_BEVEL,
  FLOOR_H as HY5_BASE_FLOOR_H,
  FLOOR_WALL_JOIN,
  FORCE_STORY_RAMP,
  HALL_HALF,
  HY4_H as HY5_H,
  HY4_W as HY5_W,
  JOIN_PARABOLA_SEGMENTS,
  JUNCTION_GAP,
  JUNCTION_MARGIN,
  JUNCTION_MAX,
  JUNCTION_MIN,
  MAX_WALK_SLOPE_DEG,
  OUTLINE_OVERSAMPLE,
  PARAPET_H as HY5_BASE_PARAPET_H,
  RIM_SAMPLE_STEP,
  ROOM_R_MAX,
  ROOM_R_MIN,
  SLOPE_CLEARANCE_M,
  SLOPE_HALF_WIDTH_M,
  SLOPE_KAPPA_HW_SLACK,
  SLOPE_WIDTH_M,
  STORY_RISE as HY5_BASE_STORY_RISE,
  SURFACE_FLOOR,
  WALL_BEVEL,
  WALL_FLOOR_OVERLAP as HY5_BASE_WALL_FLOOR_OVERLAP,
} from '../dungeonHy4/config';

import {
  CELL_SIZE as BASE_CELL,
  FLOOR_H as BASE_FLOOR_H,
  FLOOR_WALL_JOIN,
  PARAPET_H as BASE_PARAPET_H,
  STORY_RISE as BASE_STORY_RISE,
  WALL_FLOOR_OVERLAP as BASE_WALL_FLOOR_OVERLAP,
} from '../dungeonHy4/config';

/**
 * Anisotropic world scale after hy4 IR + path bake.
 *
 * Plan (XZ) is +50% wider than the old uniform 1.25 ship so floors /
 * corridors / room pads read larger without stretching story heights.
 * Heights stay at the v0.35.1 vertical scale (1.25× unit lab).
 */
export const HY5_Y_SCALE = 1.25;
/** Plan scale: previous 1.25 × 1.5 = +50% floor/corridor width. */
export const HY5_XZ_SCALE = 1.25 * 1.5;
/**
 * Plan-dominant alias (CELL_SIZE, path XZ, wall thickness, probes).
 * Prefer HY5_XZ_SCALE / HY5_Y_SCALE when axis matters.
 */
export const HY5_WORLD_SCALE = HY5_XZ_SCALE;

/** Live cell size / story rise after scale (meters). */
export const CELL_SIZE = BASE_CELL * HY5_XZ_SCALE;
export const STORY_RISE = BASE_STORY_RISE * HY5_Y_SCALE;
export const FLOOR_H = BASE_FLOOR_H * HY5_Y_SCALE;
export const PARAPET_H = BASE_PARAPET_H * HY5_Y_SCALE;
export const WALL_FLOOR_OVERLAP = BASE_WALL_FLOOR_OVERLAP * HY5_Y_SCALE;

/**
 * Uniform floor-wall join for hy5 extrude (meters, post-scale).
 * Slightly wider than base FLOOR_WALL_JOIN so the lip covers miter
 * triangles at convex corners without per-corner graph work.
 */
export const HY5_FLOOR_WALL_JOIN =
  FLOOR_WALL_JOIN * 1.5 * HY5_XZ_SCALE;

/**
 * Hy5 wall shell thickness (meters, post-scale) — void-side only.
 * Lab unit was 1.0m at scale 1; stays proportionally thick on plan.
 */
export const HY5_WALL_T = 1.0 * HY5_XZ_SCALE;

/** Live hy5 wall thickness (alias so mesh code can keep `WALL_T`). */
export const WALL_T = HY5_WALL_T;

/**
 * Occupancy grid cell (meters) for experiments/union.ts only.
 * Live walls use floorDeck void, not grid union.
 */
export const UNION_CELL_M = 0.18 * HY5_XZ_SCALE;

/** Look-up above edge Y for ramp overhead mask (story − 0.01). */
export const VOID_LOOK_UP_M = STORY_RISE - 0.01 * HY5_Y_SCALE;

/**
 * Uniform plan segment length (meters) during path densify (pre-scale).
 * Densify runs in unit hy4 space before applyHy5WorldScale.
 */
export const SEGMENT_M = 1.0;

/**
 * Post-scale world segment length (meters) for deck rims / floor prisms.
 * Matches path station spacing after applyHy5WorldScale (SEGMENT_M × xz).
 * Mesh must not re-densify scaled outlines at bare SEGMENT_M (was denser and
 * desynced loft tails from wall edges).
 */
export const SEGMENT_WORLD_M = SEGMENT_M * HY5_XZ_SCALE;

/**
 * Drop edges shorter than this on open rims (meters, post-scale).
 * 0 = keep every densified rim edge (only true degenerates skipped downstream).
 */
export const MIN_EDGE_M = 0;

// ── Visual tessellation (also used for collision — exact same extrude) ─────
// Collision floors/walls are clones of these merges (see mesh/build.ts).
// No second densify path.

/** Cove parabola segments on the floor–wall join. */
export const HY5_JOIN_PARABOLA_SEGMENTS = 5;

/** Free-end semicylinder arc segments (visual skin; collision uses solid plugs). */
export const ENDCAP_SEMI_SEGMENTS = 10;

/** Corridor loft width samples. */
export const HY5_LOFT_WIDTH_SAMPLES = 7;

// ── Post-scale live constants (plan × HY5_XZ_SCALE, height × HY5_Y_SCALE) ──
// One meter space for deck void, walls, doors, probes, miters after scale.

/** Void-neighbor probe distance for deckEdgeTouchesVoid (meters, post-scale). */
export const VOID_PROBE_M = 0.18 * HY5_XZ_SCALE;

/**
 * |ΔY| under this → coplanar join (mouth / organic bury). Post-scale.
 * Hard 0.45 over-buried freeRim rails next to pads; stay tight.
 */
export const COPLANAR_JOIN_M = 0.22 * HY5_Y_SCALE;

/**
 * corridorFloorYAt half-width multiplier (1 = exact path.hw ribbon).
 * Unitless. Passing meters here multiplies path.hw (fat bury / missing walls).
 */
export const CORRIDOR_Y_HW_SLACK = 1.0;

/** Extra meters beyond path.hw for void/height probes (post-scale). */
export const CORRIDOR_Y_INFLATE_M = 0.06 * HY5_XZ_SCALE;

/**
 * @deprecated Misused as hwSlack (× path.hw). Prefer CORRIDOR_Y_HW_SLACK +
 * CORRIDOR_Y_INFLATE_M. Alias kept for external callers — unitless 1, not meters.
 */
export const CORRIDOR_Y_SAMPLE_HW = CORRIDOR_Y_HW_SLACK;

/** Endpoint snap for chaining live walls into miter corners (meters, post-scale). */
export const WALL_VERT_EPS_M = 0.06 * HY5_XZ_SCALE;

/** Max continuous full hang between doorways (meters, post-scale). */
export const MAX_SEAL_ARC_M = 12 * HY5_XZ_SCALE;

/** Default parapet when no ceiling above (meters, post-scale). */
export const WALL_DEFAULT_H = 3.0 * HY5_Y_SCALE;

/** Hang doorway free height from the lower floor (meters, post-scale). */
export const DOOR_HEIGHT_M = 2.5 * HY5_Y_SCALE;

/** Hang doorway width along the rim (meters, post-scale). */
export const DOOR_WIDTH_M = 2.5 * HY5_XZ_SCALE;
