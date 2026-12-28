/**
 * Wall extrudes: densified rim edges (open rooms) or spine rails (corridors).
 * Profile XY = floor lip + 5u parabola cove + upright wall.
 *
 * Sole open/close rule — wall for every segment that touches void:
 *
 *   For each densified floor edge (rim or rail):
 *     into  = toward own walkable
 *     out   = −into (exterior)
 *     mid exterior free of floor in the vertical column
 *       [edgeY, edgeY + STORY_RISE − 0.01] → keep whole edge
 *     else → drop edge (connection / burial / join / ramp overhead — no wall)
 *
 * Y look-up: walls sit on a floor but extrude upward; a ramp deck above the
 * rim must still mask the edge so walls don't punch through the ramp start.
 *
 * No mouth wedges. No meet-clip. Corridor floor next to a room rim is enough
 * to open the connection. Continuous corridor stations (no stride).
 *
 * Cliffs/caves later: same exterior-void test on drop faces.
 */
import {
  FLOOR_H,
  FLOOR_WALL_JOIN,
  JOIN_PARABOLA_SEGMENTS,
  PARAPET_H,
  RIM_SAMPLE_STEP,
  STORY_RISE,
  WALL_FLOOR_OVERLAP,
  WALL_T,
} from '../config';
import { dedupeRing, ensureWallRateRim, pointInPoly, signedArea } from '../densify';
import type { Hy4Dungeon, Pt, Room, StoryBand } from '../types';
import { dungeonWorldFns } from '../types';
import { buildSmoothCorridor } from './corridorStrips';
import type { BufferGeo, THREE_NS } from './three';
import { wallSegmentBevel } from './three';

const MIN_EDGE = RIM_SAMPLE_STEP * 0.2;
/** Exterior sample distance — tight so we don't over-reach into neighbors. */
const VOID_PROBE = Math.max(WALL_T * 0.85, RIM_SAMPLE_STEP * 1.25);
/**
 * How far above the edge floor a surface still counts for void mask.
 * Hard stop at story above − 0.01 so a pure next-story pad (y = STORY_RISE)
 * never masks this level. Ramps that *span* into the column still do
 * (stops walls punching through ramp starts).
 *
 * Do not add positive slack on this ceiling — even +0.02 includes y=STORY_RISE
 * and kills every lower wall under upper-story footprints.
 */
export const VOID_LOOK_UP_M = STORY_RISE - 0.01;
/** Downward-only float slack on the column floor (not the ceiling). */
const Y_COLUMN_LO_EPS = 0.02;
/** Y match for spine self-cross samples (local to edge height). */
const Y_SLAB_EPS = STORY_RISE * 0.42;

type WallEdge = {
  ownerId: number;
  priority: number;
  story: StoryBand;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  intoX: number;
  intoZ: number;
  floorTopA: number;
  floorTopB: number;
  stop: boolean;
  levelPair?: boolean;
  spineS?: number;
};

function ringIsCcw(ring: readonly Pt[]): boolean {
  return signedArea(ring) >= 0;
}

function edgeFrame(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  ccw: boolean
): { intoX: number; intoZ: number; len: number } {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz) || 1;
  const ux = dx / len;
  const uz = dz / len;
  const leftX = -uz;
  const leftZ = ux;
  return {
    intoX: ccw ? leftX : -leftX,
    intoZ: ccw ? leftZ : -leftZ,
    len,
  };
}

function edgeFrameForFloor(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  ccw: boolean,
  floorPoly: readonly Pt[] | null
): { intoX: number; intoZ: number; len: number } {
  const e = edgeFrame(ax, az, bx, bz, ccw);
  if (!floorPoly || floorPoly.length < 3) return e;
  const mx = (ax + bx) * 0.5;
  const mz = (az + bz) * 0.5;
  const step = Math.min(0.35, Math.max(0.12, e.len * 0.15));
  const walkIn = pointInPoly(
    mx + e.intoX * step,
    mz + e.intoZ * step,
    floorPoly
  );
  const voidIn = pointInPoly(
    mx - e.intoX * step,
    mz - e.intoZ * step,
    floorPoly
  );
  if (!walkIn && voidIn) {
    return { intoX: -e.intoX, intoZ: -e.intoZ, len: e.len };
  }
  return e;
}

