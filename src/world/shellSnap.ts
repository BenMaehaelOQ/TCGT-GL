/**
 * Adaptive shell snapping — cliff group far faces + floor↔wall ramp weld.
 *
 * Extracted from shellPaths so finalize stays orchestration-only.
 */
import { CELL_SIZE, SLOPE_STEP_MAX } from './dungeonTypes';
import { JOIN_RISE } from './shellJoin';
import {
  freefallTopo,
  isCliffSection,
  type ShellColumn,
} from './shellExtrude';
import { PLAN_B_MIN_SEG } from './freePlanPath';

export const SKIRT_SNAP_EPS = 0.02;

function wallishSec(s?: string): boolean {
  return s === 'wall' || s === 'curb' || s === 'rim';
}

type Ref = { p: number; i: number; c: ShellColumn };

type CliffGroup = {
  members: Ref[];
  oYHigh: number;
  oYLow: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  cx: number;
  cz: number;
};

/** Adaptive plan reach for a freefall dig. */
export function adaptiveCliffSnapDist(dig: number): number {
  return Math.min(
    CELL_SIZE * 2.85,
    Math.max(CELL_SIZE * 0.9, dig * 0.95 + CELL_SIZE * 0.35)
  );
}

/**
 * Adaptive B-snap radius for floor pads on ramps (rise/run within slope budget).
 * Flat cells use base; steeper soft ramps reach farther to weld skirt B.
 */
export function adaptiveFloorWallSnapR(
  rampFactor: number,
  baseR: number
): number {
  const r = Math.max(0, Math.min(1.25, rampFactor));
  return baseR * (1 + 0.9 * r);
}

/**
 * Local ramp intensity [0,1]: max |ΔY|/CELL among slope-budget walk neighbors.
 */
export function cellRampFactor(
  tileY: (gx: number, gz: number) => number | null,
  gx: number,
  gz: number,
  y0: number
): number {
  let maxS = 0;
  for (const [dx, dz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ] as const) {
    const y1 = tileY(gx + dx, gz + dz);
    if (y1 == null) continue;
    const dy = Math.abs(y1 - y0);
    if (dy > SLOPE_STEP_MAX + 1e-4) continue;
    maxS = Math.max(maxS, dy / CELL_SIZE);
  }
  // tan45° = 1 at full slope budget
  return Math.max(0, Math.min(1, maxS));
}

function clusterCliffGroups(cliffs: Ref[]): CliffGroup[] {
  const n = cliffs.length;
  if (!n) return [];
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (a: number): number => {
    let x = a;
    while (parent[x] !== x) x = parent[x]!;
    let y = a;
    while (parent[y] !== y) {
      const p = parent[y]!;
      parent[y] = x;
      y = p;
    }
    return x;
  };
  const uni = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const linkR = CELL_SIZE * 1.65;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = cliffs[i]!.c;
      const b = cliffs[j]!.c;
      if (Math.abs(a.oYHigh - b.oYHigh) > 0.65) continue;
      if (Math.abs(a.oYLow - b.oYLow) > STORY_BAND) continue;
      if (Math.hypot(a.x - b.x, a.z - b.z) > linkR) continue;
      uni(i, j);
    }
  }
  // STORY_BAND for low floors — allow ~1 story noise
  const groups = new Map<number, Ref[]>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    let arr = groups.get(r);
    if (!arr) {
      arr = [];
      groups.set(r, arr);
    }
    arr.push(cliffs[i]!);
  }

  const out: CliffGroup[] = [];
  for (const members of groups.values()) {
    let minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity;
    let sx = 0,
      sz = 0,
      oYHigh = 0,
      oYLow = 0;
    for (const m of members) {
      minX = Math.min(minX, m.c.x);
      maxX = Math.max(maxX, m.c.x);
      minZ = Math.min(minZ, m.c.z);
      maxZ = Math.max(maxZ, m.c.z);
      sx += m.c.x;
      sz += m.c.z;
      oYHigh += m.c.oYHigh;
      oYLow += m.c.oYLow;
    }
    const inv = 1 / members.length;
    out.push({
      members,
      oYHigh: oYHigh * inv,
      oYLow: oYLow * inv,
      minX,
      maxX,
      minZ,
      maxZ,
      cx: sx * inv,
      cz: sz * inv,
    });
  }
  return out;
}

