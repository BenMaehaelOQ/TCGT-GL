import { describe, expect, it } from 'vitest';
import {
  CELL_SIZE,
  DOOR_HEIGHT_M,
  DOOR_WIDTH_M,
  HY5_WORLD_SCALE,
  MAX_WALK_SLOPE_DEG,
  SEGMENT_M,
  SEGMENT_WORLD_M,
  STORY_RISE,
  VOID_PROBE_M,
  WALL_DEFAULT_H,
} from './config';
import {
  buildFloorDeck,
  deckEdgeTouchesVoid,
  wallDropFromDeck,
  wallHeightUnderDeck,
} from './floorDeck';
import { generateHy5Dungeon } from './generate';
import { buildCorridorPath } from './path';
import { ownedOpenFloorRings } from './mesh/floors';
import { hy5WallStats } from './mesh/walls';
import { isCorridor, isOpen, isSloped } from './types';

describe('dungeonHy5 single-deck walls', () => {
  it('is deterministic for the same seed', () => {
    const a = generateHy5Dungeon(42);
    const b = generateHy5Dungeon(42);
    expect(a.seed).toBe(b.seed);
    expect(a.rooms).toEqual(b.rooms);
    expect(a.meta).toBe(b.meta);
  });

  it('meta tags hy5 and ships multi-story IR', () => {
    const h = generateHy5Dungeon(42, { levels: 3 });
    expect(h.meta.startsWith('hy5')).toBe(true);
    expect(h.stories.length).toBe(3);
    expect(h.stats.open).toBeGreaterThan(0);
    expect(h.stats.corridors).toBeGreaterThan(0);
    expect(h.cellSize).toBe(CELL_SIZE);
    expect(STORY_RISE).toBe(5 * 1.25); // HY5_Y_SCALE keeps heights
  });

  it('single path: every corridor has one linear path', () => {
    const h = generateHy5Dungeon(42, { levels: 3 });
    for (const c of h.rooms.filter(isCorridor)) {
      const path = buildCorridorPath(c, h);
      expect(path).toBeTruthy();
      expect(path!.stations.length).toBeGreaterThan(2);
      expect(path!.outline.length).toBeGreaterThan(8);
    }
  });

  it('baked paths densify at SEGMENT_WORLD_M after scale', () => {
    expect(SEGMENT_M).toBe(1.0);
    expect(SEGMENT_WORLD_M).toBeCloseTo(SEGMENT_M * HY5_WORLD_SCALE, 6);
    const h = generateHy5Dungeon(42, { levels: 3 });
    for (const c of h.rooms.filter(isCorridor)) {
      // Live bake (unit densify → scale), not rebuild
      const path = h.paths?.get(c.id);
      expect(path).toBeTruthy();
      const st = path!.stations;
      if (st.length < 4) continue;
      const steps: number[] = [];
      for (let i = 1; i < st.length; i++) {
        steps.push(
          Math.hypot(
            st[i]!.c.x - st[i - 1]!.c.x,
            st[i]!.c.z - st[i - 1]!.c.z
          )
        );
      }
      steps.sort((a, b) => a - b);
      const med = steps[Math.floor(steps.length / 2)]!;
      // After scale station spacing ≈ SEGMENT_M * HY5_WORLD_SCALE
      expect(med).toBeGreaterThan(SEGMENT_WORLD_M * 0.55);
      expect(med).toBeLessThan(SEGMENT_WORLD_M * 1.45);
    }
  });

  it('corridor freeRim tails have real plan length (not collapsed)', () => {
    const h = generateHy5Dungeon(42, { levels: 3 });
    let ok = 0;
    for (const c of h.rooms.filter(isCorridor)) {
      const path = h.paths?.get(c.id);
      if (!path || path.stations.length < 4) continue;
      const headM = path.centerRun * path.gradeT0;
      const tailM = path.centerRun * (1 - path.gradeT1);
      const freeM = path.centerRun * (path.gradeT1 - path.gradeT0);
      // Center→freeRim tails should exist for pad mouths
      expect(headM).toBeGreaterThan(0.4);
      expect(tailM).toBeGreaterThan(0.4);
      expect(freeM).toBeGreaterThan(0.5);
      ok++;
    }
    expect(ok).toBeGreaterThan(3);
  });

  it('floor deck includes opens, flats, and slopes in one pass', () => {
    const h = generateHy5Dungeon(42, { levels: 3 });
    const deck = buildFloorDeck(h);
    expect(deck.surfaces.some((s) => s.kind === 'open')).toBe(true);
    expect(deck.surfaces.some((s) => s.kind === 'flat')).toBe(true);
    if (h.stats.sloped > 0) {
      expect(deck.surfaces.some((s) => s.kind === 'slope')).toBe(true);
    }
    expect(deck.edges.length).toBeGreaterThan(50);
    expect(deck.surfaces.length).toBe(
      h.rooms.filter((r) => r.outline.length >= 3 || isCorridor(r)).length
    );
  });

  it('deck void: room edge into corridor floor is not void (organic join)', () => {
    const h = generateHy5Dungeon(42, { levels: 3 });
    const deck = buildFloorDeck(h);
    // Find an open edge that is dropped (join) — at least some edges drop
    let kept = 0;
    let dropped = 0;
    for (const e of deck.edges) {
      if (deckEdgeTouchesVoid(e, deck.surfaces, VOID_PROBE_M, deck.paths))
        kept++;
      else dropped++;
    }
    expect(kept).toBeGreaterThan(20);
    expect(dropped).toBeGreaterThan(5);
  });

  it('wall drop clamps to max hang (no infinite tower)', () => {
    const h = generateHy5Dungeon(42, { levels: 3 });
    const deck = buildFloorDeck(h);
    const slopes = deck.surfaces.filter((s) => s.kind === 'slope');
    if (slopes.length === 0) return;
    const ramp = slopes[0]!;
    const p = ramp.poly[0]!;
    const e = {
      ownerId: 99999,
      ax: p.x,
      az: p.z,
      bx: p.x + 0.3,
      bz: p.z,
      y0: ramp.yHi,
      y1: ramp.yHi,
      intoX: 0,
      intoZ: 1,
    };
    if (ramp.yHi > ramp.yLo + 0.5) {
      const hWall = wallHeightUnderDeck(
        e,
        deck.surfaces,
        STORY_RISE * 3,
        WALL_DEFAULT_H,
        deck.paths
      );
      expect(hWall).toBeLessThanOrEqual(STORY_RISE * 3);
      expect(hWall).toBeGreaterThan(0);
    }
  });

  it('hang only from open rooms onto rooms below; else up', () => {
    expect(WALL_DEFAULT_H).toBe(3 * 1.25); // HY5_Y_SCALE
    expect(DOOR_HEIGHT_M).toBe(2.5 * 1.25); // HY5_Y_SCALE
    expect(DOOR_WIDTH_M).toBe(2.5 * HY5_WORLD_SCALE); // plan (XZ)
    const h = generateHy5Dungeon(42, { levels: 3 });
    const deck = buildFloorDeck(h);
    const surfById = new Map(deck.surfaces.map((s) => [s.id, s]));
    let parapets = 0;
    let ceilingUps = 0;
    let hangs = 0;
    for (const e of deck.edges) {
      if (!deckEdgeTouchesVoid(e, deck.surfaces, VOID_PROBE_M, deck.paths))
        continue;
      const drop = wallDropFromDeck(
        e,
        deck.surfaces,
        STORY_RISE * 3,
        WALL_DEFAULT_H,
        deck.paths
      );
      if (drop.h < 0.15) continue;
      if (drop.down) {
        // Owner must be an open room; target is a room floor Y
        expect(surfById.get(e.ownerId)?.kind).toBe('open');
        expect(drop.floorBelowY).not.toBeNull();
        expect(drop.h).toBeGreaterThanOrEqual(0.15);
        hangs++;
      } else {
        // Corridors / slopes never hang
        if (surfById.get(e.ownerId)?.kind !== 'open') {
          expect(drop.down).toBe(false);
        }
        if (Math.abs(drop.h - WALL_DEFAULT_H) < 0.05) parapets++;
        if (drop.h > WALL_DEFAULT_H + 0.5) ceilingUps++;
      }
    }
    expect(parapets).toBeGreaterThan(10);
    expect(ceilingUps).toBeGreaterThan(5);
    // Multi-story seed should still produce some room-over-room hangs
    expect(hangs).toBeGreaterThan(0);
  });

  it('hy5 wall stats: up ceiling contact + hang doorways 2.5m×2.5m', () => {
    const h = generateHy5Dungeon(42, { levels: 3 });
    const s = hy5WallStats(h);
    expect(s.stories).toBe(3);
    expect(s.surfaces).toBeGreaterThan(5);
    expect(s.deckEdges).toBeGreaterThan(50);
    expect(s.liveWalls).toBeGreaterThan(20);
    expect(s.parapets).toBeGreaterThan(10);
    expect(s.hangs).toBeGreaterThan(0);
    expect(s.ceilingContacts).toBeGreaterThan(5);
    // Doorways: 2.5m free height, carved as lintel hangs
    expect(s.doorwayEdges).toBeGreaterThan(0);
    expect(s.maxBottomGap).toBeGreaterThanOrEqual(DOOR_HEIGHT_M - 0.05);
    expect(s.maxHang).toBeGreaterThanOrEqual(0.15);
    // Free ends (not connected to another wall) get endcap treatment
    expect(s.endcaps).toBeGreaterThan(0);
    if (h.stats.sloped > 0) {
      expect(s.slopeRailSegs).toBeGreaterThan(10);
      expect(s.slopeWalls).toBeGreaterThan(5);
    }
  });

  it('every corridor links two open rooms', () => {
    const h = generateHy5Dungeon(7, { levels: 3 });
    const opens = new Set(h.rooms.filter(isOpen).map((r) => r.id));
    for (const c of h.rooms.filter(isCorridor)) {
      expect(opens.has(c.linkA!)).toBe(true);
      expect(opens.has(c.linkB!)).toBe(true);
    }
  });

  it('every corridor is one path; rising free run has constant grade (spiral-stair pitch)', () => {
    const h = generateHy5Dungeon(42, { levels: 3 });
    const deck = buildFloorDeck(h);
    for (const c of h.rooms.filter(isCorridor)) {
      const path = buildCorridorPath(c, h)!;
      expect(path.stations.length).toBeGreaterThanOrEqual(2);
      expect(path.outline.length).toBeGreaterThan(4);
      const mine = deck.edges.filter((e) => e.ownerId === c.id);
      expect(mine.length).toBeGreaterThan(4);
      // Landings flat; free run between freeRims
      expect(path.gradeT0).toBeGreaterThan(0.02);
      expect(path.gradeT1).toBeLessThan(0.98);
      expect(path.gradeT1).toBeGreaterThan(path.gradeT0);

      if (isSloped(c)) {
        // Endpoints pin to corridor y / yEnd (snapped to pad floors)
        expect(path.stations[0]!.y).toBeCloseTo(c.y, 6);
        expect(path.stations[path.stations.length - 1]!.y).toBeCloseTo(
          c.yEnd!,
          6
        );
        // Landings flat at freeRim
        for (const S of path.stations) {
          if (S.s <= path.gradeT0 + 1e-12) expect(S.y).toBeCloseTo(c.y, 6);
          if (S.s >= path.gradeT1 - 1e-12) expect(S.y).toBeCloseTo(c.yEnd!, 6);
        }
        // Constant dy/ds on free run (single rise over run)
        const band = path.stations.filter(
          (S) => S.s + 1e-9 >= path.gradeT0 && S.s - 1e-9 <= path.gradeT1
        );
        expect(band.length).toBeGreaterThan(3);
        const slopes: number[] = [];
        for (let i = 1; i < band.length; i++) {
          const ds = band[i]!.s - band[i - 1]!.s;
          if (ds < 1e-9) continue;
          slopes.push((band[i]!.y - band[i - 1]!.y) / ds);
        }
        const mean = slopes.reduce((a, b) => a + b, 0) / slopes.length;
        for (const g of slopes) {
          expect(Math.abs(g - mean)).toBeLessThan(1e-6);
        }
        // Level across width: one y per station (by construction)
        for (const S of path.stations) {
          expect(S.y).toBeTypeOf('number');
        }
        // 45° loft max: free-run horizontal run ≥ rise / tan(45°)
        const rise = Math.abs(c.yEnd! - c.y);
        const freeRunM = path.centerRun * (path.gradeT1 - path.gradeT0);
        const pitchDeg =
          (Math.atan2(rise, Math.max(freeRunM, 1e-9)) * 180) / Math.PI;
        expect(pitchDeg).toBeLessThanOrEqual(MAX_WALK_SLOPE_DEG + 0.75);
      } else {
        for (const S of path.stations) {
          expect(S.y).toBeCloseTo(c.y, 4);
        }
      }
    }
  });

  it('ramp endpoints match linked open pad floors exactly (void-neighbor mouths)', () => {
    for (const seed of [42, 7, 99]) {
      const h = generateHy5Dungeon(seed, { levels: 3 });
      const opens = new Map(h.rooms.filter(isOpen).map((r) => [r.id, r]));
      for (const c of h.rooms.filter(isCorridor)) {
        const ra = opens.get(c.linkA!);
        const rb = opens.get(c.linkB!);
        expect(ra).toBeTruthy();
        expect(rb).toBeTruthy();
        expect(c.y).toBe(ra!.y);
        if (isSloped(c)) {
          expect(c.yEnd).toBe(rb!.y);
        } else {
          expect(c.yEnd).toBeUndefined();
          expect(rb!.y).toBe(ra!.y);
        }
        const path = buildCorridorPath(c, h)!;
        expect(path.stations[0]!.y).toBe(ra!.y);
        expect(path.stations[path.stations.length - 1]!.y).toBe(rb!.y);
      }
    }
  });

  it('sloped free-run pitch stays ≤ 45° across seeds', () => {
    for (const seed of [42, 72637823, 7]) {
      const h = generateHy5Dungeon(seed, { levels: 3 });
      for (const c of h.rooms.filter(isSloped)) {
        const path = buildCorridorPath(c, h)!;
        const rise = Math.abs(c.yEnd! - c.y);
        const freeRunM = path.centerRun * (path.gradeT1 - path.gradeT0);
        const pitchDeg =
          (Math.atan2(rise, Math.max(freeRunM, 1e-9)) * 180) / Math.PI;
        expect(pitchDeg).toBeLessThanOrEqual(MAX_WALK_SLOPE_DEG + 0.75);
      }
    }
  });

  it('sloped loft edges stay ≤ 45° (inner rail on turns, not just centerline)', () => {
    for (const seed of [42, 72637823, 7]) {
      const h = generateHy5Dungeon(seed, { levels: 3 });
      for (const c of h.rooms.filter(isSloped)) {
        const path = buildCorridorPath(c, h)!;
        const band = path.stations.filter(
          (S) =>
            S.s + 1e-9 >= path.gradeT0 && S.s - 1e-9 <= path.gradeT1
        );
        let maxEdge = 0;
        for (let i = 1; i < band.length; i++) {
          const a = band[i - 1]!;
          const b = band[i]!;
          const dy = Math.abs(b.y - a.y);
          if (dy < 1e-9) continue;
          for (const side of ['L', 'R'] as const) {
            const A = side === 'L' ? a.L : a.R;
            const B = side === 'L' ? b.L : b.R;
            const ds = Math.hypot(B.x - A.x, B.z - A.z);
            if (ds < 1e-5) {
              maxEdge = Math.max(maxEdge, 90);
              continue;
            }
            maxEdge = Math.max(
              maxEdge,
              (Math.atan2(dy, ds) * 180) / Math.PI
            );
          }
        }
        expect(maxEdge).toBeLessThanOrEqual(MAX_WALK_SLOPE_DEG + 1.0);
      }
    }
  });

  it('open pads are smooth full outline floors; mouths open via void not CSG', () => {
    const h = generateHy5Dungeon(42, { levels: 3 });
    const deck = buildFloorDeck(h);
    for (const o of h.rooms.filter(isOpen)) {
      const rings = ownedOpenFloorRings(o);
      expect(rings.length).toBe(1);
      expect(rings[0]!.length).toBeGreaterThan(8);
      // Wall edges exist on open rooms
      const openEdges = deck.edges.filter((e) => e.ownerId === o.id);
      expect(openEdges.length).toBeGreaterThan(8);
    }
    // Organic mouth: some open edges drop into corridor
    let kept = 0;
    let dropped = 0;
    for (const e of deck.edges) {
      if (deckEdgeTouchesVoid(e, deck.surfaces, VOID_PROBE_M, deck.paths))
        kept++;
      else dropped++;
    }
    expect(kept).toBeGreaterThan(20);
    expect(dropped).toBeGreaterThan(5);
  });
});
