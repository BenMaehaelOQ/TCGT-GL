/** Grid dungeon constants — parity with prototype footprint. */
export const CELL_SIZE = 2.4;
export const FLOOR_STEP = 1.0;
export const GRID_W = 52;
export const GRID_H = 41;
export const HALF_W = (GRID_W * CELL_SIZE) / 2;
export const HALF_D = (GRID_H * CELL_SIZE) / 2;
export const WALL_HEIGHT = 3.6;

/** Vertical terrace defaults (see VERTICAL_DUNGEON_SPEC.md). */
export const STORY_COUNT_MIN = 2;
export const STORY_COUNT_MAX = 3;
/** World Y between story levels — jump apex ≈ 3m, so one story is jumpable. */
export const STORY_RISE = 3.0;
/** Cells used to climb one story (step height = STORY_RISE / STAIR_CELLS). */
export const STAIR_CELLS = 4;
/**
 * Max continuous floor / walk slope (degrees). Adjacent walk cells may connect
 * freely as long as rise/run stays ≤ this (45° ⇒ |ΔY| ≤ CELL_SIZE per step).
 */
export const MAX_FLOOR_SLOPE_DEG = 45;
/**
 * Max |ΔY| between 4-adjacent walk cells on a continuous surface.
 * = CELL_SIZE * tan(MAX_FLOOR_SLOPE_DEG). Feet, mesh, and gen share this.
 */
export const MAX_WALK_STEP_UP =
  CELL_SIZE * Math.tan((MAX_FLOOR_SLOPE_DEG * Math.PI) / 180);
/**
 * Same value as MAX_WALK_STEP_UP — slope continuity / cliff threshold for mesh.
 */
export const SLOPE_STEP_MAX = MAX_WALK_STEP_UP;
/**
 * Intentional drop / cliff — strictly above continuous slope budget so story
 * gaps (~STORY_RISE) stay plateaus + skirts, not fake 45° ramps.
 */
export const DROP_MIN = Math.max(SLOPE_STEP_MAX + 0.15, STORY_RISE - 0.45);
/**
 * Outlier pad delta (above continuous budget) for intentional height breaks.
 */
export const HEIGHT_OUTLIER_DELTA = DROP_MIN;
/** Drops beyond this are avoided in generation (v1 soft-land). */
export const JUMP_DOWN_SAFE_MAX = 4.0;
/**
 * Chance to attempt multi-story assignment. Product default is 1 (always).
 * Kept as a test knob — generator re-terraces until ≥2 stories either way.
 */
export const MULTI_STORY_CHANCE = 1;
/** Given multi-story, chance the map uses 3 stories instead of 2. */
export const THIRD_STORY_CHANCE = 0.5;
/** Max story/vertical re-rolls on a fixed 2D layout. */
export const VERTICAL_REROLL_MAX = 16;
/** Minimum drop edges required for multi-story validation (report only). */
export const MIN_DROP_EDGES = 3;

// —— mapGen / lattice footprint knobs (shared contract) ——
/** Min clearing diameter in cells (≥ 7 → ≥ 16.8 m). */
export const CLEARING_MIN = 7;
/** Min hallway flat walk width in cells (≥ 2 → ≥ 4.8 m). */
export const HALLWAY_FLAT_MIN = 2;
/** Fighter height for clearance math (m). */
export const PLAYER_HEIGHT_M = 1.7;
/** Soft curve ribbon span used by lattice rims (cells). */
export const CURVE_SPAN_CELLS = 3;
/** Ellipse rim band thickness as fraction of radius (lattice docking). */
export const ELLIPSE_RIM_INNER = 0.72;

/** Discrete slope grades for grade-blender ramps (°). */
export const SLOPE_GRADES_DEG = [0, 15, 30, 45, 60] as const;
export type SlopeGradeDeg = (typeof SLOPE_GRADES_DEG)[number];

/** Cave terrace index (below surface story 0). */
export const CAVE_STORY = -1;

/**
 * Cave floor Y for story band (cave 0 = one STORY_RISE under surface).
 * Open multi-level product — not roofed basements.
 */
export function caveFloorY(band = 0): number {
  return -STORY_RISE * (1 + Math.max(0, band | 0));
}

/** Story index from world Y (caves → CAVE_STORY). */
export function storyFromHeight(y: number, rise = STORY_RISE): number {
  if (y < -0.5 * rise) return CAVE_STORY;
  return Math.max(0, Math.round(y / Math.max(1e-6, rise)));
}

/** World ΔY per cell step at a discrete grade (run = CELL_SIZE). */
export function slopeGradeRise(deg: number): number {
  if (!(deg > 0)) return 0;
  return Math.tan((deg * Math.PI) / 180) * CELL_SIZE;
}

/** Snap continuous rise/run to nearest discrete grade. */
export function snapSlopeGrade(riseM: number, steps: number): SlopeGradeDeg {
  const run = Math.max(1, steps) * CELL_SIZE;
  const tan = Math.abs(riseM) / Math.max(1e-6, run);
  const deg = (Math.atan(tan) * 180) / Math.PI;
  let best: SlopeGradeDeg = 0;
  let bestD = Infinity;
  for (const g of SLOPE_GRADES_DEG) {
    const d = Math.abs(g - deg);
    if (d < bestD) {
      bestD = d;
      best = g;
    }
  }
  // Prefer a non-zero grade when there is real rise
  if (Math.abs(riseM) > 0.15 && best === 0) return 15;
  return best;
}

/** Axis-aligned ellipse test (cell centers). */
export function insideEllipse(
  gx: number,
  gz: number,
  cx: number,
  cz: number,
  rx: number,
  rz: number
): boolean {
  const dx = (gx + 0.5 - cx) / Math.max(1e-6, rx);
  const dz = (gz + 0.5 - cz) / Math.max(1e-6, rz);
  return dx * dx + dz * dz <= 1;
}