function wallPriority(kind: 'open' | 'corridor'): number {
  return kind === 'open' ? 2 : 1;
}

export function storyBandForFloorY(y: number): StoryBand {
  const s = Math.round(y / STORY_RISE);
  if (s <= -1) return -1;
  if (s >= 1) return 1;
  return 0;
}

// ── Floor occupancy (Y-slabs) ─────────────────────────────────────────────

export type FloorSurface = {
  id: number;
  poly: Pt[];
  yLo: number;
  yHi: number;
  kind: Room['kind'];
};

/**
 * Does floor surface `s` occupy the wall's vertical mask column?
 * Column = [edgeY − loEps, edgeY + VOID_LOOK_UP_M] with a **hard ceiling**
 * (no upward eps). Next-story geometry at exactly edgeY+STORY_RISE is out.
 * Ramps/decks that enter the column from below still mask (punch-through).
 */
export function yOverlapsSurface(
  edgeY: number,
  s: Pick<FloorSurface, 'yLo' | 'yHi'>,
  loEps = Y_COLUMN_LO_EPS
): boolean {
  const colLo = edgeY - loEps;
  const colHi = edgeY + VOID_LOOK_UP_M; // hard — never +eps
  // Interval overlap: surface [yLo, yHi] ∩ column [colLo, colHi]
  return s.yHi >= colLo && s.yLo <= colHi;
}

function thinPoly(poly: readonly Pt[], maxVerts = 48): Pt[] {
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
 * Corridor void poly from the **same** stations walls extrude (L→…→R rev).
 * Prefer this over outline when available — outline/rail drift wiped one side.
 */
function corridorPolyFromSmooth(
  c: Room,
  d: Hy4Dungeon,
  wfn: ReturnType<typeof dungeonWorldFns>
): Pt[] | null {
  if (c.kind !== 'corridor' || !c.spine) return null;
  const smooth = buildSmoothCorridor(c, d.cellSize, wfn);
  if (!smooth || smooth.stations.length < 2) return null;
  const st = smooth.stations;
  const stride = Math.max(1, Math.floor(st.length / 48));
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i < st.length; i += stride) {
    const S = st[i]!;
    left.push({ x: S.L.x, z: S.L.z });
    right.push({ x: S.R.x, z: S.R.z });
  }
  const last = st[st.length - 1]!;
  if (left[left.length - 1] !== undefined) {
    const pl = left[left.length - 1]!;
    if (Math.hypot(pl.x - last.L.x, pl.z - last.L.z) > 1e-4) {
      left.push({ x: last.L.x, z: last.L.z });
      right.push({ x: last.R.x, z: last.R.z });
    }
  }
  return [...left, ...right.reverse()];
}

/** All walkable floors for void tests (open + corridors, Y-spanned). */
export function buildFloorSurfaces(d: Hy4Dungeon): FloorSurface[] {
  const out: FloorSurface[] = [];
  const wfn = dungeonWorldFns(d);
  for (const c of d.rooms) {
    const y0 = c.y;
    const y1 = c.yEnd ?? c.y;
    let poly: Pt[] | null = null;
    if (c.kind === 'corridor' && c.spine) {
      poly = corridorPolyFromSmooth(c, d, wfn);
    }
    if (!poly || poly.length < 3) {
      if (c.outline.length < 3) continue;
      poly = thinPoly(c.outline, c.kind === 'corridor' ? 56 : 40);
    } else {
      poly = thinPoly(poly, 56);
    }
    out.push({
      id: c.id,
      poly,
      yLo: Math.min(y0, y1),
      yHi: Math.max(y0, y1),
      kind: c.kind,
    });
  }
  return out;
}

