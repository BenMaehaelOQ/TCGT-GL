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
import { MAX_WALK_SLOPE_DEG, SEGMENT_M } from '../config';
import {
  minTurnRadiusForGradeMeters,
  MAX_WALK_SLOPE_TAN,
} from '../../dungeonHy4/slope';
import {
  sampleCorridorCenterline,
  type SpineDensifyMode,
} from '../../dungeonHy4/outline';
import { ensureWallRateRim, resampleByArcLength } from '../../dungeonHy4/densify';
import type { Hy5Dungeon, Room } from '../types';
import { dungeonWorldFns } from '../types';
import type { CorridorPath, PathStation } from './types';
import {
  flattenSharpTurns,
  indexAtS,
  injectPlanPoints,
  limitHeadingRate,
  outlineFromStations,
  parallelTransport,
  prefixArc,
  resampleEven,
  sliceGradeStations,
} from './spine';
import {
  floorTopAtT,
  freeRimGradeBand,
  maxFreeRunEdgePitchDeg,
} from './grade';
import { snapFreeRimsPastOutlines } from './freeRim';

/**
 * Densify: curved center→freeRim tails (Hermite G1 into free-run) + Catmull
 * freeRim wind when we have the center-tail control polyline; else full Catmull.
 * Tail Y stays flat via gradeT0/T1 — only plan follows corridor curvature.
 */
export function densifyModeForCorridor(c: Room): SpineDensifyMode {
  const wps = c.spine?.waypoints;
  if (wps && wps.length >= 4) return 'tailsLinear';
  return 'smooth';
}

/**
 * Endpoint floor tops from linked open pads.
 * Void-neighbor mouths need exact coplanar Y — story IR can drift.
 */
export function endpointFloorYs(
  c: Room,
  rooms?: readonly Room[]
): { yA: number; yB: number } {
  let yA = c.y;
  let yB = c.yEnd ?? c.y;
  if (rooms?.length) {
    const roomA = rooms.find((r) => r.id === c.linkA && r.kind === 'open');
    const roomB = rooms.find((r) => r.id === c.linkB && r.kind === 'open');
    if (roomA) yA = roomA.y;
    if (roomB) yB = roomB.y;
  }
  return { yA, yB };
}

/**
 * Write corridor y / yEnd from linked open pad floors (exact).
 * Flat links clear yEnd; story spans set yEnd to B.
 */
export function snapCorridorEndpointYs(d: Hy5Dungeon): void {
  for (const c of d.rooms) {
    if (c.kind !== 'corridor') continue;
    const { yA, yB } = endpointFloorYs(c, d.rooms);
    c.y = yA;
    if (Math.abs(yB - yA) > 1e-9) c.yEnd = yB;
    else c.yEnd = undefined;
  }
}

/**
 * One corridor path: densify → even stations → L/R. Rise is only y(s).
 * Endpoint Y is always the linked open pad floor (not a free IR float).
 */
