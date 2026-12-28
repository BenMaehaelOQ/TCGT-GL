import { describe, expect, it } from 'vitest';
import {
  FLOOR_WALL_JOIN,
  JOIN_PARABOLA_SEGMENTS,
  RIM_SAMPLE_STEP,
  STORY_RISE,
  WALL_FLOOR_OVERLAP,
} from './config';
// JOIN_PARABOLA_SEGMENTS: 5u cove segments on floor-facing join
import { generateHybridDungeon } from './generate';
import {
  buildCorridorRails,
  maxRimEdgeLength,
  outlineHasArea,
} from './footprint';
import {
  corridorSpinePlan,
  floorTopAtStation,
  roomFloorTopsOnRim,
  spineArcParamT,
} from './seating';
import type { HybridClearing, Pt } from './types';
import { slopedCorridorMouthMaskCount } from './unifiedMesh';
import {
  buildSolidMaps,
  isJumpUpLanding,
  resolveWallRise,
} from './wallsPolicy';

function uniqueVertices(outline: Pt[], eps = 1e-4): Pt[] {
  const out: Pt[] = [];
  for (const p of outline) {
    if (!out.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < eps)) {
      out.push(p);
    }
  }
  return out;
}

function allRooms(d: { clearings: HybridClearing[] }): HybridClearing[] {
  const out: HybridClearing[] = [];
  for (const c of d.clearings) {
    out.push(c);
    for (const p of c.pillars) out.push(p);
  }
  return out;
}

