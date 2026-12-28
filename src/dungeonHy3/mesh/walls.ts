/**
 * Wall extrudes: densified rim edges (open rooms) or spine rails (corridors).
 * Profile XY = floor lip + 5u parabola cove + upright wall.
 *
 * Corridors MUST use rails + station Y (not closed-rim projection). Rim-chord
 * walls on a slope fan "into" normals and Y-shear per facet → visible bank.
 */
import {
  FLOOR_H,
  FLOOR_WALL_JOIN,
  JOIN_PARABOLA_SEGMENTS,
  PARAPET_H,
  RIM_SAMPLE_STEP,
  WALL_FLOOR_OVERLAP,
  WALL_T,
} from '../config';
import { dedupeRing, ensureWallRateRim, pointInPoly, signedArea } from '../densify';
import { roomFloorTopsOnRim } from '../seating';
import type { Hy3Dungeon, Pt, Room, StoryBand } from '../types';
import { dungeonWorldFns } from '../types';
import { buildSmoothCorridor } from './corridorStrips';
import type { BufferGeo, THREE_NS } from './three';
import { wallSegmentBevel } from './three';

const MIN_EDGE = RIM_SAMPLE_STEP * 0.25;
const MEET_EPS = RIM_SAMPLE_STEP * 0.9;
const MEET_EPS2 = MEET_EPS * MEET_EPS;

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
  /**
   * Corridor long faces: floor Y only at ends (yA, yB), same numbers for L and R.
   * No projection shear (that tilts L vs R when the frame rotates).
   */
  levelPair?: boolean;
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
  const walkIn = pointInPoly(mx + e.intoX * step, mz + e.intoZ * step, floorPoly);
  const voidIn = pointInPoly(mx - e.intoX * step, mz - e.intoZ * step, floorPoly);
  if (!walkIn && voidIn) {
    return { intoX: -e.intoX, intoZ: -e.intoZ, len: e.len };
  }
  return e;
}

function dist2XZ(ax: number, az: number, bx: number, bz: number): number {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
}

function edgesMeetFully(
  ax: number, az: number, bx: number, bz: number,
  cx: number, cz: number, dx: number, dz: number
): boolean {
  const same =
    dist2XZ(ax, az, cx, cz) <= MEET_EPS2 &&
    dist2XZ(bx, bz, dx, dz) <= MEET_EPS2;
  if (same) return true;
  return (
    dist2XZ(ax, az, dx, dz) <= MEET_EPS2 &&
    dist2XZ(bx, bz, cx, cz) <= MEET_EPS2
  );
}

function wallPriority(kind: 'open' | 'corridor'): number {
  return kind === 'open' ? 2 : 1;
}

function corridorMouthLinks(d: Hy3Dungeon): Map<number, Set<number>> {
  const linked = new Map<number, Set<number>>();
  const add = (a: number, b: number) => {
    let sa = linked.get(a);
    if (!sa) {
      sa = new Set();
      linked.set(a, sa);
    }
    let sb = linked.get(b);
    if (!sb) {
      sb = new Set();
      linked.set(b, sb);
    }
    sa.add(b);
    sb.add(a);
  };
  for (const c of d.rooms) {
    if (c.kind !== 'corridor') continue;
    if (c.linkA != null) add(c.id, c.linkA);
    if (c.linkB != null) add(c.id, c.linkB);
  }
  return linked;
}

function wallsMayMeet(
  idA: number,
  storyA: StoryBand,
  idB: number,
  storyB: StoryBand,
  linked: Map<number, Set<number>>
): boolean {
  if (storyA === storyB) return true;
  return linked.get(idA)?.has(idB) ?? false;
}

/**
 * Corridor long-face walls from the same stations as the floor.
 * Left and right segments between station i→i+1 both use floorTopA=y_i, floorTopB=y_{i+1}
 * (same numbers). Built as explicit panels — no projection shear.
 */
