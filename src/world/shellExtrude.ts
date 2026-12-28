/**
 * Shell section extruder — face loft + floor aprons (review #8).
 *
 * Column types / freefall face rings: shellColumn.ts
 * Join apron geometry: shellJoin.ts
 *
 * Every free-plan panel is only:
 *   1) vertical face loft (column rings) — including cliff|wall L/R
 *   2) same-story floor apron(s): A ──1m / 1m / u^5──► B into walk
 */
import {
  CELL_SIZE,
  type DungeonMap,
} from './dungeonTypes';
import { PLAN_B_MIN_SEG } from './freePlanPath';
import {
  JOIN_CROSS_SAMPLES_AGGRESSIVE,
  JOIN_CROSS_SAMPLES_CONCAVE,
  JOIN_FILL_RUN,
  JOIN_POW,
  JOIN_RISE,
  appendHighPadEasement,
  appendWeldedJoinApron,
  clampPadFilletR,
  padFilletWeldOk,
} from './shellJoin';
import {
  type ShellBucket,
  shellFaceBands,
  shellPushVert,
} from './shellMesh';
import {
  type ShellColumn,
  isCliffSection,
  freefallTopo,
  buildFreefallFace,
  wallFloorToAYs,
  snapNeighborShellColumns,
} from './shellColumn';

// Re-export column API so existing imports from shellExtrude keep working
export {
  type ShellColumn,
  isCliffSection,
  isFreefallDig,
  freefallTopo,
  buildFreefallFace,
  wallFloorToAYs,
  blendCliffWallColumn,
  easeInOutSmoother,
  dualEndedStraightCenterParam,
  freefallJoinRings,
  freefallEaseYs,
  snapNeighborShellColumns,
  shellFaceRings,
  cliffEaseFaceRings,
  cliffShellRings,
  wallShellRings,
  type WallShellColumn,
  type CliffShellColumn,
} from './shellColumn';

export { clampPadFilletR, padFilletWeldOk };

export type ShellSpec = {
  dungeon: DungeonMap;
  columns: readonly ShellColumn[];
  run?: number;
  rise?: number;
  pow?: number;
  edgeNx?: readonly number[];
  edgeNz?: readonly number[];
  minTaperLoft?: number;
  minPlanSeg?: number;
  /** Close the strip first↔last when plan ends meet. */
  closed?: boolean;
};

export type ShellExtrudeResult = {
  colRings: number[][];
};

function panelNormal(
  cols: readonly ShellColumn[],
  i0: number,
  i1: number,
  edgeNx?: readonly number[],
  edgeNz?: readonly number[]
): { nx: number; nz: number } {
  if (edgeNx && edgeNz && i1 === i0 + 1 && i0 < edgeNx.length) {
    return { nx: edgeNx[i0]!, nz: edgeNz[i0]! };
  }
  const c0 = cols[i0]!;
  const c1 = cols[i1]!;
  let nx = c0.nx + c1.nx;
  let nz = c0.nz + c1.nz;
  const L = Math.hypot(nx, nz) || 1;
  return { nx: nx / L, nz: nz / L };
}

function sectionWeldOk(c: ShellColumn): boolean {
  if (!isCliffSection(c.section)) {
    // Peak A = walk floor + JOIN_RISE; top is WALL_HEIGHT above floor
    return Math.abs(c.ys[c.joinLowRing]! - (c.oYHigh + JOIN_RISE)) <= 0.08;
  }
  // Rule: freefall face must reach floor below and pad above (full dig).
  if (c.ys.length < 2) return false;
  if (Math.abs(c.ys[0]! - c.oYLow) > 0.08) return false;
  if (Math.abs(c.ys[c.ys.length - 1]! - c.oYHigh) > 0.08) return false;
  // High-pad apron still welds at interior A peak (pad − JOIN_RISE).
  return padFilletWeldOk(c.ys[c.joinHighRing]!, c.oYHigh, JOIN_RISE);
}

export type ShellMaterialBuckets = {
  wall: ShellBucket;
  cliff: ShellBucket;
};