/** Squared ellipse radius factor at cell (for rim ranking). */
export function ellipseRadius2(
  gx: number,
  gz: number,
  cx: number,
  cz: number,
  rx: number,
  rz: number
): number {
  const dx = (gx + 0.5 - cx) / Math.max(1e-6, rx);
  const dz = (gz + 0.5 - cz) / Math.max(1e-6, rz);
  return dx * dx + dz * dz;
}

/**
 * Cell on ellipse rim facing a target point (for hall docking).
 */
export function ellipseRimCell(
  cx: number,
  cz: number,
  rx: number,
  rz: number,
  tx: number,
  tz: number
): { gx: number; gz: number } {
  const dx = tx - cx;
  const dz = tz - cz;
  const len = Math.hypot(dx, dz) || 1;
  const ux = dx / len;
  const uz = dz / len;
  // Intersection of ray with ellipse boundary (approx via unit circle scale)
  const gx = Math.round(cx + ux * rx * ELLIPSE_RIM_INNER);
  const gz = Math.round(cz + uz * rz * ELLIPSE_RIM_INNER);
  return {
    gx: Math.max(1, Math.min(GRID_W - 2, gx)),
    gz: Math.max(1, Math.min(GRID_H - 2, gz)),
  };
}

export const Tile = {
  Wall: 0,
  Hall: 1,
  Room: 2,
  Pillar: 3,
  Water: 4,
  Fire: 5,
  Ritual: 6,
  Void: 7,
  Stair: 8,
  Slope: 9,
} as const;

export type TileId = (typeof Tile)[keyof typeof Tile];

/**
 * Room kinds:
 * - Legacy layout: hall / chamber / alcove / vault / shrine
 * - mapGen ship: clearing / cave / hallway / entrance
 * - tunnel: @deprecated — never generate (see vault/Agent-Shared/no-tunnels.md)
 */
export type RoomKind =
  | 'hall'
  | 'chamber'
  | 'alcove'
  | 'vault'
  | 'shrine'
  | 'clearing'
  | 'cave'
  | 'hallway'
  | 'entrance'
  /** @deprecated dead product — do not generate */
  | 'tunnel';

export interface Room {
  id: number;
  x: number;
  z: number;
  w: number;
  h: number;
  cx: number;
  cz: number;
  kind: RoomKind;
  /** Discrete floor index 0..storyCount-1 (or CAVE_STORY for caves). */
  story: number;
  /** mapGen: open top vs solid roof (product: always open). */
  roofed?: boolean;
  /** mapGen hallway: endpoint vertex / edge ids. */
  links?: number[];
  /** mapGen hallway: discrete grade label. */
  gradeDeg?: number;
  /** mapGen hallway: flat walk width in cells. */
  flatWidth?: number;
  /** mapGen hallway: sampled centerline cells. */
  edgePath?: { gx: number; gz: number }[];
}

export type ConnectorKind = 'stair' | 'slope' | 'drop';

export interface VerticalConnector {
  kind: ConnectorKind;
  from: { gx: number; gz: number; story: number };
  to: { gx: number; gz: number; story: number };
  /** Stair/slope: ordered cells low → high. */
  path?: { gx: number; gz: number }[];
  /** Drop: upper cell facing lower neighbor. */
  dropEdge?: { fromGx: number; fromGz: number; toGx: number; toGz: number };
}

export interface DungeonMap {
  seed: number;
  width: number;
  height: number;
  tiles: Uint8Array;
  floorHeights: Float32Array;
  /**
   * Solid terrain base under elevated walk cells (presentation mass).
   * Optional — mesh derives a fallback when missing. Nav uses floorHeights only.
   * `supportHeights[i] < floorHeights[i]` → closed plateau shell under the pad.
   */
  supportHeights?: Float32Array;
  rooms: Room[];
  waterCenter: { x: number; y: number; z: number };
  fireCenter: { x: number; y: number; z: number };
  playerSpawn: { x: number; y: number; z: number };
  opponentSpawn: { x: number; y: number; z: number };
  playerFacing: number;
  opponentFacing: number;
  ritualSites: { x: number; y: number; z: number }[];
  walkableCount: number;
  /** Terrace story count (product ships ≥2). */
  storyCount: number;
  /** World Y rise per story index. */
  storyRise: number;
  /** Stairs, slopes, drop ledges for debug / chart glyphs. */
  connectors: VerticalConnector[];
  /**
   * Legacy chart alias: true when a cave layer exists.
   * Prefer room kinds / storyFromHeight for new code.
   */
  hasBasement?: boolean;
}

export function cellIndex(gx: number, gz: number, w = GRID_W): number {
  return gz * w + gx;
}

export function inInnerBounds(gx: number, gz: number): boolean {
  return gx >= 1 && gx < GRID_W - 1 && gz >= 1 && gz < GRID_H - 1;
}

export function gridToWorld(
  gx: number,
  gz: number,
  y = 0
): { x: number; y: number; z: number } {
  return {
    x: -HALF_W + (gx + 0.5) * CELL_SIZE,
    y,
    z: -HALF_D + (gz + 0.5) * CELL_SIZE,
  };
}

export function worldToGrid(x: number, z: number): { gx: number; gz: number } {
  return {
    gx: Math.floor((x + HALF_W) / CELL_SIZE),
    gz: Math.floor((z + HALF_D) / CELL_SIZE),
  };
}

export function isBlockingTile(t: TileId): boolean {
  return t === Tile.Wall || t === Tile.Pillar || t === Tile.Void;
}

export function isWalkableTile(t: TileId): boolean {
  return !isBlockingTile(t);
}
