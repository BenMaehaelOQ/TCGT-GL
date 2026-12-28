/**
 * Walk floor pads — same mesh as wall skirts (one shell bucket).
 *
 * **Total mesh integrity (slopes):**
 * - Pad corners = `cellTopSurface` / `meshCornerY` (same as heightfield / apron).
 * - Skirt-first lip band owns the rim (exact B0→B1).
 * - AABB must not peel a second surface next to B: corners only XYZ-snap in a
 *   tight weld zone; after fill, every pad vert in the lip band is **Y-pinned**
 *   onto the lip surface (kills the black slit at grazing angles on ramps).
 *
 * **Skirt-first weld:**
 * 1. Lip band off exact B0→B1 into walk.
 * 2. Cell AABB (tight B snap only).
 * 3. Pin pad verts onto lip Y.
 * 4. Orphan B cleanup.
 */
import {
  CELL_SIZE,
  HALF_D,
  HALF_W,
  SLOPE_STEP_MAX,
  cellIndex,
  isWalkableTile,
  type DungeonMap,
  type TileId,
} from './dungeonTypes';
import { cellTopSurface, meshCornerY, sampleHeightField } from './floorHeightField';
import { JOIN_RUN } from './shellJoin';
import {
  SHELL_WELD_EPS,
  shellPushTri,
  shellPushVert,
  type ShellBucket,
} from './shellMesh';
import { ensureWalkableUnderShellLips } from './shellWalkExpand';

/** World-XZ UV scale for horizontal pads (wall rock albedo). */
const FLOOR_UV = 0.14;

/** One walk-chunk diagonal — max plan reach for lip ↔ walk join. */
export const CHUNK_DIAG = CELL_SIZE * Math.SQRT2;

const SOFT_SLOPE_DY = SLOPE_STEP_MAX + 1e-4;
const SAME_STORY_DY = SLOPE_STEP_MAX + 0.5;

/**
 * Skirt-first floor band width into walk (m). Short on purpose so the curved
 * lip owns the rim; interior AABB snaps into it.
 */
const LIP_INSET = Math.min(JOIN_RUN * 0.42, CELL_SIZE * 0.3);

/**
 * AABB corner **XYZ** snap to exact B — tight only. Wider snap warps quads off
 * the heightfield on slopes and opens the black lip slit.
 */
const LIP_CORNER_SNAP_XYZ = CELL_SIZE * 0.12;

/** Plan radius to pin pad-vert Y onto the lip surface (covers lip band + slop). */
const LIP_Y_PIN_R = LIP_INSET + CELL_SIZE * 0.08;

/** @deprecated aliases — no densify lattice. */
export const FLOOR_LIP_BLEND_SEG = JOIN_RUN;
export const FLOOR_SAMPLE_SEG = JOIN_RUN;

type BPt = { x: number; y: number; z: number };

function tileY(dungeon: DungeonMap, gx: number, gz: number): number | null {
  if (gx < 0 || gz < 0 || gx >= dungeon.width || gz >= dungeon.height) {
    return null;
  }
  if (!isWalkableTile(dungeon.tiles[cellIndex(gx, gz)] as TileId)) return null;
  return dungeon.floorHeights[cellIndex(gx, gz)] ?? 0;
}

/**
 * Pure plane height for a cell corner (tests / freefall dig checks).
 * Soft-averages only with slope-budget walk neighbors — never dig freefall tops.
 *
 * **Mesh pads do not use this** — they use `cellTopSurface` / `meshCornerY`
 * so floor Y matches apron B (same heightfield, zero wall-floor ledge).
 */
