/**
 * Single-pass floor deck for hy5.
 *
 * One build of every walkable piece (opens + flat ribbons + slope ribbons)
 * from the same path geometry. Walls and floors both consume this — no
 * second “rooms then corridors then ramps” wall policy.
 *
 * Walls: pure void-neighbor only. Default is extrude. Kill only when
 * mid/near-exterior sits on coplanar foreign floor (real mouth / organic
 * join). Ribbon samples use exact path.hw — never meters-as-hwSlack.
 */
import {
  COPLANAR_JOIN_M,
  CORRIDOR_Y_HW_SLACK,
  CORRIDOR_Y_INFLATE_M,
  DOOR_HEIGHT_M,
  FLOOR_H,
  MIN_EDGE_M,
  SEGMENT_WORLD_M,
  STORY_RISE,
  VOID_PROBE_M,
  WALL_DEFAULT_H,
} from './config';
import {
  dedupeRing,
  resampleByArcLength,
  signedArea,
} from '../dungeonHy4/densify';
import { pointInPoly } from './geom2';
import {
  buildCorridorPath,
  corridorFloorYAt,
  type CorridorPath,
} from './path';
import type { Hy5Dungeon, Pt } from './types';
import { isCorridor, isOpen } from './types';

export {
  DOOR_HEIGHT_M,
  DOOR_WIDTH_M,
  WALL_DEFAULT_H,
} from './config';

export type FloorSurf = {
  id: number;
  kind: 'open' | 'flat' | 'slope';
  poly: Pt[];
  yLo: number;
  yHi: number;
};

/** Candidate wall edge sitting on a floor rim/rail. */
export type DeckEdge = {
  ownerId: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  /** Floor top at A / B (slope can rise). */
  y0: number;
  y1: number;
  /** Toward walkable. */
  intoX: number;
  intoZ: number;
};

export type FloorDeck = {
  surfaces: FloorSurf[];
  edges: DeckEdge[];
  paths: Map<number, CorridorPath>;
};

const MIN_EDGE = MIN_EDGE_M;

function ringInto(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  ccw: boolean
): { intoX: number; intoZ: number } {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz) || 1;
  const leftX = -dz / len;
  const leftZ = dx / len;
  return ccw
    ? { intoX: leftX, intoZ: leftZ }
    : { intoX: -leftX, intoZ: -leftZ };
}

function outlineEdges(
  ownerId: number,
  outline: readonly Pt[],
  y: number
): DeckEdge[] {
  // Post-scale world segment (matches path station spacing after scale)
  const ring = resampleByArcLength(dedupeRing(outline), SEGMENT_WORLD_M, true);
  if (ring.length < 3) return [];
  const ccw = signedArea(ring) >= 0;
  const out: DeckEdge[] = [];
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % n]!;
    if (Math.hypot(b.x - a.x, b.z - a.z) < MIN_EDGE) continue;
    const { intoX, intoZ } = ringInto(a.x, a.z, b.x, b.z, ccw);
    out.push({
      ownerId,
      ax: a.x,
      az: a.z,
      bx: b.x,
      bz: b.z,
      y0: y,
      y1: y,
      intoX,
      intoZ,
    });
  }
  return out;
}

/**
 * Ribbon L/R rails only — never L↔R endcaps.
 *
 * Inner-rail segs on tight turns can be shorter than MIN_EDGE. We still emit
 * them (extrude allows tiny length) — **do not** merge across turns into a
 * long chord. Blind merge built bulkhead walls at ramp freeRim landings
 * (straight edge spanning several stations, maxDev ~ corridor width).
 */
function corridorRibbonEdges(
  ownerId: number,
  st: readonly import('./path').PathStation[],
  s0 = 0,
  s1 = 1
): DeckEdge[] {
  const out: DeckEdge[] = [];
  if (st.length < 2) return out;
  const lo = Math.min(s0, s1);
  const hi = Math.max(s0, s1);
  /** Only skip true degenerates (duplicate samples). */
  const DEGEN = 1e-4;

  for (let i = 0; i < st.length - 1; i++) {
    const a = st[i]!;
    const b = st[i + 1]!;
    const sm = (a.s + b.s) * 0.5;
    if (sm + 1e-9 < lo || sm - 1e-9 > hi) continue;
    for (const side of ['L', 'R'] as const) {
      const A = side === 'L' ? a.L : a.R;
      const B = side === 'L' ? b.L : b.R;
      if (Math.hypot(B.x - A.x, B.z - A.z) < DEGEN) continue;
      const intoX = side === 'L' ? -a.nx : a.nx;
      const intoZ = side === 'L' ? -a.nz : a.nz;
      out.push({
        ownerId,
        ax: A.x,
        az: A.z,
        bx: B.x,
        bz: B.z,
        y0: a.y,
        y1: b.y,
        intoX,
        intoZ,
      });
    }
  }
  return out;
}

