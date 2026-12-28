/**
 * One mesh for the hybrid arena — everything is a room.
 *
 *   1. Sample plan curve at RIM_SAMPLE_STEP (equal arc segments)
 *   2. Floor prism uses those exact verts (side faces = densified segments)
 *   3. Per densified edge: ONE ExtrudeGeometry (floor lip + cove + wall)
 *      from the same A→B sample pair as the floor side
 *
 * Floor and wall share sample rate and segment length. No bevel-warped silhouette.
 */
import {
  BEVEL_SEGMENTS,
  FLOOR_BEVEL,
  FLOOR_H,
  FLOOR_WALL_JOIN,
  JOIN_PARABOLA_SEGMENTS,
  PARAPET_H,
  RIM_SAMPLE_STEP,
  SURFACE_FLOOR,
  WALL_BEVEL,
  WALL_FLOOR_OVERLAP,
  WALL_T,
} from './config';
import { buildCorridorRails, ensureWallRateRim } from './footprint';
import {
  corridorSpinePlan,
  floorTopAtStation,
  roomFloorTopsOnRim,
} from './seating';
import type { HybridClearing, HybridDungeon, Pt } from './types';
import { worldX as wxOf, worldZ as wzOf } from './types';

// ── Minimal THREE surface (A-Frame window) ────────────────────────────────

type Vec3 = { x: number; y: number; z: number; set: (x: number, y: number, z: number) => Vec3 };
type Box3 = {
  min: Vec3;
  max: Vec3;
  isEmpty: () => boolean;
};

type BufferGeo = {
  setAttribute: (n: string, a: unknown) => void;
  setIndex: (a: number[] | unknown) => void;
  getAttribute: (n: string) => {
    count: number;
    getX: (i: number) => number;
    getY: (i: number) => number;
    getZ: (i: number) => number;
    array?: ArrayLike<number>;
  } | null;
  index: { count: number; getX: (i: number) => number; array?: ArrayLike<number> } | null;
  rotateX: (a: number) => void;
  rotateY: (a: number) => void;
  translate: (x: number, y: number, z: number) => void;
  scale: (x: number, y: number, z: number) => void;
  computeVertexNormals?: () => void;
  computeBoundingBox?: () => void;
  boundingBox?: Box3 | null;
  dispose?: () => void;
};

type THREE_NS = {
  Shape: new () => {
    moveTo: (x: number, y: number) => void;
    lineTo: (x: number, y: number) => void;
    closePath: () => void;
  };
  ExtrudeGeometry: new (
    shape: unknown,
    opts: Record<string, unknown>
  ) => BufferGeo;
  BufferGeometry: new () => BufferGeo;
  Float32BufferAttribute: new (arr: number[] | Float32Array, itemSize: number) => unknown;
  MeshStandardMaterial: new (opts: object) => unknown;
  Mesh: new (geo: unknown, mat: unknown) => {
    castShadow: boolean;
    receiveShadow: boolean;
  };
  Color: new (c: string) => unknown;
  DoubleSide: number;
};

function getTHREE(): THREE_NS | null {
  const w = window as unknown as {
    AFRAME?: { THREE?: THREE_NS };
    THREE?: THREE_NS;
  };
  return w.AFRAME?.THREE ?? w.THREE ?? null;
}

// ── Bevel (aframe) ────────────────────────────────────────────────────────

type BevelOpts = {
  bevelEnabled: boolean;
  bevelThickness: number;
  bevelSize: number;
  bevelOffset: number;
  bevelSegments: number;
  depth: number;
};

/**
 * aframe-style ExtrudeGeometry bevel — prefers bevelEnabled:true.
 * Negative offset keeps mid-body silhouette; depth shrinks so final
 * height still matches target after both end bevels.
 */
