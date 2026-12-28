/**
 * Floor prism + wall profile extrudes (visual) and box slabs (collision).
 */
import {
  FLOOR_H,
  HY5_FLOOR_WALL_JOIN,
  HY5_LOFT_WIDTH_SAMPLES,
  HY5_WALL_T,
  MIN_EDGE_M,
  PARAPET_H,
  SEGMENT_WORLD_M,
  WALL_FLOOR_OVERLAP,
} from '../config';
import {
  dedupeRing,
  resampleByArcLength,
} from '../../dungeonHy4/densify';
import type { Pt } from '../types';
import type { BufferGeo, THREE_NS } from './three';

const MIN_EDGE = MIN_EDGE_M;

function triangulateRing(ring: readonly Pt[]): number[][] {
  const n = ring.length;
  if (n < 3) return [];
  let area = 0;
  for (let i = 0; i < n; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % n]!;
    area += p.x * q.z - q.x * p.z;
  }
  const ccw = area >= 0;
  const idx = Array.from({ length: n }, (_, i) => i);
  const isEar = (i0: number, i1: number, i2: number): boolean => {
    const a = ring[i0]!;
    const b = ring[i1]!;
    const c = ring[i2]!;
    const cross = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
    if (ccw ? cross <= 1e-12 : cross >= -1e-12) return false;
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

export function extrudeFloorPrism(
  THREE: THREE_NS,
  outline: readonly Pt[],
  yBot: number,
  height: number
): BufferGeo | null {
  const ring = resampleByArcLength(dedupeRing(outline), SEGMENT_WORLD_M, true);
  if (ring.length < 3) return null;
  const h = Math.max(0.08, height);
  const n = ring.length;
  const positions: number[] = [];
  for (let i = 0; i < n; i++) {
    const p = ring[i]!;
    positions.push(p.x, yBot, p.z);
  }
  for (let i = 0; i < n; i++) {
    const p = ring[i]!;
    positions.push(p.x, yBot + h, p.z);
  }
  const indices: number[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    indices.push(i, j, n + j, i, n + j, n + i);
  }
  for (const t of triangulateRing(ring)) {
    const [a, b, c] = t;
    if (a === undefined || b === undefined || c === undefined) continue;
    // Top: CCW from +Y so plant/cannon hitNormal.y > 0 (was inverted → underside plant)
    indices.push(n + a, n + c, n + b);
    // Bottom: outward (−Y)
    indices.push(a, b, c);
  }
  if (indices.length < 3) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(new Float32Array(positions), 3)
  );
  geo.setIndex(indices);
  geo.computeVertexNormals?.();
  return geo;
}

/** Corridor loft: Y = y(s) constant across width. */
export function extrudeRibbonLoft(
  THREE: THREE_NS,
  stations: readonly {
    L: Pt;
    R: Pt;
    y: number;
  }[],
  /** Width samples across L→R (visual default HY5_LOFT_WIDTH_SAMPLES). */
  widthSamples = HY5_LOFT_WIDTH_SAMPLES
): BufferGeo | null {
  if (stations.length < 2) return null;
  const cols = Math.max(2, widthSamples | 0);
  const positions: number[] = [];
  const indices: number[] = [];
  const rows = stations.length;
  for (let i = 0; i < rows; i++) {
    const S = stations[i]!;
    for (let w = 0; w < cols; w++) {
      const t = w / (cols - 1);
      const x = S.L.x + (S.R.x - S.L.x) * t;
      const z = S.L.z + (S.R.z - S.L.z) * t;
      positions.push(x, S.y, z);
    }
  }
  // bottom skin
  const yBotOff = FLOOR_H;
  for (let i = 0; i < rows; i++) {
    const S = stations[i]!;
    for (let w = 0; w < cols; w++) {
      const t = w / (cols - 1);
      const x = S.L.x + (S.R.x - S.L.x) * t;
      const z = S.L.z + (S.R.z - S.L.z) * t;
      positions.push(x, S.y - yBotOff, z);
    }
  }
  const top = 0;
  const bot = rows * cols;
  for (let i = 0; i < rows - 1; i++) {
    for (let w = 0; w < cols - 1; w++) {
      const a = top + i * cols + w;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      // Top: outward +Y
      indices.push(a, b, c, b, d, c);
      const a2 = bot + i * cols + w;
      const b2 = a2 + 1;
      const c2 = a2 + cols;
      const d2 = c2 + 1;
      // Bottom: outward −Y
      indices.push(a2, c2, b2, b2, c2, d2);
    }
  }
  // sides L/R
  for (let i = 0; i < rows - 1; i++) {
    for (const w of [0, cols - 1]) {
      const a = top + i * cols + w;
      const b = top + (i + 1) * cols + w;
      const c = bot + i * cols + w;
      const d = bot + (i + 1) * cols + w;
      if (w === 0) indices.push(a, b, c, b, d, c);
      else indices.push(a, c, b, b, c, d);
    }
  }
  if (indices.length < 3) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(new Float32Array(positions), 3)
  );
  geo.setIndex(indices);
  geo.computeVertexNormals?.();
  return geo;
}

