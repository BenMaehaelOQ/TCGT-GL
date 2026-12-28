/**
 * Hybrid arena types — freeform plan geometry + multi-story stack.
 * No rect modules. No square extrudes.
 */
import type { RoomShape } from '../world/mapGen/roomShapes';
import type { StoryBand } from '../aframeDungeon/types';

export type { StoryBand, RoomShape };

/** World XZ point (meters). */
export type Pt = { x: number; z: number };

/** World XYZ sample (meters). */
export type Pt3 = { x: number; y: number; z: number };

/** Grid cell. */
export type Cell = { gx: number; gz: number };

/**
 * Everything is a room. One corridor/walkway kind: `corridor` room with the
 * same densified rim + ExtrudeGeometry floor/wall/join meld as open pads.
 */
export type ClearingKind = 'clearing' | 'cave' | 'corridor' | 'pillar';

/**
 * Organic room. One outline — wall-rate densified — drives floor slab,
 * walls, and 5u joins (door gaps only). No second pathway geometry.
 */
export type HybridClearing = {
  id: number;
  kind: ClearingKind;
  story: StoryBand;
  /** Grid center. */
  cx: number;
  cz: number;
  /** Half-extents in cells (local, before tilt). */
  rx: number;
  rz: number;
  /**
   * Plan rotation (radians). Corridor rooms tilt along the link axis;
   * open clearings use 0.
   */
  rot: number;
  shape: RoomShape;
  /**
   * Floor top Y (world) at spine A / room seat.
   * Flat rooms: whole pad at y. Sloped corridors: y at linkA mouth.
   * Slab hangs below: mid = y − FLOOR_H/2. Walls seat at local floor top − overlap.
   */
  y: number;
  /**
   * Floor top Y at spine B when this corridor room slopes between floors.
   * Undefined = flat at `y`. Set by makeCorridorRoom when pads differ in Y.
   */
  yEnd?: number;
  /**
   * Dense room rim (world XZ, CCW) at RIM_SAMPLE_STEP.
   * Floor ExtrudeGeometry, wall panels, and join melds share these verts.
   */
  outline: Pt[];
  /** Nested pillar pockets (only on clearings/caves). */
  pillars: HybridClearing[];
  /** Corridor links to open rooms (kind === 'corridor'). */
  linkA?: number;
  linkB?: number;
  /**
   * Corridor spine in grid cells (kind === 'corridor' only).
   * Builds the room outline — not a second mesh path.
   * Floor/wall Y samples along this spine when yEnd is set.
   *
   * Prefer `waypoints` (winding polyline mouth→mouth). Legacy quadratic
   * Bezier uses (ax,az)→(cx,cz)→(bx,bz) when waypoints are absent.
   */
  spine?: {
    ax: number;
    az: number;
    bx: number;
    bz: number;
    /** Hint control / path centroid (doors, legacy Bezier). */
    cx: number;
    cz: number;
    halfW: number;
    /**
     * Grid-cell waypoints from mouth A to mouth B (includes ends).
     * Multi-bend winding path to the linked room.
     */
    waypoints?: { x: number; z: number }[];
  };
};

/** @deprecated boxy floor masses removed — rooms only */
export type HybridFloor = {
  id: number;
  story: StoryBand;
  y: number;
  outline: Pt[];
  clearingIds: number[];
};

/** @deprecated empty — pathways are corridor rooms; keep type for stats shape. */
export type CorridorKind = 'flat' | 'ramp' | 'jump' | 'cliff';
export type HybridCorridor = {
  id: number;
  kind: CorridorKind;
  a: number;
  b: number;
  storyA: StoryBand;
  storyB: StoryBand;
  centerline: Pt3[];
  halfWidth: number;
  outline: Pt[];
  yMean: number;
  yMin: number;
  yMax: number;
};
export type HybridDoor = {
  id: number;
  corridorId: number;
  clearingId: number;
  x: number;
  z: number;
  y: number;
  halfWidth: number;
  outX: number;
  outZ: number;
  left: Pt;
  right: Pt;
};

/**
 * Freeform wall path on a story exterior or hall side.
 * yBot seats on floor top (see seating.ts); open paths at doors.
 */
export type HybridWallPath = {
  id: number;
  story: StoryBand;
  /** Open or closed freeform plan polyline (world XZ). */
  path: Pt[];
  closed: boolean;
  /**
   * Wall bottom Y — seats on floor top minus WALL_FLOOR_OVERLAP.
   * Join melds use floorTop = yBot + WALL_FLOOR_OVERLAP.
   */
  yBot: number;
  /** Wall top Y after multi-story resolve. */
  yTop: number;
  /** Floor top Y this wall is aligned to (for joins). */
  floorTopY: number;
  /** Section: normal wall vs freefall cliff face. */
  section: 'wall' | 'cliff';
  /** Inward horizontal normal hint (into solid / walk). */
  intoX: number;
  intoZ: number;
  /** Optional door ids that opened this run. */
  doorIds?: number[];
};

export type HybridDungeon = {
  seed: number;
  width: number;
  height: number;
  cellSize: number;
  stories: StoryBand[];
  /** Floor top Y per story band. */
  storyY: Partial<Record<StoryBand, number>>;
  /** All rooms (clearings, caves, stretched corridor rooms, pillars). */
  clearings: HybridClearing[];
  /** Empty — boxy floor masses removed; rooms are the mesh source. */
  floors: HybridFloor[];
  /** Empty — walkways are `clearings` with `kind: 'corridor'` (flat or yEnd slope). */
  corridors: HybridCorridor[];
  doors: HybridDoor[];
  walls: HybridWallPath[];
  meta: string;
  stats: {
    clearingCount: number;
    roomCount: number;
    corridorRoomCount: number;
    pillarCount: number;
    floorCount: number;
    corridorCount: number;
    rampCount: number;
    cliffCount: number;
    doorCount: number;
    wallPathCount: number;
  };
};

export function storyFloorY(
  d: Pick<HybridDungeon, 'storyY'>,
  story: StoryBand
): number {
  return d.storyY[story] ?? 0;
}

export function worldX(width: number, cellSize: number, gx: number): number {
  return (gx - width * 0.5 + 0.5) * cellSize;
}

export function worldZ(height: number, cellSize: number, gz: number): number {
  return (gz - height * 0.5 + 0.5) * cellSize;
}
