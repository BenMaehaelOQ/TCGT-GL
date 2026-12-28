export { generateHy3Dungeon, type GenOpts } from './generate';
export type { Hy3Dungeon, Pt, Room, StoryBand } from './types';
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
  minPathCellsForRise,
  minRunMeters,
  polylineLength,
} from './slope';
export { mountHy3Scene, hy3Focus, hy3StatusLine } from './present';
export {
  buildUnifiedHy3Mesh,
  mountUnifiedHy3Mesh,
} from './mesh/build';
export { slopedCorridorMouthMaskCount } from './mesh/walls';