/**
 * Does this edge mid's exterior touch void?
 * into → own walkable; exterior = −into.
 *
 * Y: floors in the column [edgeY, edgeY+STORY_RISE−0.01] count (ramp overhead
 * masks lower rims so walls don't punch through the ramp start).
 *
 * - Mid buried: foreign floors only (own mid is on the rim/rail by construction)
 * - Exterior foreign floors: joins / ramp overhead / burial
 * - Own corridor poly: **ignored** here — self-cross is nearSelfCrossCenterline
 *   only. Own-outline tests were false-voiding whole rails when outline ≠ mesh.
 * - Own open poly exterior still counts (rare rim self-touch)
 */
export function segmentTouchesVoid(
  mx: number,
  mz: number,
  intoX: number,
  intoZ: number,
  ownerId: number,
  edgeY: number,
  surfaces: readonly FloorSurface[],
  probe = VOID_PROBE
): boolean {
  let ix = intoX;
  let iz = intoZ;
  const iL = Math.hypot(ix, iz) || 1;
  ix /= iL;
  iz /= iL;

  // Slightly into exterior — and a second step for fat neighbor joins
  const ext: [number, number][] = [
    [mx - ix * probe, mz - iz * probe],
    [mx - ix * probe * 1.5, mz - iz * probe * 1.5],
  ];

  for (const s of surfaces) {
    if (s.poly.length < 3) continue;
    if (!yOverlapsSurface(edgeY, s)) continue;

    const isOwn = s.id === ownerId;
    // Corridor self-footprint: skip (rails sit on/near own ribbon by design)
    if (isOwn && s.kind === 'corridor') continue;

    // Mid burial: only foreign
    if (!isOwn && pointInPoly(mx, mz, s.poly)) return false;

    // Exterior into foreign floor (or own open) → not void
    for (const [ex, ez] of ext) {
      if (pointInPoly(ex, ez, s.poly)) return false;
    }
  }
  return true;
}

/** @deprecated alias */
export function hasXzVoidNeighbor(
  mx: number,
  mz: number,
  intoX: number,
  intoZ: number,
  ownerId: number,
  surfaces: readonly FloorSurface[],
  probe = VOID_PROBE,
  edgeY = 0
): boolean {
  return segmentTouchesVoid(
    mx,
    mz,
    intoX,
    intoZ,
    ownerId,
    edgeY,
    surfaces,
    probe
  );
}

// Mouth types kept as thin stubs so cliffs/caves can reintroduce apertures later
// without a second policy language. Not used by applyWallPolicy.
export type ConnectorMouth = {
  corridorId: number;
  openId: number;
  x: number;
  z: number;
  y: number;
  outX: number;
  outZ: number;
  halfW: number;
  back: number;
  forward: number;
};

export function buildConnectorMouths(_d: Hy4Dungeon): ConnectorMouth[] {
  return [];
}

export function inMouthWedge(
  _mx: number,
  _mz: number,
  _edgeY: number,
  _openId: number,
  _mouths: readonly ConnectorMouth[]
): boolean {
  return false;
}

export function inConnectorMouth(
  mx: number,
  mz: number,
  edgeY: number,
  ownerId: number,
  mouths: readonly ConnectorMouth[]
): boolean {
  return inMouthWedge(mx, mz, edgeY, ownerId, mouths);
}

// ── Edge collection ───────────────────────────────────────────────────────