function thinPoly(poly: readonly Pt[], maxVerts: number): Pt[] {
  if (poly.length <= maxVerts) {
    return poly.map((p) => ({ x: p.x, z: p.z }));
  }
  const out: Pt[] = [];
  const n = poly.length;
  for (let i = 0; i < maxVerts; i++) {
    const p = poly[Math.min(n - 1, Math.floor((i * n) / maxVerts))]!;
    out.push({ x: p.x, z: p.z });
  }
  return out;
}

/**
 * Build the one deck: surfaces (for void / height) + every wall edge candidate.
 */
export function buildFloorDeck(d: Hy5Dungeon): FloorDeck {
  const surfaces: FloorSurf[] = [];
  const edges: DeckEdge[] = [];
  const paths = new Map<number, CorridorPath>();

  for (const c of d.rooms) {
    if (isOpen(c) && c.outline.length >= 3) {
      surfaces.push({
        id: c.id,
        kind: 'open',
        poly: thinPoly(c.outline, 96),
        yLo: c.y,
        yHi: c.y,
      });
      edges.push(...outlineEdges(c.id, c.outline, c.y));
      continue;
    }

    if (!isCorridor(c) || !c.spine) continue;
    // Prefer once-baked path from generate; fallback for tests without bake
    const path = d.paths?.get(c.id) ?? buildCorridorPath(c, d);
    if (!path) continue;
    paths.set(c.id, path);

    const yLo = Math.min(
      ...path.stations.map((S) => S.y),
      c.y,
      c.yEnd ?? c.y
    );
    const yHi = Math.max(
      ...path.stations.map((S) => S.y),
      c.y,
      c.yEnd ?? c.y
    );
    surfaces.push({
      id: c.id,
      kind: Math.abs(yHi - yLo) > 1e-6 ? 'slope' : 'flat',
      poly: thinPoly(path.outline, 160),
      yLo,
      yHi,
    });
    // Full ribbon rails; void drops segments through pads (mouth + no pillars)
    edges.push(...corridorRibbonEdges(c.id, path.stations, 0, 1));
  }

  return { surfaces, edges, paths };
}

export { pointInPoly } from './geom2';

/** Surface present in vertical column [edgeY, edgeY + STORY_RISE − 0.01]. */
export function surfaceInColumn(
  edgeY: number,
  s: Pick<FloorSurf, 'yLo' | 'yHi'>,
  lookUp = STORY_RISE - 0.01
): boolean {
  const colLo = edgeY - 0.02;
  const colHi = edgeY + lookUp;
  return s.yHi >= colLo && s.yLo <= colHi;
}

/** Ribbon sample: exact path.hw + small inflate (never meters-as-slack). */
function corridorYAt(
  path: CorridorPath,
  x: number,
  z: number
): number | null {
  return corridorFloorYAt(
    path,
    x,
    z,
    CORRIDOR_Y_HW_SLACK,
    false,
    CORRIDOR_Y_INFLATE_M
  );
}

/**
 * Local floor Y of a surface at (x,z), or null if not on that floor.
 * Slopes use ribbon Y — critical so overhead ramps are not coplanar joins.
 *
 * @param pathOnly — corridors: exact path.hw only (no thinPoly outline hull).
 *   Void bury must use pathOnly; outline poly is fat and kills walls on pad
 *   lobes cut off by corridor tails (mid still inside path.outline).
 */
function foreignFloorYAt(
  s: FloorSurf,
  x: number,
  z: number,
  paths?: Map<number, CorridorPath>,
  pathOnly = false
): number | null {
  // Corridor ribbons: prefer path sample (thinPoly outline is unreliable on rails)
  if (s.kind === 'flat' || s.kind === 'slope') {
    const path = paths?.get(s.id);
    if (path) {
      const sy = corridorYAt(path, x, z);
      if (sy != null) return sy;
    }
    if (
      !pathOnly &&
      s.kind === 'flat' &&
      s.poly.length >= 3 &&
      pointInPoly(x, z, s.poly)
    ) {
      return s.yLo;
    }
    return null;
  }
  if (s.kind === 'open') {
    if (s.poly.length >= 3 && pointInPoly(x, z, s.poly)) return s.yLo;
    return null;
  }
  return null;
}

