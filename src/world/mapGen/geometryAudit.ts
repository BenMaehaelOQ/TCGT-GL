/**
 * Hard geometry audit — missing presentation + double-layered walls.
 *
 * Reverse-engineered against current free-plan shell output. Soft coverage
 * tests elsewhere can drift; these throw (or return hard fail lists) for
 * ship-breaking holes and stacked wall faces.
 */
import {
  CELL_SIZE,
  GRID_H,
  GRID_W,
  HALF_D,
  HALF_W,
  SLOPE_STEP_MAX,
  cellIndex,
  isWalkableTile,
  type DungeonMap,
  type TileId,
} from '../dungeonTypes';
import type { ShellBucket } from '../shellMesh';
import { BASELINE, countWalkable } from './baseline';

export type GeometryAudit = {
  seed: number;
  walkable: number;
  wallTris: number;
  cliffTris: number;
  walkCentersMissing: number;
  walkCenterCoverage: number;
  freefallLips: number;
  freefallLipsMissing: number;
  doubleWallPairs: number;
  violations: string[];
};

function pointInTri(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number
): boolean {
  const v0x = cx - ax;
  const v0z = cz - az;
  const v1x = bx - ax;
  const v1z = bz - az;
  const v2x = px - ax;
  const v2z = pz - az;
  const dot00 = v0x * v0x + v0z * v0z;
  const dot01 = v0x * v1x + v0z * v1z;
  const dot02 = v0x * v2x + v0z * v2z;
  const dot11 = v1x * v1x + v1z * v1z;
  const dot12 = v1x * v2x + v1z * v2z;
  const inv = 1 / Math.max(1e-18, dot00 * dot11 - dot01 * dot01);
  const u = (dot11 * dot02 - dot01 * dot12) * inv;
  const v = (dot00 * dot12 - dot01 * dot02) * inv;
  return u >= -1e-4 && v >= -1e-4 && u + v <= 1 + 1e-4;
}

/** Plan coverage of walk cell centers by pad/floor tris (near-horizontal). */
export function countWalkCentersCovered(
  d: DungeonMap,
  bucket: ShellBucket,
  opts?: { maxNy?: number }
): { total: number; covered: number; missing: Array<{ gx: number; gz: number }> } {
  const maxNy = opts?.maxNy ?? 0.85; // allow mild slope pads
  const pos = bucket.positions;
  const idx = bucket.indices;
  // Spatial hash of near-horizontal tris (pads/aprons) — O(walk×local) not O(walk×all)
  type Tri = [number, number, number, number, number, number];
  const hashCell = CELL_SIZE;
  const bins = new Map<string, Tri[]>();
  const binKey = (x: number, z: number) =>
    `${Math.floor(x / hashCell)},${Math.floor(z / hashCell)}`;
  const addTri = (t: Tri) => {
    const mx = (t[0] + t[2] + t[4]) / 3;
    const mz = (t[1] + t[3] + t[5]) / 3;
    const k = binKey(mx, mz);
    let arr = bins.get(k);
    if (!arr) {
      arr = [];
      bins.set(k, arr);
    }
    arr.push(t);
  };

  for (let t = 0; t < idx.length; t += 3) {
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
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const len = Math.hypot(nx, ny, nz) || 1;
    ny /= len;
    if (Math.abs(ny) < maxNy) continue; // skip vertical wall faces
    addTri([ax, az, bx, bz, cx, cz]);
  }

  let covered = 0;
  let total = 0;
  const missing: Array<{ gx: number; gz: number }> = [];
  for (let gz = 1; gz < GRID_H - 1; gz++) {
    for (let gx = 1; gx < GRID_W - 1; gx++) {
      const i = cellIndex(gx, gz);
      if (!isWalkableTile(d.tiles[i] as TileId)) continue;
      total++;
      const cx = -HALF_W + (gx + 0.5) * CELL_SIZE;
      const cz = -HALF_D + (gz + 0.5) * CELL_SIZE;
      let hit = false;
      const bx0 = Math.floor(cx / hashCell);
      const bz0 = Math.floor(cz / hashCell);
      outer: for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const arr = bins.get(`${bx0 + dx},${bz0 + dz}`);
          if (!arr) continue;
          for (const t of arr) {
            if (pointInTri(cx, cz, t[0], t[1], t[2], t[3], t[4], t[5])) {
              hit = true;
              break outer;
            }
          }
        }
      }
      if (hit) covered++;
      else missing.push({ gx, gz });
    }
  }
  return { total, covered, missing };
}