function computeBevel(
  targetHeight: number,
  halfA: number,
  halfB: number,
  prefer: number
): BevelOpts {
  const minHalf = Math.min(Math.abs(halfA), Math.abs(halfB));
  const maxSize = minHalf * 0.42;
  const maxThick = targetHeight * 0.35;
  let bs = Math.min(prefer, maxSize, maxThick);
  let bt = Math.min(prefer, maxSize, maxThick);
  // Push minimal bevel whenever solid can take it
  if ((bs < 0.012 || bt < 0.012) && minHalf >= 0.035 && targetHeight >= 0.08) {
    bs = Math.min(0.014, maxSize, maxThick);
    bt = bs;
  }
  if (bs < 0.006 || bt < 0.006 || targetHeight < 0.05) {
    return {
      bevelEnabled: false,
      bevelThickness: 0,
      bevelSize: 0,
      bevelOffset: 0,
      bevelSegments: 0,
      depth: Math.max(0.04, targetHeight),
    };
  }
  return {
    bevelEnabled: true,
    bevelThickness: bt,
    bevelSize: bs,
    bevelOffset: -bs,
    bevelSegments: BEVEL_SEGMENTS,
    depth: Math.max(0.04, targetHeight - 2 * bt),
  };
}

// ── Plan helpers ──────────────────────────────────────────────────────────

function dedupeRing(pts: readonly Pt[]): Pt[] {
  if (!pts.length) return [];
  const out = pts.map((p) => ({ x: p.x, z: p.z }));
  const a = out[0]!;
  const b = out[out.length - 1]!;
  if (Math.hypot(a.x - b.x, a.z - b.z) < 1e-6) out.pop();
  return out;
}

/**
 * Ear-clip triangulation of a simple densified ring (CCW or CW).
 * Returns index triples into `ring`.
 */
function triangulateRing(ring: readonly Pt[]): number[][] {
  const n = ring.length;
  if (n < 3) return [];
  if (n === 3) return [[0, 1, 2]];

  // Work list of vertex indices
  const idx: number[] = [];
  for (let i = 0; i < n; i++) idx.push(i);

  const area =
    ring.reduce((a, p, i) => {
      const q = ring[(i + 1) % n]!;
      return a + p.x * q.z - q.x * p.z;
    }, 0) * 0.5;
  const ccw = area >= 0;

  const isEar = (i0: number, i1: number, i2: number): boolean => {
    const a = ring[i0]!;
    const b = ring[i1]!;
    const c = ring[i2]!;
    // Convex tip
    const cross = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
    if (ccw ? cross <= 1e-12 : cross >= -1e-12) return false;
    // No other vertex inside triangle
    for (const k of idx) {
      if (k === i0 || k === i1 || k === i2) continue;
      const p = ring[k]!;
      const b0 = (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x);
      const b1 = (c.x - b.x) * (p.z - b.z) - (c.z - b.z) * (p.x - b.x);
      const b2 = (a.x - c.x) * (p.z - c.z) - (a.z - c.z) * (p.x - c.x);
      const inside = ccw
        ? b0 >= -1e-12 && b1 >= -1e-12 && b2 >= -1e-12
        : b0 <= 1e-12 && b1 <= 1e-12 && b2 <= 1e-12;
      if (inside) return false;
    }
    return true;
  };

  const tris: number[][] = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < n * n) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const i0 = idx[(i - 1 + idx.length) % idx.length]!;
      const i1 = idx[i]!;
      const i2 = idx[(i + 1) % idx.length]!;
      if (!isEar(i0, i1, i2)) continue;
      // Top face winding: CCW when viewed from above
      if (ccw) tris.push([i0, i1, i2]);
      else tris.push([i0, i2, i1]);
      idx.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) break;
  }
  if (idx.length === 3) {
    const [a, b, c] = idx;
    if (ccw) tris.push([a!, b!, c!]);
    else tris.push([a!, c!, b!]);
  }
  return tris;
}

