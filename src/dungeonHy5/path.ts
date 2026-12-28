/**
 * Thin barrel — keeps `from './path'` / `from '../path'` working after the
 * split into `path/` modules. Prefer importing from here or `path/index`.
 */
export type { PathStation, CorridorPath } from './path/types';
export {
  sliceGradeStations,
  outlineFromStations,
} from './path/spine';
export {
  densifyModeForCorridor,
  endpointFloorYs,
  snapCorridorEndpointYs,
  buildCorridorPath,
  applySinglePathGeometry,
} from './path/build';
export { snapFreeRimsPastOutlines } from './path/freeRim';
export { corridorFloorYAt } from './path/sample';
