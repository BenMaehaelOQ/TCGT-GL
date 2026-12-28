/**
 * Door openings where corridors meet freeform room walls.
 * Cuts wall paths so passage extrudes don't collide with room shells.
 */
import { RIM_SAMPLE_STEP, WALL_T } from './config';
import type { HybridClearing, HybridCorridor, HybridDoor, Pt, Pt3 } from './types';

/** Padding beyond corridor half-width so the opening clears wall thickness. */
export const DOOR_WIDTH_PAD = WALL_T * 1.25;

export type DoorMouth = {
  clearingId: number;
  corridorId: number;
  /** Point on room outline closest to corridor mouth. */
  onRim: Pt;
  /** Corridor end sample (world). */
  mouth: Pt3;
  halfWidth: number;
  /** Direction from room toward corridor (out through door). */
  outX: number;
  outZ: number;
};

function dist2(ax: number, az: number, bx: number, bz: number): number {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
}

/** Closest point on segment A→B to P. */
function closestOnSeg(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): { x: number; z: number; t: number; d2: number } {
  const abx = bx - ax;
  const abz = bz - az;
  const ab2 = abx * abx + abz * abz;
  let t = 0;
  if (ab2 > 1e-12) {
    t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / ab2));
  }
  const x = ax + abx * t;
  const z = az + abz * t;
  return { x, z, t, d2: dist2(px, pz, x, z) };
}

/**
 * Project a world point onto a closed freeform outline (nearest edge).
 * Returns rim point + edge index + parametric t on that edge.
 */
export function projectOntoOutline(
  outline: readonly Pt[],
  px: number,
  pz: number
): { x: number; z: number; edge: number; t: number; d2: number } | null {
  if (outline.length < 2) return null;
  let best: {
    x: number;
    z: number;
    edge: number;
    t: number;
    d2: number;
  } | null = null;
  const n = outline.length;
  for (let i = 0; i < n; i++) {
    const a = outline[i]!;
    const b = outline[(i + 1) % n]!;
    const c = closestOnSeg(px, pz, a.x, a.z, b.x, b.z);
    if (!best || c.d2 < best.d2) {
      best = { x: c.x, z: c.z, edge: i, t: c.t, d2: c.d2 };
    }
  }
  return best;
}

/** Build door mouths at both ends of a corridor. */
export function doorsForCorridor(
  hall: HybridCorridor,
  clearings: readonly HybridClearing[]
): HybridDoor[] {
  if (hall.centerline.length < 2) return [];
  const byId = new Map(clearings.map((c) => [c.id, c]));
  const ends: { clearingId: number; mouth: Pt3; other: Pt3 }[] = [
    {
      clearingId: hall.a,
      mouth: hall.centerline[0]!,
      other: hall.centerline[1]!,
    },
    {
      clearingId: hall.b,
      mouth: hall.centerline[hall.centerline.length - 1]!,
      other: hall.centerline[hall.centerline.length - 2]!,
    },
  ];

  const out: HybridDoor[] = [];
  for (const end of ends) {
    const room = byId.get(end.clearingId);
    if (!room || room.outline.length < 3) continue;
    const hit = projectOntoOutline(room.outline, end.mouth.x, end.mouth.z);
    if (!hit) continue;

    // Out through door: from room center toward corridor interior
    let outX = end.other.x - end.mouth.x;
    let outZ = end.other.z - end.mouth.z;
    const oL = Math.hypot(outX, outZ) || 1;
    outX /= oL;
    outZ /= oL;

    // Along-wall tangent at rim
    const a = room.outline[hit.edge]!;
    const b = room.outline[(hit.edge + 1) % room.outline.length]!;
    let tx = b.x - a.x;
    let tz = b.z - a.z;
    const tL = Math.hypot(tx, tz) || 1;
    tx /= tL;
    tz /= tL;

    const halfW = hall.halfWidth + DOOR_WIDTH_PAD * 0.5;
    const left: Pt = {
      x: hit.x - tx * halfW,
      z: hit.z - tz * halfW,
    };
    const right: Pt = {
      x: hit.x + tx * halfW,
      z: hit.z + tz * halfW,
    };

    out.push({
      id: 0, // assigned by caller
      corridorId: hall.id,
      clearingId: room.id,
      x: hit.x,
      z: hit.z,
      y: end.mouth.y, // floor top at mouth (aligned seating)
      halfWidth: halfW,
      outX,
      outZ,
      left,
      right,
    });
  }
  return out;
}

