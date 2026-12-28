import { describe, expect, it } from 'vitest';
import {
  FLOOR_WALL_JOIN,
  JOIN_PARABOLA_SEGMENTS,
  MAX_WALK_SLOPE_DEG,
  MIN_SLOPE_WIDTH_M,
  RIM_SAMPLE_STEP,
  SLOPE_KAPPA_HW_SLACK,
  STORY_RISE,
} from './config';
import { maxRimEdgeLength, outlineHasArea } from './densify';
import { generateHy3Dungeon } from './generate';
import { wallSeatY } from './seating';
import {
  corridorPlanRunMeters,
  gradeDegrees,
  minRunMeters,
} from './slope';
import { buildSmoothCorridor } from './mesh/corridorStrips';
import { slopedCorridorMouthMaskCount } from './mesh/walls';
import { dungeonWorldFns, isCorridor, isOpen } from './types';

describe('dungeonHy3', () => {
  it('is deterministic for the same seed', () => {
    const a = generateHy3Dungeon(42);
    const b = generateHy3Dungeon(42);
    expect(a.seed).toBe(b.seed);
    expect(a.rooms).toEqual(b.rooms);
    expect(a.meta).toBe(b.meta);
    expect(a.stats).toEqual(b.stats);
  });

  it('ships multi-level rooms (stories >= 2)', () => {
    const h = generateHy3Dungeon(42);
    expect(h.stories.length).toBeGreaterThanOrEqual(2);
    expect(h.stats.open).toBeGreaterThan(0);
    expect(h.stats.corridors).toBeGreaterThan(0);
  });

  it('story rise is 5m and plan footprint is 27×27', () => {
    expect(STORY_RISE).toBe(5);
    const h = generateHy3Dungeon(7);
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
    const h = generateHy3Dungeon(42) as Record<string, unknown>;
    expect(Array.isArray(h.rooms)).toBe(true);
    expect(h.floors).toBeUndefined();
    expect(h.corridors).toBeUndefined();
    expect(h.walls).toBeUndefined();
    expect(h.doors).toBeUndefined();
  });

  it('flat halls link same-story pads; sloped only adjacent stories', () => {
    for (const seed of [7, 11, 42, 99]) {
      for (const levels of [2, 3] as const) {
        const h = generateHy3Dungeon(seed, { levels });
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
          expect(ds).not.toBe(2);
        }
      }
    }
  });

  it('levels:2 is ground+upper only; levels:3 includes basement', () => {
    const two = generateHy3Dungeon(42, { levels: 2 });
    expect(two.stories).toEqual([0, 1]);
    const three = generateHy3Dungeon(42, { levels: 3 });
    expect(three.stories).toEqual([-1, 0, 1]);
  });

  it('open rooms densify at rim rate; outlines have area', () => {
    const h = generateHy3Dungeon(11);
    for (const r of h.rooms.filter(isOpen)) {
      expect(r.outline.length).toBeGreaterThanOrEqual(8);
      expect(outlineHasArea(r.outline)).toBe(true);
      expect(maxRimEdgeLength(r.outline, true)).toBeLessThan(
        RIM_SAMPLE_STEP * 2.5
      );
    }
  });

  it('flat corridors wind with multi-waypoint spines when span allows', () => {
    const h = generateHy3Dungeon(42);
    const flats = h.rooms.filter((c) => isCorridor(c) && c.yEnd == null);
    expect(flats.length).toBeGreaterThan(0);
    const multi = flats.filter(
      (c) => c.spine && c.spine.waypoints.length >= 3
    );
    expect(multi.length).toBeGreaterThan(0);
  });

  it('sloped corridor: P(s,w)=C+n·w, Y=y(s) only, curved C(s)', () => {
    const h = generateHy3Dungeon(42, { levels: 3 });
    const wfn = dungeonWorldFns(h);
    let sawCurve = false;
    for (const c of h.rooms.filter((r) => isCorridor(r) && r.yEnd != null)) {
      const smooth = buildSmoothCorridor(c, h.cellSize, wfn);
      expect(smooth).not.toBeNull();
      const st = smooth!.stations;
      const n = st.length;
      expect(n).toBeGreaterThan(8);
      const rise = c.yEnd! - c.y;

      // C(s) may curve in plan
      const a0 = st[0]!.c;
      const a1 = st[n - 1]!.c;
      const ux = a1.x - a0.x;
      const uz = a1.z - a0.z;
      const len = Math.hypot(ux, uz) || 1;
      let maxLat = 0;
      for (const S of st) {
        maxLat = Math.max(
          maxLat,
          Math.abs((S.c.x - a0.x) * (uz / len) - (S.c.z - a0.z) * (ux / len))
        );
      }
      if (maxLat > 0.25 || c.spine!.waypoints.length >= 3) sawCurve = true;

      for (let i = 0; i < n; i++) {
        const S = st[i]!;
        // Y = y(s) only
        expect(S.y).toBeCloseTo(c.y + rise * S.s, 10);
        // P(s, ±hw) = C ± n·hw
        expect(S.L.x).toBeCloseTo(S.c.x + S.nx * S.hw, 8);
        expect(S.L.z).toBeCloseTo(S.c.z + S.nz * S.hw, 8);
        expect(S.R.x).toBeCloseTo(S.c.x - S.nx * S.hw, 8);
        expect(S.R.z).toBeCloseTo(S.c.z - S.nz * S.hw, 8);
        // Level: L and R share y (by construction one field)
        // Min full width 3m → half ≥ 1.5m
        expect(S.hw).toBeGreaterThanOrEqual(MIN_SLOPE_WIDTH_M * 0.5 - 1e-6);
      }
      expect(st[0]!.y).toBeCloseTo(c.y, 6);
      expect(st[n - 1]!.y).toBeCloseTo(c.yEnd!, 6);

      // Constant centerline grade
      const grades: number[] = [];
      for (let i = 1; i < n; i++) {
        const a = st[i - 1]!;
        const b = st[i]!;
        const ds = Math.hypot(b.c.x - a.c.x, b.c.z - a.c.z);
        if (ds < 1e-9) continue;
        grades.push(gradeDegrees(b.y - a.y, ds));
      }
      expect(grades.length).toBeGreaterThan(2);
      const g0 = grades[0]!;
      for (const g of grades) expect(Math.abs(g - g0)).toBeLessThan(0.05);
      expect(gradeDegrees(rise, smooth!.centerRun)).toBeCloseTo(g0, 1);

      // Turn radius respects width: |κ|·hw ≤ slack (almost everywhere)
      let maxKhw = 0;
      for (let i = 1; i < n - 1; i++) {
        const p = st[i - 1]!;
        const q = st[i]!;
        const r = st[i + 1]!;
        const t0x = q.c.x - p.c.x;
        const t0z = q.c.z - p.c.z;
        const l0 = Math.hypot(t0x, t0z) || 1;
        const t1x = r.c.x - q.c.x;
        const t1z = r.c.z - q.c.z;
        const l1 = Math.hypot(t1x, t1z) || 1;
        const cross = (t0x / l0) * (t1z / l1) - (t0z / l0) * (t1x / l1);
        const dot = Math.max(
          -1,
          Math.min(1, (t0x / l0) * (t1x / l1) + (t0z / l0) * (t1z / l1))
        );
        const k = Math.abs(Math.atan2(cross, dot)) / (0.5 * (l0 + l1));
        maxKhw = Math.max(maxKhw, k * q.hw);
      }
      expect(maxKhw).toBeLessThanOrEqual(SLOPE_KAPPA_HW_SLACK * 1.25);
    }
    expect(sawCurve).toBe(true);
  });

  it('mask opens mouths on sloped corridors (cross-story pad)', () => {
    for (const seed of [42, 7, 11]) {
      const h = generateHy3Dungeon(seed, { levels: 2 });
      expect(h.stats.sloped).toBeGreaterThan(0);
      expect(slopedCorridorMouthMaskCount(h)).toBeGreaterThan(0);
    }
  });

  it('sloped corridors stay within max walk grade (run ≥ min for rise)', () => {
    for (const seed of [7, 11, 42, 99, 1234]) {
      for (const levels of [2, 3] as const) {
        const h = generateHy3Dungeon(seed, { levels });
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
          expect(run + 0.15).toBeGreaterThanOrEqual(need * 0.95);
          const deg = gradeDegrees(rise, run);
          expect(deg).toBeLessThanOrEqual(MAX_WALK_SLOPE_DEG + 0.75);
        }
      }
    }
  });

  it('seating: wall seat is floorTop − overlap', () => {
    const h = generateHy3Dungeon(42);
    const open = h.rooms.find(isOpen)!;
    expect(wallSeatY(open.y)).toBeLessThan(open.y);
  });

  it('meta mentions hy3', () => {
    const h = generateHy3Dungeon(1);
    expect(h.meta.toLowerCase()).toContain('hy3');
  });
});