function collectCorridorRailEdges(
  c: Room,
  d: Hy3Dungeon,
  wfn: ReturnType<typeof dungeonWorldFns>
): WallEdge[] {
  // Same stations as the floor — L[i]/R[i] share y[i] by index
  const smooth = buildSmoothCorridor(c, d.cellSize, wfn);
  if (!smooth || smooth.stations.length < 2) return [];
  const st = smooth.stations;
  const edges: WallEdge[] = [];
  const pri = wallPriority('corridor');

  for (let i = 0; i < st.length - 1; i++) {
    const a = st[i]!;
    const b = st[i + 1]!;
    // Index parity: one y0, one y1 for BOTH long faces
    const y0 = a.y;
    const y1 = b.y;
    let nx = a.nx + b.nx;
    let nz = a.nz + b.nz;
    const nL = Math.hypot(nx, nz) || 1;
    nx /= nL;
    nz /= nL;

    // Always emit both rails for the same station pair (no one-sided skip)
    if (Math.hypot(b.L.x - a.L.x, b.L.z - a.L.z) >= 1e-6) {
      edges.push({
        ownerId: c.id,
        priority: pri,
        story: c.story,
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
      });
    }
    if (Math.hypot(b.R.x - a.R.x, b.R.z - a.R.z) >= 1e-6) {
      edges.push({
        ownerId: c.id,
        priority: pri,
        story: c.story,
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
      });
    }
  }
  return edges;
}

function collectOpenRimEdges(
  c: Room,
  wfn: ReturnType<typeof dungeonWorldFns>
): WallEdge[] {
  if (c.outline.length < 3) return [];
  const rim = ensureWallRateRim(c.outline, true);
  c.outline = rim;
  const pts = dedupeRing(rim.map((p) => ({ x: p.x, z: p.z, t: p.t })));
  if (pts.length < 3) return [];
  const n = pts.length;
  const ccw = ringIsCcw(pts);
  const pri = wallPriority(c.kind);
  // Open pads are flat; corridor rims only used if rail path unavailable
  const rimTops =
    c.yEnd != null && c.kind === 'corridor'
      ? roomFloorTopsOnRim(c, pts, wfn)
      : null;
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
      floorTopA: rimTops ? rimTops[i]! : c.y,
      floorTopB: rimTops ? rimTops[(i + 1) % n]! : c.y,
      stop: false,
    });
  }
  return edges;
}

function collectWallEdges(d: Hy3Dungeon): WallEdge[] {
  const edges: WallEdge[] = [];
  const wfn = dungeonWorldFns(d);
  for (const c of d.rooms) {
    if (c.kind === 'corridor' && c.spine) {
      // Keep outline densified for mouth mask / floor; walls from same stations
      if (c.outline.length >= 3) {
        c.outline = ensureWallRateRim(c.outline, true);
      }
      edges.push(...collectCorridorRailEdges(c, d, wfn));
    } else if (c.outline.length >= 3) {
      edges.push(...collectOpenRimEdges(c, wfn));
    }
  }
  return edges;
}

function stopExtrudesAfterWallsMeet(edges: WallEdge[], d: Hy3Dungeon): void {
  const pads: { id: number; story: StoryBand; poly: Pt[] }[] = [];
  for (const c of d.rooms) {
    if (c.outline.length < 3) continue;
    pads.push({
      id: c.id,
      story: c.story,
      poly: c.outline.map((p) => ({ x: p.x, z: p.z })),
    });
  }
  const linked = corridorMouthLinks(d);
  const n = edges.length;
  for (let i = 0; i < n; i++) {
    const a = edges[i]!;
    if (a.stop) continue;
    for (let j = i + 1; j < n; j++) {
      const b = edges[j]!;
      if (b.stop) continue;
      if (a.ownerId === b.ownerId) continue;
      if (!wallsMayMeet(a.ownerId, a.story, b.ownerId, b.story, linked)) continue;
      if (!edgesMeetFully(a.ax, a.az, a.bx, a.bz, b.ax, b.az, b.bx, b.bz)) continue;
      const aWins =
        a.priority > b.priority ||
        (a.priority === b.priority && a.ownerId <= b.ownerId);
      if (aWins) b.stop = true;
      else a.stop = true;
    }
  }
  for (const e of edges) {
    if (e.stop) continue;
    const mx = (e.ax + e.bx) * 0.5;
    const mz = (e.az + e.bz) * 0.5;
    for (const pad of pads) {
      if (pad.id === e.ownerId) continue;
      if (!wallsMayMeet(e.ownerId, e.story, pad.id, pad.story, linked)) continue;
      if (pad.poly.length < 3) continue;
      if (pointInPoly(mx, mz, pad.poly)) {
        e.stop = true;
        break;
      }
    }
  }
}