export function collectDoors(
  corridors: readonly HybridCorridor[],
  clearings: readonly HybridClearing[]
): HybridDoor[] {
  const doors: HybridDoor[] = [];
  let id = 0;
  for (const hall of corridors) {
    // Cliffs still need a mouth opening on the high/low pads
    for (const d of doorsForCorridor(hall, clearings)) {
      d.id = id++;
      doors.push(d);
    }
  }
  return doors;
}

/**
 * Door mouths from corridor rooms (kind:'corridor' + spine).
 * Cuts floor-rim walls on open rooms and corridor endcaps — same meld path.
 */
export function collectDoorsFromCorridorRooms(
  clearings: readonly HybridClearing[],
  cellSize: number,
  wfn: { worldX: (gx: number) => number; worldZ: (gz: number) => number }
): HybridDoor[] {
  const byId = new Map(clearings.map((c) => [c.id, c]));
  const doors: HybridDoor[] = [];
  let id = 0;

  for (const hall of clearings) {
    if (hall.kind !== 'corridor' || !hall.spine) continue;
    const s = hall.spine;
    // Mouth out-dir: first/last segment of winding path (or legacy control)
    const wps = s.waypoints;
    let oxA: number;
    let ozA: number;
    let oxB: number;
    let ozB: number;
    if (wps && wps.length >= 2) {
      const a0 = wps[0]!;
      const a1 = wps[1]!;
      const b0 = wps[wps.length - 1]!;
      const b1 = wps[wps.length - 2]!;
      oxA = wfn.worldX(a1.x) - wfn.worldX(a0.x);
      ozA = wfn.worldZ(a1.z) - wfn.worldZ(a0.z);
      // At B, out of room into corridor = from room toward interior = reverse of path end
      oxB = wfn.worldX(b1.x) - wfn.worldX(b0.x);
      ozB = wfn.worldZ(b1.z) - wfn.worldZ(b0.z);
    } else {
      oxA = wfn.worldX(s.cx) - wfn.worldX(s.ax);
      ozA = wfn.worldZ(s.cz) - wfn.worldZ(s.az);
      oxB = wfn.worldX(s.cx) - wfn.worldX(s.bx);
      ozB = wfn.worldZ(s.cz) - wfn.worldZ(s.bz);
    }
    const ends: {
      clearingId: number | undefined;
      mx: number;
      mz: number;
      ox: number;
      oz: number;
      /** Floor top at this mouth (y at A, yEnd at B when sloped). */
      mouthY: number;
    }[] = [
      {
        clearingId: hall.linkA,
        mx: wfn.worldX(s.ax),
        mz: wfn.worldZ(s.az),
        ox: oxA,
        oz: ozA,
        mouthY: hall.y,
      },
      {
        clearingId: hall.linkB,
        mx: wfn.worldX(s.bx),
        mz: wfn.worldZ(s.bz),
        ox: oxB,
        oz: ozB,
        mouthY: hall.yEnd ?? hall.y,
      },
    ];

    for (const end of ends) {
      if (end.clearingId === undefined) continue;
      const room = byId.get(end.clearingId);
      if (!room || room.outline.length < 3) continue;
      if (room.kind === 'corridor' || room.kind === 'pillar') continue;
      const hit = projectOntoOutline(room.outline, end.mx, end.mz);
      if (!hit) continue;

      let outX = end.ox;
      let outZ = end.oz;
      const oL = Math.hypot(outX, outZ) || 1;
      outX /= oL;
      outZ /= oL;

      const a = room.outline[hit.edge]!;
      const b = room.outline[(hit.edge + 1) % room.outline.length]!;
      let tx = b.x - a.x;
      let tz = b.z - a.z;
      const tL = Math.hypot(tx, tz) || 1;
      tx /= tL;
      tz /= tL;

      const halfW = s.halfW * cellSize + DOOR_WIDTH_PAD * 0.5;
      doors.push({
        id: id++,
        corridorId: hall.id,
        clearingId: room.id,
        x: hit.x,
        z: hit.z,
        y: room.y,
        halfWidth: halfW,
        outX,
        outZ,
        left: { x: hit.x - tx * halfW, z: hit.z - tz * halfW },
        right: { x: hit.x + tx * halfW, z: hit.z + tz * halfW },
      });

      // Also open the corridor endcap on the corridor's own floor rim
      // so walls extrude from the densified floor outline (side runs only).
      doors.push({
        id: id++,
        corridorId: hall.id,
        clearingId: hall.id,
        x: end.mx,
        z: end.mz,
        y: end.mouthY,
        halfWidth: halfW,
        outX: -outX,
        outZ: -outZ,
        left: { x: end.mx - tx * halfW, z: end.mz - tz * halfW },
        right: { x: end.mx + tx * halfW, z: end.mz + tz * halfW },
      });
    }
  }
  return doors;
}