export function padCornerPlaneY(
  dungeon: DungeonMap,
  gx: number,
  gz: number,
  cornerEast: 0 | 1,
  cornerNorth: 0 | 1
): number {
  const y0 = tileY(dungeon, gx, gz);
  if (y0 == null) return 0;

  const ox = cornerEast === 0 ? -1 : 1;
  const oz = cornerNorth === 0 ? -1 : 1;
  const candidates: Array<[number, number]> = [
    [gx, gz],
    [gx + ox, gz],
    [gx, gz + oz],
    [gx + ox, gz + oz],
  ];

  let sum = 0;
  let n = 0;
  for (const [cx, cz] of candidates) {
    const h = tileY(dungeon, cx, cz);
    if (h == null) continue;
    if (Math.abs(h - y0) > SOFT_SLOPE_DY) continue;
    sum += h;
    n++;
  }
  return n > 0 ? sum / n : y0;
}

/**
 * Heightfield Y at world XZ — **same source as apron B / wall O**.
 * No secondary soft-plane that can ledge at the skirt lip.
 */
function heightfieldY(
  dungeon: DungeonMap,
  x: number,
  z: number,
  fallback: number
): number {
  const h = sampleHeightField(dungeon, x, z);
  return h != null && Number.isFinite(h) ? h : fallback;
}

/**
 * World grid corner Y for a pad on cell story `walkH`.
 * Delegates to heightfield `meshCornerY` — single authority for pads + skirts.
 */
export function padMeshCornerY(
  dungeon: DungeonMap,
  cx: number,
  cz: number,
  walkH: number
): number {
  return meshCornerY(dungeon, cx, cz, walkH);
}

/**
 * Cell top corners for mesh pads — **exact match** on continuous slopes.
 *
 * Uses the same `cellTopSurface` corners as `sampleHeightField` / apron B so
 * pads and lips are one mesh (zero lifted lip on slopes).
 */
export function cellPadYs(
  dungeon: DungeonMap,
  gx: number,
  gz: number
): { y00: number; y10: number; y11: number; y01: number } | null {
  const surf = cellTopSurface(dungeon, gx, gz);
  if (!surf) return null;
  // Walk cells only — under-wall panels are not walk pads
  if (tileY(dungeon, gx, gz) == null) return null;
  return {
    y00: surf.y00,
    y10: surf.y10,
    y11: surf.y11,
    y01: surf.y01,
  };
}

function pushFloor(
  bucket: ShellBucket,
  x: number,
  y: number,
  z: number
): number {
  // Exact XYZ — weld snaps to apron B when co-located
  return shellPushVert(bucket, x, y, z, z * FLOOR_UV, x * FLOOR_UV, true);
}

function triArea2(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number
): number {
  return Math.abs((bx - ax) * (cz - az) - (cx - ax) * (bz - az));
}

function pointInTri2(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number
): boolean {
  if (triArea2(ax, az, bx, bz, cx, cz) < 1e-10) return false;
  const v0x = cx - ax,
    v0z = cz - az;
  const v1x = bx - ax,
    v1z = bz - az;
  const v2x = px - ax,
    v2z = pz - az;
  const dot00 = v0x * v0x + v0z * v0z;
  const dot01 = v0x * v1x + v0z * v1z;
  const dot02 = v0x * v2x + v0z * v2z;
  const dot11 = v1x * v1x + v1z * v1z;
  const dot12 = v1x * v2x + v1z * v2z;
  const det = dot00 * dot11 - dot01 * dot01;
  if (Math.abs(det) < 1e-18) return false;
  const inv = 1 / det;
  const u = (dot11 * dot02 - dot01 * dot12) * inv;
  const v = (dot00 * dot12 - dot01 * dot02) * inv;
  return u >= -1e-4 && v >= -1e-4 && u + v <= 1 + 1e-4;
}