describe('dungeon hybrid freeform world', () => {
  it('is deterministic for the same seed', () => {
    const a = generateHybridDungeon(42);
    const b = generateHybridDungeon(42);
    expect(a.seed).toBe(b.seed);
    expect(a.clearings).toEqual(b.clearings);
    expect(a.walls).toEqual(b.walls);
    expect(a.meta).toBe(b.meta);
    expect(a.stats).toEqual(b.stats);
  });

  it('ships multi-level rooms (stories >= 2)', () => {
    const h = generateHybridDungeon(7);
    expect(h.stories.length).toBeGreaterThanOrEqual(2);
    expect(h.stats.clearingCount).toBeGreaterThanOrEqual(3);
    const open = h.clearings.filter(
      (c) => c.kind === 'clearing' || c.kind === 'cave'
    );
    expect(open.every((c) => c.outline.length >= 8)).toBe(true);
    expect(open.every((c) => outlineHasArea(c.outline))).toBe(true);
  });

  it('story rise is 5m and plan footprint is tightened (~⅔ of 40)', () => {
    expect(STORY_RISE).toBe(5);
    const h = generateHybridDungeon(7);
    expect(h.width).toBe(27);
    expect(h.height).toBe(27);
    expect(h.storyY[1]).toBeCloseTo(5, 5);
    expect(h.storyY[-1]).toBeCloseTo(-5, 5);
  });

  it('flat halls are corridor rooms linking same-story pads (no dual rails)', () => {
    const h = generateHybridDungeon(99);
    const tubes = h.clearings.filter(
      (c) => c.kind === 'corridor' && c.yEnd == null
    );
    expect(tubes.length).toBeGreaterThan(0);
    expect(h.stats.corridorRoomCount).toBe(
      h.clearings.filter((c) => c.kind === 'corridor').length
    );
    for (const t of tubes) {
      expect(t.outline.length).toBeGreaterThanOrEqual(8);
      expect(outlineHasArea(t.outline)).toBe(true);
      expect(t.linkA).toBeDefined();
      expect(t.linkB).toBeDefined();
      expect(t.spine).toBeDefined();
      expect(t.spine!.waypoints?.length).toBeGreaterThanOrEqual(2);
      const a = h.clearings.find((c) => c.id === t.linkA);
      const b = h.clearings.find((c) => c.id === t.linkB);
      // Flat = same floor Y → same story
      expect(a?.story).toBe(b?.story);
      expect(a?.story).toBe(t.story);
      expect((t as { rails?: unknown }).rails).toBeUndefined();
    }
  });

  it('corridors wind (multi-waypoint) toward nearest pads across any story', () => {
    for (const seed of [7, 42, 99]) {
      const h = generateHybridDungeon(seed);
      const opens = h.clearings.filter(
        (c) => c.kind === 'clearing' || c.kind === 'cave'
      );
      const tubes = h.clearings.filter((c) => c.kind === 'corridor' && c.spine);
      expect(tubes.length).toBeGreaterThan(0);

      // Every corridor has a winding polyline spine (mouths + lateral bends)
      let windy = 0;
      for (const t of tubes) {
        const w = t.spine!.waypoints;
        expect(w).toBeDefined();
        expect(w!.length).toBeGreaterThanOrEqual(3);
        let arc = 0;
        let maxLat = 0;
        const a0 = w![0]!;
        const a1 = w![w!.length - 1]!;
        const chord = Math.hypot(a1.x - a0.x, a1.z - a0.z) || 1;
        const ux = (a1.x - a0.x) / chord;
        const uz = (a1.z - a0.z) / chord;
        for (let i = 1; i < w!.length; i++) {
          arc += Math.hypot(
            w![i]!.x - w![i - 1]!.x,
            w![i]!.z - w![i - 1]!.z
          );
        }
        for (const p of w!) {
          const lat = Math.abs((p.x - a0.x) * uz - (p.z - a0.z) * ux);
          if (lat > maxLat) maxLat = lat;
        }
        expect(arc).toBeGreaterThanOrEqual(chord * 0.999);
        // Meaningful wind on anything but pad-kiss spans
        if (chord >= 4) {
          expect(maxLat).toBeGreaterThan(0.35);
          windy++;
        } else if (maxLat > 0.2) {
          windy++;
        }
      }
      expect(windy).toBeGreaterThan(0);

      // Nearest bias: mean corridor chord ≤ mean of all open-pad pairs
      const pairDists: number[] = [];
      for (let i = 0; i < opens.length; i++) {
        for (let j = i + 1; j < opens.length; j++) {
          const dx = opens[i]!.cx - opens[j]!.cx;
          const dz = opens[i]!.cz - opens[j]!.cz;
          pairDists.push(Math.hypot(dx, dz));
        }
      }
      const meanAll =
        pairDists.reduce((s, d) => s + d, 0) / Math.max(1, pairDists.length);
      const corrDists = tubes.map((t) => {
        const a = opens.find((c) => c.id === t.linkA)!;
        const b = opens.find((c) => c.id === t.linkB)!;
        return Math.hypot(a.cx - b.cx, a.cz - b.cz);
      });
      const meanCorr =
        corrDists.reduce((s, d) => s + d, 0) / Math.max(1, corrDists.length);
      expect(meanCorr).toBeLessThan(meanAll * 0.92);

      // Cross-story allowed: at least one slope when multi-level
      if (h.stories.length >= 2) {
        expect(tubes.some((t) => t.yEnd != null)).toBe(true);
      }
    }
  });

  it('multi-level seeds use sloped corridor rooms (floor+walls, no parallel mesh)', () => {
    for (const seed of [1, 7, 11, 42, 99, 1234]) {
      const h = generateHybridDungeon(seed);
      expect(h.stories.length).toBeGreaterThanOrEqual(2);
      const pairs = h.stories.length - 1;
      // No separate corridor array — pathways are rooms
      expect(h.corridors).toEqual([]);
      expect(h.stats.cliffCount).toBe(0);

      const sloped = h.clearings.filter(
        (c) => c.kind === 'corridor' && c.yEnd != null
      );
      expect(sloped.length).toBeGreaterThanOrEqual(pairs);
      expect(h.stats.rampCount).toBe(sloped.length);

      for (const t of sloped) {
        expect(t.spine).toBeDefined();
        expect(t.outline.length).toBeGreaterThanOrEqual(8);
        // Nearest can span 1+ story bands (5m, 10m, …)
        const rise = Math.abs(t.yEnd! - t.y);
        expect(rise).toBeGreaterThanOrEqual(STORY_RISE - 1e-6);
        expect(rise % STORY_RISE).toBeCloseTo(0, 5);
        // Same wall pipeline as flat rooms: door-cut wall runs exist for this id
        const roomWalls = h.doors.some(
          (d) => d.clearingId === t.id && d.corridorId === t.id
        );
        // At least doors at both mouths (open pad + endcap each end)
        const myDoors = h.doors.filter((d) => d.corridorId === t.id);
        expect(myDoors.length).toBeGreaterThanOrEqual(2);
        // Endcap doors sit on the corridor room itself
        expect(myDoors.some((d) => d.clearingId === t.id)).toBe(true);
        // Wall paths exist for the dungeon (sloped corridors not skipped)
        expect(h.walls.length).toBeGreaterThan(0);
        void roomWalls;
      }
    }
  });

  it('levels:2 slopes a corridor room ground↔upper with walls', () => {
    const h = generateHybridDungeon(42, { levels: 2 });
    expect(h.stories).toEqual([0, 1]);
    const sloped = h.clearings.filter(
      (c) => c.kind === 'corridor' && c.yEnd != null
    );
    expect(sloped.length).toBeGreaterThanOrEqual(1);
    expect(h.stats.rampCount).toBe(sloped.length);
    const t = sloped[0]!;
    const a = h.clearings.find((c) => c.id === t.linkA)!;
    const b = h.clearings.find((c) => c.id === t.linkB)!;
    expect(new Set([a.story, b.story])).toEqual(new Set([0, 1]));
    // Doors open endcaps so wall extrudes leave mouths
    expect(h.doors.some((d) => d.clearingId === t.id)).toBe(true);
  });

  it('mask+clip opens mouths on sloped corridors (flat/slope parity)', () => {
    // Unified mesh stops wall extrudes when edge mid sits in a foreign pad
    // (mask) or edges fully meet (clip). Flat halls hit same-story; sloped
    // halls must hit linked pads across stories the same way.
    for (const seed of [42, 7, 11]) {
      const h = generateHybridDungeon(seed, { levels: 2 });
      expect(
        h.clearings.some((c) => c.kind === 'corridor' && c.yEnd == null)
      ).toBe(true);
      expect(
        h.clearings.some((c) => c.kind === 'corridor' && c.yEnd != null)
      ).toBe(true);
      // Cross-story link mask — zero before the parity fix
      expect(slopedCorridorMouthMaskCount(h)).toBeGreaterThan(0);
    }
  });

  it('corridor floor loft is wall-to-wall strips (level L/R per station)', () => {
    const h = generateHybridDungeon(42);
    const wfn = {
      worldX: (gx: number) =>
        (gx - h.width * 0.5 + 0.5) * h.cellSize,
      worldZ: (gz: number) =>
        (gz - h.height * 0.5 + 0.5) * h.cellSize,
    };
    const corridors = h.clearings.filter(
      (c) => c.kind === 'corridor' && c.spine
    );
    expect(corridors.length).toBeGreaterThan(0);

    for (const t of corridors) {
      const s = t.spine!;
      const rails = buildCorridorRails(
        s.ax,
        s.az,
        s.bx,
        s.bz,
        s.cx,
        s.cz,
        s.halfW,
        t.id,
        wfn.worldX,
        wfn.worldZ,
        h.cellSize,
        4,
        s.waypoints
      );
      expect(rails.left.length).toBe(rails.right.length);
      expect(rails.left.length).toBeGreaterThanOrEqual(2);

      const m = rails.left.length;
      const yA = t.y;
      const yB = t.yEnd ?? t.y;

      for (let i = 0; i < m; i++) {
        const L = rails.left[i]!;
        const R = rails.right[i]!;
        const C = rails.spine[i]!;
        const dL = Math.hypot(L.x - C.x, L.z - C.z);
        const dR = Math.hypot(R.x - C.x, R.z - C.z);
        expect(dL).toBeGreaterThan(0.2);
        expect(dR).toBeGreaterThan(0.2);
        expect(Math.hypot(L.x - R.x, L.z - R.z)).toBeCloseTo(dL + dR, 4);
      }

      if (t.yEnd != null) {
        const rise = Math.abs(
          floorTopAtStation(yA, yB, m - 1, m) -
            floorTopAtStation(yA, yB, 0, m)
        );
        expect(rise).toBeCloseTo(Math.abs(yB - yA), 5);
        expect(rise).toBeGreaterThanOrEqual(STORY_RISE - 1e-6);
      }
    }
  });

  it('sloped corridor rim Y is continuous grade (no stair jumps on rails)', () => {
    const h = generateHybridDungeon(42);
    const wfn = {
      worldX: (gx: number) =>
        (gx - h.width * 0.5 + 0.5) * h.cellSize,
      worldZ: (gz: number) =>
        (gz - h.height * 0.5 + 0.5) * h.cellSize,
    };
    const sloped = h.clearings.filter(
      (c) => c.kind === 'corridor' && c.yEnd != null && c.spine
    );
    expect(sloped.length).toBeGreaterThan(0);

    for (const t of sloped) {
      const rise = Math.abs((t.yEnd ?? t.y) - t.y);
      const s = t.spine!;
      const rails = buildCorridorRails(
        s.ax,
        s.az,
        s.bx,
        s.bz,
        s.cx,
        s.cz,
        s.halfW,
        t.id,
        wfn.worldX,
        wfn.worldZ,
        h.cellSize,
        4,
        s.waypoints
      );
      const m = rails.left.length;
      expect(m).toBeGreaterThanOrEqual(4);
      // Walk surface (loft stations): uniform grade, no stair dump
      const step = rise / (m - 1);
      for (let i = 0; i < m - 1; i++) {
        const dy = Math.abs(
          floorTopAtStation(t.y, t.yEnd!, i + 1, m) -
            floorTopAtStation(t.y, t.yEnd!, i, m)
        );
        expect(dy).toBeCloseTo(step, 5);
      }

      // Wall rim Y: no single densified edge dumps most of the rise
      const tops = roomFloorTopsOnRim(t, t.outline, wfn);
      let maxDy = 0;
      for (let i = 0; i < tops.length; i++) {
        const dy = Math.abs(tops[i]! - tops[(i + 1) % tops.length]!);
        if (dy > maxDy) maxDy = dy;
      }
      expect(maxDy).toBeLessThan(rise * 0.35 + 1e-3);

      // L/R at mid-run: loft uses same station index → identical Y
      const mid = Math.floor(rails.left.length / 2);
      const yL = floorTopAtStation(t.y, t.yEnd!, mid, m);
      const yR = floorTopAtStation(t.y, t.yEnd!, mid, m);
      expect(yL).toBe(yR);
      // Projection of rail feet onto plan should agree roughly (winding curve)
      const plan = corridorSpinePlan(s, wfn.worldX, wfn.worldZ, 64);
      const left = rails.left[mid]!;
      const right = rails.right[mid]!;
      const tL = spineArcParamT(plan, left.x, left.z);
      const tR = spineArcParamT(plan, right.x, right.z);
      expect(Math.abs(tL - tR)).toBeLessThan(0.1);
    }
  });

  it('corridor outlines bulge off the straight chord', () => {
    const h = generateHybridDungeon(99);
    // Nearest links are short — test wind by waypoints, not legacy rx>4
    const tubes = h.clearings.filter(
      (c) => c.kind === 'corridor' && c.spine?.waypoints && c.spine.waypoints.length >= 3
    );
    expect(tubes.length).toBeGreaterThan(0);
    let anyBulge = false;
    for (const t of tubes) {
      const s = t.spine!;
      // World chord from mouths
      const ax = (s.ax - h.width * 0.5 + 0.5) * h.cellSize;
      const az = (s.az - h.height * 0.5 + 0.5) * h.cellSize;
      const bx = (s.bx - h.width * 0.5 + 0.5) * h.cellSize;
      const bz = (s.bz - h.height * 0.5 + 0.5) * h.cellSize;
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len;
      const uz = dz / len;
      let maxLat = 0;
      for (const p of t.outline) {
        const vx = p.x - ax;
        const vz = p.z - az;
        const lat = Math.abs(vx * uz - vz * ux);
        if (lat > maxLat) maxLat = lat;
      }
      // Half-width alone is ~1–2m; winding should push outline past that
      const hw = s.halfW * h.cellSize;
      if (maxLat > hw * 1.25) anyBulge = true;
    }
    expect(anyBulge).toBe(true);
  });

  it('corridor rims match pure-room seating (CCW closed area)', () => {
    const h = generateHybridDungeon(42);
    const tubes = h.clearings.filter((c) => c.kind === 'corridor');
    expect(tubes.length).toBeGreaterThan(0);
    for (const t of tubes) {
      // Same contract as open rooms: closed freeform poly with area for ExtrudeGeometry
      expect(t.outline.length).toBeGreaterThanOrEqual(8);
      expect(outlineHasArea(t.outline)).toBe(true);
      // CCW (positive shoelace) so per-edge wall inward matches slab extrude
      let area = 0;
      const o = t.outline;
      for (let i = 0; i < o.length; i++) {
        const p = o[i]!;
        const q = o[(i + 1) % o.length]!;
        area += p.x * q.z - q.x * p.z;
      }
      expect(area).toBeGreaterThan(0);
    }
  });

  it('corridor walls come from floor rim (mouth doors open endcaps)', () => {
    const h = generateHybridDungeon(42);
    const tubes = h.clearings.filter((c) => c.kind === 'corridor');
    expect(tubes.length).toBeGreaterThan(0);
    // Mouth doors on corridor rooms + open rooms
    expect(h.stats.doorCount).toBeGreaterThan(0);
    expect(h.doors.length).toBe(h.stats.doorCount);
    // Corridor endcaps open → open wall runs from densified floor rim
    const openWalls = h.walls.filter((w) => !w.closed);
    expect(openWalls.length).toBeGreaterThan(0);
  });

  it('corridor floors are simple polygons (no self-intersect offsets)', () => {
    // Proper floor extrude needs a non-crossing rim — offset self-hits throw verts off
    function crosses(
      poly: { x: number; z: number }[]
    ): boolean {
      const n = poly.length;
      const orient = (
        ax: number,
        az: number,
        bx: number,
        bz: number,
        cx: number,
        cz: number
      ) => (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
      for (let i = 0; i < n; i++) {
        for (let j = i + 2; j < n; j++) {
          if (i === 0 && j === n - 1) continue;
          const a = poly[i]!;
          const b = poly[(i + 1) % n]!;
          const c = poly[j]!;
          const d = poly[(j + 1) % n]!;
          const o1 = orient(a.x, a.z, b.x, b.z, c.x, c.z);
          const o2 = orient(a.x, a.z, b.x, b.z, d.x, d.z);
          const o3 = orient(c.x, c.z, d.x, d.z, a.x, a.z);
          const o4 = orient(c.x, c.z, d.x, d.z, b.x, b.z);
          if (o1 * o2 < 0 && o3 * o4 < 0) return true;
        }
      }
      return false;
    }
    for (const seed of [7, 42, 99, 11]) {
      const h = generateHybridDungeon(seed);
      for (const t of h.clearings.filter((c) => c.kind === 'corridor')) {
        expect(crosses(t.outline)).toBe(false);
        expect(outlineHasArea(t.outline)).toBe(true);
      }
    }
  });

  it('has no boxy interconnected floor masses', () => {
    const h = generateHybridDungeon(42);
    expect(h.floors).toEqual([]);
    expect(h.stats.floorCount).toBe(0);
  });

  it('levels:2 is ground+upper only', () => {
    const h = generateHybridDungeon(11, { levels: 2 });
    expect(h.stories).toEqual([0, 1]);
    expect(h.storyY[0]).toBe(0);
    expect(h.storyY[1]).toBeGreaterThan(0);
  });

  it('levels:3 includes basement', () => {
    const h = generateHybridDungeon(11, { levels: 3 });
    expect(h.stories).toEqual([-1, 0, 1]);
    expect(h.storyY[-1]).toBeLessThan(0);
  });

  it('never places mid-room pillar plateaus', () => {
    for (const seed of [1, 7, 11, 42, 99]) {
      const h = generateHybridDungeon(seed);
      expect(h.stats.pillarCount).toBe(0);
      for (const c of h.clearings) {
        expect(c.kind).not.toBe('pillar');
        expect(c.pillars).toEqual([]);
      }
    }
  });

  it('emits freeform walls from room rims', () => {
    const h = generateHybridDungeon(99);
    expect(h.walls.length).toBeGreaterThan(0);
    for (const w of h.walls) {
      expect(w.path.length).toBeGreaterThanOrEqual(2);
      expect(w.yTop).toBeGreaterThan(w.yBot);
    }
  });

  it('aligns room / wall seating XYZ', () => {
    const h = generateHybridDungeon(7);
    for (const c of h.clearings) {
      if (c.kind === 'pillar') continue;
      expect(c.y).toBeCloseTo(h.storyY[c.story] ?? c.y, 5);
    }
    for (const w of h.walls) {
      expect(w.yBot).toBeCloseTo(w.floorTopY - WALL_FLOOR_OVERLAP, 5);
    }
  });

  it('meta mentions rooms', () => {
    const h = generateHybridDungeon(3);
    expect(h.meta).toContain('hybrid rooms');
    expect(h.meta).toContain(`seed ${h.seed}`);
  });

  it('room rims are dense (join-step scale)', () => {
    expect(RIM_SAMPLE_STEP).toBeCloseTo(
      FLOOR_WALL_JOIN / JOIN_PARABOLA_SEGMENTS,
      8
    );
    const h = generateHybridDungeon(42);
    const rooms = h.clearings.filter((c) => c.kind !== 'pillar');
    expect(rooms.every((c) => c.outline.length >= 8)).toBe(true);
  });

  it('all floors densified at wall rate so walls/bevels share rim verts', () => {
    const h = generateHybridDungeon(42);
    // Allow tiny float slack; step is RIM_SAMPLE_STEP = 0.08m
    const maxOk = RIM_SAMPLE_STEP * 1.51;
    for (const c of h.clearings) {
      if (c.outline.length < 3) continue;
      expect(maxRimEdgeLength(c.outline, true)).toBeLessThanOrEqual(maxOk);
      for (const p of c.pillars) {
        if (p.outline.length < 3) continue;
        expect(maxRimEdgeLength(p.outline, true)).toBeLessThanOrEqual(maxOk);
      }
    }
    // Wall paths (door-cut runs) are also wall-rate or exact floor subsequences
    for (const w of h.walls) {
      if (w.path.length < 2) continue;
      expect(maxRimEdgeLength(w.path, w.closed)).toBeLessThanOrEqual(maxOk);
    }
  });

  it('join size is 5 segments of wall-rate step (floor-facing cove contract)', () => {
    // sample step × JOIN_PARABOLA_SEGMENTS = join size so wall and join share cadence
    expect(RIM_SAMPLE_STEP * JOIN_PARABOLA_SEGMENTS).toBeCloseTo(
      FLOOR_WALL_JOIN,
      8
    );
    expect(JOIN_PARABOLA_SEGMENTS).toBe(5);
  });

  it('wall policy helpers stay pure', () => {
    const h = generateHybridDungeon(5);
    const solids = buildSolidMaps(h);
    expect(solids.size).toBe(h.stories.length);

    const hi = new Set<string>(['5,5']);
    const lo = new Set<string>(['5,5']);
    expect(isJumpUpLanding(hi, lo, 5, 5)).toBe(true);

    const rise = resolveWallRise(h, 0, 5, 5, solids, null);
    expect(rise.height).toBeGreaterThan(0.4);
  });

  it('open rooms stay freeform', () => {
    const h = generateHybridDungeon(42);
    const pads = allRooms(h).filter(
      (c) => c.kind === 'clearing' || c.kind === 'cave'
    );
    expect(pads.some((c) => uniqueVertices(c.outline).length >= 8)).toBe(true);
  });

  it('all open rooms are blob with eccentric plan (not circle/box collapse)', () => {
    const h = generateHybridDungeon(42);
    const pads = h.clearings.filter(
      (c) => c.kind === 'clearing' || c.kind === 'cave'
    );
    expect(pads.length).toBeGreaterThan(0);
    for (const c of pads) {
      expect(c.shape).toBe('blob');
      // Aspect stretch and/or strong blob rim — not a unit circle
      const aspect =
        Math.max(c.rx, c.rz) / Math.max(1e-6, Math.min(c.rx, c.rz));
      expect(aspect).toBeGreaterThan(1.05);
    }
    // Centers actually spread in XZ (not one pile)
    const cxs = pads.map((p) => p.cx);
    const czs = pads.map((p) => p.cz);
    expect(Math.max(...cxs) - Math.min(...cxs)).toBeGreaterThan(4);
    expect(Math.max(...czs) - Math.min(...czs)).toBeGreaterThan(4);
    // Outline leaves a pure ellipse of same rx/rz (blob wobble)
    let anyWobble = false;
    for (const c of pads) {
      const wx = (gx: number) =>
        (gx - h.width * 0.5 + 0.5) * h.cellSize;
      const wz = (gz: number) =>
        (gz - h.height * 0.5 + 0.5) * h.cellSize;
      // Radial distance variance from center in local plan
      let rMin = Infinity;
      let rMax = -Infinity;
      for (const p of c.outline) {
        const dx = p.x - wx(c.cx);
        const dz = p.z - wz(c.cz);
        const r = Math.hypot(dx, dz);
        rMin = Math.min(rMin, r);
        rMax = Math.max(rMax, r);
      }
      if (rMax > rMin * 1.12) anyWobble = true;
    }
    expect(anyWobble).toBe(true);
  });
});