// ── Perimeter gap cutting ─────────────────────────────────────────────────

type Edge = { ax: number; az: number; bx: number; bz: number; len: number };

function ringEdges(ring: readonly Pt[]): Edge[] {
  const n = ring.length;
  const edges: Edge[] = [];
  for (let i = 0; i < n; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % n]!;
    edges.push({
      ax: a.x,
      az: a.z,
      bx: b.x,
      bz: b.z,
      len: Math.hypot(b.x - a.x, b.z - a.z),
    });
  }
  return edges;
}

function perimeterLength(edges: readonly Edge[]): number {
  let s = 0;
  for (const e of edges) s += e.len;
  return s;
}

/** Arc-length s ∈ [0, peri) of closest point on ring to (px,pz). */
function arcSOfPoint(
  edges: readonly Edge[],
  px: number,
  pz: number
): number {
  let bestS = 0;
  let bestD = Infinity;
  let acc = 0;
  for (const e of edges) {
    const c = closestOnSeg(px, pz, e.ax, e.az, e.bx, e.bz);
    if (c.d2 < bestD) {
      bestD = c.d2;
      bestS = acc + c.t * e.len;
    }
    acc += e.len;
  }
  return bestS;
}

function pointAtS(edges: readonly Edge[], s: number, peri: number): Pt {
  let u = ((s % peri) + peri) % peri;
  for (const e of edges) {
    if (u <= e.len + 1e-9) {
      const t = e.len < 1e-9 ? 0 : u / e.len;
      return {
        x: e.ax + (e.bx - e.ax) * t,
        z: e.az + (e.bz - e.az) * t,
      };
    }
    u -= e.len;
  }
  const last = edges[edges.length - 1]!;
  return { x: last.bx, z: last.bz };
}

/**
 * Sample densified points along ring for gap cutting (keeps freeform shape).
 */
function densifyRing(ring: readonly Pt[], maxStep: number): Pt[] {
  const out: Pt[] = [];
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % n]!;
    out.push({ x: a.x, z: a.z });
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(len / Math.max(0.15, maxStep)));
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      out.push({
        x: a.x + (b.x - a.x) * t,
        z: a.z + (b.z - a.z) * t,
      });
    }
  }
  return out;
}

type Gap = { s0: number; s1: number }; // inclusive arc on unwrapped peri, s0 < s1, may wrap via split

/**
 * Wall runs from a **wall-rate floor rim**, preserving exact floor verts.
 * Door gaps skip edges — remaining runs are subsequences of `ringIn`.
 * Floor ExtrudeGeometry + wall panels + bevels share the same edge endpoints.
 */