function collectCorridorRailEdges(
  c: Room,
  d: Hy4Dungeon,
  wfn: ReturnType<typeof dungeonWorldFns>
): WallEdge[] {
  const smooth = buildSmoothCorridor(c, d.cellSize, wfn);
  if (!smooth || smooth.stations.length < 2) return [];
  const st = smooth.stations;
  const edges: WallEdge[] = [];
  const pri = wallPriority('corridor');

  // Continuous stations — floor density
  for (let i = 0; i < st.length - 1; i++) {
    const a = st[i]!;
    const b = st[i + 1]!;
    const y0 = a.y;
    const y1 = b.y;
    const segStory = storyBandForFloorY((y0 + y1) * 0.5);
    const sMid = (a.s + b.s) * 0.5;
    let nx = a.nx + b.nx;
    let nz = a.nz + b.nz;
    const nL = Math.hypot(nx, nz) || 1;
    nx /= nL;
    nz /= nL;

    if (Math.hypot(b.L.x - a.L.x, b.L.z - a.L.z) >= MIN_EDGE) {
      edges.push({
        ownerId: c.id,
        priority: pri,
        story: segStory,
        ax: a.L.x,
        az: a.L.z,
        bx: b.L.x,
        bz: b.L.z,
        intoX: -nx,
        intoZ: -nz,
        floorTopA: y0,
        floorTopB: y1,
        stop: false,
        levelPair: true,
        spineS: sMid,
      });
    }
    if (Math.hypot(b.R.x - a.R.x, b.R.z - a.R.z) >= MIN_EDGE) {
      edges.push({
        ownerId: c.id,
        priority: pri,
        story: segStory,
        ax: a.R.x,
        az: a.R.z,
        bx: b.R.x,
        bz: b.R.z,
        intoX: nx,
        intoZ: nz,
        floorTopA: y0,
        floorTopB: y1,
        stop: false,
        levelPair: true,
        spineS: sMid,
      });
    }
  }
  return edges;
}

function collectOpenRimEdges(
  c: Room,
  _wfn: ReturnType<typeof dungeonWorldFns>
): WallEdge[] {
  if (c.outline.length < 3) return [];
  const rim = ensureWallRateRim(c.outline, true);
  c.outline = rim;
  const pts = dedupeRing(rim.map((p) => ({ x: p.x, z: p.z, t: p.t })));
  if (pts.length < 3) return [];
  const n = pts.length;
  const ccw = ringIsCcw(pts);
  const pri = wallPriority(c.kind);
  const edges: WallEdge[] = [];
  for (let i = 0; i < n; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    if (Math.hypot(b.x - a.x, b.z - a.z) < MIN_EDGE) continue;
    const e = edgeFrameForFloor(a.x, a.z, b.x, b.z, ccw, pts);
    edges.push({
      ownerId: c.id,
      priority: pri,
      story: c.story,
      ax: a.x,
      az: a.z,
      bx: b.x,
      bz: b.z,
      intoX: e.intoX,
      intoZ: e.intoZ,
      floorTopA: c.y,
      floorTopB: c.y,
      stop: false,
    });
  }
  return edges;
}

function collectWallEdges(d: Hy4Dungeon): WallEdge[] {
  const edges: WallEdge[] = [];
  const wfn = dungeonWorldFns(d);
  for (const c of d.rooms) {
    if (c.kind === 'corridor' && c.spine) {
      if (c.outline.length >= 3) {
        c.outline = ensureWallRateRim(c.outline, true);
      }
      edges.push(...collectCorridorRailEdges(c, d, wfn));
    } else if (c.kind === 'open' && c.outline.length >= 3) {
      edges.push(...collectOpenRimEdges(c, wfn));
    }
  }
  return edges;
}

// ── Policy: wall iff mid exterior touches void (whole edge keep/drop) ─────

function edgeMid(e: WallEdge): { mx: number; mz: number; y: number } {
  return {
    mx: (e.ax + e.bx) * 0.5,
    mz: (e.az + e.bz) * 0.5,
    y: (e.floorTopA + e.floorTopB) * 0.5,
  };
}

type SpineSample = { x: number; z: number; s: number; y: number; hw: number };

/**
 * Non-local centerline proximity for one corridor (meters / arc s).
 * Catches figure‑8 / self-cross zones that thinned outline polys miss —
 * and clears orphan wall stubs that still see a false void pocket.
 */
function buildCorridorSpineSamples(
  d: Hy4Dungeon
): Map<number, SpineSample[]> {
  const wfn = dungeonWorldFns(d);
  const map = new Map<number, SpineSample[]>();
  for (const c of d.rooms) {
    if (c.kind !== 'corridor' || !c.spine) continue;
    const smooth = buildSmoothCorridor(c, d.cellSize, wfn);
    if (!smooth || smooth.stations.length < 2) continue;
    // Stride samples for speed; keep enough for cross detection
    const st = smooth.stations;
    const stride = Math.max(1, Math.floor(st.length / 64));
    const samples: SpineSample[] = [];
    for (let i = 0; i < st.length; i += stride) {
      const S = st[i]!;
      samples.push({
        x: S.c.x,
        z: S.c.z,
        s: S.s,
        y: S.y,
        hw: S.hw,
      });
    }
    // Always include last
    const last = st[st.length - 1]!;
    if (samples[samples.length - 1]?.s !== last.s) {
      samples.push({
        x: last.c.x,
        z: last.c.z,
        s: last.s,
        y: last.y,
        hw: last.hw,
      });
    }
    map.set(c.id, samples);
  }
  return map;
}