/**
 * Floor prism from a wall-rate densified ring.
 *
 * Every boundary segment is an exact densified sample edge (same verts /
 * segment length as the floor-edge wall extrudes). No ExtrudeGeometry bevel
 * that rewrites the silhouette away from the sample curve.
 *
 * `yTopAt[i]` optional per-vert floor-top Y (sloped corridors). Flat → constant yBot+h.
 */
function extrudeDensifiedFloorPrism(
  THREE: THREE_NS,
  outline: readonly Pt[],
  yBot: number,
  height: number,
  yTopAt?: readonly number[]
): BufferGeo | null {
  // Force equal arc-length samples at RIM_SAMPLE_STEP
  const ring = ensureWallRateRim(dedupeRing(outline), true);
  if (ring.length < 3) return null;
  const h = Math.max(0.08, height);
  const n = ring.length;
  // If yTopAt was built on pre-densify outline, re-sample is wrong length — require match
  const tops =
    yTopAt && yTopAt.length === n
      ? yTopAt
      : null;

  const positions: number[] = [];
  // bottom 0..n-1, top n..2n-1 — exact densified plan verts
  for (let i = 0; i < n; i++) {
    const p = ring[i]!;
    const yt = tops ? tops[i]! : yBot + h;
    positions.push(p.x, yt - h, p.z);
  }
  for (let i = 0; i < n; i++) {
    const p = ring[i]!;
    const yt = tops ? tops[i]! : yBot + h;
    positions.push(p.x, yt, p.z);
  }

  const indices: number[] = [];
  // Side quads: one per densified segment (same edges walls use)
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const b0 = i;
    const b1 = j;
    const t0 = n + i;
    const t1 = n + j;
    // outward-ish; DoubleSide material so winding is fine
    indices.push(b0, b1, t1, b0, t1, t0);
  }
  // Top + bottom from densified verts only
  const tris = triangulateRing(ring);
  for (const t of tris) {
    const [a, b, c] = t;
    if (a === undefined || b === undefined || c === undefined) continue;
    indices.push(n + a, n + b, n + c); // top
    indices.push(c, b, a); // bottom (flipped)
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

/**
 * Per-edge frame on a densified floor curve.
 * CCW ring → left of A→B is floor-facing (into walk).
 */
function edgeFrame(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  ccw: boolean
): {
  intoX: number;
  intoZ: number;
  ox: number;
  oz: number;
  ux: number;
  uz: number;
  len: number;
} {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz) || 1;
  const ux = dx / len;
  const uz = dz / len;
  const leftX = -uz;
  const leftZ = ux;
  const intoX = ccw ? leftX : -leftX;
  const intoZ = ccw ? leftZ : -leftZ;
  return {
    intoX,
    intoZ,
    ox: -intoX,
    oz: -intoZ,
    ux,
    uz,
    len,
  };
}

/** Keep segments at densify rate (RIM_SAMPLE_STEP ≈ 0.08). */
const MIN_EDGE = RIM_SAMPLE_STEP * 0.25;

/**
 * Always-on ExtrudeGeometry bevel for wall segments.
 * Softens endcaps so consecutive floor-edge walls joint cleanly.
 * Prefers bevelEnabled:true; only disables on vanishingly short edges.
 */
function wallSegmentBevel(edgeLen: number, halfA: number, halfB: number): BevelOpts {
  const prefer = Math.max(WALL_BEVEL, FLOOR_BEVEL * 0.75);
  const b = computeBevel(edgeLen, halfA, halfB, prefer);
  if (b.bevelEnabled) return b;
  // Force minimal bevel whenever the segment can take it
  const minHalf = Math.min(Math.abs(halfA), Math.abs(halfB), edgeLen * 0.35);
  if (edgeLen >= MIN_EDGE && minHalf >= 0.018) {
    const bs = Math.min(0.014, minHalf * 0.35, edgeLen * 0.22);
    return {
      bevelEnabled: true,
      bevelThickness: bs,
      bevelSize: bs,
      bevelOffset: -bs,
      bevelSegments: BEVEL_SEGMENTS,
      depth: Math.max(MIN_EDGE * 0.5, edgeLen - 2 * bs),
    };
  }
  return b;
}

