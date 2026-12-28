/**
 * Floor prisms (open) + corridor ramp loft.
 *
 * Corridor: stations from buildSmoothCorridor — L[i]/R[i] share y[i].
 * Across-width samples all use that same y so the mesh can't triangulate-bank.
 */
import { FLOOR_H } from '../config';
import { dedupeRing, ensureWallRateRim } from '../densify';
import type { Hy3Dungeon, Pt, Room } from '../types';
import { dungeonWorldFns } from '../types';
import { buildSmoothCorridor } from './corridorStrips';
import type { BufferGeo, THREE_NS } from './three';

/** Across-hall samples (L → R), all at station y. More → smoother on curves. */
const WIDTH_SAMPLES = 9;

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

/** Floor prism from densified ring — boundary edges match wall segments. */
export function extrudeDensifiedFloorPrism(
  THREE: THREE_NS,
  outline: readonly Pt[],
  yBot: number,
  height: number
): BufferGeo | null {
  const ring = ensureWallRateRim(dedupeRing(outline), true);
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
    indices.push(n + a, n + b, n + c);
    indices.push(c, b, a);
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
 * Corridor floor loft: P(s,w)=C+n·w, Y=y(s) for all w in [-hw,hw].
 */
export function extrudeCorridorFloorLoft(
  THREE: THREE_NS,
  c: Room,
  cellSize: number,
  wfn: { worldX: (gx: number) => number; worldZ: (gz: number) => number }
): BufferGeo | null {
  const smooth = buildSmoothCorridor(c, cellSize, wfn);
  if (!smooth || smooth.stations.length < 2) return null;

  const st = smooth.stations;
  const m = st.length;
  const W = WIDTH_SAMPLES;
  const h = Math.max(0.08, FLOOR_H);
  const positions: number[] = [];

  // Station i: W samples w ∈ [-hw, +hw], all at y(s)
  // stride = 2W (top then bottom)
  for (let i = 0; i < m; i++) {
    const S = st[i]!;
    const yt = S.y; // y(s) — independent of w
    const yb = yt - h;
    for (let j = 0; j < W; j++) {
      const u = j / (W - 1); // 0 → L (w=+hw), 1 → R (w=−hw)
      const x = S.L.x + (S.R.x - S.L.x) * u;
      const z = S.L.z + (S.R.z - S.L.z) * u;
      positions.push(x, yt, z);
    }
    for (let j = 0; j < W; j++) {
      const u = j / (W - 1);
      const x = S.L.x + (S.R.x - S.L.x) * u;
      const z = S.L.z + (S.R.z - S.L.z) * u;
      positions.push(x, yb, z);
    }
  }

  const stride = 2 * W;
  const indices: number[] = [];
  for (let i = 0; i < m - 1; i++) {
    const a = i * stride;
    const b = (i + 1) * stride;
    for (let j = 0; j < W - 1; j++) {
      // Top: level rulings at y[i] and y[i+1]
      const t00 = a + j;
      const t01 = a + j + 1;
      const t10 = b + j;
      const t11 = b + j + 1;
      indices.push(t00, t01, t11, t00, t11, t10);
      // Bottom
      const b00 = a + W + j;
      const b01 = a + W + j + 1;
      const b10 = b + W + j;
      const b11 = b + W + j + 1;
      indices.push(b00, b11, b01, b00, b10, b11);
    }
    // Left rail side (j=0)
    indices.push(a + 0, b + 0, b + W, a + 0, b + W, a + W);
    // Right rail side (j=W-1)
    const r = W - 1;
    indices.push(a + r, a + W + r, b + W + r, a + r, b + W + r, b + r);
  }
  // Mouth endcaps
  const last = (m - 1) * stride;
  for (let j = 0; j < W - 1; j++) {
    // start mouth (station 0)
    indices.push(0 + j, 0 + W + j + 1, 0 + j + 1, 0 + j, 0 + W + j, 0 + W + j + 1);
    // end mouth
    indices.push(
      last + j,
      last + j + 1,
      last + W + j + 1,
      last + j,
      last + W + j + 1,
      last + W + j
    );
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

export function buildRoomSlabs(THREE: THREE_NS, d: Hy3Dungeon): BufferGeo[] {
  const out: BufferGeo[] = [];
  const wfn = dungeonWorldFns(d);
  for (const c of d.rooms) {
    if (c.outline.length < 3) continue;
    const rim = ensureWallRateRim(c.outline, true);
    c.outline = rim;
    let geo: BufferGeo | null = null;
    if (c.kind === 'corridor' && c.spine) {
      geo = extrudeCorridorFloorLoft(THREE, c, d.cellSize, wfn);
    } else {
      geo = extrudeDensifiedFloorPrism(THREE, rim, c.y - FLOOR_H, FLOOR_H);
    }
    if (geo) out.push(geo);
  }
  return out;
}
