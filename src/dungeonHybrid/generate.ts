/**
 * Hybrid arena — everything is a room.
 * Pathways are kind:'corridor' rooms with winding spines to nearest pads
 * (any story). Cross-story links set y→yEnd so floor + wall slope along run.
 */
import type { RoomShape } from '../world/mapGen/roomShapes';
import { mulberry32 } from '../world/rng';
import {
  CELL_SIZE,
  CLEARING_MAX,
  CLEARING_MIN,
  CURVE_AMP_MAX,
  CURVE_AMP_MIN,
  CURVE_MIN_CELLS,
  FORCE_STORY_RAMP,
  HALL_HALF,
  HYBRID_H,
  HYBRID_W,
  OUTLINE_OVERSAMPLE,
  SALT_BASEMENT,
  SALT_LINKS,
  SALT_UPPER,
  STORY_RISE,
  WIND_BENDS_MAX,
} from './config';
import { collectDoorsFromCorridorRooms } from './doors';
import {
  denseCorridorRoomOutline,
  denseRoomOutline,
  ensureWallRateRim,
} from './footprint';
import type { HybridClearing, HybridDungeon, StoryBand } from './types';
import { worldX as wxOf, worldZ as wzOf } from './types';
import { collectExteriorWallPaths } from './wallsPolicy';

export type { HybridDungeon } from './types';

export type GenOpts = {
  /** 2 = ground+upper; 3 = basement+ground+upper. Default 3. */
  levels?: 2 | 3;
};

type Rng = () => number;

const PLAY_MARGIN = 3;
/** Min pad separation (cells) — ~⅔ of prior 1.4 so XZ gaps shrink ~⅓. */
const CLEARING_GAP = 1.4 * (2 / 3);
const PLACE_ATTEMPTS = 80;
const CHORD_FRAC = 0.25;

// —— Placement ——

function overlaps(
  cx: number,
  cz: number,
  rx: number,
  rz: number,
  others: { cx: number; cz: number; rx: number; rz: number }[]
): boolean {
  for (const o of others) {
    const dx = cx - o.cx;
    const dz = cz - o.cz;
    const mx = rx + o.rx + CLEARING_GAP;
    const mz = rz + o.rz + CLEARING_GAP;
    if ((dx * dx) / (mx * mx) + (dz * dz) / (mz * mz) < 1) return true;
  }
  return false;
}

/** Open pads are always blob — ellipse/circle/diamond read as ovals and boxes. */
function organicShape(_rng: Rng, _kind: 'clearing' | 'cave'): RoomShape {
  void _rng;
  void _kind;
  return 'blob';
}

function placeStoryClearings(
  rng: Rng,
  story: StoryBand,
  storyY: number,
  nextId: { id: number }
): HybridClearing[] {
  const n =
    CLEARING_MIN + Math.floor(rng() * (CLEARING_MAX - CLEARING_MIN + 1));
  const out: HybridClearing[] = [];
  const pool: HybridClearing[] = [];
  const kind: HybridClearing['kind'] = story === -1 ? 'cave' : 'clearing';
  const minR = 1.6;

  for (let i = 0; i < n; i++) {
    let placed: HybridClearing | null = null;
    for (let t = 0; t < PLACE_ATTEMPTS; t++) {
      // Eccentric half-extents so pads don't collapse to circles (rx≈rz)
      const base = minR + rng() * 2.2;
      const aspect = 0.5 + rng() * 1.0; // 0.5…1.5
      let rx = base;
      let rz = Math.max(minR * 0.9, base * aspect);
      if (rng() < 0.5) {
        const swap = rx;
        rx = rz;
        rz = swap;
      }
      // Full playable XZ — not a center clump
      const cx =
        PLAY_MARGIN +
        rx +
        rng() * Math.max(1, HYBRID_W - 2 * PLAY_MARGIN - 2 * rx);
      const cz =
        PLAY_MARGIN +
        rz +
        rng() * Math.max(1, HYBRID_H - 2 * PLAY_MARGIN - 2 * rz);
      if (overlaps(cx, cz, rx, rz, pool)) continue;

      const id = nextId.id++;
      const shape = organicShape(rng, kind === 'cave' ? 'cave' : 'clearing');
      const pillars: HybridClearing[] = [];
      placed = {
        id,
        kind,
        story,
        cx,
        cz,
        rx,
        rz,
        // Spin blob lobes so neighboring rooms don't share the same silhouette
        rot: rng() * Math.PI * 2,
        shape,
        y: storyY,
        outline: [],
        pillars,
      };

      // No mid-room pillar pockets (they extruded as floor plateaus).
      break;
    }
    if (placed) {
      out.push(placed);
      pool.push(placed);
    }
  }

  if (!out.length) {
    const id = nextId.id++;
    out.push({
      id,
      kind,
      story,
      cx: HYBRID_W * 0.5 + (story as number) * 3,
      cz: HYBRID_H * 0.5,
      rx: 2.4,
      rz: 1.5,
      rot: 0.35,
      shape: 'blob',
      y: storyY,
      outline: [],
      pillars: [],
    });
  }

  return out;
}