/**
 * ONE ExtrudeGeometry for a densified floor edge:
 * continuous floor lip + interior cove + wall from the floor rim.
 *
 * Profile: +X into walk, +Y world-up (walls stay upright). Extrude along plan A→B.
 * Then shear world Y so the whole solid tracks floorTopA→floorTopB along the edge
 * — lip, cove, wall, and end bevels all ride the corridor grade without leaning
 * at bogus 45° (broken 3D frame) or stair-stepping (discrete station Y).
 */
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

  // Along edge A→B in plan (unit)
  const ux = dx / len;
  const uz = dz / len;
  // Into floor / walk (unit) — cove joint lives ONLY on this side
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

  // Profile: +X = into floor (lip + cove), −X = void, +Y = upright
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

  // Same plan-path extrude + bevel as flat rooms (proven joint quality)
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

  // Map +Z → along A→B, +X → into floor (flip into only if needed)
  const yaw = Math.atan2(ux, uz);
  const mapXx = Math.cos(yaw);
  const mapXz = -Math.sin(yaw);
  if (mapXx * nx + mapXz * nz < 0) {
    geo.scale(-1, 1, 1);
  }
  geo.rotateY(yaw);

  // Seat at mouth A; center beveled solid on plan A→B
  const pad = Math.max(0, (len - bevel.depth) * 0.5);
  geo.translate(ax + ux * pad, floorTopA, az + uz * pad);

  // Shear Y along the plan edge so the solid tracks floorTopA → floorTopB
  // (walls stay upright; grade matches corridor floor along the run)
  const rise = floorTopB - floorTopA;
  if (Math.abs(rise) > 1e-8) {
    const pos = geo.getAttribute('position');
    if (pos && pos.count > 0) {
      const arr = pos.array as Float32Array | undefined;
      if (arr && arr.length >= pos.count * 3) {
        for (let i = 0; i < pos.count; i++) {
          const px = arr[i * 3]!;
          const pz = arr[i * 3 + 2]!;
          const along = (px - ax) * ux + (pz - az) * uz;
          const t = Math.max(0, Math.min(1, along / len));
          arr[i * 3 + 1]! += rise * t;
        }
      } else {
        for (let i = 0; i < pos.count; i++) {
          const px = pos.getX(i);
          const py = pos.getY(i);
          const pz = pos.getZ(i);
          const along = (px - ax) * ux + (pz - az) * uz;
          const t = Math.max(0, Math.min(1, along / len));
          const p = pos as {
            setXYZ?: (i: number, x: number, y: number, z: number) => void;
          };
          p.setXYZ?.(i, px, py + rise * t, pz);
        }
      }
    }
  }

  if (geo.computeVertexNormals) geo.computeVertexNormals();
  return geo;
}

// ── Merge ─────────────────────────────────────────────────────────────────

function mergeGeometries(
  THREE: THREE_NS,
  parts: BufferGeo[]
): BufferGeo | null {
  if (!parts.length) return null;
  const positions: number[] = [];
  const indices: number[] = [];
  let base = 0;

  for (const g of parts) {
    const pos = g.getAttribute('position');
    if (!pos || pos.count < 3) {
      g.dispose?.();
      continue;
    }
    for (let i = 0; i < pos.count; i++) {
      positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    }
    const idx = g.index;
    if (idx && idx.count > 0) {
      for (let i = 0; i < idx.count; i++) {
        indices.push(idx.getX(i) + base);
      }
    } else {
      // Non-indexed — sequential tris
      for (let i = 0; i + 2 < pos.count; i += 3) {
        indices.push(base + i, base + i + 1, base + i + 2);
      }
    }
    base += pos.count;
    g.dispose?.();
  }

  if (positions.length < 9 || indices.length < 3) return null;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(new Float32Array(positions), 3)
  );
  geo.setIndex(indices);
  if (geo.computeVertexNormals) geo.computeVertexNormals();
  return geo;
}

