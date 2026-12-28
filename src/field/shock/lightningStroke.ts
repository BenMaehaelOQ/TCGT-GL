/**
 * Electric crackle language — public entry for field VFX.
 *
 * Layout (seams by lifetime, not LOC):
 *   strokeCore     — place segment, radii, materials
 *   crackleCharge  — ground + shell live rebuild pools
 *   crackleBolts   — one-shot polylines, arcs, hex streams
 */
export {
  CRACKLE_R,
  FLASH_R,
  FORK_R,
  SHARED_GEO,
  type BoltPoint,
  makeSegMat,
  placeStrokeSeg,
} from './strokeCore';
export {
  buildGroundCrackleEdges,
  spawnGroundCrackleCharge,
  spawnPoolRimCrackle,
  spawnShellCrackleCharge,
} from './crackleCharge';
export {
  spawnCracklePolyline,
  buildArcPoints,
  hexStrikeLandings,
  spawnHexCloudStrikes,
  spawnGroundToTargetArcs,
  spawnArcCrackleBolt,
} from './crackleBolts';
