/**
 * Every corridor is the same object:
 *
 *   center ──tail──▶ freeRim ── free run (wind L/R) ──▶ freeRim ──tail──▶ center
 *
 * Same densify, stations, outline, walls for all of them.
 * Story-spanning = free run has constant rise-over-run (like a spiral stair,
 * but the plan turns left/right instead of circling). Flat same-story = free
 * run at constant Y. Floor is always level across width: Y = y(s) only.
 */

export type { PathStation, CorridorPath } from './types';
export {
  sliceGradeStations,
  outlineFromStations,
} from './spine';
export {
  densifyModeForCorridor,
  endpointFloorYs,
  snapCorridorEndpointYs,
  buildCorridorPath,
  applySinglePathGeometry,
} from './build';
export { snapFreeRimsPastOutlines } from './freeRim';
export { corridorFloorYAt } from './sample';