// ── Builders per layer ────────────────────────────────────────────────────

/**
 * Floor pads from wall-rate densified rings — every boundary segment is the
 * same length / verts as the floor-edge wall extrudes that follow.
 */
function dungeonWorldFns(d: HybridDungeon): {
  worldX: (gx: number) => number;
  worldZ: (gz: number) => number;
} {
  return {
    worldX: (gx) => wxOf(d.width, d.cellSize, gx),
    worldZ: (gz) => wzOf(d.height, d.cellSize, gz),
  };
}

/**
 * Corridor floor: strips wall→wall at each spine station, lofted along the path.
 * NOT a closed-rim triangulation (that bands curved strips down the length).
 * Each station: left wall — right wall share one Y (level cross-section).
 */
function extrudeCorridorFloorLoft(
  THREE: THREE_NS,
  c: HybridClearing,
  cellSize: number,
  wfn: { worldX: (gx: number) => number; worldZ: (gz: number) => number }
): BufferGeo | null {
  if (!c.spine) return null;
  const s = c.spine;
  const rails = buildCorridorRails(
    s.ax,
    s.az,
    s.bx,
    s.bz,
    s.cx,
    s.cz,
    s.halfW,
    c.id,
    wfn.worldX,
    wfn.worldZ,
    cellSize,
    4,
    s.waypoints
  );
  const { left, right } = rails;
  const m = Math.min(left.length, right.length);
  if (m < 2) return null;

  const h = Math.max(0.08, FLOOR_H);
  const yA = c.y;
  const yB = c.yEnd ?? c.y;

  // Station layout per i: Ltop, Rtop, Lbot, Rbot
  const positions: number[] = [];
  for (let i = 0; i < m; i++) {
    const L = left[i]!;
    const R = right[i]!;
    const yt = floorTopAtStation(yA, yB, i, m);
    const yb = yt - h;
    // top left / top right — edge L→R is wall-to-wall across the corridor
    positions.push(L.x, yt, L.z);
    positions.push(R.x, yt, R.z);
    positions.push(L.x, yb, L.z);
    positions.push(R.x, yb, R.z);
  }

  const indices: number[] = [];
  for (let i = 0; i < m - 1; i++) {
    const b = i * 4;
    const b1 = (i + 1) * 4;
    // Top strip: wall→wall edges at stations i and i+1
    // CCW from above: L_i → R_i → R_{i+1} → L_{i+1}
    indices.push(b + 0, b + 1, b1 + 1);
    indices.push(b + 0, b1 + 1, b1 + 0);
    // Bottom (flipped)
    indices.push(b + 2, b1 + 3, b + 3);
    indices.push(b + 2, b1 + 2, b1 + 3);
    // Left rail side
    indices.push(b + 0, b1 + 0, b1 + 2);
    indices.push(b + 0, b1 + 2, b + 2);
    // Right rail side
    indices.push(b + 1, b + 3, b1 + 3);
    indices.push(b + 1, b1 + 3, b1 + 1);
  }
  // Mouth endcaps (thickness)
  const last = (m - 1) * 4;
  indices.push(0, 2, 3, 0, 3, 1);
  indices.push(last + 0, last + 1, last + 3, last + 0, last + 3, last + 2);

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

function buildRoomSlabs(THREE: THREE_NS, d: HybridDungeon): BufferGeo[] {
  const out: BufferGeo[] = [];
  const wfn = dungeonWorldFns(d);

  for (const c of d.clearings) {
    if (c.outline.length < 3) continue;
    // One densify for wall shells (corridor floor uses rails, not rim fill)
    const rim = ensureWallRateRim(c.outline, true);
    c.outline = rim;

    // Skip pillar kinds entirely — mid-room pillar plateaus are banned
    if (c.kind === 'pillar') continue;

    let geo: BufferGeo | null = null;
    if (c.kind === 'corridor' && c.spine) {
      // Wall-to-wall loft along spine — not closed-rim triangulation bands
      geo = extrudeCorridorFloorLoft(THREE, c, d.cellSize, wfn);
    } else {
      geo = extrudeDensifiedFloorPrism(THREE, rim, c.y - FLOOR_H, FLOOR_H);
    }
    if (geo) out.push(geo);

    // Nested pillar pockets: do not extrude (would raise a plateau in the pad)
    for (const p of c.pillars) {
      if (p.outline.length < 3) continue;
      p.outline = ensureWallRateRim(p.outline, true);
    }
  }
  return out;
}

function ringIsCcw(ring: readonly Pt[]): boolean {
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    area += p.x * q.z - q.x * p.z;
  }
  return area >= 0;
}