const STORY_BAND = 3.5;

type FaceDir = { nx: number; nz: number; name: string };

/**
 * Four far faces of a cliff group bbox (plan).
 * Each face: members near that edge, snap outward to surrounding walls.
 */
const GROUP_FACES: FaceDir[] = [
  { nx: 1, nz: 0, name: 'E' },
  { nx: -1, nz: 0, name: 'W' },
  { nx: 0, nz: 1, name: 'N' },
  { nx: 0, nz: -1, name: 'S' },
];

/**
 * Adaptive snap: all four far faces of each freefall cliff **group** connect
 * to surrounding wall geometry (not only free-plan path tips).
 *
 * Mutates `paths` / `pathClosed` by appending 2-col connector micro-paths.
 */
export function snapCliffFarFacesToSurroundings(
  paths: ShellColumn[][],
  pathClosed: boolean[]
): number {
  const cliffs: Ref[] = [];
  const walls: Ref[] = [];
  for (let p = 0; p < paths.length; p++) {
    for (let i = 0; i < paths[p]!.length; i++) {
      const c = paths[p]![i]!;
      if (isCliffSection(c.section) && freefallTopo(c)) {
        cliffs.push({ p, i, c });
      } else if (wallishSec(c.section)) {
        walls.push({ p, i, c });
      }
    }
  }
  if (!cliffs.length || !walls.length) return 0;

  const groups = clusterCliffGroups(cliffs);
  type Pair = { cliff: ShellColumn; wall: ShellColumn; d: number };
  const pairs: Pair[] = [];
  const pairKeys = new Set<string>();
  const faceBand = CELL_SIZE * 0.42;

  for (const g of groups) {
    const dig = Math.max(0.1, g.oYHigh - g.oYLow);
    const maxD = adaptiveCliffSnapDist(dig);

    for (const face of GROUP_FACES) {
      // Members on this far face of the group bbox
      const faceMembers = g.members.filter((m) => {
        if (face.nx > 0) return m.c.x >= g.maxX - faceBand;
        if (face.nx < 0) return m.c.x <= g.minX + faceBand;
        if (face.nz > 0) return m.c.z >= g.maxZ - faceBand;
        return m.c.z <= g.minZ + faceBand;
      });
      if (!faceMembers.length) continue;

      // Pick face representative: farthest outward from group center
      let faceCliff = faceMembers[0]!;
      let bestOut = -Infinity;
      for (const m of faceMembers) {
        const out =
          (m.c.x - g.cx) * face.nx + (m.c.z - g.cz) * face.nz;
        if (out > bestOut) {
          bestOut = out;
          faceCliff = m;
        }
      }

      // Wall in outward hemisphere of this face, height-compatible
      let bestWall: { w: Ref; d: number; score: number } | null = null;
      for (const wr of walls) {
        const dx = wr.c.x - faceCliff.c.x;
        const dz = wr.c.z - faceCliff.c.z;
        const d = Math.hypot(dx, dz);
        if (d < SKIRT_SNAP_EPS * 2 || d > maxD) continue;
        const wy = wr.c.oYHigh;
        if (wy < g.oYLow - 0.6) continue;
        if (wy > g.oYHigh + JOIN_RISE + 1.0) continue;

        const inv = 1 / Math.max(d, 1e-9);
        const faceDot = (dx * face.nx + dz * face.nz) * inv;
        // Must lie on the far side of this face
        if (faceDot < 0.08) continue;

        const score = d - faceDot * 0.55;
        if (!bestWall || score < bestWall.score) {
          bestWall = { w: wr, d, score };
        }
      }
      if (!bestWall) continue;

      // Light plan snap of face cliffs toward wall when close
      if (bestWall.d < CELL_SIZE * 0.55) {
        const t = 0.2;
        for (const m of faceMembers) {
          const c = paths[m.p]![m.i]!;
          c.x = c.x * (1 - t) + bestWall.w.c.x * t;
          c.z = c.z * (1 - t) + bestWall.w.c.z * t;
        }
      }

      const qx = (v: number) => Math.round(v * 10);
      const pk = [
        face.name,
        qx(faceCliff.c.x),
        qx(faceCliff.c.z),
        qx(bestWall.w.c.x),
        qx(bestWall.w.c.z),
      ].join(':');
      if (pairKeys.has(pk)) continue;
      // Skip if already path-adjacent
      if (
        bestWall.w.p === faceCliff.p &&
        Math.abs(bestWall.w.i - faceCliff.i) <= 1
      ) {
        continue;
      }
      pairKeys.add(pk);

      const cliffCol = paths[faceCliff.p]![faceCliff.i]!;
      const wallCol = paths[bestWall.w.p]![bestWall.w.i]!;
      pairs.push({
        cliff: {
          ...cliffCol,
          ys: cliffCol.ys.slice(),
          vs: cliffCol.vs.slice(),
          // Face normal points toward wall for skirt orientation
          nx: face.nx,
          nz: face.nz,
        },
        wall: {
          ...wallCol,
          ys: wallCol.ys.slice(),
          vs: wallCol.vs.slice(),
        },
        d: bestWall.d,
      });
    }
  }

  let added = 0;
  for (const pair of pairs) {
    if (pair.d < PLAN_B_MIN_SEG * 0.8) continue;
    paths.push([pair.cliff, pair.wall]);
    pathClosed.push(false);
    added++;
  }
  return added;
}

