/**
 * Corridor graph on junctions (rooms already at nodes).
 *
 * Flat: same-story MST + nearest chords, wind via windingWaypoints.
 * Slope / flat: center tails + free-rim wind:
 *   centerA ──tail──▶ freeRimA ──wind──▶ freeRimB ──tail──▶ centerB
 * FreeRim = room circumference + CORRIDOR_TAIL_PAST_RIM_M (1m past border).
 * Grade keeps 3m void clearance from non-linked pads; self-clear on full width.
 */
import {
  CELL_SIZE,
  CURVE_MIN_CELLS,
  FORCE_STORY_RAMP,
  HALL_HALF,
  SLOPE_CLEARANCE_M,
  SLOPE_HALF_WIDTH_M,
  STORY_RISE,
} from './config';
import type { Junction } from './junctions';
import {
  densifyPolylineMeters,
  minPathCellsForRise,
  pathXzClearsMeters,
  polylineLength,
  ribbonSelfClearMeters,
} from './slope';
import { windingWaypoints } from './spine';
import type { Room, StoryBand } from './types';

type Rng = () => number;

/**
 * Full ribbon of width 2·halfW must not self-touch in plan.
 * Non-local centerline samples stay ≥ full width apart.
 * (Flat halls / winds — free-rim slope elbows are intentional mouth joins.)
 */
export function spineSelfClears(
  waypoints: readonly GPt[],
  halfWCells: number
): boolean {
  if (waypoints.length < 2) return true;
  const fullW = Math.max(2 * halfWCells * CELL_SIZE, CELL_SIZE * 0.5);
  const meters = waypoints.map((p) => ({
    x: p.x * CELL_SIZE,
    z: p.z * CELL_SIZE,
  }));
  return pathXzClearsMeters(meters, ribbonSelfClearMeters(fullW));
}

/** Fixed slope half-width in cells (from SLOPE_WIDTH_M). */
export const SLOPE_HALF_WIDTH_CELLS = SLOPE_HALF_WIDTH_M / CELL_SIZE;

/**
 * @deprecated Heuristic only. Real tail is center → freeRim
 * (freeRim = border + CORRIDOR_TAIL_PAST_RIM_M).
 */
export const SLOPE_FLAT_TAIL_CELLS = 0.55;

/**
 * Free-rim (end of flat tail / start of wind or grade) sits this far past the
 * room circumference (meters). Tail always starts at pad center and ends here.
 */
export const CORRIDOR_TAIL_PAST_RIM_M = 1.0;

/**
 * denseOpenOutline blobLocal max radial scale ≈ 1 + 0.22+0.15+0.1+0.06.
 * FreeRim must clear the **mesh** border (blob), not the bare ellipse — otherwise
 * freeRim lands on/inside the pad floor, grade starts over the pad, and free-run
 * walls become mouth fins / pad pillars.
 */
export const OPEN_BLOB_MAX_SCALE = 1.55;

/** Rim sample count when searching free outer mouths. */
const RIM_MOUTH_SAMPLES = 16;

type GPt = { x: number; z: number };

/**
 * Point on the rotated room ellipse rim, toward a world direction from center.
 * scale=1 → ellipse boundary; >1 just outside.
 */
export function roomRimToward(
  j: Pick<Junction, 'x' | 'z' | 'rx' | 'rz' | 'rot'>,
  towardX: number,
  towardZ: number,
  scale = 1.02
): GPt {
  let dx = towardX - j.x;
  let dz = towardZ - j.z;
  const L = Math.hypot(dx, dz) || 1;
  dx /= L;
  dz /= L;
  const rx = Math.max(0.55, j.rx || 1.6);
  const rz = Math.max(0.55, j.rz || 1.6);
  const c = Math.cos(-j.rot);
  const s = Math.sin(-j.rot);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  // Ray ∩ ellipse: t such that (t·lx)²/rx² + (t·lz)²/rz² = 1
  const t =
    1 / Math.sqrt((lx * lx) / (rx * rx) + (lz * lz) / (rz * rz) + 1e-12);
  const ex = lx * t * scale;
  const ez = lz * t * scale;
  const c2 = Math.cos(j.rot);
  const s2 = Math.sin(j.rot);
  return {
    x: j.x + ex * c2 - ez * s2,
    z: j.z + ex * s2 + ez * c2,
  };
}

/**
 * Free-rim ≈ ellipse border + pastM (cells). IR placement only — open floors
 * use blob outlines larger than the ellipse, so hy5 snaps freeRim to
 * **mesh outline exit + pastM** after outlines exist (path.snapFreeRimsPastOutlines).
 */
export function roomRimPastBorder(
  j: Pick<Junction, 'x' | 'z' | 'rx' | 'rz' | 'rot'>,
  towardX: number,
  towardZ: number,
  pastM: number = CORRIDOR_TAIL_PAST_RIM_M
): GPt {
  const rim = roomRimToward(j, towardX, towardZ, 1);
  let ox = rim.x - j.x;
  let oz = rim.z - j.z;
  const oL = Math.hypot(ox, oz) || 1;
  ox /= oL;
  oz /= oL;
  const past = pastM / CELL_SIZE;
  return { x: rim.x + ox * past, z: rim.z + oz * past };
}

/** Point on true circumference toward freeRim (for border occupancy). */
export function borderPointTowardFreeRim(
  j: Pick<Junction, 'x' | 'z' | 'rx' | 'rz' | 'rot'>,
  freeRim: GPt
): GPt {
  return roomRimToward(j, freeRim.x, freeRim.z, 1);
}

/**
 * Border mouth claim: corridor full-width exclusive at the room circumference.
 * Another corridor may not place a free-rim whose border crossing is within
 * halfW_a + halfW_b of an existing claim on the same pad.
 */
export type BorderMouthClaim = {
  juncId: number;
  borderX: number;
  borderZ: number;
  halfWCells: number;
};

export function borderMouthOverlaps(
  claim: BorderMouthClaim,
  existing: readonly BorderMouthClaim[]
): boolean {
  for (const e of existing) {
    if (e.juncId !== claim.juncId) continue;
    const d = Math.hypot(claim.borderX - e.borderX, claim.borderZ - e.borderZ);
    if (d + 1e-6 < claim.halfWCells + e.halfWCells) return true;
  }
  return false;
}