/** Point-in-poly (XZ) for floor-facing tests on open door-cut runs. */
function pointInPoly(x: number, z: number, poly: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const pi = poly[i]!;
    const pj = poly[j]!;
    const hit =
      pi.z > z !== pj.z > z &&
      x < ((pj.x - pi.x) * (z - pi.z)) / (pj.z - pi.z + 1e-12) + pi.x;
    if (hit) inside = !inside;
  }
  return inside;
}

/**
 * Into-floor normal: joint/cove must face the floor poly, never the void.
 * Winding first, then force walk-side by probes on both sides of the edge.
 */
function edgeFrameForFloor(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  ccw: boolean,
  floorPoly: readonly Pt[] | null
): ReturnType<typeof edgeFrame> {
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
  // Flip when joint would face void (walk probe outside, void probe inside)
  if (!walkIn && voidIn) {
    return {
      intoX: -e.intoX,
      intoZ: -e.intoZ,
      ox: -e.ox,
      oz: -e.oz,
      ux: e.ux,
      uz: e.uz,
      len: e.len,
    };
  }
  if (walkIn) return e;
  if (!walkIn && !voidIn) return e; // keep winding
  return {
    intoX: -e.intoX,
    intoZ: -e.intoZ,
    ox: -e.ox,
    oz: -e.oz,
    ux: e.ux,
    uz: e.uz,
    len: e.len,
  };
}

/** Co-locate eps for wall meeting (shared verts / four-face joint). */
const MEET_EPS = RIM_SAMPLE_STEP * 0.9;
const MEET_EPS2 = MEET_EPS * MEET_EPS;

function dist2XZ(ax: number, az: number, bx: number, bz: number): number {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
}

/** Both ends of A→B co-locate with both ends of C→D (same or reversed). */
function edgesMeetFully(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  dx: number,
  dz: number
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

type WallEdge = {
  ownerId: number;
  /** Higher keeps the joint when two walls fully meet. */
  priority: number;
  story: HybridDungeon['clearings'][0]['story'];
  ax: number;
  az: number;
  bx: number;
  bz: number;
  intoX: number;
  intoZ: number;
  /** Floor-top Y at A and B — wall extrude path slants between them. */
  floorTopA: number;
  floorTopB: number;
  /** Stopped — no extrude (past meet or duplicate meet). */
  stop: boolean;
};

function wallPriority(kind: string): number {
  if (kind === 'clearing' || kind === 'cave') return 2;
  if (kind === 'corridor') return 1;
  return 0;
}

/**
 * Collect every densified floor-edge wall candidate (closed rims).
 */
function collectWallEdges(d: HybridDungeon): WallEdge[] {
  const edges: WallEdge[] = [];
  const wfn = dungeonWorldFns(d);

  for (const c of d.clearings) {
    if (c.outline.length < 3) continue;
    if (c.kind === 'pillar') continue;
    const rim = ensureWallRateRim(c.outline, true);
    c.outline = rim;
    const pts = dedupeRing(rim.map((p) => ({ x: p.x, z: p.z })));
    if (pts.length < 3) continue;
    const n = pts.length;
    const ccw = ringIsCcw(pts);
    const pri = wallPriority(c.kind);
    // Shared spine stations so wall seats use level L/R floor tops
    const spinePlan =
      c.yEnd != null && c.spine
        ? corridorSpinePlan(c.spine, wfn.worldX, wfn.worldZ)
        : null;
    const rimTops =
      spinePlan && c.yEnd != null
        ? roomFloorTopsOnRim(c, pts, wfn)
        : null;

    for (let i = 0; i < n; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % n]!;
      if (Math.hypot(b.x - a.x, b.z - a.z) < MIN_EDGE) continue;
      const e = edgeFrameForFloor(a.x, a.z, b.x, b.z, ccw, pts);
      // Floor Y at each end — cross edges level; rail edges slope with floor
      const floorTopA = rimTops ? rimTops[i]! : c.y;
      const floorTopB = rimTops ? rimTops[(i + 1) % n]! : c.y;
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
        floorTopA,
        floorTopB,
        stop: false,
      });
    }
  }

  return edges;
}

