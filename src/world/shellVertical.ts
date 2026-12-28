/**
 * Shell vertical helpers + test entrypoints.
 * Presentation extrusion is wall free-plan + skirt math in shellPaths
 * (`extrudeAlongWallFreePlan`). This module keeps height utilities / tests.
 */
import * as THREE from 'three';
import {
  CELL_SIZE,
  HALF_D,
  HALF_W,
  SLOPE_STEP_MAX,
  STORY_RISE,
  cellIndex,
  isWalkableTile,
  type DungeonMap,
  type TileId,
} from './dungeonTypes';
import { createCliffMaterial } from './biomeBlendMaterial';
import {
  FACE_INSET,
  PLAN_PANEL_LEN,
  PLAN_TAPER_LEN,
  isClosedPlanPath,
  pathTaperWeight,
  polylineLength,
} from './freePlanPath';
import {
  planCorner,
  planDistToSeg,
  type PlanEdge,
  type PlanPt,
} from './planEdges';
import {
  JOIN_POW,
  JOIN_RISE,
  JOIN_RUN,
  wallFloorMeshIntersectionY,
} from './shellJoin';
import { deriveSupportHeightsFromTiles } from './mapGen/support';
import type { MapPalette } from './mapPalette';
import { SHELL_U_PLAN, SHELL_V_Y, makeShellBucket } from './shellMesh';
import {
  shellFaceRings,
  type ShellColumn,
} from './shellExtrude';
import {
  buildWallFreePlanPaths,
  extrudeAlongWallFreePlan,
} from './shellPaths';

/** @deprecated use JOIN_* from shellJoin */
export { JOIN_RUN as CLIFF_JOIN_RUN, JOIN_RISE as CLIFF_JOIN_RISE, JOIN_POW as CLIFF_JOIN_POW };

export interface CliffMeshBuild {
  mesh: THREE.Mesh | null;
  triCount: number;
}

/** Free-plan panel path for one vertical-floor / cliff shell rim. */
export interface CliffPlanPath {
  /** Resampled plan points after spine + Chaikin (each consecutive pair = panel). */
  panels: PlanPt[];
  /** Weak orientation hint (chain mean). */
  hintNx: number;
  hintNz: number;
  /** Always height-drop / freefall free-plan (dual 1/1/u^5 section). */
  mode?: 'drop';
}

/**
 * Presentation mesh gate — same threshold continuous floor uses to refuse skirts.
 * (Jump apex is gameplay only; not used here.)
 */
export function cliffMinRise(): number {
  return SLOPE_STEP_MAX;
}

/** Same epsilon as arenaFloorMesh hard-drop early-out. */
export const CLIFF_RISE_EPS = 1e-4;

/** Target vertical spacing on the sheer face (drives fixed band count). */
export const CLIFF_FACE_STEP = CELL_SIZE * 0.18;

/**
 * Fixed vertical face bands between low A and high A weld rings.
 */
export const CLIFF_FACE_BANDS = Math.max(
  4,
  Math.ceil(STORY_RISE / CLIFF_FACE_STEP)
);

/** Same short-panel ideal as walls. */
export const CLIFF_PANEL_LEN = PLAN_PANEL_LEN;

/**
 * Grid lip edge with bound heights — free-plan panels bind to nearest edge
 * so curved lips never drop columns.
 *
 * drop       — walk → lower walk (rise ≥ SLOPE_STEP_MAX)
 * unwalkable — walk → solid / void / map edge (always dual 1×1 u⁵ mark)
 */
export type CliffRawEdge = PlanEdge & {
  yHi: number;
  yLo: number;
  lip: 'drop' | 'unwalkable';
};

/** Min vertical span for dual 1m easements + a short face. */
export function shellMinDualRise(): number {
  return 2 * JOIN_RISE + CLIFF_FACE_STEP * 0.5;
}

function walkHeight(
  dungeon: DungeonMap,
  gx: number,
  gz: number
): number | null {
  if (gx < 0 || gz < 0 || gx >= dungeon.width || gz >= dungeon.height) {
    return null;
  }
  const i = cellIndex(gx, gz, dungeon.width);
  if (!isWalkableTile(dungeon.tiles[i] as TileId)) return null;
  return dungeon.floorHeights[i] ?? 0;
}

function supportY(
  support: Float32Array,
  dungeon: DungeonMap,
  gx: number,
  gz: number,
  fallback: number
): number {
  if (gx < 0 || gz < 0 || gx >= dungeon.width || gz >= dungeon.height) {
    return fallback;
  }
  const s = support[cellIndex(gx, gz, dungeon.width)];
  return s != null && Number.isFinite(s) ? s : fallback;
}

