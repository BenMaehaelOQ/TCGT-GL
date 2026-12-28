/**
 * mapGen — clearings on height bands, shifted in plan, linked by flat halls or ramps.
 *
 *   place → connect → stamp → DungeonMap
 */
export type {
  Clearing,
  ClearingKind,
  HeightBand,
  Link,
  LinkKind,
  MapGraph,
  RoomShape,
} from './types';

export {
  BAND_Y,
  bandToY,
  CLEARING_COUNT_MAX,
  CLEARING_COUNT_MIN,
  CHORD_FRAC,
  FORCE_CLIFF_LEDGES,
  FORCE_JUMP_LEDGES,
  HALL_HALF,
} from './config';

export {
  fillSCurveHeights,
  heightAlongRun,
  minSamplesForWalkSCurve,
  sCurve01,
} from './heightProfile';

export { placeClearings } from './place';
export { connectClearings, makeCaveSurfaceLink } from './connect';
export { stampGraph } from './stamp';
export {
  computeSupportHeights,
  deriveSupportHeightsFromTiles,
  SUPPORT_MIN_THICKNESS,
} from './support';
export {
  CAVE_ENTRANCE_LOOP_MAX,
  CAVE_Y_MAX,
  caveEntranceOk,
  caveReachableFromSurface,
  countCaveEntranceSteps,
  ensureCaveEntrances,
  isHallMouthCell,
} from './caveEntrance';
export {
  CURVE_AMP_MAX,
  CURVE_AMP_MIN,
  curvedPathBetween,
  pathChordBulge,
  quadBezier,
} from './curvedPath';
export {
  buildGraph,
  generateMapGenDungeon,
  mapGenFootprintMeters,
} from './generate';

export { isMapGenPresentDungeon } from './present';

export {
  BASELINE,
  BASELINE_SEEDS,
  assertBaselineKnobs,
  assertTopologyBaseline,
  auditTopologyBaseline,
  countWalkable,
  type BaselineReport,
} from './baseline';
export {
  assertPresentationGeometry,
  auditPresentationGeometry,
  countDoubleLayeredWalls,
  countMissingFreefallLips,
  countWalkCentersCovered,
  type GeometryAudit,
} from './geometryAudit';

export { ROOM_SHAPES, insideRoomShape, pickRoomShape } from './roomShapes';

/** @deprecated aliases for tests that still name old pipeline stages */
export { buildGraph as generateTopology } from './generate';
export { generateMapGenDungeon as rasterShell } from './generate';
