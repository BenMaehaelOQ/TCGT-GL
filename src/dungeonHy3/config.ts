/**
 * Hy3 arena knobs — clean rebuild of hybrid (rooms + corridors + wall 5u).
 * Lab only; does not change ship mapGen/shell or dungeonHybrid.
 */
export const HY3_W = 27;
export const HY3_H = 27;
export const CELL_SIZE = 2.4;
export const STORY_RISE = 5.0;
export const FLOOR_H = 0.4;
export const WALL_T = 0.35;
export const PARAPET_H = 2.6;
/** 5-segment parabolic floor↔wall join size (meters). */
export const FLOOR_WALL_JOIN = 0.4;
export const JOIN_PARABOLA_SEGMENTS = 5;
export const RIM_SAMPLE_STEP = FLOOR_WALL_JOIN / JOIN_PARABOLA_SEGMENTS;
export const FLOOR_BEVEL = 0.08;
export const WALL_BEVEL = 0.06;
export const BEVEL_SEGMENTS = 2;
export const WALL_FLOOR_OVERLAP = 0.05;
export const CLEARING_MIN = 3;
export const CLEARING_MAX = 5;
export const HALL_HALF = 1;
export const CURVE_AMP_MIN = 0.14;
export const CURVE_AMP_MAX = 0.32;
export const CURVE_MIN_CELLS = 8;
export const WIND_BENDS_MAX = 3;
export const OUTLINE_OVERSAMPLE = 4;
/** Min cross-story bridges between adjacent bands. */
export const FORCE_STORY_RAMP = 1;

/**
 * Max walk-surface grade on sloped corridors (degrees).
 * Aligns with ship `MAX_FLOOR_SLOPE_DEG` (45°) in world/dungeonTypes.
 * Enforced as min horizontal run = |ΔY| / tan(MAX_WALK_SLOPE_DEG).
 */
export const MAX_WALK_SLOPE_DEG = 45;

/** Full wall-to-wall width floor for inter-story slopes (meters). */
export const MIN_SLOPE_WIDTH_M = 3.0;
/**
 * |κ|·hw ≤ this so both edges keep real run (outer not flat, inner not cliff).
 * Centerline min turn radius R_min = hw / SLOPE_KAPPA_HW_SLACK.
 */
export const SLOPE_KAPPA_HW_SLACK = 0.32;
export const SALT_BASEMENT = 0x683_7901;
export const SALT_UPPER = 0x683_7902;
export const SALT_LINKS = 0x683_7903;
export const SURFACE_FLOOR = '#c4b8a8';