/**
 * Height-drop edges only (walk→lower walk, or walk→void freefall).
 * Never walk→Wall — that interface is wall mesh / collision, not ice-wall cliffs.
 */
/**
 * Every presentation lip:
 * - walk → lower walk (hard drop ≥ slope budget)
 * - walk → any unwalkable (wall / pillar / void / OOB) with dual 1×1 u⁵ mark
 *
 * Unwalkable lips always get enough vertical span for in+out easements:
 *   yLo = min(support, yHi − shellMinDualRise())
 */
function collectCliffEdges(
  dungeon: DungeonMap,
  support: Float32Array
): CliffRawEdge[] {
  const minDrop = cliffMinRise() + CLIFF_RISE_EPS;
  const minShell = shellMinDualRise();
  const edges: CliffRawEdge[] = [];
  const w = dungeon.width;
  const h = dungeon.height;
  const sides: Array<{
    dx: number;
    dz: number;
    corners: (gx: number, gz: number) => [[number, number], [number, number]];
  }> = [
    {
      dx: 1,
      dz: 0,
      corners: (gx, gz) => [
        [gx + 1, gz],
        [gx + 1, gz + 1],
      ],
    },
    {
      dx: -1,
      dz: 0,
      corners: (gx, gz) => [
        [gx, gz + 1],
        [gx, gz],
      ],
    },
    {
      dx: 0,
      dz: 1,
      corners: (gx, gz) => [
        [gx + 1, gz + 1],
        [gx, gz + 1],
      ],
    },
    {
      dx: 0,
      dz: -1,
      corners: (gx, gz) => [
        [gx, gz],
        [gx + 1, gz],
      ],
    },
  ];

  for (let gz = 0; gz < h; gz++) {
    for (let gx = 0; gx < w; gx++) {
      const yHi = walkHeight(dungeon, gx, gz);
      if (yHi == null) continue;
      for (const { dx, dz, corners } of sides) {
        const ngx = gx + dx;
        const ngz = gz + dz;
        const yN = walkHeight(dungeon, ngx, ngz);
        let yLo: number;
        let lip: 'drop' | 'unwalkable';
        if (yN != null) {
          // Walk → lower walk: terrace / ledge only above continuous slope budget
          if (yHi - yN < minDrop) continue;
          yLo = yN;
          lip = 'drop';
        } else {
          // Walk → unwalkable (void, wall, pillar, map edge): always mark with
          // dual 1×1 u⁵ extrusion (in = low apron, out = high apron into walk).
          const base = supportY(support, dungeon, gx, gz, yHi);
          // Dig at least shellMinDualRise under walk so both easements fit
          yLo = Math.min(base, yHi - minShell);
          lip = 'unwalkable';
        }
        const [c0, c1] = corners(gx, gz);
        const ol = Math.hypot(dx, dz) || 1;
        edges.push({
          a: planCorner(c0[0], c0[1]),
          b: planCorner(c1[0], c1[1]),
          nx: dx / ol,
          nz: dz / ol,
          yHi,
          yLo,
          lip,
        });
      }
    }
  }
  return edges;
}

function nearestCliffEdge(
  raw: readonly CliffRawEdge[],
  x: number,
  z: number
): CliffRawEdge | null {
  let best: CliffRawEdge | null = null;
  let bestD = Infinity;
  for (const e of raw) {
    const d = planDistToSeg({ x, z }, e.a, e.b);
    if (d < bestD) {
      bestD = d;
      best = e;
    }
  }
  if (!best || bestD > CELL_SIZE * 2.5) return null;
  return best;
}