export function buildCorridorPath(
  c: Room,
  d: Pick<Hy5Dungeon, 'width' | 'height' | 'cellSize'> & {
    rooms?: readonly Room[];
  }
): CorridorPath | null {
  if (!c.spine) return null;
  const sp = c.spine;
  const wfn = dungeonWorldFns(d);
  const wps =
    sp.waypoints && sp.waypoints.length >= 2
      ? sp.waypoints
      : [
          { x: sp.ax, z: sp.az },
          { x: sp.bx, z: sp.bz },
        ];
  const chord = Math.hypot(sp.bx - sp.ax, sp.bz - sp.az) || 1;
  // Unit-space during densify (d.cellSize is base until applyHy5WorldScale).
  // Do NOT use live config CELL_SIZE — that is already post-scale.
  const cellM = d.cellSize;
  const nDense = Math.max(
    48,
    Math.ceil((chord * cellM) / (SEGMENT_M * 0.4))
  );
  const mode = densifyModeForCorridor(c);
  const raw = sampleCorridorCenterline(
    sp.ax,
    sp.az,
    sp.bx,
    sp.bz,
    sp.cx,
    sp.cz,
    wfn.worldX,
    wfn.worldZ,
    nDense,
    wps,
    mode
  );
  // Inject freeRim plan points so resample never drops the joint (floor gap)
  let spineRaw = raw;
  if (mode === 'tailsLinear' && wps.length >= 4) {
    const frA = {
      x: wfn.worldX(wps[1]!.x),
      z: wfn.worldZ(wps[1]!.z),
    };
    const frB = {
      x: wfn.worldX(wps[wps.length - 2]!.x),
      z: wfn.worldZ(wps[wps.length - 2]!.z),
    };
    spineRaw = injectPlanPoints(raw, [frA, frB]);
  }
  const hw = Math.max(0.5, sp.halfW * d.cellSize);
  // Exact pad floor tops — void-neighbor mouths die on any Y mismatch
  const { yA, yB } = endpointFloorYs(c, d.rooms);
  const rise = Math.abs(yB - yA);
  const frA =
    mode === 'tailsLinear' && wps.length >= 4
      ? {
          x: wfn.worldX(wps[1]!.x),
          z: wfn.worldZ(wps[1]!.z),
        }
      : null;
  const frB =
    mode === 'tailsLinear' && wps.length >= 4
      ? {
          x: wfn.worldX(wps[wps.length - 2]!.x),
          z: wfn.worldZ(wps[wps.length - 2]!.z),
        }
      : null;

  // Densify → freeRim grade → flatten free-run turns so **inner rail** pitch
  // stays ≤ 45° (level loft Y=y(s); tight bends collapse ds_inner → vertical).
  let spine = resampleEven(spineRaw, SEGMENT_M);
  if (spine.length < 2) return null;

  let cumArr = prefixArc(spine);
  let centerRun = Math.max(cumArr[cumArr.length - 1]!, 1e-9);
  let g0 = sp.gradeT0 ?? 0;
  let g1 = sp.gradeT1 ?? 1;
  /** When edge pitch fails, force a gentler center tan next pass. */
  let tanCCap = MAX_WALK_SLOPE_TAN;

  for (let pass = 0; pass < 8; pass++) {
    ({ g0, g1 } = freeRimGradeBand(
      spine,
      cumArr,
      centerRun,
      g0,
      g1,
      frA,
      frB,
      rise,
      tanCCap
    ));

    if (rise > 1e-9) {
      const freeRun = centerRun * Math.max(0, g1 - g0);
      // Actual freeRim→freeRim tan — freeRim band is fixed (no pad expansion)
      const tanC = freeRun > 1e-9 ? rise / freeRun : MAX_WALK_SLOPE_TAN;
      const rBoost = 1.25 + pass * 0.28;
      const rMin =
        minTurnRadiusForGradeMeters(hw, tanC, MAX_WALK_SLOPE_TAN) * rBoost;
      // Prefer free-run only when freeRims known; else whole body
      const i0 = frA && frB ? indexAtS(cumArr, centerRun, g0) : 1;
      const i1 =
        frA && frB ? indexAtS(cumArr, centerRun, g1) : spine.length - 2;
      let shaped = limitHeadingRate(spine, rMin, i0, i1);
      shaped = flattenSharpTurns(shaped, rMin, i0, i1, 20 + pass * 8);
      const next = resampleEven(shaped, SEGMENT_M);
      if (next.length >= 2) {
        spine = next;
        cumArr = prefixArc(spine);
        centerRun = Math.max(cumArr[cumArr.length - 1]!, 1e-9);
      }
    }
  }

  // Final grade band on the shaped spine (stations always match g0/g1)
  ({ g0, g1 } = freeRimGradeBand(
    spine,
    cumArr,
    centerRun,
    g0,
    g1,
    frA,
    frB,
    rise,
    tanCCap
  ));

  // Edge-pitch repair: reshape free-run *between freeRims only* (g0/g1 fixed).
  // Do not expand grade into pad — use actual tanC for rMin so near-45° free
  // runs force nearly-straight free-run plan (inner rail needs headroom).
  for (let repair = 0; repair < 8 && rise > 1e-9; repair++) {
    const framesTry = parallelTransport(spine);
    const trial: PathStation[] = [];
    for (let i = 0; i < spine.length; i++) {
      const s = cumArr[i]! / centerRun;
      const f = framesTry[i]!;
      const p = spine[i]!;
      trial.push({
        c: { x: p.x, z: p.z },
        L: { x: p.x + f.nx * hw, z: p.z + f.nz * hw },
        R: { x: p.x - f.nx * hw, z: p.z - f.nz * hw },
        nx: f.nx,
        nz: f.nz,
        tx: f.tx,
        tz: f.tz,
        s,
        y: floorTopAtT(yA, yB, s, g0, g1),
        hw,
      });
    }
    const edgePitch = maxFreeRunEdgePitchDeg(trial, g0, g1);
    if (edgePitch <= MAX_WALK_SLOPE_DEG + 0.75) break;

    // Re-lock freeRim after prior reshape (spine moved; fractions may drift)
    ({ g0, g1 } = freeRimGradeBand(
      spine,
      cumArr,
      centerRun,
      g0,
      g1,
      frA,
      frB,
      rise,
      tanCCap
    ));
    const freeRun = centerRun * Math.max(0, g1 - g0);
    // Actual center tan — freeRim fixed, no pad expansion to fake lower tan
    const tanC = freeRun > 1e-9 ? rise / freeRun : MAX_WALK_SLOPE_TAN;
    const rBoost = 1.6 + repair * 0.45;
    const rMin =
      minTurnRadiusForGradeMeters(hw, tanC, MAX_WALK_SLOPE_TAN) * rBoost;
    // Free-run only (between freeRims) — never reshape into pad tails
    const i0 = indexAtS(cumArr, centerRun, g0);
    const i1 = indexAtS(cumArr, centerRun, g1);
    let shaped = limitHeadingRate(spine, rMin, i0, i1);
    shaped = flattenSharpTurns(shaped, rMin, i0, i1, 32 + repair * 10);
    const next = resampleEven(shaped, SEGMENT_M);
    if (next.length >= 2) {
      spine = next;
      cumArr = prefixArc(spine);
      centerRun = Math.max(cumArr[cumArr.length - 1]!, 1e-9);
      ({ g0, g1 } = freeRimGradeBand(
        spine,
        cumArr,
        centerRun,
        g0,
        g1,
        frA,
        frB,
        rise,
        tanCCap
      ));
    }
  }

  // Stations always match final spine + g0/g1
  const frames = parallelTransport(spine);
  const stations: PathStation[] = [];
  for (let i = 0; i < spine.length; i++) {
    const s = cumArr[i]! / centerRun;
    const f = frames[i]!;
    const p = spine[i]!;
    stations.push({
      c: { x: p.x, z: p.z },
      L: { x: p.x + f.nx * hw, z: p.z + f.nz * hw },
      R: { x: p.x - f.nx * hw, z: p.z - f.nz * hw },
      nx: f.nx,
      nz: f.nz,
      tx: f.tx,
      tz: f.tz,
      s,
      y: floorTopAtT(yA, yB, s, g0, g1),
      hw,
    });
  }

  // Pin landings exactly to pad floors (no float drift past freeRim).
  // Tails and freeRim samples at g0/g1 must match open.y for void-neighbor mouths.
  for (const S of stations) {
    if (S.s <= g0 + 1e-12) S.y = yA;
    else if (S.s >= g1 - 1e-12) S.y = yB;
  }
  if (stations.length >= 1) {
    stations[0]!.y = yA;
    stations[stations.length - 1]!.y = yB;
  }

  // Outline from same stations as the loft (no second densify path)
  let outline = outlineFromStations(stations);
  if (outline.length >= 3) {
    outline = resampleByArcLength(outline, SEGMENT_M, true);
  } else {
    outline = ensureWallRateRim(outline, true);
  }

  const gradeStations = sliceGradeStations(stations, g0, g1);
  let gradeOutline = outlineFromStations(gradeStations);
  if (gradeOutline.length >= 3) {
    gradeOutline = resampleByArcLength(gradeOutline, SEGMENT_M, true);
  }

  return {
    stations,
    gradeStations,
    outline,
    gradeOutline,
    hw,
    centerRun,
    gradeT0: g0,
    gradeT1: g1,
  };
}