/**
 * Corridor wall panel with explicit end heights y0, y1.
 * Profile (into, up) is lofted between ends — floor Y at ends is exactly y0/y1
 * for every profile point (no projection). Left and right panels for the same
 * station pair pass the same y0, y1 → no tilt.
 */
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

  // Profile samples (into, heightAboveFloor)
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
  // close back to start for side sealing
  const p0 = prof[0]!;
  if (
    Math.hypot(prof[prof.length - 1]!.x - p0.x, prof[prof.length - 1]!.y - p0.y) >
    1e-9
  ) {
    prof.push({ x: p0.x, y: p0.y });
  }

  const positions: number[] = [];
  const indices: number[] = [];
  const n = prof.length;

  // Ring A at (ax,az) with floor y0; ring B at (bx,bz) with floor y1
  for (const p of prof) {
    positions.push(ax + nx * p.x, y0 + p.y, az + nz * p.x);
  }
  for (const p of prof) {
    positions.push(bx + nx * p.x, y1 + p.y, bz + nz * p.x);
  }
  for (let i = 0; i < n - 1; i++) {
    const a0 = i;
    const a1 = i + 1;
    const b0 = n + i;
    const b1 = n + i + 1;
    indices.push(a0, b0, b1, a0, b1, a1);
  }
  // Cap ends (optional thin seals)
  // skip — open along join with next segment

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
  if (mapXx * nx + mapXz * nz < 0) {
    geo.scale(-1, 1, 1);
  }
  geo.rotateY(yaw);
  const pad = Math.max(0, (len - bevel.depth) * 0.5);
  geo.translate(ax + ux * pad, floorTopA, az + uz * pad);

  // Open-room / flat: shear along the wall edge only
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
          const profileH = py - floorTopA;
          arr[i * 3 + 1] = floorTopA + rise * t + profileH;
        }
      }
    }
  }

  if (geo.computeVertexNormals) geo.computeVertexNormals();
  return geo;
}

export function buildFloorEdgeShells(
  THREE: THREE_NS,
  d: Hy3Dungeon
): BufferGeo[] {
  const out: BufferGeo[] = [];
  const wallH = PARAPET_H;
  const edges = collectWallEdges(d);
  stopExtrudesAfterWallsMeet(edges, d);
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

/** Pure mouth-mask count (no THREE) for tests. */
export function slopedCorridorMouthMaskCount(d: Hy3Dungeon): number {
  const edges = collectWallEdges(d);
  const linked = corridorMouthLinks(d);
  const byId = new Map(d.rooms.map((c) => [c.id, c]));
  let n = 0;
  for (const e of edges) {
    const owner = byId.get(e.ownerId);
    if (!owner || owner.kind !== 'corridor') continue;
    const mx = (e.ax + e.bx) * 0.5;
    const mz = (e.az + e.bz) * 0.5;
    const mates = linked.get(e.ownerId);
    if (!mates) continue;
    for (const mid of mates) {
      const pad = byId.get(mid);
      if (!pad || pad.outline.length < 3) continue;
      if (pad.story === e.story) continue;
      if (pointInPoly(mx, mz, pad.outline)) {
        n++;
        break;
      }
    }
  }
  return n;
}
