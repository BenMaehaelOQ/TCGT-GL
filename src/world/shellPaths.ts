/**
 * Free-form wall + pathway placement → dual wall-skirt shell.
 * Contract: vault/Project/shell-contract-v0.21.md
 *
 * Pipeline: lips → free-plan → resolve → finalize once → extrude
 * Split (review #8): shellLayout · shellResolve · shellMorph · shellFloorLips
 */
import * as THREE from 'three';
import { type DungeonMap } from './dungeonTypes';
import { isClosedPlanPath } from './freePlanPath';
import { makeShellBucket, type ShellBucket } from './shellMesh';
import { deriveSupportHeightsFromTiles } from './mapGen/support';
import { extrudeShell, type ShellColumn } from './shellExtrude';
import {
  wallPanelsFromColumnPaths,
  type WallPanel,
} from './wallPanels';
import {
  buildWallFreePlanPaths,
  collectWallRawEdges,
  CLIFF_WALL_BLEND_STEPS,
} from './shellLayout';
import { resolveWallSkirtColumns } from './shellResolve';
import {
  densifyShellColumnsAtPlanCurves,
  bridgeOpenCliffEndsToNeighbors,
  softenCliffEndsTowardWalls,
} from './shellMorph';
import {
  floorBRingsFromColumnPaths,
  setLastShellLipBake,
  type FloorBRing,
} from './shellFloorLips';
import {
  rootWallsBesideCliffs,
  rootWallsBesideCliffsGlobal,
  unifyPathRingCounts,
  wallRootFreefallRings as _wallRootFreefallRings,
  wallFlatFaceRings as _wallFlatFaceRings,
} from './shellWallRoots';
import {
  snapCliffFarFacesToSurroundings,
  snapCoLocatedSkirtColumns,
} from './shellSnap';

export {
  WALL_SUBDIV,
  shellMinDualRise,
  isMapEdgeCell,
  isOuterRimWallCell,
  CLIFF_WALL_BLEND_STEPS,
  CLIFF_WALL_BLEND_STEPS_MIN,
  cliffWallBlendStepsFor,
  collectWallRawEdges,
  buildWallFreePlanPolylines,
  buildWallFreePlanPaths,
  nearestPlacementEdge,
  collectOuterRimEdges,
  buildOuterRimFreePlanPaths,
  type ShellPlacementEdge,
  type WallFreePlanPath,
} from './shellLayout';

export {
  resolveWallSkirtColumns,
  resolveOuterRimColumns,
} from './shellResolve';

export {
  planTurnStrength,
  walkSideConcaveStrength,
  densifyShellColumnsAtPlanCurves,
  densifyWallColumnsAtConcavePeaks,
  bridgeOpenCliffEndsToNeighbors,
  softenCliffEndsTowardWalls,
} from './shellMorph';

export {
  collectFloorClipLips,
  collectFloorLoftLips,
  collectFloorBRings,
  collectFloorBRingsFromFreePlan,
  floorBRingsFromColumnPaths,
  floorClipLipsFromBRings,
  getLastShellLipBake,
  setLastShellLipBake,
  intoWalkFromColumn,
  decimatePlanPolyline,
  type FloorLipOpts,
  type FloorBRingPt,
  type FloorBRing,
} from './shellFloorLips';

export {
  WALL_ROOT_NEAR_CLIFF,
  wallRootFreefallRings,
  buildWallColumnRings,
  rootWallsBesideCliffs,
  rootWallsBesideCliffsGlobal,
  unifyPathRingCounts,
  wallHasDig,
} from './shellWallRoots';
export { wallFlatFaceRings as wallHeightFaceRings } from './shellWallRoots';
export { wallFlatFaceRingsN as wallHeightFaceRingsN } from './shellWallRoots';

/** @deprecated */
export function wallHeightFaceRingsRooted(
  oYLow: number,
  oYHigh: number,
  _wallH?: number
): { ys: number[]; vs: number[]; joinA: number } {
  if (oYHigh - oYLow > 0.12) {
    const wr = _wallRootFreefallRings(oYLow, oYHigh);
    return { ys: wr.ys, vs: wr.vs, joinA: wr.joinHighRing };
  }
  return _wallFlatFaceRings(oYHigh);
}