function sampleCliffHeights(
  dungeon: DungeonMap,
  support: Float32Array,
  x: number,
  z: number,
  outNx: number,
  outNz: number
): { yHi: number; yLo: number } | null {
  const minRise = cliffMinRise() + CLIFF_RISE_EPS;
  const ol = Math.hypot(outNx, outNz) || 1;
  const ox = outNx / ol;
  const oz = outNz / ol;

  let yHi = wallFloorMeshIntersectionY(dungeon, x, z, -ox, -oz, NaN);
  let yLo = wallFloorMeshIntersectionY(dungeon, x, z, ox, oz, NaN);

  const cgx = Math.floor((x + HALF_W) / CELL_SIZE);
  const cgz = Math.floor((z + HALF_D) / CELL_SIZE);
  let neighHi = -Infinity;
  let neighLo = Infinity;
  let saw = false;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const h = walkHeight(dungeon, cgx + dx, cgz + dz);
      if (h == null) continue;
      saw = true;
      neighHi = Math.max(neighHi, h);
      neighLo = Math.min(neighLo, h);
    }
  }
  if (!Number.isFinite(yHi) && saw) yHi = neighHi;
  if (!Number.isFinite(yLo) && saw) yLo = neighLo;
  if (
    Number.isFinite(yHi) &&
    Number.isFinite(yLo) &&
    yHi - yLo < minRise &&
    saw &&
    neighHi - neighLo >= minRise
  ) {
    yHi = neighHi;
    yLo = neighLo;
  }
  if (!Number.isFinite(yLo) && Number.isFinite(yHi)) {
    const hx = Math.floor((x - ox * CELL_SIZE * 0.35 + HALF_W) / CELL_SIZE);
    const hz = Math.floor((z - oz * CELL_SIZE * 0.35 + HALF_D) / CELL_SIZE);
    yLo = supportY(support, dungeon, hx, hz, 0);
  }
  if (!Number.isFinite(yHi) || !Number.isFinite(yLo)) return null;
  if (yHi - yLo < minRise) return null;
  return { yHi, yLo };
}

function cliffHeightsForPanel(
  dungeon: DungeonMap,
  support: Float32Array,
  x: number,
  z: number,
  outNx: number,
  outNz: number,
  raw: readonly CliffRawEdge[],
  last: { yHi: number; yLo: number } | null
): { yHi: number; yLo: number } | null {
  const edge = nearestCliffEdge(raw, x, z);
  const local = sampleCliffHeights(dungeon, support, x, z, outNx, outNz);
  if (local) return local;
  if (edge) return { yHi: edge.yHi, yLo: edge.yLo };
  if (last) return last;
  return null;
}

/**
 * Outward (toward low) unit normal for a plan tangent.
 */
export function outwardTowardLow(
  dungeon: DungeonMap,
  x: number,
  z: number,
  tx: number,
  tz: number,
  hintNx: number,
  hintNz: number
): { ox: number; oz: number } {
  const tl = Math.hypot(tx, tz) || 1;
  const ux = tx / tl;
  const uz = tz / tl;
  let lx = -uz;
  let lz = ux;
  const probe = CELL_SIZE * 0.35;
  const sampleY = (px: number, pz: number): number | null => {
    const gx = Math.floor((px + HALF_W) / CELL_SIZE);
    const gz = Math.floor((pz + HALF_D) / CELL_SIZE);
    return walkHeight(dungeon, gx, gz);
  };
  const hL = sampleY(x + lx * probe, z + lz * probe);
  const hR = sampleY(x - lx * probe, z - lz * probe);
  let ox = lx;
  let oz = lz;
  if (hL != null && hR != null) {
    if (hL < hR - 0.05) {
      ox = lx;
      oz = lz;
    } else if (hR < hL - 0.05) {
      ox = -lx;
      oz = -lz;
    } else if (hintNx * hintNx + hintNz * hintNz > 1e-8) {
      if (lx * hintNx + lz * hintNz < 0) {
        ox = -lx;
        oz = -lz;
      }
    }
  } else if (hL != null && hR == null) {
    ox = -lx;
    oz = -lz;
  } else if (hR != null && hL == null) {
    ox = lx;
    oz = lz;
  } else if (hintNx * hintNx + hintNz * hintNz > 1e-8) {
    if (lx * hintNx + lz * hintNz < 0) {
      ox = -lx;
      oz = -lz;
    }
  }
  const ol = Math.hypot(ox, oz) || 1;
  return { ox: ox / ol, oz: oz / ol };
}

/** Fixed vertical face ring count (between low A and high A). */
export function cliffFaceRingCount(faceBands = CLIFF_FACE_BANDS): number {
  return Math.max(2, faceBands | 0) + 1; // bands intermediates + high A endpoint; low A separate
}

/**
 * High easement rise = JOIN_RISE (1m). Face top = pad − JOIN_RISE.
 */
export function cliffHighFilletR(_yLo: number, _yHi: number): number {
  return JOIN_RISE;
}

/**
 * Pure vertical face rings: full dig yLo → yHi (floor below to pad above).
 * Interior A peaks live at join rings for aprons. Empty if dual 1m easements
 * leave no face (caller skips path).
 */
export function cliffVerticalFaceYs(
  yLo: number,
  yHi: number,
  faceBands = CLIFF_FACE_BANDS,
  _highR?: number
): number[] {
  const sec = shellFaceRings(yLo, yHi, faceBands, 1, CLIFF_FACE_STEP * 0.5);
  return sec ? sec.ys : [];
}

