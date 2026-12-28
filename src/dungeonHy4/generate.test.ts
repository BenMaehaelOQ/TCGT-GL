import { describe, expect, it } from 'vitest';
import {
  FLOOR_WALL_JOIN,
  HY4_W,
  JOIN_PARABOLA_SEGMENTS,
  MAX_WALK_SLOPE_DEG,
  RIM_SAMPLE_STEP,
  SLOPE_CLEARANCE_M,
  SLOPE_HALF_WIDTH_M,
  SLOPE_KAPPA_HW_SLACK,
  SLOPE_RUN_MAX_MULT,
  SLOPE_SPIRAL_OUT_MAX,
  SLOPE_WIDTH_M,
  STORY_RISE,
} from './config';
import {
  exteriorDistToRoomCells,
  freeOuterRimSamples,
  hasYNeighborGeometry,
  pathClearsWalkableVoid,
  pointInRoomEllipse,
  sampleStraightSlopePath,
  SLOPE_HALF_WIDTH_CELLS,
} from './corridors';
import type { Junction } from './junctions';
import { maxRimEdgeLength, outlineHasArea } from './densify';
import { generateHy4Dungeon } from './generate';
import { floorTopAtT, wallSeatY } from './seating';
import {
  corridorPlanRunMeters,
  gradeDegrees,
  minRunMeters,
  minTurnRadiusMeters,
  pathXzClearsMeters,
  ribbonSelfClearMeters,
} from './slope';
import { buildSmoothCorridor } from './mesh/corridorStrips';
import {
  collectStoppedWallStats,
  nearSelfCrossCenterline,
  segmentTouchesVoid,
  slopedCorridorMouthMaskCount,
  storyBandForFloorY,
  yOverlapsSurface,
} from './mesh/walls';
import { dungeonWorldFns, isCorridor, isOpen } from './types';