export function makeBorderClaim(
  j: Junction,
  freeRim: GPt,
  halfWCells: number
): BorderMouthClaim {
  const b = borderPointTowardFreeRim(j, freeRim);
  return {
    juncId: j.id,
    borderX: b.x,
    borderZ: b.z,
    halfWCells,
  };
}

/** Distance from junction center to its rim along a direction (cells). */
export function roomRimDistance(
  j: Pick<Junction, 'x' | 'z' | 'rx' | 'rz' | 'rot'>,
  towardX: number,
  towardZ: number
): number {
  const p = roomRimToward(j, towardX, towardZ, 1);
  return Math.hypot(p.x - j.x, p.z - j.z);
}

/** True if (x,z) lies inside the room ellipse (optionally scaled). */
export function pointInRoomEllipse(
  x: number,
  z: number,
  j: Pick<Junction, 'x' | 'z' | 'rx' | 'rz' | 'rot'>,
  scale = 1
): boolean {
  const rx = Math.max(0.55, j.rx || 1.6) * scale;
  const rz = Math.max(0.55, j.rz || 1.6) * scale;
  const dx = x - j.x;
  const dz = z - j.z;
  const c = Math.cos(-j.rot);
  const s = Math.sin(-j.rot);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  return (lx * lx) / (rx * rx) + (lz * lz) / (rz * rz) <= 1 + 1e-9;
}

/**
 * Direct Y neighbor at this plan point: some other-story room footprint
 * covers (x,z). Outer free rim = no such neighbor.
 */
export function hasYNeighborGeometry(
  x: number,
  z: number,
  self: Pick<Junction, 'id' | 'story'>,
  all: readonly Junction[]
): boolean {
  for (const o of all) {
    if (o.id === self.id) continue;
    if (o.story === self.story) continue;
    if (o.rx <= 0 || o.rz <= 0) continue;
    if (pointInRoomEllipse(x, z, o, 1.02)) return true;
  }
  return false;
}

/** Sample densified ellipse rim (scale just outside for mouth sit). */
export function sampleRoomRim(
  j: Pick<Junction, 'x' | 'z' | 'rx' | 'rz' | 'rot'>,
  n = RIM_MOUTH_SAMPLES,
  scale = 1.02
): GPt[] {
  const out: GPt[] = [];
  const rx = Math.max(0.55, j.rx || 1.6);
  const rz = Math.max(0.55, j.rz || 1.6);
  const c = Math.cos(j.rot);
  const s = Math.sin(j.rot);
  for (let i = 0; i < n; i++) {
    const th = (i / n) * Math.PI * 2;
    const lx = Math.cos(th) * rx * scale;
    const lz = Math.sin(th) * rz * scale;
    out.push({
      x: j.x + lx * c - lz * s,
      z: j.z + lx * s + lz * c,
    });
  }
  return out;
}

/**
 * Free outer rim samples: no other-story room under/over this mouth.
 * Terminals = blob envelope + CORRIDOR_TAIL_PAST_RIM_M (tail free-rim outside mesh).
 * Falls back to full rim if every sample is stacked (tiny stacked pads).
 */
export function freeOuterRimSamples(
  j: Junction,
  all: readonly Junction[],
  n = RIM_MOUTH_SAMPLES
): GPt[] {
  // Free test on ellipse border; free-rim sits past blob mesh + pastM
  const border = sampleRoomRim(j, n, 1);
  const freeBorder = border.filter(
    (p) => !hasYNeighborGeometry(p.x, p.z, j, all)
  );
  const src = freeBorder.length > 0 ? freeBorder : border;
  return src.map((p) =>
    roomRimPastBorder(j, p.x, p.z, CORRIDOR_TAIL_PAST_RIM_M)
  );
}

/**
 * Exterior plan distance from point to room ellipse rim (cells).
 * 0 if inside / on rim. Radial approximation (exact for circles).
 */
export function exteriorDistToRoomCells(
  x: number,
  z: number,
  j: Pick<Junction, 'x' | 'z' | 'rx' | 'rz' | 'rot'>
): number {
  if (pointInRoomEllipse(x, z, j, 1)) return 0;
  const dist = Math.hypot(x - j.x, z - j.z);
  if (dist < 1e-9) return 0;
  const rim = roomRimToward(j, x, z, 1);
  const rimDist = Math.hypot(rim.x - j.x, rim.z - j.z);
  return Math.max(0, dist - rimDist);
}

export type SlopePathSample = {
  x: number;
  z: number;
  y: number;
  /** Arc fraction along spine ∈ [0,1]. */
  s: number;
};

/**
 * Densified slope samples (cells + Y). Waypoints:
 *   [centerA, ...gradeWps(rimA…rimB), centerB]
 * Grade Y runs between first/last grade control (indices 1 … n-2).
 */
export function sampleStraightSlopePath(
  waypoints: readonly GPt[],
  yA: number,
  yB: number,
  stepCells = 0.25
): SlopePathSample[] {
  if (waypoints.length < 2) return [];
  const fracs = polyArcFractions(waypoints);
  const g0 = fracs.cum[Math.min(1, waypoints.length - 1)]! / fracs.total;
  const g1 =
    fracs.cum[Math.max(0, waypoints.length - 2)]! / fracs.total;
  const dense = densifyPolylineMeters(
    waypoints.map((p) => ({ x: p.x, z: p.z })),
    Math.max(0.12, stepCells)
  );
  // densifyPolylineMeters treats coords as meters but we pass cells —
  // step is in the same unit, so cell densify is fine.
  const n = dense.length;
  if (n < 2) {
    return dense.map((p, i) => ({
      x: p.x,
      z: p.z,
      y: i === 0 ? yA : yB,
      s: i === 0 ? 0 : 1,
    }));
  }
  const cum: number[] = [0];
  for (let i = 1; i < n; i++) {
    cum.push(
      cum[i - 1]! +
        Math.hypot(
          dense[i]!.x - dense[i - 1]!.x,
          dense[i]!.z - dense[i - 1]!.z
        )
    );
  }
  const total = cum[n - 1]! || 1;
  const yLo = Math.min(yA, yB);
  const yHi = Math.max(yA, yB);
  return dense.map((p, i) => {
    const s = cum[i]! / total;
    let y = yLo;
    if (s >= g1) y = yHi;
    else if (s > g0) y = yLo + (yHi - yLo) * ((s - g0) / (g1 - g0));
    return { x: p.x, z: p.z, y, s };
  });
}