/**
 * True if (mx,mz) sits in another arm of the same corridor (true plan self-cross).
 *
 * Strict — free-rim slope elbows put a rail within ~hw of a non-local centerline
 * without actually crossing; that wiped whole grade sides. Require deep inside
 * the other arm (d ≲ 0.85·hw) and larger arc separation.
 */
export function nearSelfCrossCenterline(
  mx: number,
  mz: number,
  spineS: number | undefined,
  samples: readonly SpineSample[],
  /** Min arc separation in s∈[0,1] to count as non-local. */
  minArcS = 0.22,
  edgeY?: number
): boolean {
  if (!samples.length) return false;
  const s0 = spineS ?? 0;
  for (const p of samples) {
    if (Math.abs(p.s - s0) < minArcS) continue;
    if (edgeY != null && Math.abs(edgeY - p.y) > Y_SLAB_EPS) continue;
    const d = Math.hypot(mx - p.x, mz - p.z);
    // Deep inside other arm only (not rail sitting near a kinked neighbor)
    if (d < p.hw * 0.85) return true;
  }
  return false;
}

function isSlopedRoom(c: Room | undefined): boolean {
  return !!c && c.yEnd != null && Math.abs(c.yEnd - c.y) > 1e-9;
}

/**
 * Wall every densified segment whose mid exterior touches void,
 * except true corridor self-cross (flat halls only — slopes use free-rim
 * elbows that false-trigger plan proximity).
 */
function applyWallPolicy(edges: WallEdge[], d: Hy4Dungeon): void {
  const surfaces = buildFloorSurfaces(d);
  const spines = buildCorridorSpineSamples(d);
  const byId = new Map(d.rooms.map((r) => [r.id, r]));
  const kept: WallEdge[] = [];
  for (const e of edges) {
    const { mx, mz, y } = edgeMid(e);
    const owner = byId.get(e.ownerId);

    // Flat corridors only: suppress figure‑8 core. Slopes: free-rim kinks
    // look like self-cross but aren't — keep both grade rails.
    const spine = spines.get(e.ownerId);
    if (
      spine &&
      !isSlopedRoom(owner) &&
      nearSelfCrossCenterline(mx, mz, e.spineS, spine, 0.22, y)
    ) {
      continue;
    }

    if (
      segmentTouchesVoid(
        mx,
        mz,
        e.intoX,
        e.intoZ,
        e.ownerId,
        y,
        surfaces,
        VOID_PROBE
      )
    ) {
      kept.push({ ...e, stop: false });
    }
  }
  edges.length = 0;
  for (const p of kept) edges.push(p);
}

// ── Extrude backends ──────────────────────────────────────────────────────