/** Same walk height → organic join / mouth. Overhead floors do NOT void walls. */
function coplanarJoin(edgeY: number, foreignY: number): boolean {
  return Math.abs(foreignY - edgeY) < COPLANAR_JOIN_M;
}

/**
 * **Wall extrude gate: void neighbor.**
 *
 * Default: extrude. Kill only when the **exterior** probe sits on coplanar
 * foreign floor (real mouths / organic joins).
 *
 * **Do not sample mid for bury.** Mid sits on the densified rim; corridor
 * tails that cut a pad into lobes put that mid on/near the ribbon for the
 * whole cut-off pocket — mid-bury deleted every wall on the cut-off rim,
 * including true exterior void faces.
 *
 * Corridors for void: path.hw only (no outline-poly hull).
 * Overhead floors never strip walls.
 */
export function deckEdgeTouchesVoid(
  e: DeckEdge,
  surfaces: readonly FloorSurf[],
  probe = VOID_PROBE_M,
  paths?: Map<number, CorridorPath>
): boolean {
  const mx = (e.ax + e.bx) * 0.5;
  const mz = (e.az + e.bz) * 0.5;
  const y = (e.y0 + e.y1) * 0.5;
  let ix = e.intoX;
  let iz = e.intoZ;
  const iL = Math.hypot(ix, iz) || 1;
  ix /= iL;
  iz /= iL;

  const p = probe > 0 ? probe : VOID_PROBE_M;
  const own = surfaces.find((s) => s.id === e.ownerId);

  // Edge must sit on own floor (into side walkable) — otherwise not a rim.
  if (own) {
    const intoY = foreignFloorYAt(own, mx + ix * p, mz + iz * p, paths);
    const intoY2 = foreignFloorYAt(
      own,
      mx + ix * p * 1.5,
      mz + iz * p * 1.5,
      paths
    );
    if (intoY == null && intoY2 == null) return false;
  }

  // Exterior only — void side of the rim (path-only corridor hits)
  const extSamples: [number, number][] = [
    [mx - ix * p, mz - iz * p],
    [mx - ix * p * 1.5, mz - iz * p * 1.5],
  ];

  for (const s of surfaces) {
    if (s.id === e.ownerId) continue;

    for (const [sx, sz] of extSamples) {
      const fy = foreignFloorYAt(s, sx, sz, paths, /* pathOnly */ true);
      if (fy != null && coplanarJoin(y, fy)) return false;
    }
  }

  // Open mouth: exterior on coplanar corridor ribbon (into is pad)
  if (own?.kind === 'open' && paths) {
    for (const [id, path] of paths) {
      if (id === e.ownerId) continue;
      for (const [sx, sz] of extSamples) {
        const fy = corridorYAt(path, sx, sz);
        if (fy != null && coplanarJoin(y, fy)) return false;
      }
    }
  }

  return true;
}

/** @deprecated use DOOR_HEIGHT_M — was misread as undercroft gap */
export const HANG_GAP_M = DOOR_HEIGHT_M;

/** Result of height/drop lookup for one border edge. */
export type WallDrop = {
  /** Extrude length from the border floor (meters). Full drop for hangs. */
  h: number;
  /**
   * Nearest foreign floor Y below when hanging down.
   * null when growing up (parapet / ceiling contact).
   */
  floorBelowY: number | null;
  /** true only when hanging down to a lower room/floor. */
  down: boolean;
};

type SampleCtx = {
  yBase: number;
  ownKind: string | undefined;
  intoSamples: readonly [number, number][];
  extSamples: readonly [number, number][];
};

type FloorHit = {
  y: number;
  kind: FloorSurf['kind'];
  id: number;
};

/**
 * Nearest foreign floor above (MIN y) or below (MAX y) the edge base.
 * Samples into-walkable; open rims also probe exterior so adjacent ramps
 * count as stop geometry. Any surface kind (open / flat / slope).
 */
function nearestForeignFloor(
  e: DeckEdge,
  surfaces: readonly FloorSurf[],
  paths: Map<number, CorridorPath> | undefined,
  ctx: SampleCtx,
  dir: 'above' | 'below'
): FloorHit | null {
  let best: FloorHit | null = null;
  const samples: readonly [number, number][] =
    ctx.ownKind === 'open'
      ? [...ctx.intoSamples, ...ctx.extSamples]
      : ctx.intoSamples;

  const consider = (floorY: number, kind: FloorSurf['kind'], id: number) => {
    if (dir === 'above') {
      if (floorY <= ctx.yBase + 0.15) return;
      if (!best || floorY < best.y) best = { y: floorY, kind, id };
    } else {
      if (floorY >= ctx.yBase - 0.15) return;
      if (!best || floorY > best.y) best = { y: floorY, kind, id };
    }
  };

  for (const s of surfaces) {
    if (s.id === e.ownerId) continue;
    for (const [x, z] of samples) {
      const fy = foreignFloorYAt(s, x, z, paths);
      if (fy != null) consider(fy, s.kind, s.id);
    }
  }
  return best;
}

