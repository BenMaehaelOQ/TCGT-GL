/**
 * Wall placement + free-plan path layout (review #8 split).
 */
import {
  CELL_SIZE, GRID_H, GRID_W, HALF_D, HALF_W, SLOPE_STEP_MAX, STORY_RISE,
  cellIndex, isWalkableTile, type DungeonMap, type TileId, Tile,
} from './dungeonTypes';
import { sampleHeightField } from './floorHeightField';
import { chainPlanEdges, planCorner, planDistToSeg, type PlanPt } from './planEdges';
import { PLAN_PANEL_LEN, freePlanSpine, resamplePolyline, buildFreePlanPanels } from './freePlanPath';
import { isMapEdgeCell as mapEdgeCell, minDualRise } from './shellClassify';

export const WALL_SUBDIV = 1;

export function shellMinDualRise(): number {
  return minDualRise(CELL_SIZE * 0.09);
}

type Pt = PlanPt;
const corner = planCorner;

export type ShellPlacementEdge = {
  a: Pt;
  b: Pt;
  /** Unit normal into walk / toward high pad (skirt out direction for high A). */
  sampleNx: number;
  sampleNz: number;
  floorGx: number;
  floorGz: number;
  wallCell: number;
  /** Optional bound heights (pathway drops); wall lips sample live. */
  yHi?: number;
  yLo?: number;
  /**
   * True when the unwalkable side is map OOB (grid border).
   * Map-edge lips are always WALL_HEIGHT walls — never freefall cliffs.
   */
  mapEdge?: boolean;
};

export function isMapEdgeCell(gx: number, gz: number): boolean {
  return mapEdgeCell(gx, gz);
}

export const CLIFF_WALL_BLEND_STEPS = 10;

export const CLIFF_WALL_BLEND_STEPS_MIN = 2;

export function cliffWallBlendStepsFor(
  freefallRise: number,
  turnRad: number,
  maxSteps = CLIFF_WALL_BLEND_STEPS
): number {
  const minShell = shellMinDualRise();
  // 0 at dual-easement min, 1 at one story, >1 multi-story
  const riseT = Math.max(
    0,
    Math.min(1.5, (freefallRise - minShell) / Math.max(1e-3, STORY_RISE))
  );
  // 0 straight, 1 at ≥90° plan bend
  const angleT = Math.max(0, Math.min(1, turnRad / (Math.PI * 0.5)));
  const steps = Math.round(
    CLIFF_WALL_BLEND_STEPS_MIN + riseT * 5 + angleT * 3
  );
  return Math.max(
    CLIFF_WALL_BLEND_STEPS_MIN,
    Math.min(maxSteps, steps)
  );
}

function tileAtMap(dungeon: DungeonMap, gx: number, gz: number): TileId {
  if (gx < 0 || gz < 0 || gx >= GRID_W || gz >= GRID_H) return Tile.Void;
  return dungeon.tiles[cellIndex(gx, gz)] as TileId;
}

function walkY(
  dungeon: DungeonMap,
  gx: number,
  gz: number
): number | null {
  if (gx < 0 || gz < 0 || gx >= dungeon.width || gz >= dungeon.height) {
    return null;
  }
  if (!isWalkableTile(dungeon.tiles[cellIndex(gx, gz)] as TileId)) return null;
  return dungeon.floorHeights[cellIndex(gx, gz)] ?? 0;
}