/**
 * Zero-tol plan snap for co-located skirt faces (same space = one lip).
 * Opposite-facing skirts (dot n < 0) are different sides of a wall — leave them.
 */
export function snapCoLocatedSkirtColumns(paths: ShellColumn[][]): void {
  type Ref2 = { p: number; i: number };
  const refs: Ref2[] = [];
  for (let p = 0; p < paths.length; p++) {
    for (let i = 0; i < paths[p]!.length; i++) refs.push({ p, i });
  }
  const cell = SKIRT_SNAP_EPS;
  const buckets = new Map<string, Ref2[]>();
  const key = (x: number, z: number) =>
    `${Math.round(x / cell)},${Math.round(z / cell)}`;
  for (const r of refs) {
    const c = paths[r.p]![r.i]!;
    const k = key(c.x, c.z);
    let arr = buckets.get(k);
    if (!arr) {
      arr = [];
      buckets.set(k, arr);
    }
    arr.push(r);
  }
  for (const group of buckets.values()) {
    if (group.length < 2) continue;
    const used = new Array(group.length).fill(false);
    for (let a = 0; a < group.length; a++) {
      if (used[a]) continue;
      const ca = paths[group[a]!.p]![group[a]!.i]!;
      const cluster: Ref2[] = [group[a]!];
      used[a] = true;
      for (let b = a + 1; b < group.length; b++) {
        if (used[b]) continue;
        const cb = paths[group[b]!.p]![group[b]!.i]!;
        if (Math.hypot(ca.x - cb.x, ca.z - cb.z) > SKIRT_SNAP_EPS) continue;
        if (ca.nx * cb.nx + ca.nz * cb.nz <= 0) continue;
        cluster.push(group[b]!);
        used[b] = true;
      }
      if (cluster.length < 2) continue;
      let sx = 0,
        sz = 0,
        snx = 0,
        snz = 0;
      for (const r of cluster) {
        const c = paths[r.p]![r.i]!;
        sx += c.x;
        sz += c.z;
        snx += c.nx;
        snz += c.nz;
      }
      const nn = cluster.length;
      sx /= nn;
      sz /= nn;
      const nl = Math.hypot(snx, snz) || 1;
      snx /= nl;
      snz /= nl;
      for (const r of cluster) {
        const c = paths[r.p]![r.i]!;
        c.x = sx;
        c.z = sz;
        c.nx = snx;
        c.nz = snz;
      }
    }
  }
}
