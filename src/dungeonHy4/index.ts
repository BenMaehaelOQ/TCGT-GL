export { generateHy4Dungeon, type GenOpts } from './generate';
export type { Hy4Dungeon, Pt, Room, StoryBand } from './types';
export {
  CELL_SIZE,
  FLOOR_WALL_JOIN,
  JOIN_PARABOLA_SEGMENTS,
  MAX_WALK_SLOPE_DEG,
  RIM_SAMPLE_STEP,
  STORY_RISE,
} from './config';
export {
  corridorPlanRunMeters,
  gradeDegrees,
  gradeWithinBudget,
  maxKappaForFullWidthMeters,
  maxKappaForHalfWidthMeters,
  maxLateralAmpCells,
  minPathCellsForRise,
  minRunMeters,
  minTurnRadiusCells,
  minTurnRadiusMeters,
  pathClears3m,
  pathSelfClearsCells,
  pathSelfClearsMeters,
  pathSingleCurvatureSign,
  pathXzClearsCells,
  pathXzClearsMeters,
  polylineLength,
  ribbonSelfClearMeters,
  SLOPE_CLEARANCE_M,
  SLOPE_HALF_WIDTH_M,
  SLOPE_WIDTH_M,
} from './slope';
export {
  buildSlopeWaypoints,
  drawSlopeBody,
  exteriorDistToRoomCells,
  freeOuterRimSamples,
  hasYNeighborGeometry,
  pathClearsWalkableVoid,
  pointInRoomEllipse,
  roomRimToward,
  roomRimPastBorder,
  sampleStraightSlopePath,
  slopeSpiralControls,
  CORRIDOR_TAIL_PAST_RIM_M,
  OPEN_BLOB_MAX_SCALE,
  SLOPE_FLAT_TAIL_CELLS,
  SLOPE_HALF_WIDTH_CELLS,
} from './corridors';
export { mountHy4Scene, hy4Focus, hy4StatusLine } from './present';
export {
  buildUnifiedHy4Mesh,
  mountUnifiedHy4Mesh,
} from './mesh/build';
export {
  buildFloorSurfaces,
  collectStoppedWallStats,
  hasXzVoidNeighbor,
  nearSelfCrossCenterline,
  segmentTouchesVoid,
  slopedCorridorMouthMaskCount,
  storyBandForFloorY,
  VOID_LOOK_UP_M,
  yOverlapsSurface,
} from './mesh/walls';