export function isOuterRimWallCell(
  dungeon: DungeonMap,
  gx: number,
  gz: number
): boolean {
  if (tileAtMap(dungeon, gx, gz) !== Tile.Wall) return false;
  const w = dungeon.width;
  const h = dungeon.height;
  for (const [dx, dz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    const nx = gx + dx;
    const nz = gz + dz;
    if (nx < 0 || nz < 0 || nx >= w || nz >= h) return true;
    if (tileAtMap(dungeon, nx, nz) === Tile.Void) return true;
  }
  return false;
}

export function collectWallRawEdges(dungeon: DungeonMap): {
  raw: ShellPlacementEdge[];
  cellSet: Set<number>;
} {
  const raw: ShellPlacementEdge[] = [];
  const cellSet = new Set<number>();
  const minDrop = SLOPE_STEP_MAX + 1e-4;

  const edgeCorners = (
    gx: number,
    gz: number,
    dx: number,
    dz: number
  ): [Pt, Pt] => {
    if (dx === 1) return [corner(gx + 1, gz), corner(gx + 1, gz + 1)];
    if (dx === -1) return [corner(gx, gz + 1), corner(gx, gz)];
    if (dz === 1) return [corner(gx + 1, gz + 1), corner(gx, gz + 1)];
    return [corner(gx, gz), corner(gx + 1, gz)];
  };

  for (let gz = 0; gz < GRID_H; gz++) {
    for (let gx = 0; gx < GRID_W; gx++) {
      const t = tileAtMap(dungeon, gx, gz);
      // Walkable feet own placement (pillar floors still rim-mark)
      if (!isWalkableTile(t) && t !== Tile.Pillar) continue;

      for (const [dx, dz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const ngx = gx + dx;
        const ngz = gz + dz;
        const oob =
          ngx < 0 || ngz < 0 || ngx >= GRID_W || ngz >= GRID_H;
        const nt = oob ? Tile.Void : tileAtMap(dungeon, ngx, ngz);
        const yA = walkY(dungeon, gx, gz);
        if (yA == null && t !== Tile.Pillar) continue;
        const floorY =
          yA ??
          dungeon.floorHeights[cellIndex(gx, gz)] ??
          0;

        let emit = false;
        let wallCell = -1;
        let yHi: number | undefined;
        let yLo: number | undefined;
        // Into walk = opposite of outward side normal (dx,dz from walk toward neighbor)
        const ol = Math.hypot(dx, dz) || 1;
        let sampleNx = -dx / ol;
        let sampleNz = -dz / ol;

        if (isWalkableTile(nt)) {
          const yB = walkY(dungeon, ngx, ngz);
          if (yB == null) continue;
          // Pathway drop only from high cell
          if (floorY - yB < minDrop) continue;
          emit = true;
          yHi = floorY;
          yLo = yB;
        } else {
          // Void / OOB / solid wall / pillar — playable free-plan lip
          emit = true;
          if (!oob && (nt === Tile.Wall || nt === Tile.Pillar)) {
            wallCell = cellIndex(ngx, ngz);
          }
        }

        if (!emit) continue;
        if (wallCell >= 0) cellSet.add(wallCell);

        const [a, b] = edgeCorners(gx, gz, dx, dz);
        raw.push({
          a,
          b,
          sampleNx,
          sampleNz,
          floorGx: gx,
          floorGz: gz,
          wallCell,
          yHi,
          yLo,
          // Map border OOB → wall shell only (never freefall cliff)
          mapEdge: oob,
        });
      }
    }
  }
  return { raw, cellSet };
}

export type WallFreePlanPath = {
  panels: PlanPt[];
  /** Into walk / high pad (high skirt direction). */
  hintNx: number;
  hintNz: number;
};

export function buildWallFreePlanPolylines(dungeon: DungeonMap): PlanPt[][] {
  return buildWallFreePlanPaths(dungeon).map((p) => p.panels);
}

export function buildWallFreePlanPaths(dungeon: DungeonMap): WallFreePlanPath[] {
  const { raw } = collectWallRawEdges(dungeon);
  if (!raw.length) return [];

  const chains = chainPlanEdges(
    raw.map((e) => ({
      a: e.a,
      b: e.b,
      nx: e.sampleNx,
      nz: e.sampleNz,
    }))
  );
  const polys = chains.map((c) => c.pts).filter((p) => p.length >= 2);
  // Faceted stations @ PLAN_PANEL_LEN — no Chaikin/minR (review #8)
  const panelsList = buildFreePlanPanels(polys, {
    panelLen: PLAN_PANEL_LEN,
    mode: 'facet',
    region: (poly: PlanPt[]) => {
      const mid = poly[poly.length >> 1]!;
      const midY =
        sampleHeightField(dungeon, mid.x, mid.z) ??
        dungeon.floorHeights[
          cellIndex(
            Math.floor((mid.x + HALF_W) / CELL_SIZE),
            Math.floor((mid.z + HALF_D) / CELL_SIZE)
          )
        ] ??
        0;
      return midY < -0.4 ? 'cave' : 'surface';
    },
  });

  const out: WallFreePlanPath[] = [];
  for (const panels of panelsList) {
    if (panels.length < 2) continue;
    const mid = panels[panels.length >> 1]!;
    let best: ShellPlacementEdge | null = null;
    let bestD = Infinity;
    for (const e of raw) {
      const d = planDistToSeg(mid, e.a, e.b);
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    let hnx = best?.sampleNx ?? 0;
    let hnz = best?.sampleNz ?? 0;
    if (hnx * hnx + hnz * hnz < 1e-8) {
      const a = panels[0]!;
      const b = panels[1]!;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const L = Math.hypot(dx, dz) || 1;
      hnx = -dz / L;
      hnz = dx / L;
    }
    const nl = Math.hypot(hnx, hnz) || 1;
    out.push({ panels, hintNx: hnx / nl, hintNz: hnz / nl });
  }
  return out;
}

export function nearestPlacementEdge(
  raw: readonly ShellPlacementEdge[],
  x: number,
  z: number
): ShellPlacementEdge | null {
  let best: ShellPlacementEdge | null = null;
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

export function collectOuterRimEdges(dungeon: DungeonMap): ShellPlacementEdge[] {
  const raw: ShellPlacementEdge[] = [];
  const edgeCorners = (
    gx: number,
    gz: number,
    dx: number,
    dz: number
  ): [Pt, Pt] => {
    if (dx === 1) return [corner(gx + 1, gz), corner(gx + 1, gz + 1)];
    if (dx === -1) return [corner(gx, gz + 1), corner(gx, gz)];
    if (dz === 1) return [corner(gx + 1, gz + 1), corner(gx, gz + 1)];
    return [corner(gx, gz), corner(gx + 1, gz)];
  };

  for (let gz = 0; gz < GRID_H; gz++) {
    for (let gx = 0; gx < GRID_W; gx++) {
      const t = tileAtMap(dungeon, gx, gz);
      if (t !== Tile.Wall && t !== Tile.Pillar) continue;
      // Only solid perimeter — not buried interior walls
      if (!isOuterRimWallCell(dungeon, gx, gz)) continue;

      for (const [dx, dz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const ngx = gx + dx;
        const ngz = gz + dz;
        const oob =
          ngx < 0 || ngz < 0 || ngx >= GRID_W || ngz >= GRID_H;
        const nt = oob ? Tile.Void : tileAtMap(dungeon, ngx, ngz);
        if (!oob && nt !== Tile.Void) continue;

        const ol = Math.hypot(dx, dz) || 1;
        // Into solid (away from void) — wall face sits on void edge
        const sampleNx = -dx / ol;
        const sampleNz = -dz / ol;
        const walk = nearestWalkCell(dungeon, gx, gz);
        const [a, b] = edgeCorners(gx, gz, dx, dz);
        raw.push({
          a,
          b,
          sampleNx,
          sampleNz,
          floorGx: walk?.gx ?? gx,
          floorGz: walk?.gz ?? gz,
          wallCell: cellIndex(gx, gz),
          // Map-close / void rim — never freefall cliffs
          mapEdge: true,
        });
      }
    }
  }
  return raw;
}

function nearestWalkCell(
  dungeon: DungeonMap,
  gx: number,
  gz: number
): { gx: number; gz: number } | null {
  if (walkY(dungeon, gx, gz) != null) return { gx, gz };
  for (let r = 1; r <= 4; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const x = gx + dx;
        const z = gz + dz;
        if (walkY(dungeon, x, z) != null) return { gx: x, gz: z };
      }
    }
  }
  return null;
}

export function buildOuterRimFreePlanPaths(
  dungeon: DungeonMap
): WallFreePlanPath[] {
  const raw = collectOuterRimEdges(dungeon);
  if (!raw.length) return [];

  const chains = chainPlanEdges(
    raw.map((e) => ({
      a: e.a,
      b: e.b,
      nx: e.sampleNx,
      nz: e.sampleNz,
    }))
  );
  // Coarse silhouette: spine + sparse samples — not freePlanCurvePanels densify
  const panelLen = Math.max(PLAN_PANEL_LEN * 2.2, CELL_SIZE * 1.1);
  const out: WallFreePlanPath[] = [];
  for (const chain of chains) {
    const poly = chain.pts;
    if (poly.length < 2) continue;
    const spine = freePlanSpine(poly, 'surface');
    const panels = resamplePolyline(spine, panelLen);
    if (panels.length < 2) continue;
    const mid = panels[panels.length >> 1]!;
    let best: ShellPlacementEdge | null = null;
    let bestD = Infinity;
    for (const e of raw) {
      const d = planDistToSeg(mid, e.a, e.b);
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    let hnx = best?.sampleNx ?? 0;
    let hnz = best?.sampleNz ?? 0;
    if (hnx * hnx + hnz * hnz < 1e-8) {
      const a = panels[0]!;
      const b = panels[1]!;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const L = Math.hypot(dx, dz) || 1;
      hnx = -dz / L;
      hnz = dx / L;
    }
    const nl = Math.hypot(hnx, hnz) || 1;
    out.push({ panels, hintNx: hnx / nl, hintNz: hnz / nl });
  }
  return out;
}