/** Floor-facing pad tri covers (px,pz) in plan. */
function padCoversPlan(
  bucket: ShellBucket,
  padIdx0: number,
  px: number,
  pz: number
): boolean {
  const pos = bucket.positions;
  const idx = bucket.indices;
  for (let t = padIdx0; t < idx.length; t += 3) {
    const i0 = idx[t]! * 3;
    const i1 = idx[t + 1]! * 3;
    const i2 = idx[t + 2]! * 3;
    const ax = pos[i0]!,
      ay = pos[i0 + 1]!,
      az = pos[i0 + 2]!;
    const bx = pos[i1]!,
      by = pos[i1 + 1]!,
      bz = pos[i1 + 2]!;
    const cx = pos[i2]!,
      cy = pos[i2 + 1]!,
      cz = pos[i2 + 2]!;
    const e1x = bx - ax,
      e1y = by - ay,
      e1z = bz - az;
    const e2x = cx - ax,
      e2y = cy - ay,
      e2z = cz - az;
    const cnx = e1y * e2z - e1z * e2y;
    const cny = e1z * e2x - e1x * e2z;
    const cnz = e1x * e2y - e1y * e2x;
    const nl = Math.hypot(cnx, cny, cnz) || 1;
    if (Math.abs(cny / nl) < 0.35) continue;
    if (pointInTri2(px, pz, ax, az, bx, bz, cx, cz)) return true;
  }
  return false;
}