/**
 * Wall shell profile: **no** floor-facing 5u join / lip into walk.
 * Rectangular upright (or hang): walk plane at x=0, void at x=−WALL_T.
 * Overlaps floor slab with a small Y sink. Interior mask clips any leak into walk.
 *
 * `join` ignored (kept for call-site stability).
 * `down`: hang from this floor toward −Y; else grow +Y.
 */
function wallJoinProfile(
  _join: number,
  wallH: number,
  down = false
): { x: number; y: number }[] {
  const wt = Math.max(0.08, HY5_WALL_T);
  const wh = Math.max(0.15, wallH);
  const ySink = -WALL_FLOOR_OVERLAP;
  const prof: { x: number; y: number }[] = [];
  if (down) {
    // Hang: from floor plane down
    prof.push({ x: 0, y: 0 });
    prof.push({ x: 0, y: -wh });
    prof.push({ x: -wt, y: -wh });
    prof.push({ x: -wt, y: ySink });
    prof.push({ x: 0, y: 0 });
  } else {
    // Upright: under floor → crown, void thickness
    const yBot = -FLOOR_H;
    prof.push({ x: 0, y: yBot });
    prof.push({ x: 0, y: wh });
    prof.push({ x: -wt, y: wh });
    prof.push({ x: -wt, y: yBot });
    prof.push({ x: 0, y: yBot });
  }
  return prof;
}

/**
 * Into toward walkable. Preserves miter **scale** (length > 1 at corners).
 * - `ux,uz` unit (floor-facing lip clip)
 * - `mx,mz` raw (void shell keeps miter thickness)
 */
function resolveInto(
  intoX: number,
  intoZ: number,
  dx: number,
  dz: number,
  len: number
): { ux: number; uz: number; mx: number; mz: number; scale: number } {
  let mx = intoX;
  let mz = intoZ;
  let scale = Math.hypot(mx, mz);
  if (scale < 1e-8) {
    mx = -dz / len;
    mz = dx / len;
    scale = 1;
  }
  return {
    ux: mx / scale,
    uz: mz / scale,
    mx,
    mz,
    scale,
  };
}

/**
 * Place profile X into world XZ.
 *
 * **No walk intrusion:** p.x ≥ 0 stays on the rim (x=0). Nothing extrudes into
 * walkable; interior mask kills residual leaks after merge.
 * **Void shell (p.x < 0):** unit/miter into × profile depth.
 */
function profileOffsetXZ(
  baseX: number,
  baseZ: number,
  into: { ux: number; uz: number; mx: number; mz: number; scale: number },
  profileX: number,
  _joinMax: number
): { x: number; z: number } {
  if (profileX >= 0) {
    // Kill floor-facing extrusion entirely
    return { x: baseX, z: baseZ };
  }
  // Void: unit into × depth (miter length on raw mx if present)
  return {
    x: baseX + into.ux * profileX * (into.scale > 1e-8 ? into.scale : 1),
    z: baseZ + into.uz * profileX * (into.scale > 1e-8 ? into.scale : 1),
  };
}

/**
 * Wall shell: lip + 5u parabola + upright (or hang down).
 * into → walkable. Pass different into at A/B for **mitered** corner joins
 * (adjacent segments share the same into at the shared vertex → no dead stop).
 *
 * Floor-facing lip is **masked**: unit into + depth ≤ join (miter scale does
 * not poke jaggies into the pad). Void shell keeps miter length for thickness.
 *
 * `down`: extrude toward −Y from the border floor (hy5 caves/cliffs).
 * `capA` / `capB`: free-end **flat** face (fan over profile ring) — no cylinders.
 */