/** Shared context for vertical floors + free-plan floor rims (one collect/path). */
export interface VerticalFloorContext {
  paths: CliffPlanPath[];
  raw: CliffRawEdge[];
  support: Float32Array;
}

/**
 * Free-plan rim paths (alias) — same polylines cliffs extrude from.
 * Floor rims and vertical faces must share this builder (no second Chaikin).
 */
export function buildVerticalFloorRimPaths(
  dungeon: DungeonMap,
  support?: Float32Array
): CliffPlanPath[] {
  return buildCliffPlanPaths(dungeon, support);
}

/**
 * Free-plan paths for vertical floors — **height-drop edges only**.
 * Outer wall free-plan is wall mesh territory (not ice-wall cliff extrusions).
 */
export function buildCliffPlanPaths(
  dungeon: DungeonMap,
  support?: Float32Array
): CliffPlanPath[] {
  return buildVerticalFloorContext(dungeon, support).paths;
}

/**
 * Context for tests / legacy: paths from **wall free-plan placement**
 * (same as presentation). Cliff raw edges kept for height/side helpers.
 */
export function buildVerticalFloorContext(
  dungeon: DungeonMap,
  support?: Float32Array
): VerticalFloorContext {
  const sup =
    support ??
    dungeon.supportHeights ??
    deriveSupportHeightsFromTiles(
      dungeon.tiles,
      dungeon.floorHeights,
      dungeon.width,
      dungeon.height
    );
  // Height meta for helpers / drop classification
  const raw = collectCliffEdges(dungeon, sup);
  // Plan source = old wall free-form + pathway (shellPaths)
  const wallPaths = buildWallFreePlanPaths(dungeon);
  const paths: CliffPlanPath[] = wallPaths.map((p) => ({
    panels: p.panels,
    // Cliff helpers use outward-to-low; wall hints are into-walk
    hintNx: -p.hintNx,
    hintNz: -p.hintNz,
    mode: 'drop' as const,
  }));
  return { paths, raw, support: sup };
}

/**
 * Heights for a free-plan sample (local field, else nearest raw edge, else last).
 * Shared by vertical face columns and floor rim strips.
 */
export function sampleVerticalFloorColumn(
  dungeon: DungeonMap,
  support: Float32Array,
  x: number,
  z: number,
  outNx: number,
  outNz: number,
  raw: readonly CliffRawEdge[],
  last: { yHi: number; yLo: number } | null
): { yHi: number; yLo: number } | null {
  return cliffHeightsForPanel(
    dungeon,
    support,
    x,
    z,
    outNx,
    outNz,
    raw,
    last
  );
}

/**
 * True when the side of cell (gx,gz) toward (dx,dz) is a presentation lip:
 * hard height drop, or any walk → unwalkable (dual 1×1 u⁵ mark).
 */
export function isCliffClassSide(
  dungeon: DungeonMap,
  support: Float32Array,
  gx: number,
  gz: number,
  dx: number,
  dz: number
): boolean {
  const yHi = walkHeight(dungeon, gx, gz);
  if (yHi == null) return false;
  const minDrop = cliffMinRise() + CLIFF_RISE_EPS;
  const yN = walkHeight(dungeon, gx + dx, gz + dz);
  if (yN != null) return yHi - yN >= minDrop;
  // Any unwalkable neighbor is a marked lip (void / solid / OOB)
  void support;
  return true;
}

/**
 * Resolve free-plan path → dual-easement shell columns.
 * Face top + JOIN_RISE ≈ oYHigh (pad weld).
 */