function isExactPadVert(
  bucket: ShellBucket,
  padIdx0: number,
  x: number,
  y: number,
  z: number
): boolean {
  const pos = bucket.positions;
  const idx = bucket.indices;
  const eps = SHELL_WELD_EPS;
  for (let t = padIdx0; t < idx.length; t += 3) {
    const i0 = idx[t]! * 3;
    const i1 = idx[t + 1]! * 3;
    const i2 = idx[t + 2]! * 3;
    // floor-ish only
    const e1x = pos[i1]! - pos[i0]!;
    const e1y = pos[i1 + 1]! - pos[i0 + 1]!;
    const e1z = pos[i1 + 2]! - pos[i0 + 2]!;
    const e2x = pos[i2]! - pos[i0]!;
    const e2y = pos[i2 + 1]! - pos[i0 + 1]!;
    const e2z = pos[i2 + 2]! - pos[i0 + 2]!;
    const cny = e1z * e2x - e1x * e2z;
    const cnx = e1y * e2z - e1z * e2y;
    const cnz = e1x * e2y - e1y * e2x;
    const nl = Math.hypot(cnx, cny, cnz) || 1;
    if (Math.abs(cny / nl) < 0.35) continue;
    if (
      Math.hypot(pos[i0]! - x, pos[i0 + 1]! - y, pos[i0 + 2]! - z) <= eps ||
      Math.hypot(pos[i1]! - x, pos[i1 + 1]! - y, pos[i1 + 2]! - z) <= eps ||
      Math.hypot(pos[i2]! - x, pos[i2 + 1]! - y, pos[i2 + 2]! - z) <= eps
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Nearest same-story walk cell center (pad plane Y) for a lip point.
 */
function walkAnchor(
  dungeon: DungeonMap,
  x: number,
  z: number,
  y: number
): BPt | null {
  const gx0 = Math.floor((x + HALF_W) / CELL_SIZE);
  const gz0 = Math.floor((z + HALF_D) / CELL_SIZE);
  let best: BPt | null = null;
  let bestD = CHUNK_DIAG + CELL_SIZE;
  const ring = Math.max(2, Math.ceil(CHUNK_DIAG / CELL_SIZE) + 1);
  for (let dz = -ring; dz <= ring; dz++) {
    for (let dx = -ring; dx <= ring; dx++) {
      const gx = gx0 + dx;
      const gz = gz0 + dz;
      if (gx < 0 || gz < 0 || gx >= dungeon.width || gz >= dungeon.height) {
        continue;
      }
      if (!isWalkableTile(dungeon.tiles[cellIndex(gx, gz)] as TileId)) {
        continue;
      }
      const h = tileY(dungeon, gx, gz);
      if (h == null || Math.abs(h - y) > SAME_STORY_DY) continue;
      const cx = -HALF_W + (gx + 0.5) * CELL_SIZE;
      const cz = -HALF_D + (gz + 0.5) * CELL_SIZE;
      // Same heightfield as apron B — no padCornerPlaneY ledge
      const cy = heightfieldY(dungeon, cx, cz, h);
      const d = Math.hypot(cx - x, cz - z);
      if (d < bestD) {
        bestD = d;
        best = { x: cx, y: cy, z: cz };
      }
    }
  }
  return best;
}

/**
 * Nearest walk-cell AABB edge (same story) within maxR of point.
 */
function nearestWalkEdge(
  dungeon: DungeonMap,
  bx: number,
  by: number,
  bz: number,
  maxR: number
): { a: BPt; b: BPt; d: number } | null {
  const gx0 = Math.floor((bx + HALF_W) / CELL_SIZE);
  const gz0 = Math.floor((bz + HALF_D) / CELL_SIZE);
  const ring = Math.max(1, Math.ceil(maxR / CELL_SIZE) + 1);
  let best: { a: BPt; b: BPt; d: number } | null = null;

  for (let dz = -ring; dz <= ring; dz++) {
    for (let dx = -ring; dx <= ring; dx++) {
      const gx = gx0 + dx;
      const gz = gz0 + dz;
      if (gx < 0 || gz < 0 || gx >= dungeon.width || gz >= dungeon.height) {
        continue;
      }
      if (!isWalkableTile(dungeon.tiles[cellIndex(gx, gz)] as TileId)) {
        continue;
      }
      const x0 = -HALF_W + gx * CELL_SIZE;
      const x1 = x0 + CELL_SIZE;
      const z0 = -HALF_D + gz * CELL_SIZE;
      const z1 = z0 + CELL_SIZE;
      const ys = cellPadYs(dungeon, gx, gz);
      if (!ys) continue;
      const y00 = ys.y00;
      const y10 = ys.y10;
      const y11 = ys.y11;
      const y01 = ys.y01;
      const edges: Array<[BPt, BPt]> = [
        [
          { x: x0, y: y00, z: z0 },
          { x: x1, y: y10, z: z0 },
        ],
        [
          { x: x1, y: y10, z: z0 },
          { x: x1, y: y11, z: z1 },
        ],
        [
          { x: x1, y: y11, z: z1 },
          { x: x0, y: y01, z: z1 },
        ],
        [
          { x: x0, y: y01, z: z1 },
          { x: x0, y: y00, z: z0 },
        ],
      ];
      for (const [a, b] of edges) {
        if (
          Math.abs(a.y - by) > SAME_STORY_DY &&
          Math.abs(b.y - by) > SAME_STORY_DY
        ) {
          continue;
        }
        const abx = b.x - a.x;
        const abz = b.z - a.z;
        const l2 = abx * abx + abz * abz;
        let t =
          l2 < 1e-18 ? 0 : ((bx - a.x) * abx + (bz - a.z) * abz) / l2;
        t = Math.max(0, Math.min(1, t));
        const px = a.x + abx * t;
        const pz = a.z + abz * t;
        const d = Math.hypot(bx - px, bz - pz);
        if (d > maxR) continue;
        if (!best || d < best.d) best = { a, b, d };
      }
    }
  }
  return best;
}

function emitTri(
  bucket: ShellBucket,
  p0: BPt,
  p1: BPt,
  p2: BPt
): boolean {
  if (triArea2(p0.x, p0.z, p1.x, p1.z, p2.x, p2.z) < 1e-8) return false;
  const i0 = pushFloor(bucket, p0.x, p0.y, p0.z);
  const i1 = pushFloor(bucket, p1.x, p1.y, p1.z);
  const i2 = pushFloor(bucket, p2.x, p2.y, p2.z);
  if (i0 === i1 || i1 === i2 || i0 === i2) return false;
  shellPushTri(bucket, i0, i1, i2, 0, 0, 1);
  return true;
}

/** Unit into-walk from lip mid toward nearest walk center. */
function intoWalkDir(
  dungeon: DungeonMap,
  b0: BPt,
  b1: BPt
): { x: number; z: number } | null {
  const mx = (b0.x + b1.x) * 0.5;
  const my = (b0.y + b1.y) * 0.5;
  const mz = (b0.z + b1.z) * 0.5;
  const anchor = walkAnchor(dungeon, mx, mz, my);
  let ix: number;
  let iz: number;
  if (anchor) {
    ix = anchor.x - mx;
    iz = anchor.z - mz;
  } else {
    // Perp to lip (fallback)
    ix = -(b1.z - b0.z);
    iz = b1.x - b0.x;
  }
  const len = Math.hypot(ix, iz);
  if (len < 1e-8) return null;
  return { x: ix / len, z: iz / len };
}

/**
 * **Skirt-first** floor band: always emit tris off exact B0→B1 into walk.
 * Outer edge is the plotted lip (zero-tol weld to apron). Inward edge sits on
 * heightfield so the band blends onto the pad without a micro ledge at B.
 */
function emitSkirtFirstLipBand(
  dungeon: DungeonMap,
  bucket: ShellBucket
): number {
  const segs = bucket.skirtBSegs;
  if (!segs || segs.length < 6) return 0;
  const before = bucket.indices.length;
  const inset = LIP_INSET;

  for (let i = 0; i < segs.length; i += 6) {
    const b0: BPt = {
      x: segs[i]!,
      y: segs[i + 1]!,
      z: segs[i + 2]!,
    };
    const b1: BPt = {
      x: segs[i + 3]!,
      y: segs[i + 4]!,
      z: segs[i + 5]!,
    };
    const lipLen = Math.hypot(b1.x - b0.x, b1.z - b0.z);
    if (lipLen < 1e-5) continue;

    const dir = intoWalkDir(dungeon, b0, b1);
    if (!dir) continue;

    // Inward rim: plan offset into walk; Y from heightfield (continuous pad)
    // Outer rim stays **exact** B (skirt authority — no re-sample).
    const i0: BPt = {
      x: b0.x + dir.x * inset,
      y: heightfieldY(dungeon, b0.x + dir.x * inset, b0.z + dir.z * inset, b0.y),
      z: b0.z + dir.z * inset,
    };
    const i1: BPt = {
      x: b1.x + dir.x * inset,
      y: heightfieldY(dungeon, b1.x + dir.x * inset, b1.z + dir.z * inset, b1.y),
      z: b1.z + dir.z * inset,
    };

    // Always force both tris off the skirt edge (even if plan already "covered")
    emitTri(bucket, b0, b1, i1);
    emitTri(bucket, b0, i1, i0);
  }

  return (bucket.indices.length - before) / 3;
}

/** Nearest skirt B to a plan point (same story). */
function nearestSkirtB(
  skirtB: number[],
  x: number,
  z: number,
  y: number,
  maxR: number
): BPt | null {
  let best: BPt | null = null;
  let bestD = maxR;
  for (let s = 0; s < skirtB.length; s += 3) {
    const bx = skirtB[s]!;
    const by = skirtB[s + 1]!;
    const bz = skirtB[s + 2]!;
    if (Math.abs(by - y) > SAME_STORY_DY) continue;
    const d = Math.hypot(bx - x, bz - z);
    if (d < bestD) {
      bestD = d;
      best = { x: bx, y: by, z: bz };
    }
  }
  return best;
}

/**
 * Closest point on skirt B segments (plan) + lip-surface Y at that plan.
 * Returns null if no segment within maxR.
 *
 * Lip Y: exact B on the segment edge; blends to heightfield over LIP_INSET so
 * pad verts match the skirt-first band (no second surface).
 */
function nearestLipSurface(
  dungeon: DungeonMap,
  segs: number[],
  x: number,
  z: number,
  yHint: number,
  maxR: number
): { x: number; y: number; z: number; planDist: number; onB: boolean } | null {
  let bestD = maxR;
  let best: {
    x: number;
    y: number;
    z: number;
    planDist: number;
    onB: boolean;
  } | null = null;
  for (let i = 0; i < segs.length; i += 6) {
    const ax = segs[i]!,
      ay = segs[i + 1]!,
      az = segs[i + 2]!;
    const bx = segs[i + 3]!,
      by = segs[i + 4]!,
      bz = segs[i + 5]!;
    if (
      Math.abs(ay - yHint) > SAME_STORY_DY &&
      Math.abs(by - yHint) > SAME_STORY_DY
    ) {
      continue;
    }
    const abx = bx - ax,
      abz = bz - az;
    const len2 = abx * abx + abz * abz;
    let t = 0;
    if (len2 > 1e-12) {
      t = ((x - ax) * abx + (z - az) * abz) / len2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
    }
    const cx = ax + abx * t;
    const cy = ay + (by - ay) * t;
    const cz = az + abz * t;
    const d = Math.hypot(x - cx, z - cz);
    if (d >= bestD) continue;
    bestD = d;
    // Near the B edge: stay on segment Y (perfect weld — no micro dual).
    // Further into the band: ease to heightfield (u² so first ~cm stays flat).
    const hf = heightfieldY(dungeon, x, z, cy);
    const u = Math.min(1, d / Math.max(LIP_INSET, 1e-6));
    const u2 = u * u;
    const lipY = d <= 0.05 ? cy : cy * (1 - u2) + hf * u2;
    best = {
      x: cx,
      y: lipY,
      z: cz,
      planDist: d,
      onB: d <= SHELL_WELD_EPS * 2,
    };
  }
  return best;
}

/**
 * Snap AABB corner: exact B XYZ only in a tight zone (weld identity).
 * Wider XYZ snap warps slope quads and opens the grazing-angle lip slit.
 */
function snapCornerToSkirt(
  skirtB: number[] | undefined,
  c: BPt
): BPt {
  if (!skirtB || skirtB.length < 3) return c;
  const b = nearestSkirtB(skirtB, c.x, c.z, c.y, LIP_CORNER_SNAP_XYZ);
  if (!b) return c;
  return { x: b.x, y: b.y, z: b.z };
}

/**
 * Force every pad vert near the lip onto the lip / B Y.
 * Leaves apron/pre-pad verts alone. Exact B seats stay put (already correct).
 */
function pinPadVertsToLipSurface(
  dungeon: DungeonMap,
  bucket: ShellBucket,
  padVert0: number
): void {
  const segs = bucket.skirtBSegs;
  const skirtB = bucket.skirtB;
  if ((!segs || segs.length < 6) && (!skirtB || skirtB.length < 3)) return;
  const pos = bucket.positions;
  const n = (pos.length / 3) | 0;
  for (let i = padVert0; i < n; i++) {
    const x = pos[i * 3]!;
    const y = pos[i * 3 + 1]!;
    const z = pos[i * 3 + 2]!;

    // Segment lip surface (matches skirt-first band) when available
    if (segs && segs.length >= 6) {
      const lip = nearestLipSurface(dungeon, segs, x, z, y, LIP_Y_PIN_R);
      if (lip) {
        if (
          lip.onB &&
          Math.hypot(x - lip.x, y - lip.y, z - lip.z) <= SHELL_WELD_EPS
        ) {
          // already exact B
        } else if (lip.planDist <= SHELL_WELD_EPS * 2) {
          pos[i * 3] = lip.x;
          pos[i * 3 + 1] = lip.y;
          pos[i * 3 + 2] = lip.z;
        } else if (Math.abs(y - lip.y) > 1e-9) {
          pos[i * 3 + 1] = lip.y;
        }
      }
    }

    // Always: hard Y to nearest catalog B within 5cm plan (final weld seal)
    if (skirtB && skirtB.length >= 3) {
      const b = nearestSkirtB(skirtB, x, z, y, 0.05);
      if (!b) continue;
      const dPlan = Math.hypot(x - b.x, z - b.z);
      if (dPlan >= 0.05) continue;
      // Exact weld zone — full XYZ
      if (dPlan <= SHELL_WELD_EPS * 2) {
        pos[i * 3] = b.x;
        pos[i * 3 + 1] = b.y;
        pos[i * 3 + 2] = b.z;
        continue;
      }
      // Within 5cm: Y must match B (no second surface at the lip)
      if (Math.abs(pos[i * 3 + 1]! - b.y) > 1e-9) {
        pos[i * 3 + 1] = b.y;
      }
    }
  }
}

function fillOrphanB(
  dungeon: DungeonMap,
  bucket: ShellBucket,
  padIdx0: number,
  b: BPt
): void {
  if (
    isExactPadVert(bucket, padIdx0, b.x, b.y, b.z) &&
    padCoversPlan(bucket, padIdx0, b.x, b.z)
  ) {
    return;
  }
  // Prefer short skirt-style strip into walk (not full cell edge — that lifts)
  const dir = intoWalkDir(dungeon, b, b);
  if (dir) {
    const iPt: BPt = {
      x: b.x + dir.x * LIP_INSET,
      y: heightfieldY(
        dungeon,
        b.x + dir.x * LIP_INSET,
        b.z + dir.z * LIP_INSET,
        b.y
      ),
      z: b.z + dir.z * LIP_INSET,
    };
    // Need a second outer point — small lateral offset along a walk edge
    const edge = nearestWalkEdge(dungeon, b.x, b.y, b.z, CHUNK_DIAG);
    if (edge) {
      // Thin fan: B + nearest edge point + inward (keeps weld tight)
      const mid: BPt = {
        x: (edge.a.x + edge.b.x) * 0.5,
        y: heightfieldY(
          dungeon,
          (edge.a.x + edge.b.x) * 0.5,
          (edge.a.z + edge.b.z) * 0.5,
          b.y
        ),
        z: (edge.a.z + edge.b.z) * 0.5,
      };
      // Only use edge mid if close — avoid long slope lifts
      if (Math.hypot(mid.x - b.x, mid.z - b.z) < LIP_INSET * 2.5) {
        emitTri(bucket, b, mid, iPt);
        return;
      }
    }
    const a = walkAnchor(dungeon, b.x, b.z, b.y);
    if (a) emitTri(bucket, b, iPt, a);
    return;
  }
  const edge = nearestWalkEdge(dungeon, b.x, b.y, b.z, CHUNK_DIAG);
  if (!edge) return;
  // Last resort — still prefer heightfield Y on edge ends
  const a: BPt = {
    x: edge.a.x,
    y: heightfieldY(dungeon, edge.a.x, edge.a.z, edge.a.y),
    z: edge.a.z,
  };
  const c: BPt = {
    x: edge.b.x,
    y: heightfieldY(dungeon, edge.b.x, edge.b.z, edge.b.y),
    z: edge.b.z,
  };
  emitTri(bucket, b, a, c);
}

/** @deprecated — densify removed. */
export function floorLipBlendSteps(): number {
  return 1;
}

/** @deprecated */
export function floorLatticeSteps(): number {
  return 1;
}

/**
 * Append walk floor into the shell bucket (same mesh as skirts).
 *
 * Order matters for weld quality:
 *  1) Skirt-first lip band (exact B0→B1)
 *  2) Interior AABB with tight B XYZ snap only
 *  3) Pin pad verts onto lip surface Y (kills dual surface / black slit)
 *  4) Orphan B cleanup
 */
export function appendWalkPadFloorToShell(
  dungeon: DungeonMap,
  bucket: ShellBucket
): number {
  // Skirt lips over void/wall → paint those cells walkable first so pads exist
  if (
    (bucket.skirtB && bucket.skirtB.length >= 3) ||
    (bucket.skirtBSegs && bucket.skirtBSegs.length >= 6)
  ) {
    ensureWalkableUnderShellLips(dungeon, bucket);
  }

  const before = bucket.indices.length;

  if (!bucket.weld) {
    bucket.weld = new Map();
    const pos = bucket.positions;
    for (let i = 0; i < pos.length; i += 3) {
      const x = pos[i]!;
      const y = pos[i + 1]!;
      const z = pos[i + 2]!;
      const inv = 1 / SHELL_WELD_EPS;
      const k = `${Math.round(x * inv)},${Math.round(y * inv)},${Math.round(z * inv)}`;
      if (!bucket.weld.has(k)) bucket.weld.set(k, i / 3);
    }
  }

  const padIdx0 = bucket.indices.length;
  /** First pad *vertex* index (positions are pre-filled with skirt verts). */
  const padVert0 = (bucket.positions.length / 3) | 0;
  const skirtB = bucket.skirtB;

  // —— 1) Skirt-first: floor tris off every plotted lip edge ——
  emitSkirtFirstLipBand(dungeon, bucket);

  // —— 2) Walk cell quads — tight B snap only (no wide slope warp) ——
  for (let gz = 0; gz < dungeon.height; gz++) {
    for (let gx = 0; gx < dungeon.width; gx++) {
      if (!isWalkableTile(dungeon.tiles[cellIndex(gx, gz)] as TileId)) {
        continue;
      }

      const x0 = -HALF_W + gx * CELL_SIZE;
      const x1 = x0 + CELL_SIZE;
      const z0 = -HALF_D + gz * CELL_SIZE;
      const z1 = z0 + CELL_SIZE;

      const ys = cellPadYs(dungeon, gx, gz);
      if (!ys) continue;

      const aabb00 = { x: x0, y: ys.y00, z: z0 };
      const aabb10 = { x: x1, y: ys.y10, z: z0 };
      const aabb11 = { x: x1, y: ys.y11, z: z1 };
      const aabb01 = { x: x0, y: ys.y01, z: z1 };
      let c00 = snapCornerToSkirt(skirtB, aabb00);
      let c10 = snapCornerToSkirt(skirtB, aabb10);
      let c11 = snapCornerToSkirt(skirtB, aabb11);
      let c01 = snapCornerToSkirt(skirtB, aabb01);

      // Coverage: full cell samples must stay under the quad (snaps can pinch)
      const covers = (px: number, pz: number) =>
        pointInTri2(px, pz, c00.x, c00.z, c10.x, c10.z, c11.x, c11.z) ||
        pointInTri2(px, pz, c00.x, c00.z, c11.x, c11.z, c01.x, c01.z);
      let ok = true;
      for (let iz = 0; iz <= 4 && ok; iz++) {
        for (let ix = 0; ix <= 4; ix++) {
          if (!covers(x0 + (ix / 4) * CELL_SIZE, z0 + (iz / 4) * CELL_SIZE)) {
            ok = false;
            break;
          }
        }
      }
      // Degenerate / collapsed edge from two corners → same B
      if (
        ok &&
        (Math.hypot(c00.x - c10.x, c00.z - c10.z) < 1e-4 ||
          Math.hypot(c10.x - c11.x, c10.z - c11.z) < 1e-4 ||
          Math.hypot(c11.x - c01.x, c11.z - c01.z) < 1e-4 ||
          Math.hypot(c01.x - c00.x, c01.z - c00.z) < 1e-4)
      ) {
        ok = false;
      }
      if (!ok) {
        c00 = aabb00;
        c10 = aabb10;
        c11 = aabb11;
        c01 = aabb01;
      }

      const i00 = pushFloor(bucket, c00.x, c00.y, c00.z);
      const i10 = pushFloor(bucket, c10.x, c10.y, c10.z);
      const i11 = pushFloor(bucket, c11.x, c11.y, c11.z);
      const i01 = pushFloor(bucket, c01.x, c01.y, c01.z);
      shellPushTri(bucket, i00, i10, i11, 0, 0, 1);
      shellPushTri(bucket, i00, i11, i01, 0, 0, 1);
    }
  }

  // —— 3) Pin pad verts onto lip surface (zero dual-Y next to B) ——
  pinPadVertsToLipSurface(dungeon, bucket, padVert0);

  // —— 4) Orphan B not yet on a pad tri ——
  if (skirtB && skirtB.length >= 3) {
    for (let s = 0; s < skirtB.length; s += 3) {
      fillOrphanB(dungeon, bucket, padIdx0, {
        x: skirtB[s]!,
        y: skirtB[s + 1]!,
        z: skirtB[s + 2]!,
      });
    }
  }

  // Orphan fill can add verts off the lip — pin once more
  pinPadVertsToLipSurface(dungeon, bucket, padVert0);

  return (bucket.indices.length - before) / 3;
}
