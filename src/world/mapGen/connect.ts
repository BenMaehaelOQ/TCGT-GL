/**
 * Connect clearings: MST + chords + plan-scale curved halls.
 * Same band → flat. Diff band → walk-safe S-ramp by default.
 * Quotas force ≥1 jump_ledge and ≥1 cliff_ledge when geometry allows.
 */
import { SLOPE_STEP_MAX, STORY_RISE } from '../dungeonTypes';
import { jumpApexHeight } from '../heightJump';
import { mulberry32 } from '../rng';
import {
  CHORD_FRAC,
  FORCE_CLIFF_LEDGES,
  FORCE_JUMP_LEDGES,
  HALL_HALF,
  LEDGE_PATH_MIN_STEPS,
} from './config';
import { curvedPathBetween } from './curvedPath';
import { minSamplesForWalkSCurve } from './heightProfile';
import type { Clearing, Link, LinkKind, MapGraph } from './types';

export type Rng = () => number;

function dist2(a: Clearing, b: Clearing): number {
  const dx = a.cx - b.cx;
  const dz = a.cz - b.cz;
  return dx * dx + dz * dz;
}

/** Rim point on A facing B (cell space). */
function rimToward(a: Clearing, b: Clearing): { x: number; z: number } {
  const dx = b.cx - a.cx;
  const dz = b.cz - a.cz;
  const len = Math.hypot(dx, dz) || 1;
  const ux = dx / len;
  const uz = dz / len;
  return {
    x: a.cx + ux * a.rx * 0.85,
    z: a.cz + uz * a.rz * 0.85,
  };
}

function kruskalMST(clearings: Clearing[]): [number, number][] {
  const n = clearings.length;
  const edges: { a: number; b: number; d: number }[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      edges.push({ a: i, b: j, d: dist2(clearings[i]!, clearings[j]!) });
    }
  }
  edges.sort((u, v) => u.d - v.d);
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]!]!;
      x = parent[x]!;
    }
    return x;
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

function classifyDefaultKind(a: Clearing, b: Clearing): LinkKind {
  const rise = Math.abs(a.y - b.y);
  return rise < 0.5 ? 'flat' : 'ramp';
}

function makeLink(
  id: number,
  a: Clearing,
  b: Clearing,
  rng: Rng,
  kindOverride?: LinkKind
): Link {
  const ra = rimToward(a, b);
  const rb = rimToward(b, a);
  const rise = Math.abs(a.y - b.y);
  const kind = kindOverride ?? classifyDefaultKind(a, b);

  let minSteps: number;
  if (kind === 'flat') {
    minSteps = 3;
  } else if (kind === 'ramp') {
    minSteps = minSamplesForWalkSCurve(rise, SLOPE_STEP_MAX) + 1;
  } else {
    // jump_ledge / cliff_ledge — short contact path
    minSteps = LEDGE_PATH_MIN_STEPS;
  }

  const path = curvedPathBetween(ra.x, ra.z, rb.x, rb.z, rng, minSteps);
  return {
    id,
    kind,
    a: a.id,
    b: b.id,
    path,
    halfWidth: HALL_HALF,
  };
}

function pairKey(ia: number, ib: number): string {
  return ia < ib ? `${ia},${ib}` : `${ib},${ia}`;
}

function countKind(links: readonly Link[], kind: LinkKind): number {
  return links.reduce((n, l) => n + (l.kind === kind ? 1 : 0), 0);
}

/**
 * Rise class for a clearing pair (directed high−low absolute).
 * jumpable: step < rise ≤ apex; cliff: rise > apex.
 */
function pairRiseClass(
  a: Clearing,
  b: Clearing
): 'walk' | 'jump' | 'cliff' | 'flat' {
  const rise = Math.abs(a.y - b.y);
  if (rise < 0.5) return 'flat';
  if (rise <= SLOPE_STEP_MAX + 1e-6) return 'walk';
  const apex = jumpApexHeight() + 0.08;
  if (rise <= apex) return 'jump';
  return 'cliff';
}

/**
 * Ensure forced jump/cliff ledge quotas by converting or adding links.
 * Prefer existing multi-band pairs; fall back to cave↔upper surface.
 */