/**
 * Corridor ↔ open-pad mouth adjacency (linkA / linkB).
 * Flat halls are same-story; sloped halls link different stories — mask/clip
 * must still open mouths the same way (total flat/slope corridor parity).
 */
function corridorMouthLinks(d: HybridDungeon): Map<number, Set<number>> {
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
  for (const c of d.clearings) {
    if (c.kind !== 'corridor') continue;
    if (c.linkA != null) add(c.id, c.linkA);
    if (c.linkB != null) add(c.id, c.linkB);
  }
  return linked;
}

/**
 * Same-story always. Cross-story only when a corridor room links the two ids
 * (sloped corridor mouths share plan with the other floor's pad).
 */
function wallsMayMeet(
  idA: number,
  storyA: HybridDungeon['clearings'][0]['story'],
  idB: number,
  storyB: HybridDungeon['clearings'][0]['story'],
  linked: Map<number, Set<number>>
): boolean {
  if (storyA === storyB) return true;
  return linked.get(idA)?.has(idB) ?? false;
}

/**
 * Stop extrude after two walls meet:
 *  1) Fully meeting edges (both ends co-located) → keep higher priority only
 *  2) Edge mid inside a foreign pad floor (mask) → past the meet, stop
 *
 * Mask + meet clip apply to flat and sloped corridors the same way:
 * same-story pads, plus corridor↔linked-pad pairs across stories.
 */
function stopExtrudesAfterWallsMeet(
  edges: WallEdge[],
  d: HybridDungeon
): void {
  type PadPoly = {
    id: number;
    story: HybridDungeon['clearings'][0]['story'];
    poly: Pt[];
  };
  const pads: PadPoly[] = [];
  for (const c of d.clearings) {
    if (c.kind === 'pillar' || c.outline.length < 3) continue;
    pads.push({
      id: c.id,
      story: c.story,
      poly: c.outline.map((p) => ({ x: p.x, z: p.z })),
    });
  }
  const linked = corridorMouthLinks(d);

  // 1) Two walls fully meet → stop the lower-priority extrude entirely
  const n = edges.length;
  for (let i = 0; i < n; i++) {
    const a = edges[i]!;
    if (a.stop) continue;
    for (let j = i + 1; j < n; j++) {
      const b = edges[j]!;
      if (b.stop) continue;
      if (a.ownerId === b.ownerId) continue;
      if (!wallsMayMeet(a.ownerId, a.story, b.ownerId, b.story, linked)) {
        continue;
      }
      if (
        !edgesMeetFully(
          a.ax,
          a.az,
          a.bx,
          a.bz,
          b.ax,
          b.az,
          b.bx,
          b.bz
        )
      ) {
        continue;
      }
      // Meet: keep one solid at the joint
      const aWins =
        a.priority > b.priority ||
        (a.priority === b.priority && a.ownerId <= b.ownerId);
      if (aWins) b.stop = true;
      else a.stop = true;
    }
  }

  // 2) Past the meet into foreign floor — stop extrude entirely (mouth mask)
  for (const e of edges) {
    if (e.stop) continue;
    const mx = (e.ax + e.bx) * 0.5;
    const mz = (e.az + e.bz) * 0.5;
    for (const pad of pads) {
      if (pad.id === e.ownerId) continue;
      if (!wallsMayMeet(e.ownerId, e.story, pad.id, pad.story, linked)) {
        continue;
      }
      if (pad.poly.length < 3) continue;
      if (pointInPoly(mx, mz, pad.poly)) {
        e.stop = true;
        break;
      }
    }
  }
}