export function wallRunsFromFloorRim(
  ringIn: readonly Pt[],
  doors: readonly Pick<HybridDoor, 'x' | 'z' | 'halfWidth'>[]
): { runs: Pt[][]; closedFull: boolean } {
  if (ringIn.length < 3) return { runs: [], closedFull: false };
  const ring = ringIn.map((p) => ({ x: p.x, z: p.z }));
  if (!doors.length) {
    return { runs: [ring], closedFull: true };
  }

  const n = ring.length;
  const edges = ringEdges(ring);
  const peri = perimeterLength(edges);
  if (peri < 1e-6) return { runs: [ring], closedFull: true };

  // Mark each edge solid if its midpoint is outside every door gap
  const edgeSolid: boolean[] = new Array(n).fill(true);
  for (let i = 0; i < n; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % n]!;
    const mx = (a.x + b.x) * 0.5;
    const mz = (a.z + b.z) * 0.5;
    const sc = arcSOfPoint(edges, mx, mz);
    for (const d of doors) {
      const dc = arcSOfPoint(edges, d.x, d.z);
      const half = Math.max(0.35, d.halfWidth);
      let delta = Math.abs(sc - dc);
      if (delta > peri * 0.5) delta = peri - delta;
      if (delta <= half) {
        edgeSolid[i] = false;
        break;
      }
    }
  }

  if (edgeSolid.every((s) => !s)) return { runs: [], closedFull: false };
  if (edgeSolid.every((s) => s)) return { runs: [ring], closedFull: true };

  // Rotate so we start just after an open edge — no wrap-around solid runs
  let rot = 0;
  for (let i = 0; i < n; i++) {
    if (!edgeSolid[i]) {
      rot = i;
      break;
    }
  }

  const runs: Pt[][] = [];
  let k = 0;
  while (k < n) {
    const ei = (rot + k) % n;
    if (!edgeSolid[ei]) {
      k++;
      continue;
    }
    const run: Pt[] = [{ x: ring[ei]!.x, z: ring[ei]!.z }];
    let j = k;
    while (j < n && edgeSolid[(rot + j) % n]) {
      const next = (rot + j + 1) % n;
      run.push({ x: ring[next]!.x, z: ring[next]!.z });
      j++;
    }
    if (run.length >= 2) runs.push(run);
    k = j;
  }

  return { runs, closedFull: false };
}

/**
 * Cut a closed freeform wall ring open at door gaps.
 * Returns one or more open polylines (wall runs between doors).
 * Prefer wallRunsFromFloorRim when the ring is already wall-rate densified
 * so floor/wall/bevel share exact verts.
 */