/**
 * 3m void clearance vs walkable pads along a slope path.
 *
 * Rule: if |pathY − roomY| < clearM, centerline must stay ≥ clearM outside
 * that pad's footprint. Linked pads get a one-way exit/enter bubble only:
 *   - linkA: exempt until path first leaves A's clear bubble, never re-enter
 *   - linkB: exempt only after path last enters B's bubble from the A side
 * So the slope may not cut through either linked pad mid-run (or any other).
 */
export function pathClearsWalkableVoid(
  samples: readonly SlopePathSample[],
  rooms: readonly Junction[],
  linkARoomId: number,
  linkBRoomId: number,
  clearMeters: number = SLOPE_CLEARANCE_M,
  halfWidthMeters: number = SLOPE_HALF_WIDTH_M
): boolean {
  if (samples.length < 2) return true;
  const clearCells = clearMeters / CELL_SIZE;
  const halfWCells = halfWidthMeters / CELL_SIZE;
  const needCenter = clearCells;

  const linkA = rooms.find((j) => j.roomId === linkARoomId);
  const linkB = rooms.find((j) => j.roomId === linkBRoomId);

  // First index where path is clear of linkA; last index still clear of linkB
  // from the start side — used to bound mouth exemptions.
  let leaveA = 0;
  if (linkA) {
    leaveA = samples.length - 1;
    for (let i = 0; i < samples.length; i++) {
      if (exteriorDistToRoomCells(samples[i]!.x, samples[i]!.z, linkA) >= needCenter) {
        leaveA = i;
        break;
      }
    }
  }
  let enterB = samples.length - 1;
  if (linkB) {
    enterB = 0;
    for (let i = samples.length - 1; i >= 0; i--) {
      if (exteriorDistToRoomCells(samples[i]!.x, samples[i]!.z, linkB) >= needCenter) {
        enterB = i;
        break;
      }
    }
  }

  // Path must actually leave A and not spend the whole run inside A
  if (linkA && leaveA >= samples.length - 2) return false;
  // Must reach a clear stretch before B
  if (linkB && enterB <= 1) return false;
  // Mouth bubbles must not swallow the whole grade (equal OK: one clear sample)
  if (leaveA > enterB) return false;

  for (let si = 0; si < samples.length; si++) {
    const p = samples[si]!;
    let tx = 0;
    let tz = 1;
    if (si + 1 < samples.length) {
      tx = samples[si + 1]!.x - p.x;
      tz = samples[si + 1]!.z - p.z;
    } else if (si > 0) {
      tx = p.x - samples[si - 1]!.x;
      tz = p.z - samples[si - 1]!.z;
    }
    const tL = Math.hypot(tx, tz) || 1;
    const nx = -tz / tL;
    const nz = tx / tL;

    for (const j of rooms) {
      if (j.rx <= 0 || j.rz <= 0) continue;

      const ext = exteriorDistToRoomCells(p.x, p.z, j);

      // One-way mouth bubbles only
      if (j.roomId === linkARoomId && si <= leaveA) continue;
      if (j.roomId === linkBRoomId && si >= enterB) continue;

      // 3m vertical clearance already → may pass over/under in plan
      if (Math.abs(p.y - j.y) >= clearMeters - 1e-6) continue;

      // Vertical danger band: centerline needs 3m plan void
      if (ext + 1e-6 < needCenter) return false;

      // Ribbon edges must not sit inside foreign pad footprints
      for (const sign of [-1, 1] as const) {
        const ex = p.x + nx * halfWCells * sign;
        const ez = p.z + nz * halfWCells * sign;
        if (pointInRoomEllipse(ex, ez, j, 1.0)) return false;
      }
    }
  }
  return true;
}

/**
 * Slope control polyline:
 *
 *   centerA ──tail──▶ freeRimA ──wind grade──▶ freeRimB ──tail──▶ centerB
 *
 * freeRim = border + CORRIDOR_TAIL_PAST_RIM_M (caller provides). Free rims are
 * fixed — never grow them along the chord (that moved the wind start off the
 * 1m-past-border seat). Length comes from wind amp only.
 */
export function buildSlopeWaypoints(
  rimA: GPt,
  rimB: GPt,
  minBodyCells: number,
  rng: Rng,
  halfWCells: number = SLOPE_HALF_WIDTH_CELLS,
  maxChordCells?: number,
  centerA?: GPt,
  centerB?: GPt
): GPt[] {
  // Free rims stay put (border + 1m). Do not push along chord.
  const ax = rimA.x;
  const az = rimA.z;
  const bx = rimB.x;
  const bz = rimB.z;
  void maxChordCells;

  const gradeWps = windingWaypoints(ax, az, bx, bz, halfWCells, rng, {
    minLenCells: minBodyCells,
    preferWind: true,
  });

  // Tail always starts at pad center; freeRim is first/last of grade wind
  if (centerA && centerB) {
    return [
      { x: centerA.x, z: centerA.z },
      ...gradeWps,
      { x: centerB.x, z: centerB.z },
    ];
  }

  // Fallback without centers: still freeRim wind only (no fake short tails)
  return gradeWps;
}

/** @deprecated name — use buildSlopeWaypoints */
export function buildStraightSlopeWaypoints(
  rimA: GPt,
  rimB: GPt,
  minBodyCells: number,
  maxChordCells?: number,
  centerA?: GPt,
  centerB?: GPt,
  rng: Rng = () => 0.5,
  halfWCells: number = SLOPE_HALF_WIDTH_CELLS
): GPt[] {
  return buildSlopeWaypoints(
    rimA,
    rimB,
    minBodyCells,
    rng,
    halfWCells,
    maxChordCells,
    centerA,
    centerB
  );
}

function dist2(a: Junction, b: Junction): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return dx * dx + dz * dz;
}

function edgeKey(i: number, j: number): string {
  return i < j ? `${i},${j}` : `${j},${i}`;
}