/**
 * Pure mouth-mask count (no THREE, no O(n²) meet) — corridor floor-edge mids
 * that sit inside a linked open pad on a **different** story.
 * Flat halls never need this (same story); sloped halls always should.
 */
export function slopedCorridorMouthMaskCount(d: HybridDungeon): number {
  const edges = collectWallEdges(d);
  const linked = corridorMouthLinks(d);
  const byId = new Map(d.clearings.map((c) => [c.id, c]));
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

/**
 * Wall extrudes for every densified floor edge, then stop after walls meet
 * (no extrude past the joint into foreign floor / no double meet solid).
 */
function buildFloorEdgeShells(
  THREE: THREE_NS,
  d: HybridDungeon
): BufferGeo[] {
  const out: BufferGeo[] = [];
  const wallH = PARAPET_H;

  const edges = collectWallEdges(d);
  stopExtrudesAfterWallsMeet(edges, d);

  for (const e of edges) {
    if (e.stop) continue;
    const g = extrudeFloorEdgeUnit(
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

// ── Public API ────────────────────────────────────────────────────────────

export type UnifiedMeshResult = {
  mesh: InstanceType<THREE_NS['Mesh']>;
  partCount: number;
  triCount: number;
};

/**
 * Build the hybrid dungeon as a single ExtrudeGeometry-merged mesh.
 * Floor pads + wall extrudes that stop after two walls meet.
 */
export function buildUnifiedHybridMesh(
  d: HybridDungeon
): UnifiedMeshResult | null {
  const THREE = getTHREE();
  if (!THREE?.ExtrudeGeometry || !THREE.BufferGeometry) return null;

  const parts: BufferGeo[] = [];
  // 1) Floor pads (densified plan curves)
  parts.push(...buildRoomSlabs(THREE, d));
  // 2) Walls on floor edges; stop extrude after walls meet
  parts.push(...buildFloorEdgeShells(THREE, d));

  const partCount = parts.length;
  const merged = mergeGeometries(THREE, parts);
  if (!merged) return null;

  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(SURFACE_FLOOR),
    roughness: 0.88,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(merged, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  const pos = merged.getAttribute('position');
  const idx = merged.index;
  const triCount = idx ? Math.floor(idx.count / 3) : pos ? Math.floor(pos.count / 3) : 0;

  return { mesh, partCount, triCount };
}

/** Mount unified mesh into an A-Frame scene root. */
export function mountUnifiedHybridMesh(
  root: HTMLElement,
  d: HybridDungeon
): UnifiedMeshResult | null {
  const result = buildUnifiedHybridMesh(d);
  if (!result) return null;

  const el = document.createElement('a-entity') as HTMLElement & {
    setObject3D: (n: string, o: object) => void;
  };
  el.setAttribute('data-dungeon', '1');
  el.setAttribute('data-hybrid-unified', '1');
  el.setAttribute('id', 'hybrid-unified-mesh');
  root.appendChild(el);
  el.setObject3D('mesh', result.mesh);
  return result;
}

