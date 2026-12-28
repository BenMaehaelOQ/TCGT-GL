/**
 * Free-plan path → shell columns (review #8 split).
 */
import { CELL_SIZE, GRID_H, GRID_W, HALF_D, HALF_W, cellIndex, type DungeonMap } from './dungeonTypes';
import { FACE_INSET, PLAN_TAPER_LEN, isClosedPlanPath, pathTaperWeight, polylineLength, type PlanPt } from './freePlanPath';
import { planDistToSeg } from './planEdges';
import { CLIFF_FACE_BAND_STEP, CLIFF_U_PLAN, CLIFF_V_SCALE, SHELL_U_PLAN } from './shellMesh';
import { FLOOR_SHELL_CLIP, wallFloorMeshIntersectionY } from './shellJoin';
import { classifyLip, isPathwayDropHeights } from './shellClassify';
import { isMapEdgeCell, nearestPlacementEdge, shellMinDualRise, type ShellPlacementEdge } from './shellLayout';
import { shellFaceRings, type ShellColumn } from './shellExtrude';
import { buildWallColumnRings, wallFlatFaceRings } from './shellWallRoots';

const wallHeightFaceRings = wallFlatFaceRings;

function supportAt(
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

function nearestPathwayDropEdge(
  placement: readonly ShellPlacementEdge[],
  x: number,
  z: number,
  maxDist: number
): ShellPlacementEdge | null {
  let best: ShellPlacementEdge | null = null;
  let bestD = Infinity;
  const minShell = shellMinDualRise();
  for (const e of placement) {
    if (e.yHi == null || e.yLo == null) continue;
    if (e.yHi - e.yLo < minShell - 1e-3) continue;
    const d = planDistToSeg({ x, z }, e.a, e.b);
    if (d < bestD) {
      bestD = d;
      best = e;
    }
  }
  if (!best || bestD > maxDist) return null;
  return best;
}

export function resolveWallSkirtColumns(
  dungeon: DungeonMap,
  support: Float32Array,
  placement: readonly ShellPlacementEdge[],
  panels: readonly PlanPt[],
  hintIntoWalkNx: number,
  hintIntoWalkNz: number
): ShellColumn[] {
  const closed = isClosedPlanPath(panels);
  const totalLen = polylineLength(panels);
  const minShell = shellMinDualRise();
  const cols: ShellColumn[] = [];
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

    const edge = nearestPlacementEdge(placement, p.x, p.z);
    const dropEdge = nearestPathwayDropEdge(
      placement,
      p.x,
      p.z,
      CELL_SIZE * 1.35
    );
    const distEdge = edge
      ? planDistToSeg({ x: p.x, z: p.z }, edge.a, edge.b)
      : Infinity;
    const distDrop = dropEdge
      ? planDistToSeg({ x: p.x, z: p.z }, dropEdge.a, dropEdge.b)
      : Infinity;

    // Solid wall/pillar mark (not pathway drop heights)
    const edgeIsSolidWall =
      edge != null &&
      edge.wallCell >= 0 &&
      edge.yHi == null &&
      edge.yLo == null;

    // Prefer pathway drop for freefall heights only when it is at least as
    // close as the nearest lip. Never let a distant drop steal a wall column
    // (that painted freefall cliffs "from" solid walls inside the map).
    const heightEdge =
      dropEdge &&
      (!edgeIsSolidWall || distDrop <= distEdge + CELL_SIZE * 0.08) &&
      (edge?.yHi == null || distDrop <= distEdge + CELL_SIZE * 0.35)
        ? dropEdge
        : edge;

    let intoX = heightEdge?.sampleNx ?? edge?.sampleNx ?? hintIntoWalkNx;
    let intoZ = heightEdge?.sampleNz ?? edge?.sampleNz ?? hintIntoWalkNz;
    const il = Math.hypot(intoX, intoZ) || 1;
    intoX /= il;
    intoZ /= il;
    const ox = -intoX;
    const oz = -intoZ;

    // Face just outside clipped floor edge: freeform skirts fill clip → face
    const facePull = Math.max(FACE_INSET, FLOOR_SHELL_CLIP * 0.08);
    const fx = p.x - intoX * facePull;
    const fz = p.z - intoZ * facePull;
    const taper = pathTaperWeight(sAcc, totalLen, PLAN_TAPER_LEN, closed);

    const floorGx =
      heightEdge?.floorGx ??
      edge?.floorGx ??
      Math.floor((fx + HALF_W) / CELL_SIZE);
    const floorGz =
      heightEdge?.floorGz ??
      edge?.floorGz ??
      Math.floor((fz + HALF_D) / CELL_SIZE);
    const floorFallback =
      dungeon.floorHeights[cellIndex(floorGx, floorGz)] ?? 0;

    let oYHigh =
      heightEdge?.yHi ??
      wallFloorMeshIntersectionY(
        dungeon,
        fx,
        fz,
        intoX,
        intoZ,
        floorFallback
      );

    const base = supportAt(support, dungeon, floorGx, floorGz, oYHigh);
    let oYLow = heightEdge?.yLo != null ? heightEdge.yLo : base;

    // Probe toward low / unwalkable for lower walk or support shelf —
    // catches high pads whose free-plan sample snapped to a wall edge only
    const lowProbe = wallFloorMeshIntersectionY(
      dungeon,
      fx,
      fz,
      ox,
      oz,
      base
    );
    if (Number.isFinite(lowProbe) && oYHigh - lowProbe > oYHigh - oYLow + 0.05) {
      oYLow = Math.min(oYLow, lowProbe);
    }
    // Support under elevated pad is authoritative low when dig is deeper
    if (base < oYLow - 0.05 && oYHigh - base >= minShell - 1e-3) {
      oYLow = base;
    }

    if (oYLow > oYHigh) {
      const t = oYLow;
      oYLow = oYHigh;
      oYHigh = t;
    }

    // Map-edge lips (OOB neighbor) are always walls — never freefall cliffs
    const onMapEdge =
      heightEdge?.mapEdge === true ||
      edge?.mapEdge === true ||
      (isMapEdgeCell(floorGx, floorGz) &&
        (() => {
          const sgx = floorGx + Math.round(-intoX);
          const sgz = floorGz + Math.round(-intoZ);
          return (
            sgx < 0 ||
            sgz < 0 ||
            sgx >= GRID_W ||
            sgz >= GRID_H
          );
        })());

    const solidWallLip =
      edgeIsSolidWall ||
      (heightEdge != null &&
        heightEdge.wallCell >= 0 &&
        heightEdge.yHi == null &&
        heightEdge.yLo == null);

    const pathwayDrop = isPathwayDropHeights(heightEdge?.yHi, heightEdge?.yLo);

    // Prefer nearest pathway drop heights when walkway freefall is clear
    if (
      pathwayDrop &&
      dropEdge &&
      heightEdge === dropEdge &&
      dropEdge.yHi != null &&
      dropEdge.yLo != null
    ) {
      oYHigh = dropEdge.yHi;
      oYLow = dropEdge.yLo;
    }

    // Heights decide freefall — no solid-face proximity demotion (that spawned
    // wall rings outside playable dig next to freefall lips).
    const lip = classifyLip({
      onMapEdge,
      solidWallLip,
      pathwayDrop,
      oYHigh,
      oYLow,
      minShell,
    });
    oYLow = lip.oYLow;
    oYHigh = lip.oYHigh;
    if (lip.kind === 'cliff') {
      const rise = oYHigh - oYLow;
      const faceBands = Math.max(
        12,
        Math.ceil(rise / CLIFF_FACE_BAND_STEP)
      );
      let sec = shellFaceRings(
        oYLow,
        oYHigh,
        faceBands,
        1,
        CELL_SIZE * 0.06
      );
      if (!sec) {
        sec = shellFaceRings(oYLow, oYHigh, faceBands, 1, 0.03);
      }
      if (sec) {
        const u = planU * CLIFF_U_PLAN;
        const vs = sec.ys.map((y) => (y - oYLow) * CLIFF_V_SCALE);
        cols.push({
          x: fx,
          z: fz,
          nx: ox,
          nz: oz,
          u,
          ys: sec.ys,
          vs,
          taper: closed ? 1 : Math.max(0.12, taper),
          oYLow,
          oYHigh,
          joinLowRing: sec.joinLowRing,
          joinHighRing: sec.joinHighRing,
          section: 'cliff',
        });
        continue;
      }
    }

    // Wall (or cliff fallback if face rings failed): dig rings or flat WALL_HEIGHT
    const rings = buildWallColumnRings(oYLow, oYHigh);
    const u = planU * SHELL_U_PLAN;
    cols.push({
      x: fx,
      z: fz,
      nx: intoX,
      nz: intoZ,
      u,
      ys: rings.ys,
      vs: rings.vs,
      taper: closed ? 1 : Math.max(0.08, taper),
      oYLow: rings.oYLow,
      oYHigh: rings.oYHigh,
      joinLowRing: rings.joinLowRing,
      joinHighRing: rings.joinHighRing,
      section: 'wall',
    });
  }
  return cols;
}

export function resolveOuterRimColumns(
  dungeon: DungeonMap,
  support: Float32Array,
  placement: readonly ShellPlacementEdge[],
  panels: readonly PlanPt[],
  hintIntoSolidNx: number,
  hintIntoSolidNz: number
): ShellColumn[] {
  // Force mapEdge so resolve never classifies freefall cliffs on void rim
  const forced = placement.map((e) => ({ ...e, mapEdge: true as const }));
  const cols = resolveWallSkirtColumns(
    dungeon,
    support,
    forced,
    panels,
    hintIntoSolidNx,
    hintIntoSolidNz
  );
  // Re-seat as short rim face (floor→A); apron skipped in extrudeShell
  return cols.map((c) => {
    const oY = Number.isFinite(c.oYHigh) ? c.oYHigh : c.oYLow;
    const wr = wallHeightFaceRings(oY);
    return {
      ...c,
      ys: wr.ys,
      vs: wr.vs,
      oYLow: oY,
      oYHigh: oY,
      joinLowRing: wr.joinA,
      joinHighRing: wr.joinA,
      section: 'rim' as const,
      taper: Math.max(0.2, c.taper),
    };
  });
}
