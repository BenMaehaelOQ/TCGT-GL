/**
 * Hy4 arena — corridor-first (spines then rooms at junctions).
 * Mesh/extrude/bevel language matches hy3. Lab only.
 */
export const HY4_W = 27;
export const HY4_H = 27;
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

/** Junctions per story (corridor graph nodes → rooms). */
export const JUNCTION_MIN = 3;
export const JUNCTION_MAX = 5;
/** Min center distance between junctions on one story (cells). */
export const JUNCTION_GAP = 5.5;
export const JUNCTION_MARGIN = 4;

/** Open room radii (cells) grown around junctions. */
export const ROOM_R_MIN = 1.5;
export const ROOM_R_MAX = 2.6;

export const HALL_HALF = 1;
export const CURVE_AMP_MIN = 0.14;
export const CURVE_AMP_MAX = 0.32;
export const CURVE_MIN_CELLS = 8;
export const WIND_BENDS_MAX = 3;
export const OUTLINE_OVERSAMPLE = 4;

/** Min cross-story slope bridges per adjacent story pair. */
export const FORCE_STORY_RAMP = 1;

/**
 * Max walk-surface grade on sloped corridors (degrees).
 * min horizontal run = |ΔY| / tan(MAX_WALK_SLOPE_DEG).
 */
export const MAX_WALK_SLOPE_DEG = 45;

/**
 * Fixed full wall-to-wall width for inter-story slopes (meters).
 * Not a floor that pinches — slopes keep this width end-to-end.
 */
export const SLOPE_WIDTH_M = 3.0;
/** Alias — same fixed width (historical name). */
export const MIN_SLOPE_WIDTH_M = SLOPE_WIDTH_M;
export const SLOPE_HALF_WIDTH_M = SLOPE_WIDTH_M * 0.5;
/**
 * Turn-radius slack against FULL slope width W (not half-width).
 * R_min = max(W / slack, SLOPE_CLEARANCE_M)  (meters).
 * κ_max = 1 / R_min.
 */
export const SLOPE_KAPPA_HW_SLACK = 0.32;

/**
 * Cubic free volume around the slope (meters): path must not wind into
 * itself closer than this in plan (or within a 3m ball of non-local samples).
 * Also floors R_min so hairpins can't pack inside a 3m box.
 */
export const SLOPE_CLEARANCE_M = 3.0;

/** Slope path length target: need … need·SLOPE_RUN_SLACK. */
export const SLOPE_RUN_SLACK = 1.35;
/** Hard upper bound on plan run as multiple of grade need. */
export const SLOPE_RUN_MAX_MULT = 2.0;
/**
 * Max lateral amp of unfurled spiral (cells).
 * Must leave room for R_min ≈ 9m arcs — not a tight hairpin pocket.
 */
export const SLOPE_SPIRAL_OUT_MAX = 5.0;
/** Max central angle of a single slope arc (radians) — short arc only. */
export const SLOPE_ARC_MAX_RAD = Math.PI * 0.85;

export const SALT_BASEMENT = 0x683_7901;
export const SALT_UPPER = 0x683_7902;
export const SALT_LINKS = 0x683_7903;
export const SALT_GRAPH = 0x683_7904;
export const SURFACE_FLOOR = '#c4b8a8';