function kruskalMST(nodes: Junction[]): [number, number][] {
  const n = nodes.length;
  if (n < 2) return [];
  const edges: { i: number; j: number; d: number }[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      edges.push({ i, j, d: dist2(nodes[i]!, nodes[j]!) });
    }
  }
  edges.sort((a, b) => a.d - b.d);
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]!]!;
      x = parent[x]!;
    }
    return x;
  };
  const out: [number, number][] = [];
  for (const e of edges) {
    const ra = find(e.i);
    const rb = find(e.j);
    if (ra === rb) continue;
    parent[ra] = rb;
    out.push([e.i, e.j]);
    if (out.length >= n - 1) break;
  }
  return out;
}

/**
 * Grade body between rim mouths — same windingWaypoints as flat halls.
 * Y is applied by arc length later (no plan kink ⇒ Y crease).
 */
export function drawSlopeBody(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  needCells: number,
  rng: Rng,
  halfWCells: number = SLOPE_HALF_WIDTH_CELLS
): GPt[] {
  return windingWaypoints(ax, az, bx, bz, halfWCells, rng, {
    minLenCells: needCells,
    preferWind: true,
  });
}

/** @deprecated name — use drawSlopeBody */
export function slopeSpiralControls(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  needCells: number,
  rng: Rng,
  halfWCells: number = SLOPE_HALF_WIDTH_CELLS
): GPt[] {
  return drawSlopeBody(ax, az, bx, bz, needCells, rng, halfWCells);
}

/** Grade body plan run: chord / wind arc must cover walk budget (cells). */
export function minSlopeBodyChordCells(needCells: number): number {
  return Math.max(needCells * 1.05, SLOPE_CLEARANCE_M / CELL_SIZE);
}