function dist2(a: HybridClearing, b: HybridClearing): number {
  const dx = a.cx - b.cx;
  const dz = a.cz - b.cz;
  return dx * dx + dz * dz;
}

function kruskalMST(nodes: HybridClearing[]): [number, number][] {
  const n = nodes.length;
  if (n < 2) return [];
  const edges: { a: number; b: number; d: number }[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      edges.push({ a: i, b: j, d: dist2(nodes[i]!, nodes[j]!) });
    }
  }
  edges.sort((u, v) => u.d - v.d);
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => {
    let i = x;
    while (parent[i] !== i) i = parent[i]!;
    return i;
  };
  const mst: [number, number][] = [];
  for (const e of edges) {
    const pa = find(e.a);
    const pb = find(e.b);
    if (pa === pb) continue;
    parent[pa] = pb;
    mst.push([e.a, e.b]);
    if (mst.length >= n - 1) break;
  }
  return mst;
}

function clampPlay(x: number, z: number, margin = 2.5): { x: number; z: number } {
  return {
    x: Math.max(margin, Math.min(HYBRID_W - 1 - margin, x)),
    z: Math.max(margin, Math.min(HYBRID_H - 1 - margin, z)),
  };
}

/**
 * Winding control polygon mouth A → mouth B (grid cells).
 * Cubic S-curve (A, C1, C2, B) — opposite lateral offsets, amp clamped so
 * offset half-width stays under local curvature radius (no self-cross floors).
 * Longer spans may add a mid knot for a double-S.
 */
function windingWaypoints(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  halfW: number,
  rng: Rng
): { x: number; z: number }[] {
  const span = Math.hypot(bx - ax, bz - az) || 1;
  const ux = (bx - ax) / span;
  const uz = (bz - az) / span;
  const px = -uz;
  const pz = ux;

  // Safe lateral: R ≈ ds²/(8·amp) must stay > halfW / 0.75
  // → amp ≲ ds² / (11 · halfW). Use whole-span ds for cubic S.
  const maxLat = Math.min(
    span * CURVE_AMP_MAX,
    (span * span) / Math.max(1, 14 * halfW)
  );
  const amp =
    span < CURVE_MIN_CELLS * 0.5
      ? Math.min(maxLat, span * 0.1 + rng() * span * 0.06)
      : Math.min(
          maxLat,
          (CURVE_AMP_MIN + rng() * (CURVE_AMP_MAX - CURVE_AMP_MIN)) * span
        );
  const sign = rng() < 0.5 ? 1 : -1;

  const at = (t: number, lat: number) =>
    clampPlay(ax + ux * span * t + px * lat, az + uz * span * t + pz * lat);

  // Cubic S: C1 @ ~⅓ (+lat), C2 @ ~⅔ (−lat) — smooth wind, no sharp knots
  const c1 = at(0.30 + rng() * 0.08, sign * amp);
  const c2 = at(0.60 + rng() * 0.08, -sign * amp * (0.8 + rng() * 0.25));

  // Long runs: slightly larger second lobe (still 4-point cubic, safe offset)
  if (span >= CURVE_MIN_CELLS && WIND_BENDS_MAX >= 2 && rng() < 0.5) {
    const c2b = at(0.58 + rng() * 0.1, -sign * amp * (1.0 + rng() * 0.15));
    return [
      { x: ax, z: az },
      c1,
      c2b,
      { x: bx, z: bz },
    ];
  }

  return [
    { x: ax, z: az },
    c1,
    c2,
    { x: bx, z: bz },
  ];
}