export function extrudeWallSeg(
  THREE: THREE_NS,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  y0: number,
  y1: number,
  intoX: number,
  intoZ: number,
  wallH = PARAPET_H,
  /** Uniform floor-wall join width (default HY5_FLOOR_WALL_JOIN). */
  join = HY5_FLOOR_WALL_JOIN,
  /** Optional into at A (miter). Defaults to intoX/intoZ. */
  intoAX?: number,
  intoAZ?: number,
  /** Optional into at B (miter). Defaults to intoX/intoZ. */
  intoBX?: number,
  intoBZ?: number,
  /** Hang down from floor instead of growing up. */
  down = false,
  /** Free end at A — flat end face. */
  capA = false,
  /** Free end at B — flat end face. */
  capB = false
): BufferGeo | null {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  // Allow short segs after rail merge (inner-rail collapse); only skip degen
  if (len < 1e-4) return null;

  const nA = resolveInto(intoAX ?? intoX, intoAZ ?? intoZ, dx, dz, len);
  const nB = resolveInto(intoBX ?? intoX, intoBZ ?? intoZ, dx, dz, len);
  const joinMax = Math.max(0.08, join);

  const wh = Math.max(0.15, wallH);
  const prof = wallJoinProfile(join, wh, down);
  const n = prof.length;

  // Body only: A ring + B ring (flat free-end faces fan these rings)
  type Ring = {
    baseX: number;
    baseZ: number;
    baseY: number;
    into: ReturnType<typeof resolveInto>;
  };

  const rings: Ring[] = [
    { baseX: ax, baseZ: az, baseY: y0, into: nA },
    { baseX: bx, baseZ: bz, baseY: y1, into: nB },
  ];

  const positions: number[] = [];
  const indices: number[] = [];
  const R = rings.length;

  for (const ring of rings) {
    for (let i = 0; i < n; i++) {
      const p = prof[i]!;
      const o = profileOffsetXZ(
        ring.baseX,
        ring.baseZ,
        ring.into,
        p.x,
        joinMax
      );
      positions.push(o.x, ring.baseY + p.y, o.z);
    }
  }

  // Skin between A and B rings
  for (let r = 0; r < R - 1; r++) {
    const a0 = r * n;
    const b0 = (r + 1) * n;
    for (let i = 0; i < n - 1; i++) {
      if (down) {
        indices.push(
          a0 + i,
          b0 + i + 1,
          b0 + i,
          a0 + i,
          a0 + i + 1,
          b0 + i + 1
        );
      } else {
        indices.push(
          a0 + i,
          b0 + i,
          b0 + i + 1,
          a0 + i,
          b0 + i + 1,
          a0 + i + 1
        );
      }
    }
  }

  // Flat free-end faces: fan the profile ring (closed ring → skip last = first)
  const p0 = prof[0]!;
  const pLast = prof[n - 1]!;
  const closed =
    Math.hypot(pLast.x - p0.x, pLast.y - p0.y) < 1e-9;
  const ringN = closed ? n - 1 : n;

  const fanEnd = (ringIndex: number, outwardA: boolean) => {
    const base = ringIndex * n;
    for (let i = 1; i < ringN - 1; i++) {
      if (outwardA) {
        if (down) indices.push(base, base + i, base + i + 1);
        else indices.push(base, base + i + 1, base + i);
      } else {
        if (down) indices.push(base, base + i + 1, base + i);
        else indices.push(base, base + i, base + i + 1);
      }
    }
  };

  if (capA) fanEnd(0, true);
  if (capB) fanEnd(R - 1, false);

  if (indices.length < 3) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(new Float32Array(positions), 3)
  );
  geo.setIndex(indices);
  geo.computeVertexNormals?.();
  return geo;
}

/**
 * Solid free-end plug — volume past the free-end plane so Trimesh lateral
 * rays cannot slip through a paper-thin end face (accept/reject keep-out
 * has no “unstick”; one missed frame = walk-through).
 *
 * Into span matches upright wall profile (walk plane → −WALL_T).
 * Free depth is a short seal (~body radius), **not** half wall thickness —
 * free ends include doorway jambs; long free plugs would choke doors.
 */