function extrudeLevelPairWall(
  THREE: THREE_NS,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  y0: number,
  y1: number,
  wallH: number,
  intoX: number,
  intoZ: number
): BufferGeo | null {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (len < MIN_EDGE) return null;

  let nx = intoX;
  let nz = intoZ;
  const nL = Math.hypot(nx, nz);
  if (nL < 1e-8) {
    nx = -dz / len;
    nz = dx / len;
  } else {
    nx /= nL;
    nz /= nL;
  }

  const lip = Math.max(FLOOR_WALL_JOIN, FLOOR_H * 1.5);
  const s = FLOOR_WALL_JOIN;
  const segs = JOIN_PARABOLA_SEGMENTS;
  const wt = Math.max(0.08, WALL_T);
  const wh = Math.max(0.15, wallH);
  const yBot = -FLOOR_H;
  const ySink = -WALL_FLOOR_OVERLAP;

  const prof: { x: number; y: number }[] = [];
  prof.push({ x: 0, y: yBot });
  prof.push({ x: lip, y: yBot });
  prof.push({ x: lip, y: 0 });
  prof.push({ x: s, y: 0 });
  for (let i = 1; i <= segs; i++) {
    const t = i / segs;
    const u = 1 - t;
    prof.push({ x: s * u * u, y: s * t * t });
  }
  prof.push({ x: 0, y: wh });
  prof.push({ x: -wt, y: wh });
  prof.push({ x: -wt, y: ySink });
  const p0 = prof[0]!;
  if (
    Math.hypot(
      prof[prof.length - 1]!.x - p0.x,
      prof[prof.length - 1]!.y - p0.y
    ) > 1e-9
  ) {
    prof.push({ x: p0.x, y: p0.y });
  }

  const positions: number[] = [];
  const indices: number[] = [];
  const n = prof.length;
  for (const p of prof) {
    positions.push(ax + nx * p.x, y0 + p.y, az + nz * p.x);
  }
  for (const p of prof) {
    positions.push(bx + nx * p.x, y1 + p.y, bz + nz * p.x);
  }
  for (let i = 0; i < n - 1; i++) {
    indices.push(i, n + i, n + i + 1, i, n + i + 1, i + 1);
  }
  if (indices.length < 3) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(new Float32Array(positions), 3)
  );
  geo.setIndex(indices);
  if (geo.computeVertexNormals) geo.computeVertexNormals();
  return geo;
}

function extrudeFloorEdgeUnit(
  THREE: THREE_NS,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  floorTopA: number,
  floorTopB: number,
  wallH: number,
  intoX: number,
  intoZ: number
): BufferGeo | null {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (len < MIN_EDGE) return null;
  const ux = dx / len;
  const uz = dz / len;
  let nx = intoX;
  let nz = intoZ;
  const nL = Math.hypot(nx, nz);
  if (nL < 1e-8) {
    nx = -uz;
    nz = ux;
  } else {
    nx /= nL;
    nz /= nL;
  }

  const lip = Math.max(FLOOR_WALL_JOIN, FLOOR_H * 1.5);
  const s = FLOOR_WALL_JOIN;
  const segs = JOIN_PARABOLA_SEGMENTS;
  const wt = Math.max(0.08, WALL_T);
  const wh = Math.max(0.15, wallH);
  const yBot = -FLOOR_H;
  const ySink = -WALL_FLOOR_OVERLAP;

  const shape = new THREE.Shape();
  shape.moveTo(0, yBot);
  shape.lineTo(lip, yBot);
  shape.lineTo(lip, 0);
  shape.lineTo(s, 0);
  for (let i = 1; i <= segs; i++) {
    const t = i / segs;
    const u = 1 - t;
    shape.lineTo(s * u * u, s * t * t);
  }
  shape.lineTo(0, wh);
  shape.lineTo(-wt, wh);
  shape.lineTo(-wt, ySink);
  shape.lineTo(0, yBot);

  const bevel = wallSegmentBevel(len, wt * 0.55, lip * 0.45);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: bevel.depth,
    bevelEnabled: bevel.bevelEnabled,
    bevelThickness: bevel.bevelThickness,
    bevelSize: bevel.bevelSize,
    bevelOffset: bevel.bevelOffset,
    bevelSegments: bevel.bevelSegments,
    curveSegments: 1,
    steps: 1,
  });

  const yaw = Math.atan2(ux, uz);
  const mapXx = Math.cos(yaw);
  const mapXz = -Math.sin(yaw);
  if (mapXx * nx + mapXz * nz < 0) geo.scale(-1, 1, 1);
  geo.rotateY(yaw);
  const depth = bevel.depth;
  const along0 = Math.max(0, (len - depth) * 0.5);
  geo.translate(ax + ux * along0, floorTopA, az + uz * along0);

  const rise = floorTopB - floorTopA;
  if (Math.abs(rise) > 1e-12) {
    const pos = geo.getAttribute('position');
    if (pos && pos.count > 0) {
      const arr = pos.array as Float32Array | undefined;
      if (arr && arr.length >= pos.count * 3) {
        for (let i = 0; i < pos.count; i++) {
          const px = arr[i * 3]!;
          const py = arr[i * 3 + 1]!;
          const pz = arr[i * 3 + 2]!;
          const along = (px - ax) * ux + (pz - az) * uz;
          const t = Math.max(0, Math.min(1, along / len));
          arr[i * 3 + 1] = floorTopA + rise * t + (py - floorTopA);
        }
      }
    }
  }

  if (geo.computeVertexNormals) geo.computeVertexNormals();
  return geo;
}