/**
 * Corridor as a winding room between two open pads (nearest graph, any story).
 * Multi-waypoint Catmull-Rom spine + room-blob width + rounded mouths.
 */
function makeCorridorRoom(
  a: HybridClearing,
  b: HybridClearing,
  nextId: { id: number },
  rng: Rng
): HybridClearing {
  const dx = b.cx - a.cx;
  const dz = b.cz - a.cz;
  const dist = Math.hypot(dx, dz) || 1;
  // Mouths near rims (not deep inside pads) so floors don't double-draw
  const tA = Math.min(0.75, (Math.min(a.rx, a.rz) * 0.92) / dist);
  const tB = Math.min(0.75, (Math.min(b.rx, b.rz) * 0.92) / dist);
  const ax = a.cx + dx * tA;
  const az = a.cz + dz * tA;
  const bx = b.cx - dx * tB;
  const bz = b.cz - dz * tB;
  const span = Math.hypot(bx - ax, bz - az) || dist * 0.5;
  const halfW = Math.max(0.55, HALL_HALF * 0.55 + rng() * 0.4);

  const waypoints = windingWaypoints(ax, az, bx, bz, halfW, rng);
  // Legacy control = mid waypoint (or path centroid) for door/Bezier fallback
  const midWp = waypoints[Math.floor(waypoints.length / 2)]!;
  let sumX = 0;
  let sumZ = 0;
  for (const p of waypoints) {
    sumX += p.x;
    sumZ += p.z;
  }
  const cx = midWp.x;
  const cz = midWp.z;
  const midX = sumX / waypoints.length;
  const midZ = sumZ / waypoints.length;

  // Bounding half-extents for placement bookkeeping (path envelope)
  let maxLat = halfW;
  const ux = span > 1e-6 ? (bx - ax) / span : 1;
  const uz = span > 1e-6 ? (bz - az) / span : 0;
  for (const p of waypoints) {
    const vx = p.x - ax;
    const vz = p.z - az;
    // |v × û| = lateral offset from chord
    const lat = Math.abs(vx * uz - vz * ux);
    if (lat > maxLat) maxLat = lat;
  }
  const rx = Math.max(1.2, span * 0.5 + maxLat * 0.5 + 0.4);
  const rz = Math.max(halfW, maxLat * 0.55);
  const rot = Math.atan2(dz, dx);
  const shape: RoomShape =
    rng() < 0.55 ? 'blob' : rng() < 0.5 ? 'ellipse' : 'circle';
  // Vertical link: floor Y slopes y → yEnd along spine
  const sloped = Math.abs(a.y - b.y) > 0.5;
  return {
    id: nextId.id++,
    kind: 'corridor',
    story: a.story,
    cx: midX,
    cz: midZ,
    rx,
    rz,
    rot,
    shape,
    y: a.y,
    yEnd: sloped ? b.y : undefined,
    outline: [],
    pillars: [],
    linkA: a.id,
    linkB: b.id,
    spine: {
      ax,
      az,
      bx,
      bz,
      cx,
      cz,
      halfW,
      waypoints,
    },
  };
}

/** Open pads only. */
function openPads(rooms: HybridClearing[]): HybridClearing[] {
  return rooms.filter((r) => r.kind === 'clearing' || r.kind === 'cave');
}

function edgeKey(i: number, j: number): string {
  return i < j ? `${i},${j}` : `${j},${i}`;
}

/**
 * Global nearest graph across **all** open pads (any story):
 *  1) MST by XZ distance (shortest connecting set)
 *  2) Each pad’s absolute nearest neighbor (if not already linked)
 *  3) Shortest chords among remaining pairs (light extra loops)
 *  4) Ensure ≥FORCE_STORY_RAMP nearest bridges per adjacent story band
 *
 * Every edge becomes one winding corridor room (sloped when Y differs).
 */