/** Keep-out seal past free plane (m). ≥ radius+skin, ≪ door width. */
export const FREE_END_PLUG_DEPTH_M = 0.22;

export function extrudeFreeEndSolidPlug(
  THREE: THREE_NS,
  ox: number,
  oz: number,
  intoX: number,
  intoZ: number,
  freeX: number,
  freeZ: number,
  yFloor: number,
  wallH: number,
  down = false,
  join = HY5_FLOOR_WALL_JOIN
): BufferGeo | null {
  const iL = Math.hypot(intoX, intoZ);
  const fL = Math.hypot(freeX, freeZ);
  if (iL < 1e-8 || fL < 1e-8) return null;
  const nix = intoX / iL;
  const niz = intoZ / iL;
  const nfx = freeX / fL;
  const nfz = freeZ / fL;

  const wh = Math.max(0.15, wallH);
  const prof = wallJoinProfile(join, wh, down);
  let xMin = Infinity;
  let xMax = -Infinity;
  let yMin = Infinity;
  let yMax = -Infinity;
  for (const p of prof) {
    if (p.x < xMin) xMin = p.x;
    if (p.x > xMax) xMax = p.x;
    if (p.y < yMin) yMin = p.y;
    if (p.y > yMax) yMax = p.y;
  }
  if (!Number.isFinite(xMin) || !Number.isFinite(xMax)) return null;
  if (xMax - xMin < 1e-4) return null;

  // Short free seal — paper face + keep-out; do not fill door gaps
  const freeDepth = FREE_END_PLUG_DEPTH_M;
  // Small bleed past the wall plane so plug seals the φ=0 joint
  const free0 = -0.04;
  const free1 = freeDepth + 0.04;
  // Slight into bleed so walk/void faces seal
  const pad = 0.03;
  const ix0 = xMin - pad;
  const ix1 = xMax + pad;
  const y0 = yFloor + yMin - 0.02;
  const y1 = yFloor + yMax + 0.02;

  // 8 corners: into × free × y  (into = 0/1, free = 0/1, y = 0/1)
  const corner = (ii: number, fi: number, yi: number) => {
    const ix = ii ? ix1 : ix0;
    const fz = fi ? free1 : free0;
    const y = yi ? y1 : y0;
    return [
      ox + nix * ix + nfx * fz,
      y,
      oz + niz * ix + nfz * fz,
    ] as const;
  };

  const positions = new Float32Array([
    ...corner(0, 0, 0),
    ...corner(1, 0, 0),
    ...corner(0, 1, 0),
    ...corner(1, 1, 0),
    ...corner(0, 0, 1),
    ...corner(1, 0, 1),
    ...corner(0, 1, 1),
    ...corner(1, 1, 1),
  ]);

  // Box faces (outward for double-sided raycast)
  const indices = [
    // free0 (wall plane) and free1 (apex)
    0, 1, 5, 0, 5, 4, 2, 6, 7, 2, 7, 3,
    // void (into0) and walk (into1)
    0, 4, 6, 0, 6, 2, 1, 3, 7, 1, 7, 5,
    // bottom and top
    0, 2, 3, 0, 3, 1, 4, 5, 7, 4, 7, 6,
  ];

  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3)
  );
  geo.setIndex(indices);
  geo.computeVertexNormals?.();
  return geo;
}

/**
 * Collision wall: upright box on the rim plane (no into-walk join).
 *
 * Walk face on wall plane; void at −WALL_T. Shared miter verts weld for
 * mid-run joints. **Free ends** (`capA` / `capB`) get solid end faces so
 * open wall ends are not hollow.
 */