/** Catmull densify in cells — match mesh so we don't pass then bow into pads. */
function densifyFlatPathCells(wps: readonly GPt[], step = 0.2): GPt[] {
  if (wps.length < 2) return wps.map((p) => ({ x: p.x, z: p.z }));
  if (wps.length === 2) {
    return densifyPolylineMeters(
      wps.map((p) => ({ x: p.x, z: p.z })),
      step
    );
  }
  const m = wps.length;
  const raw: GPt[] = [];
  const segs = m - 1;
  const perSeg = Math.max(6, Math.ceil(8 / segs));
  for (let s = 0; s < segs; s++) {
    const p0 = wps[Math.max(0, s - 1)]!;
    const p1 = wps[s]!;
    const p2 = wps[s + 1]!;
    const p3 = wps[Math.min(m - 1, s + 2)]!;
    for (let i = 0; i < perSeg; i++) {
      const t = i / perSeg;
      const t2 = t * t;
      const t3 = t2 * t;
      raw.push({
        x:
          0.5 *
          (2 * p1.x +
            (-p0.x + p2.x) * t +
            (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
            (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        z:
          0.5 *
          (2 * p1.z +
            (-p0.z + p2.z) * t +
            (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 +
            (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3),
      });
    }
  }
  raw.push({ x: wps[m - 1]!.x, z: wps[m - 1]!.z });
  return densifyPolylineMeters(raw, step);
}

/**
 * FreeRim→freeRim wind must not cut foreign same-story pads.
 * Pass the **wind body only** (not center tails).
 */
export function flatPathClearsPads(
  wps: readonly GPt[],
  A: Junction,
  B: Junction,
  peers: readonly Junction[],
  halfWCells: number
): boolean {
  if (wps.length < 2) return false;
  const dense = densifyFlatPathCells(wps, 0.2);
  if (dense.length < 4) return false;
  const mouth = Math.max(1, Math.floor(dense.length * 0.12));
  const needExt = Math.max(halfWCells * 0.75, 0.3);

  for (let i = mouth; i < dense.length - mouth; i++) {
    const p = dense[i]!;
    if (pointInRoomEllipse(p.x, p.z, A, 0.95)) return false;
    if (pointInRoomEllipse(p.x, p.z, B, 0.95)) return false;
    for (const j of peers) {
      if (j.id === A.id || j.id === B.id || j.rx <= 0) continue;
      if (j.story !== A.story) continue;
      if (pointInRoomEllipse(p.x, p.z, j, 1.0)) return false;
      if (exteriorDistToRoomCells(p.x, p.z, j) + 1e-6 < needExt) return false;
    }
  }
  return true;
}

/**
 * Wind freeRimA→freeRimB must **leave the tails**, not curve back into the pad.
 * freeRim is border+1m; first motion from freeRimA stays outside A's freeRim
 * radius and does not reverse toward A; same at B.
 */
export function windLeavesTails(
  freeA: GPt,
  freeB: GPt,
  A: Pick<Junction, 'x' | 'z' | 'rx' | 'rz' | 'rot'>,
  B: Pick<Junction, 'x' | 'z' | 'rx' | 'rz' | 'rot'>,
  wind: readonly GPt[]
): boolean {
  if (wind.length < 2) return false;
  const dA0 = Math.hypot(freeA.x - A.x, freeA.z - A.z) || 1e-6;
  const dB0 = Math.hypot(freeB.x - B.x, freeB.z - B.z) || 1e-6;
  const oAx = (freeA.x - A.x) / dA0;
  const oAz = (freeA.z - A.z) / dA0;
  const oBx = (freeB.x - B.x) / dB0;
  const oBz = (freeB.z - B.z) / dB0;

  const dense = densifyFlatPathCells(wind, 0.15);
  const n = dense.length;
  if (n < 3) return false;

  // Never deep inside linked pads on the wind body (ellipse; mesh snap is hy5)
  for (let i = 1; i < n - 1; i++) {
    const p = dense[i]!;
    if (pointInRoomEllipse(p.x, p.z, A, 0.98)) return false;
    if (pointInRoomEllipse(p.x, p.z, B, 0.98)) return false;
  }

  // First ~30% of wind: stay outside freeRim-A shell; don't step back toward A
  const iA = Math.max(1, Math.floor((n - 1) * 0.3));
  for (let i = 1; i <= iA; i++) {
    const p = dense[i]!;
    const dA = Math.hypot(p.x - A.x, p.z - A.z);
    if (dA + 1e-3 < dA0 * 0.96) return false;
    const sx = p.x - freeA.x;
    const sz = p.z - freeA.z;
    // cumulative step from freeA should not reverse hard into the pad
    if (i <= Math.max(2, Math.floor((n - 1) * 0.12))) {
      if (sx * oAx + sz * oAz < -0.08) return false;
    }
  }

  // Last ~30%: same for B
  const iB = Math.min(n - 2, Math.ceil((n - 1) * 0.7));
  for (let i = iB; i < n - 1; i++) {
    const p = dense[i]!;
    const dB = Math.hypot(p.x - B.x, p.z - B.z);
    if (dB + 1e-3 < dB0 * 0.96) return false;
  }
  const iNearB = Math.min(n - 2, Math.floor((n - 1) * 0.88));
  {
    const p = dense[iNearB]!;
    const sx = p.x - freeB.x;
    const sz = p.z - freeB.z;
    if (sx * oBx + sz * oBz < -0.08) return false;
  }

  return true;
}

/**
 * Flat hall:
 *
 *   centerA ──tail──▶ freeRimA ──wind──▶ freeRimB ──tail──▶ centerB
 *
 * Tail starts at center; freeRim = border + 1m (wind starts there).
 * Border full-width exclusive via claims (no other corridor mouth on that band).
 */
function makeFlatCorridor(
  a: Junction,
  b: Junction,
  peers: readonly Junction[],
  nextId: { id: number },
  rng: Rng,
  claims: BorderMouthClaim[]
): Room | null {
  const halfW = Math.max(0.55, HALL_HALF * 0.55 + rng() * 0.4);

  type Cand = { ra: GPt; rb: GPt; score: number };
  const cands: Cand[] = [];
  const freeA = freeOuterRimSamples(a, peers);
  const freeB = freeOuterRimSamples(b, peers);
  const faceOk = (ra: GPt, rb: GPt): number => {
    const outAx = ra.x - a.x;
    const outAz = ra.z - a.z;
    const outBx = rb.x - b.x;
    const outBz = rb.z - b.z;
    const oAL = Math.hypot(outAx, outAz) || 1;
    const oBL = Math.hypot(outBx, outBz) || 1;
    const toBx = rb.x - ra.x;
    const toBz = rb.z - ra.z;
    const tL = Math.hypot(toBx, toBz) || 1;
    const faceA =
      (outAx / oAL) * (toBx / tL) + (outAz / oAL) * (toBz / tL);
    const faceB =
      (outBx / oBL) * (-toBx / tL) + (outBz / oBL) * (-toBz / tL);
    if (faceA < 0.2 || faceB < 0.2) return -1e9;
    // Full corridor width exclusive at each pad's border
    const cA = makeBorderClaim(a, ra, halfW);
    const cB = makeBorderClaim(b, rb, halfW);
    if (borderMouthOverlaps(cA, claims)) return -1e9;
    if (borderMouthOverlaps(cB, claims)) return -1e9;
    return faceA + faceB + Math.min(tL, 12) * 0.15 + rng() * 0.05;
  };

  for (const ra of freeA) {
    for (const rb of freeB) {
      const score = faceOk(ra, rb);
      if (score > -1e8) cands.push({ ra, rb, score });
    }
  }
  {
    const ra0 = roomRimPastBorder(a, b.x, b.z);
    const rb0 = roomRimPastBorder(b, a.x, a.z);
    cands.push({ ra: ra0, rb: rb0, score: faceOk(ra0, rb0) });
    const dx = rb0.x - ra0.x;
    const dz = rb0.z - ra0.z;
    const L = Math.hypot(dx, dz) || 1;
    const nx = -dz / L;
    const nz = dx / L;
    for (const side of [-1, 1] as const) {
      for (let k = 1; k <= 6; k++) {
        const off = side * k * 0.55;
        const ra = roomRimPastBorder(
          a,
          a.x + (ra0.x - a.x) + nx * off * 2,
          a.z + (ra0.z - a.z) + nz * off * 2
        );
        const rb = roomRimPastBorder(
          b,
          b.x + (rb0.x - b.x) + nx * off * 2,
          b.z + (rb0.z - b.z) + nz * off * 2
        );
        const score = faceOk(ra, rb);
        if (score > -1e8) cands.push({ ra, rb, score: score + 0.2 });
      }
    }
  }
  cands.sort((x, y) => y.score - x.score);

  let windBody: GPt[] | null = null;
  let freeAPick: GPt | null = null;
  let freeBPick: GPt | null = null;
  const topN = Math.min(cands.length, 48);
  const acceptWind = (ra: GPt, rb: GPt, wind: GPt[]): boolean =>
    windLeavesTails(ra, rb, a, b, wind) &&
    flatPathClearsPads(wind, a, b, peers, halfW);

  for (let i = 0; i < topN; i++) {
    const { ra, rb } = cands[i]!;
    if (faceOk(ra, rb) < -1e8) continue;
    for (const prefer of [false, true] as const) {
      const wind = windingWaypoints(
        ra.x,
        ra.z,
        rb.x,
        rb.z,
        halfW,
        rng,
        prefer ? { preferWind: true, minLenCells: 0 } : 0
      );
      if (acceptWind(ra, rb, wind)) {
        windBody = wind;
        freeAPick = ra;
        freeBPick = rb;
        break;
      }
    }
    if (windBody) break;
    const straight: GPt[] = [
      { x: ra.x, z: ra.z },
      { x: rb.x, z: rb.z },
    ];
    if (acceptWind(ra, rb, straight)) {
      windBody = straight;
      freeAPick = ra;
      freeBPick = rb;
      break;
    }
  }
  if (!windBody || !freeAPick || !freeBPick) return null;

  // center ──tail──▶ freeRim(border+1m) ──wind──▶ freeRim ──tail──▶ center
  const waypoints: GPt[] = [
    { x: a.x, z: a.z },
    ...windBody,
    { x: b.x, z: b.z },
  ];

  claims.push(makeBorderClaim(a, freeAPick, halfW));
  claims.push(makeBorderClaim(b, freeBPick, halfW));

  const midWp = waypoints[Math.floor(waypoints.length / 2)]!;
  let sumX = 0;
  let sumZ = 0;
  for (const p of waypoints) {
    sumX += p.x;
    sumZ += p.z;
  }
  const midX = sumX / waypoints.length;
  const midZ = sumZ / waypoints.length;
  const span = Math.hypot(b.x - a.x, b.z - a.z) || 1e-6;
  let maxLat = halfW;
  const ux = (b.x - a.x) / span;
  const uz = (b.z - a.z) / span;
  for (const p of waypoints) {
    const lat = Math.abs((p.x - a.x) * uz - (p.z - a.z) * ux);
    if (lat > maxLat) maxLat = lat;
  }

  return {
    id: nextId.id++,
    kind: 'corridor',
    story: a.story,
    cx: midX,
    cz: midZ,
    rx: Math.max(1.2, span * 0.5 + maxLat * 0.5 + 0.4),
    rz: Math.max(halfW, maxLat * 0.55),
    rot: Math.atan2(b.z - a.z, b.x - a.x),
    y: a.y,
    outline: [],
    linkA: a.roomId,
    linkB: b.roomId,
    spine: {
      // Terminals = room centers (tail start). Free rims = windBody[0]/[-1].
      ax: a.x,
      az: a.z,
      bx: b.x,
      bz: b.z,
      cx: midWp.x,
      cz: midWp.z,
      halfW,
      waypoints,
    },
  };
}

/**
 * Arc-length fractions of polyline (cells), cumulative / total.
 */
function polyArcFractions(pts: readonly GPt[]): {
  cum: number[];
  total: number;
} {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(
      cum[i - 1]! +
        Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.z - pts[i - 1]!.z)
    );
  }
  const total = cum[cum.length - 1]! || 1;
  return { cum, total };
}

/**
 * Pick free outer-rim mouths whose **wind grade** path clears 3m void from
 * non-linked pads. Grade uses windingWaypoints (same as flat halls).
 * Cheap pre-score then densify top candidates (early exit on first clear).
 */
export function pickFreeRimMouths(
  A: Junction,
  B: Junction,
  all: readonly Junction[],
  minBodyCells: number,
  rng: Rng,
  claims: BorderMouthClaim[] = []
): { rimA: GPt; rimB: GPt; waypoints: GPt[]; clears: boolean } {
  const freeA = freeOuterRimSamples(A, all);
  const freeB = freeOuterRimSamples(B, all);
  const halfW = SLOPE_HALF_WIDTH_CELLS;
  const minChord =
    minBodyCells + 2 * (CORRIDOR_TAIL_PAST_RIM_M / CELL_SIZE);
  const maxChord =
    minPathCellsForRise(STORY_RISE) * 2.0 + 4; // ~ grade budget in cells

  type Pair = { ra: GPt; rb: GPt; score: number };
  const pairs: Pair[] = [];

  const preScore = (ra: GPt, rb: GPt): number => {
    const chord = Math.hypot(rb.x - ra.x, rb.z - ra.z);
    const outAx = ra.x - A.x;
    const outAz = ra.z - A.z;
    const outBx = rb.x - B.x;
    const outBz = rb.z - B.z;
    const oAL = Math.hypot(outAx, outAz) || 1;
    const oBL = Math.hypot(outBx, outBz) || 1;
    const toBx = rb.x - ra.x;
    const toBz = rb.z - ra.z;
    const tL = Math.hypot(toBx, toBz) || 1;
    const faceA =
      (outAx / oAL) * (toBx / tL) + (outAz / oAL) * (toBz / tL);
    const faceB =
      (outBx / oBL) * (-toBx / tL) + (outBz / oBL) * (-toBz / tL);
    // Must exit outward into the gap (not across the pad)
    if (faceA < 0.15 || faceB < 0.15) return -1e9;
    // Full corridor width exclusive at each pad's border
    if (
      borderMouthOverlaps(makeBorderClaim(A, ra, halfW), claims) ||
      borderMouthOverlaps(makeBorderClaim(B, rb, halfW), claims)
    ) {
      return -1e9;
    }
    const shortPen =
      chord + 1e-6 < minChord ? (minChord - chord) * 25 : 0;
    const longPen =
      chord > maxChord ? (chord - maxChord) * 8 : 0;
    // Prefer longer free-rim gaps so windingWaypoints has XZ room
    const windRoom =
      chord >= CURVE_MIN_CELLS * 0.75
        ? 4
        : chord >= 5
          ? 2.5
          : chord >= 3.5
            ? 0.5
            : -3;
    // Interior samples of the chord must not sit inside A/B
    let clipPen = 0;
    for (let k = 1; k <= 5; k++) {
      const t = k / 6;
      const x = ra.x + (rb.x - ra.x) * t;
      const z = ra.z + (rb.z - ra.z) * t;
      if (pointInRoomEllipse(x, z, A, 0.98)) clipPen += 40;
      if (pointInRoomEllipse(x, z, B, 0.98)) clipPen += 40;
      for (const j of all) {
        if (j.id === A.id || j.id === B.id) continue;
        if (j.rx <= 0) continue;
        const ext = exteriorDistToRoomCells(x, z, j);
        const need = SLOPE_CLEARANCE_M / CELL_SIZE;
        if (ext < need) clipPen += (need - ext) * 8;
      }
    }
    return (
      faceA * 6 +
      faceB * 6 +
      Math.min(chord, minChord * 1.5) * 2 +
      windRoom -
      shortPen -
      longPen -
      clipPen +
      rng() * 0.15
    );
  };

  for (const ra of freeA) {
    for (const rb of freeB) {
      pairs.push({ ra, rb, score: preScore(ra, rb) });
    }
  }
  // Extra free-rim samples (border + 1m) for more void room at mouths
  for (const ra of freeOuterRimSamples(A, all, RIM_MOUTH_SAMPLES)) {
    for (const rb of freeOuterRimSamples(B, all, RIM_MOUTH_SAMPLES)) {
      pairs.push({ ra, rb, score: preScore(ra, rb) + 0.35 });
    }
  }

  pairs.sort((a, b) => b.score - a.score);

  const centerA: GPt = { x: A.x, z: A.z };
  const centerB: GPt = { x: B.x, z: B.z };

  const tryPair = (
    ra: GPt,
    rb: GPt
  ): { waypoints: GPt[]; voidOk: boolean; selfOk: boolean } | null => {
    if (
      borderMouthOverlaps(makeBorderClaim(A, ra, halfW), claims) ||
      borderMouthOverlaps(makeBorderClaim(B, rb, halfW), claims)
    ) {
      return null;
    }
    const waypoints = buildSlopeWaypoints(
      ra,
      rb,
      minBodyCells,
      rng,
      SLOPE_HALF_WIDTH_CELLS,
      maxChord,
      centerA,
      centerB
    );
    // Wind body only (indices 1..n-2): freeRimA → … → freeRimB
    const gradeOnly =
      waypoints.length >= 4 ? waypoints.slice(1, -1) : waypoints;
    if (
      gradeOnly.length < 2 ||
      !windLeavesTails(ra, rb, A, B, gradeOnly)
    ) {
      return { waypoints, voidOk: false, selfOk: false };
    }
    const samples = sampleStraightSlopePath(waypoints, A.y, B.y, 0.18);
    const voidOk = pathClearsWalkableVoid(
      samples,
      all,
      A.roomId,
      B.roomId,
      SLOPE_CLEARANCE_M,
      SLOPE_HALF_WIDTH_M
    );
    const selfOk = spineSelfClears(gradeOnly, SLOPE_HALF_WIDTH_CELLS);
    return { waypoints, voidOk, selfOk };
  };

  const pack = (
    wps: GPt[],
    clears: boolean
  ): { rimA: GPt; rimB: GPt; waypoints: GPt[]; clears: boolean } => ({
    // First/last grade control = free rims (index 1 … n-2 with center tails)
    rimA: wps[1] ?? wps[0]!,
    rimB: wps[wps.length - 2] ?? wps[wps.length - 1]!,
    waypoints: wps,
    clears,
  });

  // Pass 1: free-rim void + self-clear (best)
  // Pass 2: free-rim void only (keep mouth joins)
  type Cand = { waypoints: GPt[]; score: number; selfOk: boolean };
  // Ref objects so nested assigns aren't narrowed to `never` by control-flow
  const bestVoidRef: { c: Cand | null } = { c: null };
  const bestAnyRef: { c: { waypoints: GPt[]; score: number } | null } = {
    c: null,
  };

  const note = (
    got: { waypoints: GPt[]; voidOk: boolean; selfOk: boolean },
    score: number
  ): { rimA: GPt; rimB: GPt; waypoints: GPt[]; clears: boolean } | null => {
    if (got.voidOk && got.selfOk) return pack(got.waypoints, true);
    if (got.voidOk) {
      const bv = bestVoidRef.c;
      if (
        !bv ||
        score > bv.score ||
        (score === bv.score && got.selfOk && !bv.selfOk)
      ) {
        bestVoidRef.c = {
          waypoints: got.waypoints,
          score,
          selfOk: got.selfOk,
        };
      }
    }
    const ba = bestAnyRef.c;
    if (!ba || score > ba.score) {
      bestAnyRef.c = { waypoints: got.waypoints, score };
    }
    return null;
  };

  const topN = Math.min(pairs.length, 48);
  for (let i = 0; i < topN; i++) {
    const p = pairs[i]!;
    const got = tryPair(p.ra, p.rb);
    if (!got) continue;
    const hit = note(got, p.score);
    if (hit) return hit;
  }

  // Lateral void search around best pre-scored pairs
  const seeds = pairs.slice(0, Math.min(8, pairs.length));
  for (const base of seeds) {
    const dx = base.rb.x - base.ra.x;
    const dz = base.rb.z - base.ra.z;
    const L = Math.hypot(dx, dz) || 1;
    const nx = -dz / L;
    const nz = dx / L;
    for (const side of [-1, 1]) {
      for (let k = 1; k <= 8; k++) {
        const off = side * k * 0.5;
        const tryA = roomRimPastBorder(
          A,
          A.x + (base.ra.x - A.x) + nx * off * 2.2,
          A.z + (base.ra.z - A.z) + nz * off * 2.2
        );
        const tryB = roomRimPastBorder(
          B,
          B.x + (base.rb.x - B.x) + nx * off * 2.2,
          B.z + (base.rb.z - B.z) + nz * off * 2.2
        );
        // Free test on border sample under the free-rim
        const borderA = roomRimToward(A, tryA.x, tryA.z, 1);
        const borderB = roomRimToward(B, tryB.x, tryB.z, 1);
        if (hasYNeighborGeometry(borderA.x, borderA.z, A, all)) continue;
        if (hasYNeighborGeometry(borderB.x, borderB.z, B, all)) continue;
        const got = tryPair(tryA, tryB);
        if (!got) continue;
        const hit = note(got, base.score);
        if (hit) return hit;
      }
    }
  }

  // Free-rim void mouth even if self-clear soft-fails
  if (bestVoidRef.c) return pack(bestVoidRef.c.waypoints, true);
  if (bestAnyRef.c) return pack(bestAnyRef.c.waypoints, false);

  const ra = roomRimPastBorder(A, B.x, B.z);
  const rb = roomRimPastBorder(B, A.x, A.z);
  const waypoints = buildSlopeWaypoints(
    ra,
    rb,
    minBodyCells,
    rng,
    SLOPE_HALF_WIDTH_CELLS,
    maxChord,
    { x: A.x, z: A.z },
    { x: B.x, z: B.z }
  );
  return pack(waypoints, false);
}

/**
 * Wind grade slope between free outer rims, or null if no path keeps
 * 3m walkable-void clearance (won't cut through room floors).
 */
function makeSlopeCorridor(
  a: Junction,
  b: Junction,
  all: readonly Junction[],
  nextId: { id: number },
  rng: Rng,
  /** When true, require pathClearsWalkableVoid (default). */
  requireVoid = true,
  claims: BorderMouthClaim[] = []
): Room | null {
  // Lower story as A so y ≤ yEnd when climbing
  let A = a;
  let B = b;
  if (b.y < a.y) {
    A = b;
    B = a;
  }

  const halfW = SLOPE_HALF_WIDTH_CELLS;
  const needCells = minPathCellsForRise(STORY_RISE) * 1.18;
  const minBody = Math.max(
    minSlopeBodyChordCells(needCells) * 1.02,
    SLOPE_CLEARANCE_M / CELL_SIZE
  );

  /**
   * center ──tail──▶ freeRim (border+1m) ──wind──▶ freeRim ──tail──▶ center
   */
  const picked = pickFreeRimMouths(A, B, all, minBody, rng, claims);
  if (requireVoid && !picked.clears) return null;

  claims.push(makeBorderClaim(A, picked.rimA, halfW));
  claims.push(makeBorderClaim(B, picked.rimB, halfW));

  return finishSlopeRoom(A, B, nextId, halfW, picked.waypoints);
}

function finishSlopeRoom(
  A: Junction,
  B: Junction,
  nextId: { id: number },
  halfW: number,
  waypoints: GPt[]
): Room {
  const fracs = polyArcFractions(waypoints);
  // grade between rims (indices 1 … n-2); flats are center→rim tails
  const g0 = fracs.cum[1]! / fracs.total;
  const g1 = fracs.cum[waypoints.length - 2]! / fracs.total;
  const midWp = waypoints[Math.floor(waypoints.length / 2)]!;
  const start = waypoints[0]!;
  const end = waypoints[waypoints.length - 1]!;
  let sumX = 0;
  let sumZ = 0;
  for (const p of waypoints) {
    sumX += p.x;
    sumZ += p.z;
  }
  const span = Math.hypot(end.x - start.x, end.z - start.z) || 1;
  return {
    id: nextId.id++,
    kind: 'corridor',
    story: A.story,
    cx: sumX / waypoints.length,
    cz: sumZ / waypoints.length,
    rx: Math.max(1.2, span * 0.5 + halfW + 0.4),
    rz: Math.max(halfW, halfW),
    rot: Math.atan2(end.z - start.z, end.x - start.x),
    y: A.y,
    yEnd: B.y,
    outline: [],
    linkA: A.roomId,
    linkB: B.roomId,
    spine: {
      // Terminals = room centers (flat tails); grade between free rims
      ax: start.x,
      az: start.z,
      bx: end.x,
      bz: end.z,
      cx: midWp.x,
      cz: midWp.z,
      halfW,
      waypoints,
      gradeT0: g0,
      gradeT1: g1,
    },
  };
}

/**
 * Build all corridor rooms from the junction graph.
 * Requires junction.roomId already assigned.
 * Cross-story slopes only land when a wind void path clears 3m.
 */
export function buildCorridors(
  junctions: Junction[],
  nextId: { id: number },
  rng: Rng
): Room[] {
  if (junctions.length < 2) return [];

  const byStory = new Map<StoryBand, Junction[]>();
  for (const j of junctions) {
    let list = byStory.get(j.story);
    if (!list) {
      list = [];
      byStory.set(j.story, list);
    }
    list.push(j);
  }

  const out: Room[] = [];
  /** Shared border mouth claims (full corridor width exclusive at rim). */
  const mouthClaims: BorderMouthClaim[] = [];
  const seenFlat = new Set<string>();
  const addFlat = (a: Junction, b: Junction) => {
    if (a.id === b.id) return;
    if (a.story !== b.story) return;
    const k = edgeKey(a.id, b.id);
    if (seenFlat.has(k)) return;
    const flat = makeFlatCorridor(a, b, junctions, nextId, rng, mouthClaims);
    if (!flat) return; // no free-rim path that clears foreign pads / mouths
    seenFlat.add(k);
    out.push(flat);
  };

  // 1) Same-story MST + nearest (flat)
  for (const nodes of byStory.values()) {
    if (nodes.length < 2) continue;
    for (const [i, j] of kruskalMST(nodes)) {
      addFlat(nodes[i]!, nodes[j]!);
    }
    for (let i = 0; i < nodes.length; i++) {
      let bestJ = -1;
      let bestD = Infinity;
      for (let j = 0; j < nodes.length; j++) {
        if (i === j) continue;
        const d = dist2(nodes[i]!, nodes[j]!);
        if (d < bestD) {
          bestD = d;
          bestJ = j;
        }
      }
      if (bestJ >= 0) addFlat(nodes[i]!, nodes[bestJ]!);
    }
  }

  // 2) Adjacent-story slopes — wind grade + void (3m walkable clearance)
  const needChord = minPathCellsForRise(STORY_RISE) * 0.5;
  const stories = [...byStory.keys()].sort(
    (a, b) => (a as number) - (b as number)
  );
  const seenSlope = new Set<string>();
  for (let s = 0; s < stories.length - 1; s++) {
    const lo = byStory.get(stories[s]!)!;
    const hi = byStory.get(stories[s + 1]!)!;
    if (!lo.length || !hi.length) continue;

    type Cand = { a: Junction; b: Junction; d: number };
    const cands: Cand[] = [];
    for (const a of lo) {
      for (const b of hi) {
        cands.push({ a, b, d: Math.sqrt(dist2(a, b)) });
      }
    }
    // Prefer medium separation (void room for straight grade, not stacked)
    cands.sort((x, y) => {
      const xOk = x.d >= needChord ? 0 : 1;
      const yOk = y.d >= needChord ? 0 : 1;
      if (xOk !== yOk) return xOk - yOk;
      const ideal = needChord * 1.4 + 2;
      return Math.abs(x.d - ideal) - Math.abs(y.d - ideal);
    });

    const need = Math.max(1, FORCE_STORY_RAMP);
    let added = 0;
    for (const c of cands) {
      const k = edgeKey(c.a.id, c.b.id);
      if (seenSlope.has(k)) continue;
      const slope = makeSlopeCorridor(
        c.a,
        c.b,
        junctions,
        nextId,
        rng,
        true,
        mouthClaims
      );
      if (!slope) continue;
      seenSlope.add(k);
      out.push(slope);
      added++;
      if (added >= need) break;
    }

    // Last resort: wider pair budget — still require void clearance so we
    // never ship a slope that cuts walkable space.
    if (added === 0) {
      for (const c of cands) {
        const k = edgeKey(c.a.id, c.b.id);
        if (seenSlope.has(k)) continue;
        const slope = makeSlopeCorridor(
          c.a,
          c.b,
          junctions,
          nextId,
          rng,
          true,
          mouthClaims
        );
        if (!slope) continue;
        seenSlope.add(k);
        out.push(slope);
        added++;
        break;
      }
    }
  }

  return out;
}

/** Plan length of control polyline (cells) — for tests. */
export function controlPolylineLength(wps: readonly GPt[]): number {
  return polylineLength(wps);
}
