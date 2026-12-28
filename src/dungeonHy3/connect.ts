/**
 * Connect open pads: same-story MST + adjacent-story walkable bridges.
 * Inter-story: |Δstory| ≤ 1 and plan run ≥ minRun(rise) for grade budget.
 */
import {
  CELL_SIZE,
  FORCE_STORY_RAMP,
  HALL_HALF,
  MIN_SLOPE_WIDTH_M,
  STORY_RISE,
} from './config';
import { minPathCellsForRise, minRunMeters } from './slope';
import { windingWaypoints } from './spine';
import type { Room, StoryBand } from './types';

type Rng = () => number;

function dist2(a: Room, b: Room): number {
  const dx = a.cx - b.cx;
  const dz = a.cz - b.cz;
  return dx * dx + dz * dz;
}

function edgeKey(i: number, j: number): string {
  return i < j ? `${i},${j}` : `${j},${i}`;
}

function kruskalMST(nodes: Room[]): [number, number][] {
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
    const a = find(e.i);
    const b = find(e.j);
    if (a === b) continue;
    parent[a] = b;
    out.push([e.i, e.j]);
    if (out.length >= n - 1) break;
  }
  return out;
}

/**
 * Mouth positions at/near pad rims. Short chords stretch mouths apart along AB
 * so the meander has enough run for grade (no extra mesh transforms).
 */
function mouthEndpoints(
  a: Room,
  b: Room,
  sloped: boolean,
  minChordCells: number
): { ax: number; az: number; bx: number; bz: number } {
  const dx = b.cx - a.cx;
  const dz = b.cz - a.cz;
  const dist = Math.hypot(dx, dz) || 1e-6;
  const ux = dx / dist;
  const uz = dz / dist;
  const rA = Math.min(a.rx, a.rz);
  const rB = Math.min(b.rx, b.rz);

  // Flat halls: slight inset is fine (no grade). Sloped: just outside rim.
  const scale = sloped ? 1.05 : 0.92;
  let tA = Math.min(0.48, (rA * scale) / dist);
  let tB = Math.min(0.48, (rB * scale) / dist);

  let ax = a.cx + ux * dist * tA;
  let az = a.cz + uz * dist * tA;
  let bx = b.cx - ux * dist * tB;
  let bz = b.cz - uz * dist * tB;
  let chord = Math.hypot(bx - ax, bz - az);

  if (sloped && chord + 1e-6 < minChordCells) {
    // Rim mouths first (outside if scale > 1)
    const outA = Math.min(rA * 1.08, dist * 0.45);
    const outB = Math.min(rB * 1.08, dist * 0.45);
    ax = a.cx + ux * outA;
    az = a.cz + uz * outA;
    bx = b.cx - ux * outB;
    bz = b.cz - uz * outB;
    chord = Math.hypot(bx - ax, bz - az);

    if (chord + 1e-6 < minChordCells && dist > 0.5) {
      // Stretch along AB: push mouths apart (may leave far side of pads)
      const extra = (minChordCells - chord) * 0.5;
      ax -= ux * extra;
      az -= uz * extra;
      bx += ux * extra;
      bz += uz * extra;
      chord = Math.hypot(bx - ax, bz - az);
    }

    if (chord + 1e-6 < minChordCells) {
      // Stacked / tiny separation: longitudinal loop along X, not lateral shove
      const need = minChordCells;
      const mx = (a.cx + b.cx) * 0.5;
      const mz = (a.cz + b.cz) * 0.5;
      const half = need * 0.5;
      ax = mx - half;
      az = mz;
      bx = mx + half;
      bz = mz;
    }
  }

  return { ax, az, bx, bz };
}

function makeCorridorRoom(
  a: Room,
  b: Room,
  nextId: { id: number },
  rng: Rng
): Room {
  const sloped = a.story !== b.story;
  const rise = sloped ? STORY_RISE : 0;
  // Chord lower bound; meander supplies remaining run for grade budget.
  const minChordCells = sloped
    ? Math.max(minPathCellsForRise(rise) * 0.55, 2.2)
    : 0;

  let { ax, az, bx, bz } = mouthEndpoints(a, b, sloped, minChordCells);
  let span = Math.hypot(bx - ax, bz - az) || 1e-6;
  // Slopes: full width ≥ MIN_SLOPE_WIDTH_M (halfW is in cells)
  const minHalfCells = sloped
    ? MIN_SLOPE_WIDTH_M / (2 * CELL_SIZE)
    : 0.55;
  const halfW = Math.max(
    minHalfCells,
    HALL_HALF * (sloped ? 0.7 : 0.55) + rng() * (sloped ? 0.35 : 0.4)
  );

  // Prefer lower story as A so y ≤ yEnd when climbing
  let A = a;
  let B = b;
  if (sloped && b.y < a.y) {
    A = b;
    B = a;
    const swap = { ax, az, bx, bz };
    ax = swap.bx;
    az = swap.bz;
    bx = swap.ax;
    bz = swap.az;
    span = Math.hypot(bx - ax, bz - az) || 1e-6;
  }

  // C(s) may curve for flat and sloped. Slopes wind until path ≥ minRun;
  // turn radius is limited by width inside windingWaypoints.
  const minLenCells = sloped ? minPathCellsForRise(rise) * 1.02 : 0;
  const waypoints = windingWaypoints(ax, az, bx, bz, halfW, rng, minLenCells);
  const midWp = waypoints[Math.floor(waypoints.length / 2)]!;
  let sumX = 0;
  let sumZ = 0;
  for (const p of waypoints) {
    sumX += p.x;
    sumZ += p.z;
  }
  const midX = sumX / waypoints.length;
  const midZ = sumZ / waypoints.length;
  let maxLat = halfW;
  const ux = span > 1e-6 ? (bx - ax) / span : 1;
  const uz = span > 1e-6 ? (bz - az) / span : 0;
  for (const p of waypoints) {
    const lat = Math.abs((p.x - ax) * uz - (p.z - az) * ux);
    if (lat > maxLat) maxLat = lat;
  }

  return {
    id: nextId.id++,
    kind: 'corridor',
    story: A.story,
    cx: midX,
    cz: midZ,
    rx: Math.max(1.2, span * 0.5 + maxLat * 0.5 + 0.4),
    rz: Math.max(halfW, maxLat * 0.55),
    rot: Math.atan2(B.cz - A.cz, B.cx - A.cx),
    y: A.y,
    yEnd: sloped ? B.y : undefined,
    outline: [],
    linkA: A.id,
    linkB: B.id,
    spine: {
      ax,
      az,
      bx,
      bz,
      cx: midWp.x,
      cz: midWp.z,
      halfW,
      waypoints,
    },
  };
}