export function extrudeWallSlab(
  THREE: THREE_NS,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  y0: number,
  y1: number,
  intoX: number,
  intoZ: number,
  wallH: number,
  down = false,
  intoAX?: number,
  intoAZ?: number,
  intoBX?: number,
  intoBZ?: number,
  /** Free end at A — emit solid end face. */
  capA = false,
  /** Free end at B — emit solid end face. */
  capB = false
): BufferGeo | null {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (len < 1e-4) return null;
  const nA = resolveInto(intoAX ?? intoX, intoAZ ?? intoZ, dx, dz, len);
  const nB = resolveInto(intoBX ?? intoX, intoBZ ?? intoZ, dx, dz, len);
  const wt = Math.max(0.08, HY5_WALL_T);
  const walkSkin = 0;
  const wh = Math.max(0.15, wallH);
  const sink = WALL_FLOOR_OVERLAP;

  const yABot = down ? y0 - wh : y0 - sink;
  const yATop = down ? y0 : y0 + wh;
  const yBBot = down ? y1 - wh : y1 - sink;
  const yBTop = down ? y1 : y1 + wh;

  const aWalkX = ax + nA.ux * walkSkin;
  const aWalkZ = az + nA.uz * walkSkin;
  const bWalkX = bx + nB.ux * walkSkin;
  const bWalkZ = bz + nB.uz * walkSkin;
  const aVoidX = ax - nA.ux * wt;
  const aVoidZ = az - nA.uz * wt;
  const bVoidX = bx - nB.ux * wt;
  const bVoidZ = bz - nB.uz * wt;

  const positions = new Float32Array([
    aWalkX,
    yABot,
    aWalkZ,
    aVoidX,
    yABot,
    aVoidZ,
    bWalkX,
    yBBot,
    bWalkZ,
    bVoidX,
    yBBot,
    bVoidZ,
    aWalkX,
    yATop,
    aWalkZ,
    aVoidX,
    yATop,
    aVoidZ,
    bWalkX,
    yBTop,
    bWalkZ,
    bVoidX,
    yBTop,
    bVoidZ,
  ]);

  // Walk + void + top + bottom always. End faces only on free ends.
  const indices: number[] = down
    ? [
        0, 4, 6, 0, 6, 2,
        1, 3, 7, 1, 7, 5,
        0, 2, 3, 0, 3, 1,
        4, 5, 7, 4, 7, 6,
      ]
    : [
        0, 6, 4, 0, 2, 6,
        1, 5, 7, 1, 7, 3,
        0, 1, 3, 0, 3, 2,
        4, 6, 7, 4, 7, 5,
      ];

  if (capA) {
    if (down) indices.push(0, 1, 5, 0, 5, 4);
    else indices.push(0, 4, 5, 0, 5, 1);
  }
  if (capB) {
    if (down) indices.push(2, 6, 7, 2, 7, 3);
    else indices.push(2, 3, 7, 2, 7, 6);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3)
  );
  geo.setIndex(indices);
  geo.computeVertexNormals?.();
  return geo;
}

/**
 * Plantable wall crown (parapet top).
 *
 * Slab tops alone are a thin void-side strip — plant rays miss ~50% when
 * jumping. This emits a wider +Y-only strip straddling the rim:
 *   into ∈ [−WALL_T, +CROWN_WALK_M]
 * Merge into the **floor** cannon group so plant treats crowns as support
 * without wall-top land gates. Lateral still uses rim slabs.
 */
export const WALL_CROWN_WALK_M = 0.2;

export function extrudeWallCrown(
  THREE: THREE_NS,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  y0: number,
  y1: number,
  intoX: number,
  intoZ: number,
  wallH: number,
  down = false,
  intoAX?: number,
  intoAZ?: number,
  intoBX?: number,
  intoBZ?: number
): BufferGeo | null {
  if (down) return null; // hang bottoms are not landable crowns
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (len < 1e-4) return null;
  const nA = resolveInto(intoAX ?? intoX, intoAZ ?? intoZ, dx, dz, len);
  const nB = resolveInto(intoBX ?? intoX, intoBZ ?? intoZ, dx, dz, len);
  const wt = Math.max(0.08, HY5_WALL_T);
  const walk = WALL_CROWN_WALK_M;
  const wh = Math.max(0.15, wallH);
  const yA = y0 + wh;
  const yB = y1 + wh;

  // 4 verts: A/B × walk(void−) — top skin only, +Y winding
  // 0 A-walk, 1 A-void, 2 B-walk, 3 B-void
  const positions = new Float32Array([
    ax + nA.ux * walk,
    yA,
    az + nA.uz * walk,
    ax - nA.ux * wt,
    yA,
    az - nA.uz * wt,
    bx + nB.ux * walk,
    yB,
    bz + nB.uz * walk,
    bx - nB.ux * wt,
    yB,
    bz - nB.uz * wt,
  ]);
  // CCW from +Y: walkA → walkB → voidB → voidA
  const indices = [0, 2, 3, 0, 3, 1];

  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3)
  );
  geo.setIndex(indices);
  geo.computeVertexNormals?.();
  return geo;
}