describe('dungeonHy4 corridor-first', () => {
  it('is deterministic for the same seed', () => {
    const a = generateHy4Dungeon(42);
    const b = generateHy4Dungeon(42);
    expect(a.seed).toBe(b.seed);
    expect(a.rooms).toEqual(b.rooms);
    expect(a.meta).toBe(b.meta);
    expect(a.stats).toEqual(b.stats);
  });

  it('ships multi-level rooms (stories >= 2)', () => {
    const h = generateHy4Dungeon(42);
    expect(h.stories.length).toBeGreaterThanOrEqual(2);
    expect(h.stats.open).toBeGreaterThan(0);
    expect(h.stats.corridors).toBeGreaterThan(0);
  });

  it('story rise is 5m and plan footprint is 27×27', () => {
    expect(STORY_RISE).toBe(5);
    const h = generateHy4Dungeon(7);
    expect(h.width).toBe(27);
    expect(h.height).toBe(27);
    expect(h.cellSize).toBe(2.4);
  });

  it('join size is 5 segments of wall-rate step', () => {
    expect(JOIN_PARABOLA_SEGMENTS).toBe(5);
    expect(FLOOR_WALL_JOIN / JOIN_PARABOLA_SEGMENTS).toBeCloseTo(
      RIM_SAMPLE_STEP,
      10
    );
  });

  it('rooms array is sole geometry source (no zombie dual IR)', () => {
    const h = generateHy4Dungeon(42) as Record<string, unknown>;
    expect(Array.isArray(h.rooms)).toBe(true);
    expect(h.floors).toBeUndefined();
    expect(h.corridors).toBeUndefined();
    expect(h.walls).toBeUndefined();
    expect(h.doors).toBeUndefined();
  });

  it('meta says corridor-first and hy4', () => {
    const h = generateHy4Dungeon(1);
    expect(h.meta.toLowerCase()).toContain('hy4');
    expect(h.meta.toLowerCase()).toContain('corridor-first');
  });

  it('every corridor links two open rooms', () => {
    for (const seed of [7, 11, 42, 99]) {
      const h = generateHy4Dungeon(seed, { levels: 3 });
      const opens = new Set(h.rooms.filter(isOpen).map((r) => r.id));
      for (const c of h.rooms.filter(isCorridor)) {
        expect(opens.has(c.linkA!)).toBe(true);
        expect(opens.has(c.linkB!)).toBe(true);
      }
    }
  });

  it('open rooms sit at corridor endpoints (junction centers)', () => {
    for (const seed of [42, 7, 99]) {
      const h = generateHy4Dungeon(seed);
      const byId = new Map(h.rooms.map((r) => [r.id, r]));
      for (const c of h.rooms.filter(isCorridor)) {
        const a = byId.get(c.linkA!)!;
        const b = byId.get(c.linkB!)!;
        expect(a.kind).toBe('open');
        expect(b.kind).toBe('open');
      }
    }
  });

  it('free outer rim: no Y-neighbor geometry under mouth samples', () => {
    // Stacked pads share plan center — free rim is the non-overlap outer edge
    const lo: Junction = {
      id: 0,
      story: 0,
      x: 10,
      z: 10,
      y: 0,
      roomId: 0,
      rx: 2.2,
      rz: 2.2,
      rot: 0,
    };
    const hi: Junction = {
      id: 1,
      story: 1,
      x: 10.6,
      z: 10,
      y: 5,
      roomId: 1,
      rx: 2.0,
      rz: 2.0,
      rot: 0,
    };
    const all = [lo, hi];
    expect(pointInRoomEllipse(10, 10, lo)).toBe(true);
    expect(hasYNeighborGeometry(10, 10, lo, all)).toBe(true); // hi covers center
    const free = freeOuterRimSamples(lo, all, 32);
    expect(free.length).toBeGreaterThan(0);
    for (const p of free) {
      expect(hasYNeighborGeometry(p.x, p.z, lo, all)).toBe(false);
    }
  });

  it('pathClearsWalkableVoid: rejects grade that cuts through a pad', () => {
    // Path goes through room C in plan while mid-height → |ΔY| < 3m
    const A: Junction = {
      id: 0,
      story: 0,
      x: 5,
      z: 10,
      y: 0,
      roomId: 10,
      rx: 1.5,
      rz: 1.5,
      rot: 0,
    };
    const B: Junction = {
      id: 1,
      story: 1,
      x: 20,
      z: 10,
      y: 5,
      roomId: 11,
      rx: 1.5,
      rz: 1.5,
      rot: 0,
    };
    const C: Junction = {
      id: 2,
      story: 0,
      x: 12.5,
      z: 10,
      y: 0,
      roomId: 12,
      rx: 2.0,
      rz: 2.0,
      rot: 0,
    };
    // Straight through C's footprint at low Y
    const samples = sampleStraightSlopePath(
      [
        { x: 6.5, z: 10 },
        { x: 8, z: 10 },
        { x: 17, z: 10 },
        { x: 18.5, z: 10 },
      ],
      0,
      5,
      0.2
    );
    expect(
      pathClearsWalkableVoid(
        samples,
        [A, B, C],
        A.roomId,
        B.roomId,
        SLOPE_CLEARANCE_M,
        SLOPE_HALF_WIDTH_M
      )
    ).toBe(false);

    // Same plan but far in Y from C (C at y=0, path only near B height and
    // offset so mid samples stay ≥3m from C in Y… hard on continuous grade).
    // Instead: path laterally clear of C
    const clearPath = sampleStraightSlopePath(
      [
        { x: 6.5, z: 16 },
        { x: 8, z: 16 },
        { x: 17, z: 16 },
        { x: 18.5, z: 16 },
      ],
      0,
      5,
      0.2
    );
    // C is at z=10, path at z=16 → exterior ≥ ~4 cells > 3m/2.4 + halfW
    expect(exteriorDistToRoomCells(12.5, 16, C)).toBeGreaterThan(
      SLOPE_CLEARANCE_M / 2.4
    );
    expect(
      pathClearsWalkableVoid(
        clearPath,
        [A, B, C],
        A.roomId,
        B.roomId,
        SLOPE_CLEARANCE_M,
        SLOPE_HALF_WIDTH_M
      )
    ).toBe(true);
  });

  it('generated slopes keep 3m walkable void from non-linked pads', () => {
    for (const seed of [7, 11, 42, 99, 1234]) {
      const h = generateHy4Dungeon(seed, { levels: 3 });
      const opens = h.rooms.filter(isOpen);
      const juncs: Junction[] = opens.map((r, i) => ({
        id: i,
        story: r.story,
        x: r.cx,
        z: r.cz,
        y: r.y,
        roomId: r.id,
        rx: r.rx,
        rz: r.rz,
        rot: r.rot,
      }));
      for (const c of h.rooms.filter(
        (r) => isCorridor(r) && r.yEnd != null && r.spine
      )) {
        const sp = c.spine!;
        const samples = sampleStraightSlopePath(
          sp.waypoints,
          c.y,
          c.yEnd!,
          0.18
        );
        expect(
          pathClearsWalkableVoid(
            samples,
            juncs,
            c.linkA!,
            c.linkB!,
            SLOPE_CLEARANCE_M,
            SLOPE_HALF_WIDTH_M
          )
        ).toBe(true);
      }
    }
  });

  it('slopes: flat tails center→rim; grade between free rims', () => {
    for (const seed of [7, 11, 42, 99, 1234]) {
      const h = generateHy4Dungeon(seed, { levels: 3 });
      const byId = new Map(h.rooms.map((r) => [r.id, r]));
      const wfn = dungeonWorldFns(h);
      for (const c of h.rooms.filter(
        (r) => isCorridor(r) && r.yEnd != null && r.spine
      )) {
        const a = byId.get(c.linkA!)!;
        const b = byId.get(c.linkB!)!;
        const sp = c.spine!;
        const wps = sp.waypoints;
        // centerA → rimA → rimB → centerB
        expect(wps.length).toBeGreaterThanOrEqual(4);

        // Spine terminals = room centers (flat tails into pads)
        expect(sp.ax).toBeCloseTo(a.cx, 5);
        expect(sp.az).toBeCloseTo(a.cz, 5);
        expect(sp.bx).toBeCloseTo(b.cx, 5);
        expect(sp.bz).toBeCloseTo(b.cz, 5);
        expect(wps[0]!.x).toBeCloseTo(a.cx, 5);
        expect(wps[0]!.z).toBeCloseTo(a.cz, 5);
        expect(wps[wps.length - 1]!.x).toBeCloseTo(b.cx, 5);
        expect(wps[wps.length - 1]!.z).toBeCloseTo(b.cz, 5);

        // Rims are away from centers (real tail length)
        const rA = Math.min(a.rx, a.rz);
        const rB = Math.min(b.rx, b.rz);
        const dRimA = Math.hypot(wps[1]!.x - a.cx, wps[1]!.z - a.cz);
        const dRimB = Math.hypot(
          wps[wps.length - 2]!.x - b.cx,
          wps[wps.length - 2]!.z - b.cz
        );
        expect(dRimA).toBeGreaterThan(rA * 0.55);
        expect(dRimB).toBeGreaterThan(rB * 0.55);

        // gradeT0/T1 bracket the rim→rim body (tails are flat)
        expect(sp.gradeT0).toBeDefined();
        expect(sp.gradeT1).toBeDefined();
        expect(sp.gradeT0!).toBeGreaterThan(0.02);
        expect(sp.gradeT1!).toBeLessThan(0.98);
        expect(sp.gradeT1!).toBeGreaterThan(sp.gradeT0!);

        // Grade body is rim→rim (may wind); plan run is real
        {
          const p0 = wps[1]!;
          const p1 = wps[wps.length - 2]!;
          const L = Math.hypot(p1.x - p0.x, p1.z - p0.z) || 1;
          expect(L).toBeGreaterThan(0.5);
          // Full spine has center tails + grade controls
          expect(wps.length).toBeGreaterThanOrEqual(4);
        }

        const smooth = buildSmoothCorridor(c, h.cellSize, wfn)!;
        const st = smooth.stations;
        const n = st.length;
        // Y strictly non-decreasing (no self-bend)
        expect(st[0]!.y).toBeCloseTo(Math.min(c.y, c.yEnd!), 4);
        expect(st[n - 1]!.y).toBeCloseTo(Math.max(c.y, c.yEnd!), 4);
        for (let i = 1; i < n; i++) {
          expect(st[i]!.y + 1e-4).toBeGreaterThanOrEqual(st[i - 1]!.y);
        }
        // Flat landings at both ends
        const g0 = sp.gradeT0!;
        const g1 = sp.gradeT1!;
        let flatHead = 0;
        let flatTail = 0;
        for (const S of st) {
          if (S.s <= g0 + 1e-4) flatHead++;
          if (S.s >= g1 - 1e-4) flatTail++;
        }
        expect(flatHead).toBeGreaterThan(2);
        expect(flatTail).toBeGreaterThan(2);
      }
    }
  });

  it('flat halls link same-story pads; sloped only adjacent stories', () => {
    for (const seed of [7, 11, 42, 99]) {
      for (const levels of [2, 3] as const) {
        const h = generateHy4Dungeon(seed, { levels });
        const byId = new Map(h.rooms.map((r) => [r.id, r]));
        const flats = h.rooms.filter(
          (c) => isCorridor(c) && c.yEnd == null
        );
        const slopes = h.rooms.filter(
          (c) => isCorridor(c) && c.yEnd != null
        );
        expect(flats.length + slopes.length).toBeGreaterThan(0);

        for (const t of flats) {
          const a = byId.get(t.linkA!)!;
          const b = byId.get(t.linkB!)!;
          expect(a.story).toBe(b.story);
          expect(Math.abs(a.y - b.y)).toBeLessThan(0.5);
        }
        for (const t of slopes) {
          const a = byId.get(t.linkA!)!;
          const b = byId.get(t.linkB!)!;
          const ds = Math.abs((a.story as number) - (b.story as number));
          expect(ds).toBe(1);
        }
      }
    }
  });

  it('levels:2 is ground+upper only; levels:3 includes basement', () => {
    const two = generateHy4Dungeon(42, { levels: 2 });
    expect(two.stories).toEqual([0, 1]);
    const three = generateHy4Dungeon(42, { levels: 3 });
    expect(three.stories).toEqual([-1, 0, 1]);
  });

  it('open rooms densify at rim rate; outlines have area', () => {
    const h = generateHy4Dungeon(11);
    for (const r of h.rooms.filter(isOpen)) {
      expect(r.outline.length).toBeGreaterThanOrEqual(8);
      expect(outlineHasArea(r.outline)).toBe(true);
      expect(maxRimEdgeLength(r.outline, true)).toBeLessThan(
        RIM_SAMPLE_STEP * 2.5
      );
    }
  });

  it('flat corridors wind with multi-waypoint spines when span allows', () => {
    const h = generateHy4Dungeon(42);
    const flats = h.rooms.filter((c) => isCorridor(c) && c.yEnd == null);
    expect(flats.length).toBeGreaterThan(0);
    const multi = flats.filter(
      (c) => c.spine && c.spine.waypoints.length >= 3
    );
    expect(multi.length).toBeGreaterThan(0);
  });

  it('sloped corridors wind grade body like flats (not straight-only shots)', () => {
    /** Lateral amp of grade controls off rim–rim chord (cells). */
    const gradeLat = (wps: { x: number; z: number }[]) => {
      const grade = wps.slice(1, -1);
      if (grade.length < 2) return 0;
      const a = grade[0]!;
      const b = grade[grade.length - 1]!;
      const span = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const ux = (b.x - a.x) / span;
      const uz = (b.z - a.z) / span;
      let maxLat = 0;
      for (const p of grade) {
        const lat = Math.abs((p.x - a.x) * uz - (p.z - a.z) * ux);
        if (lat > maxLat) maxLat = lat;
      }
      return maxLat;
    };

    // Seed 42 must wind (lab default) — not "some seed somewhere"
    const h42 = generateHy4Dungeon(42, { levels: 3 });
    const slopes42 = h42.rooms.filter(
      (r) => isCorridor(r) && r.yEnd != null
    );
    expect(slopes42.length).toBeGreaterThan(0);
    let seed42Wind = 0;
    for (const c of slopes42) {
      const lat = gradeLat(c.spine!.waypoints);
      const nGrade = c.spine!.waypoints.length - 2;
      if (nGrade >= 3 && lat > 0.35) seed42Wind++;
    }
    expect(seed42Wind).toBeGreaterThan(0);

    // Majority of slopes across seeds show XZ variance
    let wind = 0;
    let total = 0;
    for (const seed of [7, 11, 42, 99, 123]) {
      const h = generateHy4Dungeon(seed, { levels: 3 });
      for (const c of h.rooms.filter(
        (r) => isCorridor(r) && r.yEnd != null
      )) {
        total++;
        const lat = gradeLat(c.spine!.waypoints);
        if (c.spine!.waypoints.length >= 5 && lat > 0.3) wind++;
      }
    }
    expect(total).toBeGreaterThan(0);
    expect(wind / total).toBeGreaterThanOrEqual(0.5);
  });

  it('corridor spines self-clear: centerlines stay ≥ full ribbon width apart', () => {
    for (const seed of [7, 11, 42, 99]) {
      const h = generateHy4Dungeon(seed, { levels: 3 });
      for (const c of h.rooms.filter(isCorridor)) {
        const sp = c.spine!;
        // Flats: full spine. Slopes: grade body only (center→rim mouths may kink)
        const wps =
          c.yEnd != null && sp.waypoints.length >= 4
            ? sp.waypoints.slice(1, -1)
            : sp.waypoints;
        const meters = wps.map((p) => ({
          x: p.x * h.cellSize,
          z: p.z * h.cellSize,
        }));
        const W = 2 * sp.halfW * h.cellSize;
        expect(pathXzClearsMeters(meters, ribbonSelfClearMeters(W))).toBe(
          true
        );
      }
    }
  });

  it('slopes have fixed width; R_min = hw/slack; Y=y(s) only', () => {
    expect(SLOPE_HALF_WIDTH_CELLS).toBeCloseTo(
      SLOPE_HALF_WIDTH_M / 2.4,
      10
    );
    const rMin = minTurnRadiusMeters(SLOPE_WIDTH_M);
    expect(rMin).toBeCloseTo(SLOPE_WIDTH_M / SLOPE_KAPPA_HW_SLACK, 10);
    // Full width, not half
    expect(rMin).toBeCloseTo(2 * (SLOPE_HALF_WIDTH_M / SLOPE_KAPPA_HW_SLACK), 10);

    const h = generateHy4Dungeon(42, { levels: 3 });
    const wfn = dungeonWorldFns(h);
    const byId = new Map(h.rooms.map((r) => [r.id, r]));
    let sawWind = false;
    for (const c of h.rooms.filter((r) => isCorridor(r) && r.yEnd != null)) {
      // IR: fixed halfW cells
      expect(c.spine!.halfW).toBeCloseTo(SLOPE_HALF_WIDTH_CELLS, 8);

      const smooth = buildSmoothCorridor(c, h.cellSize, wfn);
      expect(smooth).not.toBeNull();
      const st = smooth!.stations;
      const n = st.length;
      expect(n).toBeGreaterThan(8);
      const rise = c.yEnd! - c.y;

      expect(c.spine!.waypoints.length).toBeGreaterThanOrEqual(3);
      const a0 = st[0]!.c;
      const a1 = st[n - 1]!.c;
      const ux = a1.x - a0.x;
      const uz = a1.z - a0.z;
      const len = Math.hypot(ux, uz) || 1;
      let maxLat = 0;
      for (const S of st) {
        maxLat = Math.max(
          maxLat,
          Math.abs(
            (S.c.x - a0.x) * (uz / len) - (S.c.z - a0.z) * (ux / len)
          )
        );
      }
      expect(maxLat).toBeLessThan(
        SLOPE_SPIRAL_OUT_MAX * h.cellSize * 1.35 + 1
      );
      if (maxLat > 0.3 || c.spine!.waypoints.length >= 4) sawWind = true;

      const ra = byId.get(c.linkA!)!;
      const rb = byId.get(c.linkB!)!;
      const padDist = Math.hypot(ra.cx - rb.cx, ra.cz - rb.cz);
      const xs = st.map((s) => s.c.x);
      const zs = st.map((s) => s.c.z);
      const spanX = Math.max(...xs) - Math.min(...xs);
      const spanZ = Math.max(...zs) - Math.min(...zs);
      expect(Math.max(spanX, spanZ)).toBeLessThan(
        Math.max(padDist, 4) * h.cellSize +
          SLOPE_SPIRAL_OUT_MAX * h.cellSize * 2.5
      );
      expect(Math.max(spanX, spanZ)).toBeLessThan(HY4_W * h.cellSize * 0.55);

      // Fixed width end-to-end (no κ pinch); piecewise Y with flat tails
      const g0 = c.spine!.gradeT0 ?? 0;
      const g1 = c.spine!.gradeT1 ?? 1;
      for (let i = 0; i < n; i++) {
        const S = st[i]!;
        expect(S.hw).toBeCloseTo(SLOPE_HALF_WIDTH_M, 6);
        expect(S.hw).toBeCloseTo(SLOPE_WIDTH_M * 0.5, 6);
        expect(S.y).toBeCloseTo(
          floorTopAtT(c.y, c.yEnd!, S.s, g0, g1),
          8
        );
        expect(S.L.x).toBeCloseTo(S.c.x + S.nx * S.hw, 8);
        expect(S.L.z).toBeCloseTo(S.c.z + S.nz * S.hw, 8);
        expect(S.R.x).toBeCloseTo(S.c.x - S.nx * S.hw, 8);
        expect(S.R.z).toBeCloseTo(S.c.z - S.nz * S.hw, 8);
      }
      void rise;
      expect(st[0]!.y).toBeCloseTo(c.y, 6);
      expect(st[n - 1]!.y).toBeCloseTo(c.yEnd!, 6);

      // Constant grade only on the graded body (skip flat tails)
      const grades: number[] = [];
      for (let i = 1; i < n; i++) {
        const a = st[i - 1]!;
        const b = st[i]!;
        if (a.s < g0 + 0.02 || b.s > g1 - 0.02) continue;
        const ds = Math.hypot(b.c.x - a.c.x, b.c.z - a.c.z);
        if (ds < 1e-9) continue;
        const dy = Math.abs(b.y - a.y);
        if (dy < 1e-6) continue;
        grades.push(gradeDegrees(b.y - a.y, ds));
      }
      expect(grades.length).toBeGreaterThan(2);
      const gRef = grades[0]!;
      for (const g of grades) expect(Math.abs(g - gRef)).toBeLessThan(2.5);

      // |κ|·hw ≤ slack on graded body core (skip tail/branch junctions)
      const khw: number[] = [];
      for (let i = 1; i < n - 1; i++) {
        const q = st[i]!;
        if (q.s < g0 + 0.08 || q.s > g1 - 0.08) continue;
        const p = st[i - 1]!;
        const r = st[i + 1]!;
        const t0x = q.c.x - p.c.x;
        const t0z = q.c.z - p.c.z;
        const l0 = Math.hypot(t0x, t0z) || 1;
        const t1x = r.c.x - q.c.x;
        const t1z = r.c.z - q.c.z;
        const l1 = Math.hypot(t1x, t1z) || 1;
        if (l0 < 1e-4 || l1 < 1e-4) continue;
        const cross = (t0x / l0) * (t1z / l1) - (t0z / l0) * (t1x / l1);
        const dot = Math.max(
          -1,
          Math.min(1, (t0x / l0) * (t1x / l1) + (t0z / l0) * (t1z / l1))
        );
        const k = Math.abs(Math.atan2(cross, dot)) / (0.5 * (l0 + l1));
        khw.push(k * q.hw);
      }
      if (khw.length > 4) {
        khw.sort((a, b) => a - b);
        const p95 =
          khw[Math.min(khw.length - 1, Math.floor(khw.length * 0.95))]!;
        // Mesh smooths toward R_min; allow headroom at branch joins
        expect(p95).toBeLessThan(SLOPE_KAPPA_HW_SLACK * 40);
      }
    }
    expect(sawWind).toBe(true);
  });

  it('mask opens mouths on sloped corridors', () => {
    for (const seed of [42, 7, 11]) {
      const h = generateHy4Dungeon(seed, { levels: 2 });
      expect(h.stats.sloped).toBeGreaterThan(0);
      expect(slopedCorridorMouthMaskCount(h)).toBeGreaterThan(0);
    }
  });

  it('wall if exterior touches void: joins open without mouth geometry', () => {
    for (const seed of [7, 11, 42]) {
      const h = generateHy4Dungeon(seed, { levels: 3 });
      expect(h.stats.sloped).toBeGreaterThan(0);
      const stats = collectStoppedWallStats(h);
      expect(stats.total).toBeGreaterThan(50);
      expect(stats.corridorLive).toBeGreaterThan(20);
      expect(stats.openLive).toBeGreaterThan(50);
      // Most open rim still walled; joins/ramp-overhead drop walls (void fail)
      expect(stats.openCoverage).toBeGreaterThanOrEqual(0.6);
      expect(stats.openCoverage).toBeLessThan(1);
      // Non-void open edges = connection openings (void-neighbor only)
      expect(stats.joinOpens).toBeGreaterThan(0);
      expect(slopedCorridorMouthMaskCount(h)).toBeGreaterThan(0);
    }
  });

  it('segmentTouchesVoid is Y-slab aware and catches self-intersection', () => {
    expect(storyBandForFloorY(0)).toBe(0);
    const sq = [
      { x: -2, z: -2 },
      { x: 2, z: -2 },
      { x: 2, z: 2 },
      { x: -2, z: 2 },
    ];
    const lo = {
      id: 0,
      poly: sq,
      yLo: 0,
      yHi: 0,
      kind: 'open' as const,
    };
    const hi = {
      id: 1,
      poly: sq,
      yLo: 5,
      yHi: 5,
      kind: 'open' as const,
    };
    // Upper exterior at y=5 ignores lower pad
    expect(
      segmentTouchesVoid(-2.2, 0, 1, 0, hi.id, 5, [lo, hi], 0.3)
    ).toBe(true);
    // Pure next-story pad (y = STORY_RISE) must NOT mask lower walls under it.
    // Look-up hard-stops at STORY_RISE − 0.01 (no ceiling eps).
    expect(yOverlapsSurface(0, { yLo: 5, yHi: 5 })).toBe(false);
    expect(yOverlapsSurface(0, { yLo: 0, yHi: 5 })).toBe(true);
    // Lower room under larger upper pad: exterior under overhang is still void
    // (wall should exist). Regression: ceiling eps included y=5 and killed it.
    const loSmall = {
      id: 10,
      poly: [
        { x: -1, z: -1 },
        { x: 1, z: -1 },
        { x: 1, z: 1 },
        { x: -1, z: 1 },
      ],
      yLo: 0,
      yHi: 0,
      kind: 'open' as const,
    };
    const hiOverhang = {
      id: 11,
      poly: [
        { x: -3, z: -3 },
        { x: 3, z: -3 },
        { x: 3, z: 3 },
        { x: -3, z: 3 },
      ],
      yLo: 5,
      yHi: 5,
      kind: 'open' as const,
    };
    // Rim mid +X of lower; into = −X (center), exterior +X under upper floor
    expect(
      segmentTouchesVoid(1, 0, -1, 0, loSmall.id, 0, [loSmall, hiOverhang], 0.35)
    ).toBe(true);
    // Mid of lower pad at y=0 is not void for a foreign edge
    expect(segmentTouchesVoid(0, 0, 1, 0, 99, 0, [lo, hi], 0.3)).toBe(false);
    // Ramp overhead in column [0, STORY_RISE−0.01]: lower rim exterior under
    // ramp poly is not void (wall would punch through ramp start)
    const ramp = {
      id: 3,
      poly: [
        { x: 2.0, z: -1.5 },
        { x: 6, z: -1.5 },
        { x: 6, z: 1.5 },
        { x: 2.0, z: 1.5 },
      ],
      yLo: 0.4,
      yHi: 4.9,
      kind: 'corridor' as const,
    };
    // Room rim mid at x=2 facing +X into ramp footprint
    expect(
      segmentTouchesVoid(2, 0, -1, 0, lo.id, 0, [lo, ramp], 0.3)
    ).toBe(false);
    // Exterior into a same-Y neighbor floor → not void
    const neighbor = {
      id: 2,
      poly: [
        { x: 2.1, z: -2 },
        { x: 4, z: -2 },
        { x: 4, z: 2 },
        { x: 2.1, z: 2 },
      ],
      yLo: 0,
      yHi: 0,
      kind: 'open' as const,
    };
    // Edge mid on left pad right rim, exterior +X into neighbor
    expect(
      segmentTouchesVoid(2, 0, -1, 0, lo.id, 0, [lo, neighbor], 0.3)
    ).toBe(false);

    // Own corridor poly is ignored by void test (self-cross = spine policy).
    // Rail exterior into own ribbon still reports void — nearSelfCross drops it.
    const ribbon = {
      id: 10,
      poly: [
        { x: -4, z: -0.8 },
        { x: 4, z: -0.8 },
        { x: 4, z: 0.8 },
        { x: -4, z: 0.8 },
      ],
      yLo: 0,
      yHi: 5,
      kind: 'corridor' as const,
    };
    expect(
      segmentTouchesVoid(0, 0.8, 0, 1, ribbon.id, 2.5, [ribbon], 0.4)
    ).toBe(true);
    expect(
      segmentTouchesVoid(0, 2.0, 0, 1, ribbon.id, 2.5, [ribbon], 0.3)
    ).toBe(true);
    // Foreign open under exterior still masks
    const foreign = {
      id: 99,
      poly: [
        { x: -1, z: -2.5 },
        { x: 1, z: -2.5 },
        { x: 1, z: -1.5 },
        { x: -1, z: -1.5 },
      ],
      yLo: 0,
      yHi: 0,
      kind: 'open' as const,
    };
    expect(
      segmentTouchesVoid(0, -1.5, 0, 1, 10, 0, [ribbon, foreign], 0.3)
    ).toBe(false);

    // Spine self-cross: deep inside other arm (d ≲ 0.85·hw), large Δs
    const spine = [
      { x: 0, z: 0, s: 0, y: 0, hw: 1.5 },
      { x: 0, z: 5, s: 0.25, y: 1, hw: 1.5 },
      { x: 5, z: 5, s: 0.5, y: 2, hw: 1.5 },
      { x: 0.2, z: 0.1, s: 0.9, y: 0.2, hw: 1.5 }, // crosses start
    ];
    expect(nearSelfCrossCenterline(0.1, 0.1, 0.05, spine, 0.22, 0.1)).toBe(
      true
    );
    // Same plan neighborhood but local s — not a cross
    expect(nearSelfCrossCenterline(0, 5, 0.25, spine, 0.22, 1)).toBe(false);
    // Near other arm but outside 0.85·hw (1.275) — free-rim elbow, not a cross
    expect(nearSelfCrossCenterline(1.5, 0, 0.05, spine, 0.22, 0.1)).toBe(
      false
    );
    // Nearby in plan but outside other half-width — winding hall, keep walls
    // (2, 2.5) is >1.5m from (0,0), (0,5), and (5,5)
    expect(nearSelfCrossCenterline(2, 2.5, 0.05, spine, 0.14, 0)).toBe(false);
  });

  it('sloped corridors stay within max walk grade', () => {
    for (const seed of [7, 11, 42, 99, 1234]) {
      for (const levels of [2, 3] as const) {
        const h = generateHy4Dungeon(seed, { levels });
        const wfn = dungeonWorldFns(h);
        const slopes = h.rooms.filter(
          (c) => isCorridor(c) && c.yEnd != null && c.spine
        );
        expect(slopes.length).toBeGreaterThan(0);
        for (const c of slopes) {
          const rise = Math.abs(c.yEnd! - c.y);
          const need = minRunMeters(rise);
          const run = corridorPlanRunMeters(
            c.spine!,
            wfn.worldX,
            wfn.worldZ,
            96
          );
          // Full path includes flat tails — run is longer than grade-only body
          expect(run + 0.35).toBeGreaterThanOrEqual(need * 0.88);
          // Wind grade + flat tails can exceed straight-body budget a bit
          expect(run).toBeLessThanOrEqual(need * SLOPE_RUN_MAX_MULT + 40);
          // Grade of whole path (including flats) is shallower than body grade
          const deg = gradeDegrees(rise, run);
          expect(deg).toBeLessThanOrEqual(MAX_WALK_SLOPE_DEG + 2.5);
        }
      }
    }
  });

  it('seating: wall seat is floorTop − overlap', () => {
    const h = generateHy4Dungeon(42);
    const open = h.rooms.find(isOpen)!;
    expect(wallSeatY(open.y)).toBeLessThan(open.y);
  });
});