export function cutClosedPathAtDoors(
  ringIn: readonly Pt[],
  doors: readonly Pick<HybridDoor, 'x' | 'z' | 'halfWidth'>[],
  densifyStep = RIM_SAMPLE_STEP
): Pt[][] {
  if (ringIn.length < 3) return [];
  if (!doors.length) {
    // Keep closed path as single closed ring (caller marks closed)
    return [ringIn.map((p) => ({ x: p.x, z: p.z }))];
  }

  // If already densified at wall rate, preserve exact floor verts
  const alreadyDense = ringIn.length >= 8;
  if (alreadyDense) {
    return wallRunsFromFloorRim(ringIn, doors).runs;
  }

  const ring = densifyRing(ringIn, densifyStep);
  const edges = ringEdges(ring);
  const peri = perimeterLength(edges);
  if (peri < 1e-6) return [];

  // Build gaps on circle [0, peri)
  const gaps: Gap[] = [];
  for (const d of doors) {
    const sc = arcSOfPoint(edges, d.x, d.z);
    const half = Math.max(0.35, d.halfWidth);
    let s0 = sc - half;
    let s1 = sc + half;
    // Normalize / split wrap
    if (s1 - s0 >= peri * 0.95) {
      // Door would erase whole ring — skip absurd
      continue;
    }
    if (s0 < 0) {
      gaps.push({ s0: s0 + peri, s1: peri });
      gaps.push({ s0: 0, s1: s1 });
    } else if (s1 > peri) {
      gaps.push({ s0, s1: peri });
      gaps.push({ s0: 0, s1: s1 - peri });
    } else {
      gaps.push({ s0, s1 });
    }
  }
  if (!gaps.length) {
    return [ringIn.map((p) => ({ x: p.x, z: p.z }))];
  }

  // Merge overlapping gaps
  gaps.sort((a, b) => a.s0 - b.s0);
  const merged: Gap[] = [];
  for (const g of gaps) {
    const last = merged[merged.length - 1];
    if (last && g.s0 <= last.s1 + 1e-6) {
      last.s1 = Math.max(last.s1, g.s1);
    } else {
      merged.push({ s0: g.s0, s1: g.s1 });
    }
  }

  // Solid arcs = complement of merged gaps on the circle
  type Arc = { s0: number; s1: number };
  const solids: Arc[] = [];
  if (merged.length === 1 && merged[0]!.s0 <= 1e-6 && merged[0]!.s1 >= peri - 1e-6) {
    return []; // fully open
  }

  // Walk from 0 to peri
  let cursor = 0;
  for (const g of merged) {
    if (g.s0 > cursor + 1e-4) {
      solids.push({ s0: cursor, s1: g.s0 });
    }
    cursor = Math.max(cursor, g.s1);
  }
  if (cursor < peri - 1e-4) {
    solids.push({ s0: cursor, s1: peri });
  }

  // Merge first+last if both exist and ring is continuous at 0
  if (
    solids.length >= 2 &&
    solids[0]!.s0 <= 1e-6 &&
    solids[solids.length - 1]!.s1 >= peri - 1e-6
  ) {
    const first = solids.shift()!;
    const last = solids.pop()!;
    solids.push({ s0: last.s0, s1: first.s1 + peri }); // unwrap across 0
  }

  const polylines: Pt[][] = [];
  for (const arc of solids) {
    const span = arc.s1 - arc.s0;
    if (span < 0.2) continue;
    const steps = Math.max(2, Math.ceil(span / densifyStep));
    const poly: Pt[] = [];
    for (let i = 0; i <= steps; i++) {
      const s = arc.s0 + (span * i) / steps;
      poly.push(pointAtS(edges, s, peri));
    }
    // Dedup near-equal consecutive
    const clean: Pt[] = [];
    for (const p of poly) {
      const last = clean[clean.length - 1];
      if (last && Math.hypot(p.x - last.x, p.z - last.z) < 1e-4) continue;
      clean.push(p);
    }
    if (clean.length >= 2) polylines.push(clean);
  }
  return polylines;
}

/**
 * Trim open corridor side-rail so it stops at the door mouth instead of
 * running into the room interior.
 */
export function trimRailAtDoors(
  rail: readonly Pt[],
  centerline: readonly Pt3[],
  halfWidth: number
): Pt[] {
  if (rail.length < 2 || centerline.length < 2) {
    return rail.map((p) => ({ x: p.x, z: p.z }));
  }
  // Drop samples near either end within ~0.55 * halfWidth of endpoints
  // (mouth sits on room rim; keep hall walls in the mid-span only)
  const trim = Math.max(0.4, halfWidth * 0.35);
  const a = centerline[0]!;
  const b = centerline[centerline.length - 1]!;
  const out: Pt[] = [];
  for (let i = 0; i < rail.length; i++) {
    const p = rail[i]!;
    // Approximate arc param via nearest centerline sample index
    let bestI = 0;
    let bestD = Infinity;
    for (let j = 0; j < centerline.length; j++) {
      const c = centerline[j]!;
      const d = dist2(p.x, p.z, c.x, c.z);
      if (d < bestD) {
        bestD = d;
        bestI = j;
      }
    }
    const t = centerline.length <= 1 ? 0.5 : bestI / (centerline.length - 1);
    // Also hard-trim by distance to mouth endpoints
    const da = Math.hypot(p.x - a.x, p.z - a.z);
    const db = Math.hypot(p.x - b.x, p.z - b.z);
    if (da < trim || db < trim) continue;
    if (t < 0.08 || t > 0.92) continue;
    out.push({ x: p.x, z: p.z });
  }
  if (out.length >= 2) return out;
  // Fallback: keep middle third of original rail
  const i0 = Math.floor(rail.length * 0.2);
  const i1 = Math.ceil(rail.length * 0.8);
  return rail.slice(i0, Math.max(i0 + 2, i1)).map((p) => ({ x: p.x, z: p.z }));
}