export function buildFloorEdgeShells(
  THREE: THREE_NS,
  d: Hy4Dungeon
): BufferGeo[] {
  const out: BufferGeo[] = [];
  const wallH = PARAPET_H;
  const edges = collectWallEdges(d);
  applyWallPolicy(edges, d);
  for (const e of edges) {
    if (e.stop) continue;
    const g = e.levelPair
      ? extrudeLevelPairWall(
          THREE,
          e.ax,
          e.az,
          e.bx,
          e.bz,
          e.floorTopA,
          e.floorTopB,
          wallH,
          e.intoX,
          e.intoZ
        )
      : extrudeFloorEdgeUnit(
          THREE,
          e.ax,
          e.az,
          e.bx,
          e.bz,
          e.floorTopA,
          e.floorTopB,
          wallH,
          e.intoX,
          e.intoZ
        );
    if (g) out.push(g);
  }
  return out;
}

/**
 * Open rim edges that do NOT touch void (join / connection openings).
 * Pure void-neighbor measure — no mouth geometry.
 */
export function slopedCorridorMouthMaskCount(d: Hy4Dungeon): number {
  const surfaces = buildFloorSurfaces(d);
  const edges = collectWallEdges(d);
  const byId = new Map(d.rooms.map((c) => [c.id, c]));
  let n = 0;
  for (const e of edges) {
    const owner = byId.get(e.ownerId);
    if (!owner || owner.kind !== 'open') continue;
    const { mx, mz, y } = edgeMid(e);
    if (
      !segmentTouchesVoid(
        mx,
        mz,
        e.intoX,
        e.intoZ,
        e.ownerId,
        y,
        surfaces,
        VOID_PROBE
      )
    ) {
      n++;
    }
  }
  return n;
}

export function collectStoppedWallStats(d: Hy4Dungeon): {
  total: number;
  live: number;
  corridorLive: number;
  openLive: number;
  openRimCandidates: number;
  openCoverage: number;
  /** Open edges with non-void exterior (joins / connections). */
  joinOpens: number;
} {
  const raw = collectWallEdges(d);
  const byId = new Map(d.rooms.map((c) => [c.id, c]));
  let openRimCandidates = 0;
  for (const e of raw) {
    if (byId.get(e.ownerId)?.kind === 'open') openRimCandidates++;
  }
  const total = raw.length;
  // Count join opens on the same candidate set (before policy drops them)
  const surfaces = buildFloorSurfaces(d);
  let joinOpens = 0;
  for (const e of raw) {
    if (byId.get(e.ownerId)?.kind !== 'open') continue;
    const mx = (e.ax + e.bx) * 0.5;
    const mz = (e.az + e.bz) * 0.5;
    const y = (e.floorTopA + e.floorTopB) * 0.5;
    if (
      !segmentTouchesVoid(
        mx,
        mz,
        e.intoX,
        e.intoZ,
        e.ownerId,
        y,
        surfaces,
        VOID_PROBE
      )
    ) {
      joinOpens++;
    }
  }
  applyWallPolicy(raw, d);
  let corridorLive = 0;
  let openLive = 0;
  for (const e of raw) {
    const o = byId.get(e.ownerId);
    if (o?.kind === 'corridor') corridorLive++;
    else if (o?.kind === 'open') openLive++;
  }
  return {
    total,
    live: raw.length,
    corridorLive,
    openLive,
    openRimCandidates,
    openCoverage:
      openRimCandidates > 0 ? openLive / openRimCandidates : 1,
    joinOpens,
  };
}