/**
 * Snap freeRims past open meshes, bake every corridor path once, store on
 * `d.paths`, set outlines/Y from that bake.
 *
 * Hy4 `fillOutlines` already ran during IR gen; hy5 rebuilds corridor outlines
 * here from the single densify path (hy4 standalone keeps its own outlines).
 * Order: snapCorridorEndpointYs → snapFreeRims → bake → d.paths.
 */
export function applySinglePathGeometry(d: Hy5Dungeon): void {
  // Pad floors own endpoint Y — ramps land exactly or void-neighbor walls seal mouths
  snapCorridorEndpointYs(d);
  snapFreeRimsPastOutlines(d);
  const paths = new Map<number, CorridorPath>();
  for (const c of d.rooms) {
    if (c.kind !== 'corridor' || !c.spine) continue;
    const path = buildCorridorPath(c, d);
    if (!path) continue;
    paths.set(c.id, path);
    c.outline = path.outline;
    // Keep IR in lockstep with loft (y already snapped; yEnd for slopes)
    c.y = path.stations[0]!.y;
    const yLast = path.stations[path.stations.length - 1]!.y;
    if (Math.abs(yLast - c.y) > 1e-9) c.yEnd = yLast;
    else c.yEnd = undefined;
  }
  d.paths = paths;
}