/**
 * True if hang footprint (mid + into) sits on a coplanar corridor ribbon
 * at floorY — freeRim tails / free-run landings, not a clean room pad.
 */
function hangFootprintOnCorridor(
  e: DeckEdge,
  ctx: SampleCtx,
  floorY: number,
  paths: Map<number, CorridorPath>
): boolean {
  const mx = (e.ax + e.bx) * 0.5;
  const mz = (e.az + e.bz) * 0.5;
  const foot: readonly [number, number][] = [[mx, mz], ...ctx.intoSamples];
  for (const [x, z] of foot) {
    for (const [id, path] of paths) {
      if (id === e.ownerId) continue;
      const fy = corridorYAt(path, x, z);
      if (fy != null && coplanarJoin(floorY, fy)) return true;
    }
  }
  return false;
}

/**
 * Wall size + direction for a border edge:
 *
 * Both directions **stop at the first foreign floor** they hit (open / flat /
 * slope) — no punching through intermediate decks.
 *
 * 1. **Hang down** only when owner is an **open room** and the **nearest**
 *    floor below is an **open room pad** (not a corridor). Doorways later.
 * 2. **Otherwise grow up** to nearest floor above (tuck under slab), else
 *    `WALL_DEFAULT_H` parapet.
 */
export function wallDropFromDeck(
  e: DeckEdge,
  surfaces: readonly FloorSurf[],
  maxH: number = 40,
  openParapetH: number = WALL_DEFAULT_H,
  paths?: Map<number, CorridorPath>
): WallDrop {
  const yBase = Math.min(e.y0, e.y1);
  const yBaseLo = Math.min(e.y0, e.y1);
  const yBaseHi = Math.max(e.y0, e.y1);
  const mx = (e.ax + e.bx) * 0.5;
  const mz = (e.az + e.bz) * 0.5;
  const own = surfaces.find((s) => s.id === e.ownerId);
  let ix = e.intoX;
  let iz = e.intoZ;
  const iL = Math.hypot(ix, iz) || 1;
  ix /= iL;
  iz /= iL;

  const ctx: SampleCtx = {
    yBase,
    ownKind: own?.kind,
    intoSamples: [
      [mx + ix * 0.35, mz + iz * 0.35],
      [mx + ix * 0.75, mz + iz * 0.75],
      [e.ax + ix * 0.35, e.az + iz * 0.35],
      [e.bx + ix * 0.35, e.bz + iz * 0.35],
    ],
    extSamples: [
      [mx - ix * 0.25, mz - iz * 0.25],
      [mx - ix * 0.55, mz - iz * 0.55],
    ],
  };

  // Hang: first hit below must be an open room pad (stops at intermediate
  // corridors/slopes — those cancel hang rather than punch through).
  if (own?.kind === 'open') {
    const below = nearestForeignFloor(e, surfaces, paths, ctx, 'below');
    if (
      below &&
      below.kind === 'open' &&
      !(paths && hangFootprintOnCorridor(e, ctx, below.y, paths))
    ) {
      const fullDrop = yBaseLo - (below.y + 0.04);
      if (fullDrop >= 0.15) {
        return {
          h: Math.max(0.15, Math.min(maxH, fullDrop)),
          floorBelowY: below.y,
          down: true,
        };
      }
    }
  }

  // Up: stop under first floor above (any kind), else parapet
  const above = nearestForeignFloor(e, surfaces, paths, ctx, 'above');
  if (above) {
    const topY = above.y - FLOOR_H + 0.04;
    const h = topY - yBaseHi;
    return {
      h: Math.max(0.12, Math.min(maxH, h)),
      floorBelowY: null,
      down: false,
    };
  }
  return {
    h: Math.max(0.12, Math.min(openParapetH, maxH)),
    floorBelowY: null,
    down: false,
  };
}

/**
 * Extrude length only (hang or up). Prefer `wallDropFromDeck` for direction.
 */
export function wallHeightUnderDeck(
  e: DeckEdge,
  surfaces: readonly FloorSurf[],
  maxH: number = 40,
  openParapetH: number = WALL_DEFAULT_H,
  paths?: Map<number, CorridorPath>
): number {
  return wallDropFromDeck(e, surfaces, maxH, openParapetH, paths).h;
}