/**
 * Collision floor: top skin only (plant raycasts). No bottom/sides — big tri cut.
 * `outline` should already be densified (caller uses HY5_COLLISION_SEGMENT_WORLD_M).
 */
export function extrudeFloorTop(
  THREE: THREE_NS,
  outline: readonly Pt[],
  yTop: number
): BufferGeo | null {
  const ring = dedupeRing(outline);
  if (ring.length < 3) return null;
  const n = ring.length;
  const positions: number[] = [];
  for (let i = 0; i < n; i++) {
    const p = ring[i]!;
    positions.push(p.x, yTop, p.z);
  }
  const indices: number[] = [];
  for (const t of triangulateRing(ring)) {
    const [a, b, c] = t;
    if (a === undefined || b === undefined || c === undefined) continue;
    // Upward face
    indices.push(a, c, b);
  }
  if (indices.length < 3) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(new Float32Array(positions), 3)
  );
  geo.setIndex(indices);
  geo.computeVertexNormals?.();
  return geo;
}

/** Corridor collision loft: top strip only (L/R samples). */
export function extrudeRibbonTop(
  THREE: THREE_NS,
  stations: readonly { L: Pt; R: Pt; y: number }[],
  widthSamples = 2
): BufferGeo | null {
  if (stations.length < 2) return null;
  const cols = Math.max(2, widthSamples | 0);
  const positions: number[] = [];
  const indices: number[] = [];
  const rows = stations.length;
  for (let i = 0; i < rows; i++) {
    const S = stations[i]!;
    for (let w = 0; w < cols; w++) {
      const t = w / (cols - 1);
      positions.push(
        S.L.x + (S.R.x - S.L.x) * t,
        S.y,
        S.L.z + (S.R.z - S.L.z) * t
      );
    }
  }
  for (let i = 0; i < rows - 1; i++) {
    for (let w = 0; w < cols - 1; w++) {
      const a = i * cols + w;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  if (indices.length < 3) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(new Float32Array(positions), 3)
  );
  geo.setIndex(indices);
  geo.computeVertexNormals?.();
  return geo;
}

/**
 * Corner into where two wall edges meet (both into → walkable).
 *
 * - Acute / mild: **miter** (scale 1/cos half-angle) so lip thickness holds.
 * - Obtuse between intos (floor corner sharp, or exterior turn > ~180° on the
 *   void side): **bevel** — unit average only, no long needle spike.
 * - Anti-parallel: keep n0.
 */
export function miterInto(
  n0x: number,
  n0z: number,
  n1x: number,
  n1z: number,
  maxMiter = 2.4
): { x: number; z: number } {
  const a0 = Math.hypot(n0x, n0z) || 1;
  const a1 = Math.hypot(n1x, n1z) || 1;
  const u0x = n0x / a0;
  const u0z = n0z / a0;
  const u1x = n1x / a1;
  const u1z = n1z / a1;
  const dot = u0x * u1x + u0z * u1z;

  let mx = u0x + u1x;
  let mz = u0z + u1z;
  const mL = Math.hypot(mx, mz);
  if (mL < 1e-6) {
    // ~180° fold — keep first into
    return { x: u0x, z: u0z };
  }
  mx /= mL;
  mz /= mL;

  // Nearly anti-parallel only: bevel. Sharp convex (exterior >180°, into
  // angle obtuse but not flip) still gets capped miter so outer face fills.
  if (dot < -0.82) {
    return { x: mx, z: mz };
  }

  // cos(half) ≈ m·u0; miter length 1/cos for constant thickness + exterior fill
  let c = mx * u0x + mz * u0z;
  if (c < 1e-6) return { x: mx, z: mz };
  if (c < 1 / maxMiter) c = 1 / maxMiter;
  if (c > 1) c = 1;
  return { x: mx / c, z: mz / c };
}

export { MIN_EDGE };