export {
  SKIRT_SNAP_EPS,
  adaptiveCliffSnapDist,
  adaptiveFloorWallSnapR,
  cellRampFactor,
  snapCliffFarFacesToSurroundings,
  snapCoLocatedSkirtColumns,
} from './shellSnap';

export {
  FACE_INSET,
  PLAN_B_MIN_SEG,
  PLAN_CHAIKIN_ITERS,
  PLAN_COLLINEAR_COS,
  PLAN_MIN_SEG,
  PLAN_MIN_TURN_R,
  PLAN_MIN_WAVELENGTH,
  PLAN_PANEL_LEN,
  PLAN_RDP_EPS,
  PLAN_VW_AREA,
  WALL_PANEL_TRI_BUDGET,
  buildFreePlanPanels,
  chaikinSmooth,
  enforceMinTurnRadius,
  freePlanCurvePanels,
  freePlanDiagonals,
  freePlanFacetPanels,
  freePlanSpine,
  maxLateralOffset,
  mergeCollinear,
  panelSpacingForLength,
  planTurnAngle,
  polylineLength,
  ramerDouglasPeucker,
  resamplePolyline,
  subdividePolylineEdges,
  turnRadiusAt,
  visvalingamWhyatt,
} from './freePlanPath';

export type { FloorClipLip } from './shellFloorClip';
export {
  freePlanFloorClipPoint,
  freePlanFloorNearestLip,
  freePlanFloorSignedDist,
} from './shellFloorClip';
export {
  classifyLip,
  isPathwayDropHeights,
  minDualRise,
  type LipClass,
  type LipKind,
  type LipSample,
} from './shellClassify';
export type { WallPanel } from './wallPanels';
export { wallPanelsFromColumnPaths } from './wallPanels';

// Bishop frames + horizontal solid extrude (review #8)
export {
  gravityAwareFrames,
  parallelTransportFrames,
  intoWalkXZFromFrame,
  minFrameUprightness,
  type PathFrame,
  type Vec3,
} from './shellFrames';
export {
  extrudePlanSolid,
  extrudeHorizontalWallRibbon,
  type SolidBevelOpts,
} from './shellSolidExtrude';

export interface WallLoopBuild {
  mesh: THREE.Mesh | null;
  cellIndices: number[];
  geometry: THREE.BufferGeometry | null;
}

export type ShellExtrudeBuckets = {
  wall: ShellBucket;
  cliff: ShellBucket;
};

export type ShellWallBake = {
  seed: number;
  pathCols: ShellColumn[][];
  pathClosed: boolean[];
  panels: WallPanel[];
  /** Curtain B from finalized columns — lips use this, not free-plan rebuild. */
  bRings: FloorBRing[];
  cellIndices: number[];
};

export function finalizeShellColumnPaths(
  pathCols: ShellColumn[][],
  pathClosed: boolean[]
): void {
  for (let pi = 0; pi < pathCols.length; pi++) {
    pathCols[pi] = densifyShellColumnsAtPlanCurves(
      pathCols[pi]!,
      pathClosed[pi]!
    );
  }
  snapCoLocatedSkirtColumns(pathCols);
  bridgeOpenCliffEndsToNeighbors(pathCols, pathClosed);
  for (let pi = 0; pi < pathCols.length; pi++) {
    pathCols[pi] = softenCliffEndsTowardWalls(
      pathCols[pi]!,
      CLIFF_WALL_BLEND_STEPS
    );
    pathCols[pi] = rootWallsBesideCliffs(pathCols[pi]!);
  }
  rootWallsBesideCliffsGlobal(pathCols);
  snapCoLocatedSkirtColumns(pathCols);
  snapCliffFarFacesToSurroundings(pathCols, pathClosed);
  snapCoLocatedSkirtColumns(pathCols);
  for (let pi = 0; pi < pathCols.length; pi++) {
    pathCols[pi] = unifyPathRingCounts(pathCols[pi]!);
  }
}