/**
 * Freefall walk lips: shared edge midpoints between walk cells with dy past
 * slope budget. Shell verts (wall or cliff) must sit near the lip.
 */
export function countMissingFreefallLips(
  d: DungeonMap,
  wall: ShellBucket,
  cliff: ShellBucket,
  nearM = CELL_SIZE * 0.55
): { lips: number; missing: number; samples: Array<{ x: number; z: number }> } {
  const samples: Array<{ x: number; z: number; y: number }> = [];
  for (let gz = 1; gz < GRID_H - 1; gz++) {
    for (let gx = 1; gx < GRID_W - 1; gx++) {
      const i = cellIndex(gx, gz);
      if (!isWalkableTile(d.tiles[i] as TileId)) continue;
      const y = d.floorHeights[i]!;
      for (const [dx, dz] of [
        [1, 0],
        [0, 1],
      ] as const) {
        const ni = cellIndex(gx + dx, gz + dz);
        if (!isWalkableTile(d.tiles[ni] as TileId)) continue;
        const y2 = d.floorHeights[ni]!;
        if (Math.abs(y - y2) < SLOPE_STEP_MAX + 1e-3) continue;
        // Edge midpoint in plan
        const mx = -HALF_W + (gx + 0.5 + dx * 0.5) * CELL_SIZE;
        const mz = -HALF_D + (gz + 0.5 + dz * 0.5) * CELL_SIZE;
        samples.push({ x: mx, z: mz, y: (y + y2) * 0.5 });
      }
    }
  }

  // Allow shell within ~story of lip mid Y
  const storyBand = 4.5;
  const near = (bucket: ShellBucket, sx: number, sz: number, sy: number) => {
    const pos = bucket.positions;
    const r2 = nearM * nearM;
    for (let i = 0; i < pos.length; i += 3) {
      const dx = pos[i]! - sx;
      const dy = pos[i + 1]! - sy;
      const dz = pos[i + 2]! - sz;
      // Plan near + within freefall height band
      if (dx * dx + dz * dz <= r2 && Math.abs(dy) <= storyBand) return true;
    }
    return false;
  };

  let missing = 0;
  const missSamples: Array<{ x: number; z: number }> = [];
  for (const s of samples) {
    if (near(wall, s.x, s.z, s.y) || near(cliff, s.x, s.z, s.y)) continue;
    missing++;
    if (missSamples.length < 12) missSamples.push({ x: s.x, z: s.z });
  }
  return { lips: samples.length, missing, samples: missSamples };
}

/**
 * Double-layered walls: two nearly-vertical faces sharing the same plan
 * centroid bin with nearly parallel normals → stacked coplanar wall.
 *
 * Counts unique coplanar *pairs* (second face in a bin), not every tri.
 */
export function countDoubleLayeredWalls(
  wall: ShellBucket,
  opts?: { planEps?: number; nyMax?: number }
): { pairs: number; hotKeys: string[] } {
  const planEps = opts?.planEps ?? BASELINE.doubleWallPlanEps;
  const nyMax = opts?.nyMax ?? BASELINE.verticalNyMax;
  const pos = wall.positions;
  const idx = wall.indices;
  const inv = 1 / planEps;

  type Bin = { n: number; nx: number; nz: number; area: number };
  const bins = new Map<string, Bin>();

  for (let t = 0; t < idx.length; t += 3) {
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
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-12) continue;
    nx /= len;
    ny /= len;
    nz /= len;
    // Only vertical-ish wall faces (skip floor pads)
    if (Math.abs(ny) > nyMax) continue;

    const mx = (ax + bx + cx) / 3;
    const my = (ay + by + cy) / 3;
    const mz = (az + bz + cz) / 3;
    // Quantize plan + height band so stacked coplanar faces collide
    const qx = Math.round(mx * inv);
    const qz = Math.round(mz * inv);
    const qy = Math.round(my / 0.5); // 0.5m height bins
    // Normal octant (flip so n and -n share a bin — double-sided stack)
    let snx = nx;
    let snz = nz;
    if (snx < 0 || (Math.abs(snx) < 1e-6 && snz < 0)) {
      snx = -snx;
      snz = -snz;
    }
    const qnx = Math.round(snx * 8);
    const qnz = Math.round(snz * 8);
    const key = `${qx},${qz},${qy},${qnx},${qnz}`;
    const area = len * 0.5;
    const prev = bins.get(key);
    if (!prev) {
      bins.set(key, { n: 1, nx: snx, nz: snz, area });
    } else {
      prev.n += 1;
      prev.area += area;
    }
  }

  // A single free-plan panel has many tris in nearby bins; double layer shows
  // as **same** centroid bin with excess area vs one CELL face (~CELL*story).
  // Pair count: bins where tri count implies two coplanar sheets.
  // Heuristic: n >= 4 in one tiny bin is normal densify; use area.
  // One wall panel strip ~ 0.3–2 m² per bin; double ≈ 2×.
  let pairs = 0;
  const hotKeys: string[] = [];
  const maxSingle = CELL_SIZE * 3.6 * 1.35; // cell × WALL_HEIGHT + slop
  for (const [k, b] of bins) {
    // Many micro-tris in one bin from densify — require both high count AND area
    if (b.n >= 6 && b.area > maxSingle * 1.85) {
      pairs += 1;
      if (hotKeys.length < 8) hotKeys.push(k);
    }
  }
  return { pairs, hotKeys };
}