function ensureForcedLedges(
  clearings: Clearing[],
  links: Link[],
  rng: Rng,
  nextId: { id: number }
): void {
  const byId = new Map(clearings.map((c, i) => [c.id, { c, i }]));

  const convertOrAdd = (want: 'jump_ledge' | 'cliff_ledge') => {
    const targetClass = want === 'jump_ledge' ? 'jump' : 'cliff';

    // 1) Convert existing link with matching rise class
    for (const link of links) {
      if (link.kind === want) return;
      const a = byId.get(link.a)?.c;
      const b = byId.get(link.b)?.c;
      if (!a || !b) continue;
      if (pairRiseClass(a, b) === targetClass) {
        link.kind = want;
        // Shorten path for ledge contact (re-sample short curve)
        const ra = rimToward(a, b);
        const rb = rimToward(b, a);
        link.path = curvedPathBetween(
          ra.x,
          ra.z,
          rb.x,
          rb.z,
          rng,
          LEDGE_PATH_MIN_STEPS
        );
        return;
      }
    }

    // 2) Add new link between best pair of that class
    let best: [Clearing, Clearing] | null = null;
    let bestD = Infinity;
    for (let i = 0; i < clearings.length; i++) {
      for (let j = i + 1; j < clearings.length; j++) {
        const a = clearings[i]!;
        const b = clearings[j]!;
        if (pairRiseClass(a, b) !== targetClass) continue;
        const d = dist2(a, b);
        if (d < bestD) {
          bestD = d;
          best = [a, b];
        }
      }
    }

    // 3) If no natural jump pair, invent band-adjacent surface pair with
    //    story rise by preferring |bandA-bandB|===1 (even if y smoothed later)
    if (!best && want === 'jump_ledge') {
      for (let i = 0; i < clearings.length; i++) {
        for (let j = i + 1; j < clearings.length; j++) {
          const a = clearings[i]!;
          const b = clearings[j]!;
          if (a.kind === 'cave' || b.kind === 'cave') continue;
          if (Math.abs(a.band - b.band) !== 1) continue;
          const d = dist2(a, b);
          if (d < bestD) {
            bestD = d;
            best = [a, b];
          }
        }
      }
    }

    // 4) Cliff: cave↔surface or |band|≥2
    if (!best && want === 'cliff_ledge') {
      for (let i = 0; i < clearings.length; i++) {
        for (let j = i + 1; j < clearings.length; j++) {
          const a = clearings[i]!;
          const b = clearings[j]!;
          const bandSpan = Math.abs(
            (a.band < 0 ? -1 : a.band) - (b.band < 0 ? -1 : b.band)
          );
          const caveSpan =
            (a.kind === 'cave' && b.kind !== 'cave') ||
            (b.kind === 'cave' && a.kind !== 'cave');
          if (!caveSpan && bandSpan < 2) continue;
          // Prefer pairs whose |ΔY| already exceeds apex
          if (pairRiseClass(a, b) === 'walk' || pairRiseClass(a, b) === 'flat') {
            continue;
          }
          const d = dist2(a, b);
          if (d < bestD) {
            bestD = d;
            best = [a, b];
          }
        }
      }
      // last resort: any cave↔surface (rise ≥ STORY_RISE; may be jump if only 1 story)
      if (!best) {
        for (let i = 0; i < clearings.length; i++) {
          for (let j = i + 1; j < clearings.length; j++) {
            const a = clearings[i]!;
            const b = clearings[j]!;
            const caveSpan =
              (a.kind === 'cave' && b.kind !== 'cave') ||
              (b.kind === 'cave' && a.kind !== 'cave');
            if (!caveSpan) continue;
            const d = dist2(a, b);
            if (d < bestD) {
              bestD = d;
              best = [a, b];
            }
          }
        }
      }
    }

    if (!best) return;
    const [a, b] = best;
    // Avoid duplicate pair
    const exists = links.some(
      (l) =>
        (l.a === a.id && l.b === b.id) || (l.a === b.id && l.b === a.id)
    );
    if (exists) {
      const link = links.find(
        (l) =>
          (l.a === a.id && l.b === b.id) || (l.a === b.id && l.b === a.id)
      )!;
      link.kind = want;
      const ra = rimToward(a, b);
      const rb = rimToward(b, a);
      link.path = curvedPathBetween(
        ra.x,
        ra.z,
        rb.x,
        rb.z,
        rng,
        LEDGE_PATH_MIN_STEPS
      );
      return;
    }
    links.push(makeLink(nextId.id++, a, b, rng, want));
  };

  for (let i = 0; i < FORCE_JUMP_LEDGES; i++) {
    if (countKind(links, 'jump_ledge') >= FORCE_JUMP_LEDGES) break;
    convertOrAdd('jump_ledge');
  }
  for (let i = 0; i < FORCE_CLIFF_LEDGES; i++) {
    if (countKind(links, 'cliff_ledge') >= FORCE_CLIFF_LEDGES) break;
    convertOrAdd('cliff_ledge');
  }

  // If jump_ledge pair has walk-class rise (same band error), push high pad
  // is not available — stamp will use max(STORY_RISE, |ya-yb|) for jump.
  void STORY_RISE;
}