/** Lower-bound plan run (meters) after mouth inset — for ranking pairs. */
function estimatedMouthRunMeters(a: Room, b: Room): number {
  const dx = b.cx - a.cx;
  const dz = b.cz - a.cz;
  const dist = Math.hypot(dx, dz) || 1e-6;
  const tA = Math.min(0.75, (Math.min(a.rx, a.rz) * 0.92) / dist);
  const tB = Math.min(0.75, (Math.min(b.rx, b.rz) * 0.92) / dist);
  // Chord after inset (cells) → meters; wind will only lengthen
  const chordCells = dist * Math.max(0.05, 1 - tA - tB);
  return chordCells * CELL_SIZE;
}

/**
 * Same-story MST + light chords + adjacent-story walkable bridges.
 */
export function connectRooms(
  opens: Room[],
  nextId: { id: number },
  rng: Rng
): Room[] {
  if (opens.length < 2) return [];

  const byStory = new Map<StoryBand, Room[]>();
  for (const o of opens) {
    let list = byStory.get(o.story);
    if (!list) {
      list = [];
      byStory.set(o.story, list);
    }
    list.push(o);
  }

  const pairs: [Room, Room][] = [];
  const seen = new Set<string>();
  const addPair = (a: Room, b: Room) => {
    if (a.id === b.id) return;
    const ds = Math.abs((a.story as number) - (b.story as number));
    if (ds > 1) return;
    const k = edgeKey(a.id, b.id);
    if (seen.has(k)) return;
    seen.add(k);
    pairs.push([a, b]);
  };

  // 1) Per-story MST + nearest chords (flat — nearest OK)
  for (const pads of byStory.values()) {
    if (pads.length < 2) continue;
    for (const [i, j] of kruskalMST(pads)) {
      addPair(pads[i]!, pads[j]!);
    }
    for (let i = 0; i < pads.length; i++) {
      let bestJ = -1;
      let bestD = Infinity;
      for (let j = 0; j < pads.length; j++) {
        if (i === j) continue;
        const d = dist2(pads[i]!, pads[j]!);
        if (d < bestD) {
          bestD = d;
          bestJ = j;
        }
      }
      if (bestJ >= 0) addPair(pads[i]!, pads[bestJ]!);
    }
  }

  // 2) Adjacent-story bridges: prefer walkable plan run, not raw nearest
  const needRun = minRunMeters(STORY_RISE) * 0.9; // spine wind fills the rest
  const stories = [...byStory.keys()].sort(
    (a, b) => (a as number) - (b as number)
  );
  for (let s = 0; s < stories.length - 1; s++) {
    const lo = byStory.get(stories[s]!)!;
    const hi = byStory.get(stories[s + 1]!)!;
    if (!lo.length || !hi.length) continue;

    type Cand = { a: Room; b: Room; run: number; d2: number };
    const cands: Cand[] = [];
    for (const a of lo) {
      for (const b of hi) {
        cands.push({
          a,
          b,
          run: estimatedMouthRunMeters(a, b),
          d2: dist2(a, b),
        });
      }
    }
    // Feasible first (run ≥ need), then longest run, then nearest
    cands.sort((x, y) => {
      const xf = x.run >= needRun ? 0 : 1;
      const yf = y.run >= needRun ? 0 : 1;
      if (xf !== yf) return xf - yf;
      if (xf === 0) return x.run - y.run || x.d2 - y.d2; // shortest feasible
      return y.run - x.run || x.d2 - y.d2; // else maximize run
    });

    const need = Math.max(1, FORCE_STORY_RAMP);
    let added = 0;
    for (const c of cands) {
      const before = seen.size;
      addPair(c.a, c.b);
      if (seen.size > before) {
        added++;
        if (added >= need) break;
      }
    }
  }

  return pairs.map(([a, b]) => makeCorridorRoom(a, b, nextId, rng));
}
