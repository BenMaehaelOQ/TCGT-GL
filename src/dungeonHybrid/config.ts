/**
 * Hybrid arena knobs — organic mapgen plan language + aframe multi-story rise.
 * Lab-only; does not change ship mapGen/shell constants.
 */

/**
 * Grid cells for hybrid footprint.
 * ~⅔ of prior 40×40 so typical XZ center spacing is ~⅓ shorter.
 */
export const HYBRID_W = 27;
export const HYBRID_H = 27;
export const CELL_SIZE = 2.4;

/** Story rise (meters between floor tops). Was 4.0; +1m vertical stack. */
export const STORY_RISE = 5.0;

/** Floor slab thickness. */
export const FLOOR_H = 0.4;

/** Wall thickness for freeform ribbons. */
export const WALL_T = 0.35;

/** Top-story parapet when no floor above. */
export const PARAPET_H = 2.6;

/**
 * 5-segment parabolic floor↔wall join size (meters).
 * Floor rims, wall panels, and join extrudes share this length language:
 * along every math curve, sample 5 segments per FLOOR_WALL_JOIN meter
 * → step = FLOOR_WALL_JOIN / JOIN_PARABOLA_SEGMENTS.
 */
export const FLOOR_WALL_JOIN = 0.4;
export const JOIN_PARABOLA_SEGMENTS = 5;
/** Arc-length step for floor/wall/join polylines (m). */
export const RIM_SAMPLE_STEP = FLOOR_WALL_JOIN / JOIN_PARABOLA_SEGMENTS;

/** Soft extrude bevel prefs (clamped by computeBevel). */
export const FLOOR_BEVEL = 0.08;
export const WALL_BEVEL = 0.06;
export const BEVEL_SEGMENTS = 2;

/**
 * Wall sinks into floor so aframe bevels interpenetrate at the void border.
 */
export const WALL_FLOOR_OVERLAP = 0.05;

/** Clearings per story wing. */
export const CLEARING_MIN = 3;
export const CLEARING_MAX = 5;

/**
 * Mid-room pillar pockets — disabled.
 * They extruded as tall floor prisms in the center of open rooms (plateau junk).
 */
export const PILLAR_POCKET_CHANCE = 0;
export const PILLAR_MIN_RX = 0.7;
export const PILLAR_MAX_RX = 1.4;

/** Hall half-width in cells (full walk = 2*half+1). */
export const HALL_HALF = 1;

/**
 * Bezier / winding lateral amplitude as fraction of chord.
 * Kept moderate so offset half-width never exceeds local curvature radius
 * (self-intersecting floors = "way off" ExtrudeGeometry verts).
 */
export const CURVE_AMP_MIN = 0.14;
export const CURVE_AMP_MAX = 0.32;
export const CURVE_MIN_CELLS = 8;

/**
 * Winding corridor bends (intermediate waypoints between mouths).
 * Short spans get fewer bends; long spans snake harder.
 */
export const WIND_BENDS_MIN = 1;
export const WIND_BENDS_MAX = 3;

/**
 * Minimum angular samples before arc-length densify.
 * Real density comes from perimeter / RIM_SAMPLE_STEP (dense floor curves).
 */
export const OUTLINE_SAMPLES = 64;
/** Oversample factor when converting math curve → arc-length rim. */
export const OUTLINE_OVERSAMPLE = 4;

/**
 * Ensure ≥N nearest cross-story ramps between adjacent story bands when
 * the global nearest graph left a band unlinked (rare with mixed plan).
 */
export const FORCE_STORY_RAMP = 1;

/** Max walk step along sloped pathway (meters) — body-safe. */
export const SLOPE_STEP_MAX = 2.4;

/** Salts for independent story wings (aframe-style). */
export const SALT_BASEMENT = 0x51a7_b001;
export const SALT_UPPER = 0x51a7_b002;
export const SALT_LINKS = 0x51a7_b003;

export const SURFACE_FLOOR = '#c4b8a8';
export const SURFACE_WALL = '#9a9084';
export const SURFACE_CLIFF = '#7a7066';
export const SURFACE_JOIN = '#b8ae9e';