/**
 * Full presentation audit: topology mesh floors + missing geo + double walls.
 */
export function auditPresentationGeometry(
  d: DungeonMap,
  wall: ShellBucket,
  cliff: ShellBucket
): GeometryAudit {
  const violations: string[] = [];
  const walkable = countWalkable(d);
  const wallTris = (wall.indices.length / 3) | 0;
  const cliffTris = (cliff.indices.length / 3) | 0;

  if (walkable > 0 && wallTris < BASELINE.minWallTris) {
    violations.push(
      `missing wall geometry: ${wallTris} tris < ${BASELINE.minWallTris}`
    );
  }

  const cover = countWalkCentersCovered(d, wall);
  const walkCenterCoverage =
    cover.total > 0 ? cover.covered / cover.total : 1;
  if (walkCenterCoverage < BASELINE.minWalkCenterCoverage) {
    const sample = cover.missing
      .slice(0, 6)
      .map((c) => `(${c.gx},${c.gz})`)
      .join(', ');
    violations.push(
      `missing floor pads: coverage ${(walkCenterCoverage * 100).toFixed(1)}% ` +
        `< ${(BASELINE.minWalkCenterCoverage * 100).toFixed(0)}% missing e.g. ${sample}`
    );
  }

  const freefall = countMissingFreefallLips(d, wall, cliff);
  const missFrac =
    freefall.lips > 0 ? freefall.missing / freefall.lips : 0;
  if (freefall.lips > 0 && cliffTris < BASELINE.minCliffTrisWhenFreefall) {
    // Freefall may be covered by rooted walls only — allow if lips not missing
    if (missFrac > BASELINE.maxMissingFreefallLip) {
      violations.push(
        `missing cliff/wall shell on freefall: cliffTris=${cliffTris}, ` +
          `lip miss ${freefall.missing}/${freefall.lips}`
      );
    }
  } else if (missFrac > BASELINE.maxMissingFreefallLip) {
    violations.push(
      `missing freefall lip geometry: ${freefall.missing}/${freefall.lips} ` +
        `(>${(BASELINE.maxMissingFreefallLip * 100).toFixed(0)}%)`
    );
  }

  const dbl = countDoubleLayeredWalls(wall);
  if (dbl.pairs > BASELINE.maxDoubleWallPairs) {
    violations.push(
      `double-layered walls: ${dbl.pairs} coplanar stacks ` +
        `(max ${BASELINE.maxDoubleWallPairs}) keys=${dbl.hotKeys.join('|')}`
    );
  }

  return {
    seed: d.seed,
    walkable,
    wallTris,
    cliffTris,
    walkCentersMissing: cover.missing.length,
    walkCenterCoverage,
    freefallLips: freefall.lips,
    freefallLipsMissing: freefall.missing,
    doubleWallPairs: dbl.pairs,
    violations,
  };
}

/** Hard fail — throw on any presentation violation. */
export function assertPresentationGeometry(
  d: DungeonMap,
  wall: ShellBucket,
  cliff: ShellBucket
): GeometryAudit {
  const r = auditPresentationGeometry(d, wall, cliff);
  if (r.violations.length) {
    throw new Error(
      `presentation geometry failed seed=${d.seed}:\n  - ${r.violations.join('\n  - ')}`
    );
  }
  return r;
}