function connectNearestAcrossStories(
  pads: HybridClearing[],
  nextId: { id: number },
  rng: Rng
): HybridClearing[] {
  if (pads.length < 2) return [];

  const pairs: [number, number][] = [];
  const seen = new Set<string>();
  const add = (i: number, j: number) => {
    if (i === j) return;
    const k = edgeKey(i, j);
    if (seen.has(k)) return;
    seen.add(k);
    pairs.push([i, j]);
  };

  // 1) MST — prefers nearest links, spans every pad
  for (const [i, j] of kruskalMST(pads)) add(i, j);

  // 2) Absolute nearest for each pad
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
    if (bestJ >= 0) add(i, bestJ);
  }

  // 3) Light nearest chords (short non-tree edges only)
  const extra: { a: number; b: number; d: number }[] = [];
  for (let i = 0; i < pads.length; i++) {
    for (let j = i + 1; j < pads.length; j++) {
      if (seen.has(edgeKey(i, j))) continue;
      extra.push({ a: i, b: j, d: dist2(pads[i]!, pads[j]!) });
    }
  }
  extra.sort((u, v) => u.d - v.d);
  const chordN = Math.floor(extra.length * CHORD_FRAC);
  for (let i = 0; i < chordN && i < extra.length; i++) {
    add(extra[i]!.a, extra[i]!.b);
  }

  // 4) Nearest cross-story bridge per adjacent band if MST left a gap
  const byStory = new Map<StoryBand, number[]>();
  for (let i = 0; i < pads.length; i++) {
    const st = pads[i]!.story;
    let list = byStory.get(st);
    if (!list) {
      list = [];
      byStory.set(st, list);
    }
    list.push(i);
  }
  const bands = [...byStory.keys()].sort(
    (a, b) => (a as number) - (b as number)
  );
  for (let bi = 0; bi < bands.length - 1; bi++) {
    const low = byStory.get(bands[bi]!) ?? [];
    const high = byStory.get(bands[bi + 1]!) ?? [];
    if (!low.length || !high.length) continue;

    let cross = 0;
    for (const [i, j] of pairs) {
      const si = pads[i]!.story;
      const sj = pads[j]!.story;
      if (
        (si === bands[bi] && sj === bands[bi + 1]) ||
        (sj === bands[bi] && si === bands[bi + 1])
      ) {
        cross++;
      }
    }
    if (cross >= FORCE_STORY_RAMP) continue;

    // Add nearest low↔high pairs until quota met
    const crossPairs: { a: number; b: number; d: number }[] = [];
    for (const i of low) {
      for (const j of high) {
        crossPairs.push({ a: i, b: j, d: dist2(pads[i]!, pads[j]!) });
      }
    }
    crossPairs.sort((u, v) => u.d - v.d);
    for (const p of crossPairs) {
      if (cross >= FORCE_STORY_RAMP) break;
      const before = seen.size;
      add(p.a, p.b);
      if (seen.size > before) cross++;
    }
  }

  // Stable-ish order by distance (short first) then build corridors
  pairs.sort((u, v) => dist2(pads[u[0]]!, pads[u[1]]!) - dist2(pads[v[0]]!, pads[v[1]]!));

  const corridors: HybridClearing[] = [];
  for (const [ia, ib] of pairs) {
    corridors.push(makeCorridorRoom(pads[ia]!, pads[ib]!, nextId, rng));
  }
  return corridors;
}

function toWorldFns(): {
  worldX: (gx: number) => number;
  worldZ: (gz: number) => number;
} {
  return {
    worldX: (gx) => wxOf(HYBRID_W, CELL_SIZE, gx),
    worldZ: (gz) => wzOf(HYBRID_H, CELL_SIZE, gz),
  };
}

/**
 * One outline pipeline for every room kind:
 * math curve → wall-rate densify → ExtrudeGeometry floor/wall/join share verts.
 */
