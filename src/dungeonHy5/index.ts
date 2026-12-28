export { generateHy5Dungeon } from './generate';
export type { GenOpts } from './generate';
export {
  generateHy5ShipDungeon,
  isHy5ShipMap,
  type Hy5ShipMap,
} from './ship';
export { hy5ToDungeonMap } from './toDungeonMap';
export { buildUnifiedHy5Mesh, resolveTHREE } from './mesh/build';
export type { Hy5Dungeon, Pt, Room, StoryBand } from './types';
export {
  dungeonWorldFns,
  isCorridor,
  isOpen,
  isSloped,
} from './types';
export {
  applySinglePathGeometry,
  buildCorridorPath,
  corridorFloorYAt,
  endpointFloorYs,
  snapCorridorEndpointYs,
} from './path';
export { pointInPoly } from './geom2';
export {
  buildFloorDeck,
  deckEdgeTouchesVoid,
  wallDropFromDeck,
  wallHeightUnderDeck,
} from './floorDeck';
export type { FloorDeck, FloorSurf, DeckEdge } from './floorDeck';
export { hy5WallStats, buildHy5Walls } from './mesh/walls';
export { buildHy5Floors } from './mesh/floors';
export {
  buildInteriorMask,
  clipWallGeometryToMask,
  clipPointToJoinBand,
} from './mesh/interiorMask';
export { mountHy5Scene, hy5Focus, hy5StatusLine } from './present';
export {
  CELL_SIZE,
  COPLANAR_JOIN_M,
  CORRIDOR_Y_HW_SLACK,
  CORRIDOR_Y_INFLATE_M,
  CORRIDOR_Y_SAMPLE_HW,
  DOOR_HEIGHT_M,
  DOOR_WIDTH_M,
  ENDCAP_SEMI_SEGMENTS,
  HY5_JOIN_PARABOLA_SEGMENTS,
  HY5_LOFT_WIDTH_SAMPLES,
  HY5_WORLD_SCALE,
  HY5_XZ_SCALE,
  HY5_Y_SCALE,
  MAX_SEAL_ARC_M,
  MIN_EDGE_M,
  SEGMENT_M,
  SEGMENT_WORLD_M,
  STORY_RISE,
  VOID_PROBE_M,
  WALL_DEFAULT_H,
  WALL_VERT_EPS_M,
} from './config';
export { applyHy5WorldScale } from './scale';