export function resolveCliffShellColumns(
  dungeon: DungeonMap,
  support: Float32Array,
  edgeList: readonly CliffRawEdge[],
  panels: readonly PlanPt[],
  hintNx: number,
  hintNz: number
): ShellColumn[] {
  const closed = isClosedPlanPath(panels);
  const totalLen = polylineLength(panels);
  const faceBands = CLIFF_FACE_BANDS;
  const cols: ShellColumn[] = [];
  let lastH: { yHi: number; yLo: number } | null = null;
  let planU = 0;
  let sAcc = 0;

  for (let i = 0; i < panels.length; i++) {
    const p = panels[i]!;
    if (i > 0) {
      const prev = panels[i - 1]!;
      const seg = Math.hypot(p.x - prev.x, p.z - prev.z);
      sAcc += seg;
      planU += seg;
    }
    let tx = 0;
    let tz = 1;
    if (i < panels.length - 1) {
      const q = panels[i + 1]!;
      tx = q.x - p.x;
      tz = q.z - p.z;
    } else if (i > 0) {
      const prev = panels[i - 1]!;
      tx = p.x - prev.x;
      tz = p.z - prev.z;
    }
    if (Math.hypot(tx, tz) < 1e-8) {
      tx = -hintNz;
      tz = hintNx;
    }

    const edgeAtP = nearestCliffEdge(edgeList, p.x, p.z);
    const hintX = edgeAtP?.nx ?? hintNx;
    const hintZ = edgeAtP?.nz ?? hintNz;
    let ox = hintX;
    let oz = hintZ;
    if (ox * ox + oz * oz < 1e-8) {
      ({ ox, oz } = outwardTowardLow(
        dungeon,
        p.x,
        p.z,
        tx,
        tz,
        hintX,
        hintZ
      ));
    } else {
      const ol = Math.hypot(ox, oz) || 1;
      ox /= ol;
      oz /= ol;
      const probed = outwardTowardLow(dungeon, p.x, p.z, tx, tz, ox, oz);
      if (probed.ox * ox + probed.oz * oz < 0.15) {
        ox = probed.ox;
        oz = probed.oz;
      }
    }

    const fx = p.x - ox * FACE_INSET;
    const fz = p.z - oz * FACE_INSET;
    const u = planU * SHELL_U_PLAN;
    const taper = pathTaperWeight(sAcc, totalLen, PLAN_TAPER_LEN, closed);

    const edge = nearestCliffEdge(edgeList, fx, fz) ?? edgeAtP;
    let hs = cliffHeightsForPanel(
      dungeon,
      support,
      fx,
      fz,
      ox,
      oz,
      edgeList,
      lastH
    );
    // Unwalkable lips: prefer raw edge bounds (includes synthetic dig for dual easement)
    if (edge?.lip === 'unwalkable') {
      hs = {
        yHi: edge.yHi,
        yLo: Math.min(edge.yLo, edge.yHi - shellMinDualRise()),
      };
    } else if (!hs && edge) {
      hs = { yHi: edge.yHi, yLo: edge.yLo };
    }
    if (!hs) continue;

    const fullRise = hs.yHi - hs.yLo;
    if (fullRise < shellMinDualRise()) continue;
    // Terraces need slope-budget rise; unwalkable marks only need dual-easement span
    if (
      edge?.lip !== 'unwalkable' &&
      fullRise < cliffMinRise() + CLIFF_RISE_EPS
    ) {
      continue;
    }
    if (!closed && taper < 0.05) continue;
    // Keep pad at true high; do not taper pad Y (breaks high weld)
    const yHiEff = hs.yHi;
    const yLoEff = hs.yLo;
    lastH = { yHi: yHiEff, yLo: yLoEff };

    const sec = shellFaceRings(
      yLoEff,
      yHiEff,
      faceBands,
      SHELL_V_Y,
      CLIFF_FACE_STEP * 0.5
    );
    if (!sec) continue;
    cols.push({
      x: fx,
      z: fz,
      nx: ox,
      nz: oz,
      u,
      ys: sec.ys,
      vs: sec.vs,
      taper: closed ? 1 : Math.max(0.08, taper),
      oYLow: yLoEff,
      oYHigh: yHiEff,
      joinLowRing: sec.joinLowRing,
      joinHighRing: sec.joinHighRing,
    });
  }
  return cols;
}

/**
 * Extrude shell along wall free-plan placement (wall skirt dual easement).
 * `ctx` ignored for plan source — placement is always wall free-form.
 */
export function extrudeDropShells(
  dungeon: DungeonMap,
  bucket: import('./shellMesh').ShellBucket,
  _ctx?: VerticalFloorContext
): { pathCount: number } {
  const { pathCount } = extrudeAlongWallFreePlan(dungeon, bucket);
  return { pathCount };
}

/** Alias — single free-plan dual wall-skirt pipeline. */
export const extrudeShellPaths = extrudeDropShells;

/** @deprecated prefer extrudeDropShells into the merged arena-shell bucket */
export function buildCliffVerticalFloors(
  dungeon: DungeonMap,
  pal: MapPalette,
  loadAlbedo: (url: string | undefined) => THREE.Texture | null,
  ctx?: VerticalFloorContext
): CliffMeshBuild {
  const bucket = makeShellBucket();
  extrudeDropShells(dungeon, bucket, ctx);
  if (!bucket.indices.length) return { mesh: null, triCount: 0 };

  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(bucket.positions, 3)
  );
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(bucket.uvs, 2));
  geo.setIndex(bucket.indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const mat = createCliffMaterial(loadAlbedo, pal);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'arena-shell';
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  return { mesh, triCount: bucket.indices.length / 3 };
}