function fillRoomOutlines(
  rooms: HybridClearing[],
  wfn: { worldX: (gx: number) => number; worldZ: (gz: number) => number }
): void {
  for (const c of rooms) {
    let raw: typeof c.outline;
    if (c.kind === 'corridor' && c.spine) {
      const s = c.spine;
      // Only walkway/corridor outline builder — still densified like open rooms
      raw = denseCorridorRoomOutline(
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
        CELL_SIZE,
        OUTLINE_OVERSAMPLE,
        s.waypoints
      );
    } else {
      raw = denseRoomOutline(
        c.cx,
        c.cz,
        c.rx,
        c.rz,
        c.shape,
        c.id,
        wfn.worldX,
        wfn.worldZ,
        CELL_SIZE,
        OUTLINE_OVERSAMPLE,
        c.rot ?? 0
      );
    }
    c.outline = ensureWallRateRim(raw, true);

    for (const p of c.pillars) {
      p.outline = ensureWallRateRim(
        denseRoomOutline(
          p.cx,
          p.cz,
          p.rx,
          p.rz,
          p.shape,
          p.id * 1.37 + 11,
          wfn.worldX,
          wfn.worldZ,
          CELL_SIZE,
          OUTLINE_OVERSAMPLE,
          p.rot ?? 0
        ),
        true
      );
    }
  }
}

/**
 * Generate hybrid dungeon: open rooms + stretched/tilted corridor rooms.
 */
export function generateHybridDungeon(
  seed: number,
  opts?: GenOpts
): HybridDungeon {
  const s = seed >>> 0 || 1;
  const levels = opts?.levels ?? 3;
  const stories: StoryBand[] =
    levels === 2 ? [0, 1] : ([-1, 0, 1] as StoryBand[]);
  const storyY: Partial<Record<StoryBand, number>> = {};
  for (const st of stories) {
    storyY[st] = (st as number) * STORY_RISE;
  }

  const nextId = { id: 0 };
  const allRooms: HybridClearing[] = [];
  const byStory = new Map<StoryBand, HybridClearing[]>();

  for (const st of stories) {
    const salt =
      st === -1 ? SALT_BASEMENT : st === 1 ? SALT_UPPER : 0;
    const rng = mulberry32((s ^ salt) >>> 0 || 1);
    const wing = placeStoryClearings(rng, st, storyY[st] ?? 0, nextId);
    byStory.set(st, wing);
    allRooms.push(...wing);
  }

  // Nearest corridors across any story (winding spines; slope when Y differs)
  {
    const pads = openPads(allRooms);
    const linkRng = mulberry32((s ^ SALT_LINKS ^ 0xc0ffee) >>> 0 || 1);
    allRooms.push(...connectNearestAcrossStories(pads, nextId, linkRng));
  }

  const wfn = toWorldFns();
  fillRoomOutlines(allRooms, wfn);

  const floors: HybridDungeon['floors'] = [];
  const corridors: HybridDungeon['corridors'] = [];
  const doors = collectDoorsFromCorridorRooms(allRooms, CELL_SIZE, wfn);

  const partial = {
    clearings: allRooms,
    floors,
    corridors,
    doors,
    stories,
    storyY,
    width: HYBRID_W,
    height: HYBRID_H,
    cellSize: CELL_SIZE,
  };

  const walls = collectExteriorWallPaths(partial);

  let pillarCount = 0;
  let corridorRoomCount = 0;
  let openCount = 0;
  let slopedCount = 0;
  for (const c of allRooms) {
    if (c.kind === 'corridor') {
      corridorRoomCount++;
      if (c.yEnd != null) slopedCount++;
    } else if (c.kind === 'pillar') pillarCount++;
    else {
      openCount++;
      pillarCount += c.pillars.length;
    }
  }

  const meta =
    `hybrid rooms · stories ${stories.length} · open ${openCount} · ` +
    `corridor-rooms ${corridorRoomCount} · sloped ${slopedCount} · ` +
    `pillars ${pillarCount} · walls ${walls.length} · ` +
    `doors ${doors.length} · seed ${s}`;

  return {
    seed: s,
    width: HYBRID_W,
    height: HYBRID_H,
    cellSize: CELL_SIZE,
    stories,
    storyY,
    clearings: allRooms,
    floors,
    corridors,
    doors,
    walls,
    meta,
    stats: {
      clearingCount: openCount,
      roomCount: allRooms.length,
      corridorRoomCount,
      pillarCount,
      floorCount: 0,
      corridorCount: 0,
      rampCount: slopedCount,
      cliffCount: 0,
      doorCount: doors.length,
      wallPathCount: walls.length,
    },
  };
}
