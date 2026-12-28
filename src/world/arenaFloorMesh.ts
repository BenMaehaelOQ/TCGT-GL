/**
 * Walk floor presentation.
 *
 * Production: pads live on arena-shell-wall via appendWalkPadFloorToShell.
 * This module re-exports the standalone/test builder.
 */
export {
  buildEasementFloor,
  buildContinuousFloor,
  appendWalkPadFloorToShell,
  appendInsetFloorToShell,
  type FloorMeshBuild,
} from './easementFloorMesh';

/** Re-export — canonical def lives next to JOIN_RUN. */
export { FLOOR_SHELL_CLIP } from './shellJoin';