export function bakeShellWallColumns(dungeon: DungeonMap): ShellWallBake {
  const support =
    dungeon.supportHeights ??
    deriveSupportHeightsFromTiles(
      dungeon.tiles,
      dungeon.floorHeights,
      dungeon.width,
      dungeon.height
    );
  const { raw, cellSet } = collectWallRawEdges(dungeon);
  const paths = buildWallFreePlanPaths(dungeon);

  const pathCols: ShellColumn[][] = [];
  const pathClosed: boolean[] = [];
  for (const path of paths) {
    const closed = isClosedPlanPath(path.panels);
    pathCols.push(
      resolveWallSkirtColumns(
        dungeon,
        support,
        raw,
        path.panels,
        path.hintNx,
        path.hintNz
      )
    );
    pathClosed.push(closed);
  }

  finalizeShellColumnPaths(pathCols, pathClosed);
  const panels = wallPanelsFromColumnPaths(pathCols, pathClosed);
  const bRings = floorBRingsFromColumnPaths(pathCols, pathClosed);
  const bake: ShellWallBake = {
    seed: dungeon.seed,
    pathCols,
    pathClosed,
    panels,
    bRings,
    cellIndices: [...cellSet],
  };
  // Lips + walk-expand read this so they don't re-sample free-plan (review #8)
  setLastShellLipBake({
    seed: bake.seed,
    pathCols: bake.pathCols,
    pathClosed: bake.pathClosed,
    bRings: bake.bRings,
  });
  return bake;
}

export function extrudeAlongWallFreePlan(
  dungeon: DungeonMap,
  buckets: ShellBucket | ShellExtrudeBuckets
): { pathCount: number; cellIndices: number[]; panels: WallPanel[] } {
  const wallBucket =
    'wall' in buckets && 'cliff' in buckets
      ? buckets.wall
      : (buckets as ShellBucket);
  const cliffBucket =
    'wall' in buckets && 'cliff' in buckets
      ? buckets.cliff
      : (buckets as ShellBucket);

  const bake = bakeShellWallColumns(dungeon);
  const { pathCols, pathClosed, panels, cellIndices } = bake;

  const dual =
    wallBucket !== cliffBucket
      ? { wall: wallBucket, cliff: cliffBucket }
      : wallBucket;
  let pathCount = 0;
  for (let pi = 0; pi < pathCols.length; pi++) {
    const columns = pathCols[pi]!;
    if (columns.length < 2) continue;
    extrudeShell(dual, {
      dungeon,
      columns,
      closed: pathClosed[pi]!,
    });
    pathCount++;
  }

  return { pathCount, cellIndices, panels };
}

/** @deprecated name — use extrudeAlongWallFreePlan */
export function extrudeRimShells(
  dungeon: DungeonMap,
  bucket: ShellBucket
): { cellIndices: number[]; pathCount: number } {
  const r = extrudeAlongWallFreePlan(dungeon, bucket);
  return { cellIndices: r.cellIndices, pathCount: r.pathCount };
}

/** @deprecated */
export function extrudeFloorCurlAlongWallPath(
  dungeon: DungeonMap,
  bucket: ShellBucket
): { pathCount: number } {
  return { pathCount: extrudeAlongWallFreePlan(dungeon, bucket).pathCount };
}

export function buildWallLoopMesh(
  dungeon: DungeonMap,
  wallMaterial: THREE.Material
): WallLoopBuild {
  const bucket = makeShellBucket();
  const { cellIndices, pathCount } = extrudeAlongWallFreePlan(dungeon, bucket);
  void pathCount;
  if (!bucket.indices.length) {
    return { mesh: null, cellIndices, geometry: null };
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(bucket.positions, 3)
  );
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(bucket.uvs, 2));
  geo.setIndex(bucket.indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  const mesh = new THREE.Mesh(geo, wallMaterial);
  mesh.name = 'arena-shell';
  mesh.userData.occluder = 'wall';
  mesh.userData.cellIndices = cellIndices;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return { mesh, cellIndices, geometry: geo };
}