/**
 * Build links on clearings (mutates graph.links).
 * Every cave gets an explicit ramp to nearest band-0 (or surface) clearing.
 * Then force jump_ledge + cliff_ledge quotas.
 */
export function connectClearings(graph: MapGraph): void {
  const rng = mulberry32(graph.seed ^ 0xc0ffee);
  const { clearings } = graph;
  if (clearings.length < 2) {
    graph.links = [];
    return;
  }

  const pairs = kruskalMST(clearings);
  const mstSet = new Set(pairs.map(([a, b]) => pairKey(a, b)));
  const all: { a: number; b: number; d: number }[] = [];
  for (let i = 0; i < clearings.length; i++) {
    for (let j = i + 1; j < clearings.length; j++) {
      if (mstSet.has(pairKey(i, j))) continue;
      all.push({ a: i, b: j, d: dist2(clearings[i]!, clearings[j]!) });
    }
  }
  all.sort((u, v) => u.d - v.d);
  const chordN = Math.floor(all.length * CHORD_FRAC);
  for (let i = 0; i < chordN && i < all.length; i++) {
    pairs.push([all[i]!.a, all[i]!.b]);
  }

  // Guarantee cave ↔ nearest ground-band (prefer band 0) ramp
  for (let ci = 0; ci < clearings.length; ci++) {
    const cave = clearings[ci]!;
    if (cave.kind !== 'cave') continue;
    let bestJ = -1;
    let bestD = Infinity;
    for (let j = 0; j < clearings.length; j++) {
      if (j === ci) continue;
      const o = clearings[j]!;
      if (o.kind === 'cave') continue;
      const bandBias = o.band === 0 ? 0 : 1e6;
      const d = dist2(cave, o) + bandBias;
      if (d < bestD) {
        bestD = d;
        bestJ = j;
      }
    }
    if (bestJ < 0) continue;
    const already = pairs.some(
      ([a, b]) =>
        (a === ci && b === bestJ) || (a === bestJ && b === ci)
    );
    if (!already) pairs.push([ci, bestJ]);
  }

  const links: Link[] = [];
  let id = 0;
  const linkedPair = new Set<string>();
  for (const [ia, ib] of pairs) {
    const pk = pairKey(ia, ib);
    if (linkedPair.has(pk)) continue;
    linkedPair.add(pk);
    const a = clearings[ia]!;
    const b = clearings[ib]!;
    links.push(makeLink(id++, a, b, rng));
  }

  ensureForcedLedges(clearings, links, rng, { id });
  graph.links = links;
}

/** Build a cave→surface repair ramp link (for post-stamp canStep fix). */
export function makeCaveSurfaceLink(
  graph: MapGraph,
  caveId: number,
  surfaceId: number,
  linkId: number,
  opts?: { ampScale?: number; halfWidth?: number }
): Link | null {
  const cave = graph.clearings.find((c) => c.id === caveId);
  const surf = graph.clearings.find((c) => c.id === surfaceId);
  if (!cave || !surf) return null;
  const rng = mulberry32((graph.seed ^ (linkId * 0x9e37) ^ 0xc0ffee) >>> 0);
  const ra = rimToward(cave, surf);
  const rb = rimToward(surf, cave);
  const rise = Math.abs(cave.y - surf.y);
  const minSteps = minSamplesForWalkSCurve(rise, SLOPE_STEP_MAX) + 2;
  const path = curvedPathBetween(ra.x, ra.z, rb.x, rb.z, rng, minSteps, {
    ampScale: opts?.ampScale ?? 0.45,
  });
  return {
    id: linkId,
    kind: 'ramp',
    a: cave.id,
    b: surf.id,
    path,
    halfWidth: opts?.halfWidth ?? HALL_HALF + 1,
  };
}