function isDualBuckets(
  b: ShellBucket | ShellMaterialBuckets
): b is ShellMaterialBuckets {
  if (b == null || typeof b !== 'object') return false;
  if (!('wall' in b) || !('cliff' in b)) return false;
  const d = b as ShellMaterialBuckets;
  // Same reference (tests / single-bucket callers) → single path, no double verts
  if (d.wall === d.cliff) return false;
  return Array.isArray(d.wall.positions) && Array.isArray(d.cliff.positions);
}

export function extrudeShell(
  bucket: ShellBucket | ShellMaterialBuckets,
  spec: ShellSpec
): ShellExtrudeResult {
  const empty: ShellExtrudeResult = { colRings: [] };
  if (spec.columns.length < 2) return empty;

  const dual = isDualBuckets(bucket);
  let singleBucket: ShellBucket | null = null;
  if (!dual) {
    if (
      bucket != null &&
      typeof bucket === 'object' &&
      'wall' in bucket &&
      'cliff' in bucket
    ) {
      // Same-ref dual or paired buckets collapsing to one path
      singleBucket = (bucket as ShellMaterialBuckets).wall;
    } else {
      singleBucket = bucket as ShellBucket;
    }
  }

  // Normalize to shared ring count (drop mismatched rather than abort path)
  const ringCounts = new Map<number, number>();
  for (const c of spec.columns) {
    ringCounts.set(c.ys.length, (ringCounts.get(c.ys.length) ?? 0) + 1);
  }
  let ringN = spec.columns[0]!.ys.length;
  let ringVotes = 0;
  for (const [rn, votes] of ringCounts) {
    if (votes > ringVotes) {
      ringVotes = votes;
      ringN = rn;
    }
  }
  if (ringN < 2) return empty;

  const minTaper = spec.minTaperLoft ?? 0.08;
  // Freeform columns already ≥ PLAN_B_MIN_SEG; floor rejects sub-min crumbs
  const minSeg = spec.minPlanSeg ?? PLAN_B_MIN_SEG;
  // Canonical 1m A→B (floor edge snaps to same B)
  const run = spec.run ?? JOIN_FILL_RUN;
  const rise = spec.rise ?? JOIN_RISE;
  const pow = spec.pow ?? JOIN_POW;

  // Closed-loop detect early so snap can wrap
  const cFirst0 = spec.columns[0]!;
  const cLast0 = spec.columns[spec.columns.length - 1]!;
  const endGap0 = Math.hypot(cFirst0.x - cLast0.x, cFirst0.z - cLast0.z);
  const closeLoop =
    spec.closed === true ||
    (spec.closed !== false && endGap0 < Math.max(minSeg * 4, 0.55));
  const wrap =
    closeLoop &&
    spec.columns.length > 2 &&
    endGap0 < CELL_SIZE * 1.5;

  // Prefer majority-ring columns; re-pin welds — never abort whole path on one bad col
  let cols = spec.columns
    .filter((c) => c.ys.length === ringN && c.vs.length === ringN)
    .map((c) => ({
      ...c,
      ys: c.ys.slice(),
      vs: c.vs.slice(),
    }));
  if (cols.length < 2) return empty;

  // Always neighbor-snap — including mixed cliff↔wall — so freefall skirts
  // and faces don't gape at section transitions (L/R continuity).
  cols = snapNeighborShellColumns(cols, wrap);

  // Re-pin any weld drift (cliff freefall rebuild; wall re-seat A).
  // Never drop columns here — dropping mid-path opens cliff→wall holes.
  cols = cols.map((c) => {
    if (sectionWeldOk(c)) return c;
    if (isCliffSection(c.section)) {
      const face = buildFreefallFace(c.oYLow, c.oYHigh, c.ys.length);
      return {
        ...c,
        section: 'cliff' as const,
        ys: face.ys,
        vs: face.vs,
        joinLowRing: face.joinLowRing,
        joinHighRing: face.joinHighRing,
      };
    }
    // Wall: re-pin floor / A / WALL_HEIGHT top (visible vertical face)
    const face = wallFloorToAYs(c.oYHigh, c.ys.length);
    const lo = Math.min(
      Math.max(1, c.joinLowRing),
      Math.max(1, face.length - 2)
    );
    return {
      ...c,
      ys: face,
      vs: face.map((y) => (y - face[0]!) / Math.max(1e-3, face[face.length - 1]! - face[0]!)),
      joinLowRing: lo,
      joinHighRing: lo,
    };
  });
  if (cols.length < 2) return empty;
  const ringNUse = cols[0]!.ys.length;
  if (cols.some((c) => c.ys.length !== ringNUse)) {
    cols = cols.filter((c) => c.ys.length === ringNUse);
    if (cols.length < 2) return empty;
  }

  /**
   * Push face verts into both buckets at the same local ring indices when dual,
   * so mixed loft can share topology. Single-bucket path is unchanged.
   */
  const colRingsWall: number[][] = [];
  const colRingsCliff: number[][] = [];
  const colRingsSingle: number[][] = [];

  if (dual) {
    for (const c of cols) {
      const rw: number[] = [];
      const rc: number[] = [];
      for (let r = 0; r < ringNUse; r++) {
        rw.push(
          shellPushVert(
            bucket.wall,
            c.x,
            c.ys[r]!,
            c.z,
            c.vs[r]!,
            c.u,
            true
          )
        );
        rc.push(
          shellPushVert(
            bucket.cliff,
            c.x,
            c.ys[r]!,
            c.z,
            c.vs[r]!,
            c.u,
            true
          )
        );
      }
      colRingsWall.push(rw);
      colRingsCliff.push(rc);
    }
  } else {
    for (const c of cols) {
      const rings: number[] = [];
      for (let r = 0; r < ringNUse; r++) {
        rings.push(
          shellPushVert(
            singleBucket!,
            c.x,
            c.ys[r]!,
            c.z,
            c.vs[r]!,
            c.u,
            true
          )
        );
      }
      colRingsSingle.push(rings);
    }
  }

  const wallish = (s: string) =>
    s === 'wall' || s === 'curb' || s === 'rim';

  // Neighbor snap can shave a few cm off freeform min spacing — still loft.
  const minPlanLoft = minSeg * 0.5;

  const loftPair = (i0: number, i1: number) => {
    const c0 = cols[i0]!;
    const c1 = cols[i1]!;
    const plan = Math.hypot(c1.x - c0.x, c1.z - c0.z);
    if (plan < minPlanLoft) return;
    const s0 = c0.section ?? 'cliff';
    const s1 = c1.section ?? 'cliff';
    const cliff0 = isCliffSection(s0);
    const cliff1 = isCliffSection(s1);
    // Never skip freefall or mixed panels for low taper (that opened mid-map gaps)
    if (!cliff0 && !cliff1 && c0.taper < minTaper && c1.taper < minTaper) {
      return;
    }
    // Homogeneous wall or cliff, or mixed blend panel (shared ringN)
    if (!cliff0 && !cliff1 && !wallish(s0)) return;
    if (!cliff0 && !cliff1 && !wallish(s1)) return;

    // Material: any freefall column → cliff rock; pure wall panel → wall rock
    const useCliff = cliff0 || cliff1;
    const dest = dual
      ? useCliff
        ? bucket.cliff
        : bucket.wall
      : singleBucket!;
    const rings0 = dual
      ? useCliff
        ? colRingsCliff[i0]!
        : colRingsWall[i0]!
      : colRingsSingle[i0]!;
    const rings1 = dual
      ? useCliff
        ? colRingsCliff[i1]!
        : colRingsWall[i1]!
      : colRingsSingle[i1]!;

    const { nx: fnx, nz: fnz } = panelNormal(
      cols,
      i0,
      i1,
      spec.edgeNx,
      spec.edgeNz
    );
    const mixedSection = cliff0 !== cliff1;
    const curve = Math.max(c0.concaveBoost ?? 0, c1.concaveBoost ?? 0);
    const apronN =
      curve > 0.08
        ? Math.min(
            JOIN_CROSS_SAMPLES_CONCAVE,
            Math.round(
              JOIN_CROSS_SAMPLES_AGGRESSIVE +
                (JOIN_CROSS_SAMPLES_CONCAVE - JOIN_CROSS_SAMPLES_AGGRESSIVE) *
                  Math.min(1, curve / 0.85)
            )
          )
        : JOIN_CROSS_SAMPLES_AGGRESSIVE;

    // Option A: shell-face loft for pure wall, pure cliff, and cliff|wall L/R.
    // Freeform min sample is min panel — never require 2×minSeg. Needle guard
    // in shellFaceBands only drops true zero-plan fins.
    if (rings0.length === rings1.length) {
      shellFaceBands(dest, rings0, rings1, fnx, fnz);
    }

    // Parabolic-family cove samples (dense enough for visible wall–floor curve)
    const joinOpts = {
      run,
      rise,
      pow,
      preferNy: 1,
      u0: c0.u,
      u1: c1.u,
      maskHyperext: false as const,
    };

    // Outer void rim: face only (silhouette)
    if (s0 === 'rim' || s1 === 'rim') {
      return;
    }

    const ff0 = freefallTopo(c0);
    const ff1 = freefallTopo(c1);

    // —— Floor aprons only (no mid-face side fins) ——
    // Flat wall panel: one into-walk skirt at walk floor.
    if (!cliff0 && !cliff1 && !ff0 && !ff1) {
      appendWeldedJoinApron(
        spec.dungeon,
        dest,
        {
          x: c0.x,
          z: c0.z,
          aY: c0.ys[c0.joinLowRing]!,
          aIdx: rings0[c0.joinLowRing]!,
          nx: c0.nx,
          nz: c0.nz,
          oY: c0.oYHigh,
        },
        {
          x: c1.x,
          z: c1.z,
          aY: c1.ys[c1.joinLowRing]!,
          aIdx: rings1[c1.joinLowRing]!,
          nx: c1.nx,
          nz: c1.nz,
          oY: c1.oYHigh,
        },
        apronN,
        joinOpts
      );
      return;
    }

    // Same-story aprons only. Mixed cliff|wall is face loft — no dig→floor strip.
    if (mixedSection) return;

    const lowApron = (c: ShellColumn, rings: number[]) => {
      const freefall = freefallTopo(c) || isCliffSection(c.section);
      return {
        x: c.x,
        z: c.z,
        aY: c.ys[c.joinLowRing]!,
        aIdx: rings[c.joinLowRing]!,
        nx: c.nx,
        nz: c.nz,
        oY: freefall ? c.oYLow : c.oYHigh,
      };
    };
    appendWeldedJoinApron(
      spec.dungeon,
      dest,
      lowApron(c0, rings0),
      lowApron(c1, rings1),
      apronN,
      joinOpts
    );

    if (ff0 || ff1 || cliff0 || cliff1) {
      const r0 = ff0 || cliff0 ? c0.joinHighRing : c0.joinLowRing;
      const r1 = ff1 || cliff1 ? c1.joinHighRing : c1.joinLowRing;
      let hx0 = cliff0 || ff0 ? c0.nx : -c0.nx;
      let hz0 = cliff0 || ff0 ? c0.nz : -c0.nz;
      let hx1 = cliff1 || ff1 ? c1.nx : -c1.nx;
      let hz1 = cliff1 || ff1 ? c1.nz : -c1.nz;
      if (hx0 * hx1 + hz0 * hz1 < 0) {
        hx1 = -hx1;
        hz1 = -hz1;
      }
      appendHighPadEasement(
        spec.dungeon,
        dest,
        {
          x: c0.x,
          z: c0.z,
          yHi: c0.oYHigh,
          outNx: hx0,
          outNz: hz0,
          faceIdx: rings0[r0]!,
          u: c0.u,
        },
        {
          x: c1.x,
          z: c1.z,
          yHi: c1.oYHigh,
          outNx: hx1,
          outNz: hz1,
          faceIdx: rings1[r1]!,
          u: c1.u,
        },
        apronN,
        { run, rise, pow, maskHyperext: false }
      );
    }
  };

  for (let i = 0; i < cols.length - 1; i++) loftPair(i, i + 1);
  if (wrap) loftPair(cols.length - 1, 0);

  return {
    colRings: dual ? colRingsCliff : colRingsSingle,
  };
}
