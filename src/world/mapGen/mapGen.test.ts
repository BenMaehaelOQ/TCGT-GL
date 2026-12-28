import { describe, expect, it } from 'vitest';
import {
  CLEARING_MIN,
  DROP_MIN,
  MAX_FLOOR_SLOPE_DEG,
  MAX_WALK_STEP_UP,
  SLOPE_STEP_MAX,
  STORY_RISE,
  isWalkableTile,
  type TileId,
  worldToGrid,
} from '../dungeonTypes';
import { jumpApexHeight, canJumpUp } from '../heightJump';
import { walkConnected } from '../walkable';
import {
  BAND_Y,
  FORCE_CLIFF_LEDGES,
  FORCE_JUMP_LEDGES,
  buildGraph,
  generateMapGenDungeon,
  placeClearings,
} from './index';
import { pathChordBulge } from './curvedPath';
import { stampGraph } from './stamp';
import { SUPPORT_MIN_THICKNESS } from './support';

describe('mapGen clearings + bands', () => {
  it('floor slope budget is 45°', () => {
    expect(MAX_FLOOR_SLOPE_DEG).toBe(45);
    // tan(45°)*CELL_SIZE = CELL_SIZE = 2.4
    expect(SLOPE_STEP_MAX).toBeCloseTo(2.4, 5);
    expect(DROP_MIN).toBeGreaterThan(SLOPE_STEP_MAX);
  });

  it('is deterministic for a seed', () => {
    const a = placeClearings(42);
    const b = placeClearings(42);
    expect(a.map((c) => [c.cx, c.cz, c.band, c.y])).toEqual(
      b.map((c) => [c.cx, c.cz, c.band, c.y])
    );
  });

  it('places non-overlapping clearings on discrete bands', () => {
    for (const seed of [1, 7, 42, 99]) {
      const cs = placeClearings(seed);
      expect(cs.length).toBeGreaterThanOrEqual(4);
      for (const c of cs) {
        expect(2 * c.rx).toBeGreaterThanOrEqual(CLEARING_MIN - 1e-6);
        if (c.kind === 'clearing') {
          expect(BAND_Y).toContain(c.y);
        }
      }
      // Plan non-overlap
      for (let i = 0; i < cs.length; i++) {
        for (let j = i + 1; j < cs.length; j++) {
          const a = cs[i]!;
          const b = cs[j]!;
          const dx = a.cx - b.cx;
          const dz = a.cz - b.cz;
          const mx = a.rx + b.rx;
          const mz = a.rz + b.rz;
          expect((dx * dx) / (mx * mx) + (dz * dz) / (mz * mz)).toBeGreaterThan(
            0.95
          );
        }
      }
      const bands = new Set(
        cs.filter((c) => c.kind === 'clearing').map((c) => c.band)
      );
      expect(bands.size).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('mapGen connect + stamp', () => {
  it('builds ramps with walkable steps on ribbon cells', () => {
    for (const seed of [3, 42, 88]) {
      const g = buildGraph(seed);
      expect(g.links.length).toBeGreaterThanOrEqual(g.clearings.length - 1);
      const stamp = stampGraph(g);
      // Any adjacent walk pair on the stamp is either canStep or a real cliff
      for (let gz = 1; gz < 40; gz++) {
        for (let gx = 1; gx < 51; gx++) {
          const i = gz * 52 + gx;
          if (!stamp.walk[i]) continue;
          for (const [dx, dz] of [
            [1, 0],
            [0, 1],
          ] as const) {
            const ni = (gz + dz) * 52 + gx + dx;
            if (!stamp.walk[ni]) continue;
            const dy = Math.abs(stamp.floorHeights[i]! - stamp.floorHeights[ni]!);
            if (dy > SLOPE_STEP_MAX + 1e-3) {
              expect(dy).toBeGreaterThanOrEqual(1.2 - 1e-3); // real cliff, not half-ledge
            }
          }
        }
      }
    }
  });

  it('hall links curve at plan scale between clearings', () => {
    let curved = 0;
    for (const seed of [3, 42, 88, 99, 123]) {
      const g = buildGraph(seed);
      for (const link of g.links) {
        if (link.path.length < 8) continue;
        const a = g.clearings.find((c) => c.id === link.a)!;
        const b = g.clearings.find((c) => c.id === link.b)!;
        const bulge = pathChordBulge(link.path, a.cx, a.cz, b.cx, b.cz);
        if (bulge > 2.5) curved++;
      }
    }
    // Most multi-cell halls should arc, not L-dogleg on the chord
    expect(curved).toBeGreaterThan(3);
  });

  it('forces jump_ledge and cliff_ledge link kinds', () => {
    for (const seed of [3, 42, 88, 99, 123, 3397794301, 1055166425]) {
      const g = buildGraph(seed);
      const jumps = g.links.filter((l) => l.kind === 'jump_ledge').length;
      const cliffs = g.links.filter((l) => l.kind === 'cliff_ledge').length;
      expect(jumps).toBeGreaterThanOrEqual(FORCE_JUMP_LEDGES);
      expect(cliffs).toBeGreaterThanOrEqual(FORCE_CLIFF_LEDGES);
    }
  });

  it('stamped map has jumpable-up and unjumpable-up walk edges', () => {
    const apex = jumpApexHeight() + 0.08;
    for (const seed of [42, 88, 3397794301, 1055166425]) {
      const d = generateMapGenDungeon(seed);
      let jumpable = 0;
      let unjumpable = 0;
      const w = d.width;
      const h = d.height;
      for (let gz = 0; gz < h; gz++) {
        for (let gx = 0; gx < w; gx++) {
          const i = gz * w + gx;
          if (!isWalkableTile(d.tiles[i] as TileId)) continue;
          const y = d.floorHeights[i]!;
          for (const [dx, dz] of [
            [1, 0],
            [0, 1],
          ] as const) {
            const nx = gx + dx;
            const nz = gz + dz;
            if (nx >= w || nz >= h) continue;
            const j = nz * w + nx;
            if (!isWalkableTile(d.tiles[j] as TileId)) continue;
            const ny = d.floorHeights[j]!;
            const rise = Math.abs(ny - y);
            if (rise <= MAX_WALK_STEP_UP + 1e-3) continue;
            const lo = Math.min(y, ny);
            const hi = Math.max(y, ny);
            if (canJumpUp(lo, hi)) jumpable++;
            else if (hi - lo > apex) unjumpable++;
          }
        }
      }
      expect(jumpable).toBeGreaterThanOrEqual(1);
      expect(unjumpable).toBeGreaterThanOrEqual(1);
    }
  });
});

describe('mapGen → DungeonMap', () => {
  it('returns a consumable multi-level dungeon', () => {
    const d = generateMapGenDungeon(42);
    expect(d.width).toBe(52);
    expect(d.height).toBe(41);
    expect(d.walkableCount).toBeGreaterThan(40);
    expect(d.storyCount).toBeGreaterThanOrEqual(2);
    expect(d.rooms.some((r) => r.kind === 'clearing')).toBe(true);
    expect(d.rooms.some((r) => r.kind === 'hallway')).toBe(true);
    expect(d.rooms.every((r) => r.kind !== 'tunnel')).toBe(true);

    const pg = worldToGrid(d.playerSpawn.x, d.playerSpawn.z);
    const og = worldToGrid(d.opponentSpawn.x, d.opponentSpawn.z);
    expect(
      isWalkableTile(d.tiles[pg.gz * d.width + pg.gx] as TileId)
    ).toBe(true);
    const reached = walkConnected(
      d.tiles,
      d.floorHeights,
      pg.gx,
      pg.gz,
      d.width,
      d.height
    );
    expect(reached.has(og.gz * d.width + og.gx)).toBe(true);
  });

  it('is deterministic', () => {
    const a = generateMapGenDungeon(1001);
    const b = generateMapGenDungeon(1001);
    expect(a.walkableCount).toBe(b.walkableCount);
    expect([...a.tiles]).toEqual([...b.tiles]);
    expect(a.playerSpawn).toEqual(b.playerSpawn);
  });

  it('stamp does not inject wrap-ramp links (cliff system retired from gen)', () => {
    for (const seed of [1, 7, 42, 99, 123, 777, 999, 2024]) {
      const g = buildGraph(seed);
      const beforeN = g.links.length;
      const beforeIds = new Set(g.links.map((l) => l.id));
      stampGraph(g);
      expect(g.links.length).toBe(beforeN);
      for (const l of g.links) expect(beforeIds.has(l.id)).toBe(true);
    }
  });

  it('always places a reachable open cave with entrance mouths', () => {
    const seeds = [
      1, 3, 7, 11, 22, 33, 42, 55, 66, 88, 99, 123, 777, 999, 1001, 2024, 2026,
      5555, 8888, 42,
    ];
    for (const seed of seeds) {
      const placed = placeClearings(seed);
      expect(placed.some((c) => c.kind === 'cave')).toBe(true);

      const d = generateMapGenDungeon(seed);
      expect(d.rooms.some((r) => r.kind === 'cave')).toBe(true);
      expect(d.hasBasement).toBe(true);

      const pg = worldToGrid(d.playerSpawn.x, d.playerSpawn.z);
      const reached = walkConnected(
        d.tiles,
        d.floorHeights,
        pg.gx,
        pg.gz,
        d.width,
        d.height
      );
      let caveHit = false;
      for (const i of reached) {
        if (d.floorHeights[i]! < -0.5) {
          caveHit = true;
          break;
        }
      }
      if (!caveHit) {
        for (const r of d.rooms) {
          if (r.kind !== 'cave') continue;
          if (reached.has(r.cz * d.width + r.cx)) caveHit = true;
        }
      }
      expect(caveHit).toBe(true);

      // ≥1 canStep lip from cave floor up onto entrance ramp
      let mouths = 0;
      for (let gz = 1; gz < d.height - 1; gz++) {
        for (let gx = 1; gx < d.width - 1; gx++) {
          const i = gz * d.width + gx;
          if (!isWalkableTile(d.tiles[i] as TileId)) continue;
          const y = d.floorHeights[i]!;
          if (y >= -0.5) continue;
          for (const [dx, dz] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ] as const) {
            const ni = (gz + dz) * d.width + (gx + dx);
            if (!isWalkableTile(d.tiles[ni] as TileId)) continue;
            const ny = d.floorHeights[ni]!;
            if (ny > y + 0.35 && Math.abs(ny - y) <= 2.5) mouths++;
          }
        }
      }
      expect(mouths).toBeGreaterThan(0);
    }
  });

  it('elevated pads get solid supportHeights under the walk surface', () => {
    let sawSupport = false;
    for (const seed of [1, 7, 42, 99, 123, 777, 999, 2024]) {
      const g = buildGraph(seed);
      const stamp = stampGraph(g);
      expect(stamp.supportHeights.length).toBe(stamp.floorHeights.length);

      // Ramps/halls (no pad owner) keep support == walk Y
      for (let i = 0; i < stamp.walk.length; i++) {
        if (!stamp.walk[i] || stamp.padOwner[i]! >= 0) continue;
        expect(stamp.supportHeights[i]).toBeCloseTo(stamp.floorHeights[i]!, 5);
      }

      // High pad cells above a cliff neighbor must fill down toward lower surface
      for (let gz = 1; gz < 40; gz++) {
        for (let gx = 1; gx < 51; gx++) {
          const i = gz * 52 + gx;
          if (!stamp.walk[i] || stamp.padOwner[i]! < 0) continue;
          const y = stamp.floorHeights[i]!;
          const s = stamp.supportHeights[i]!;
          if (y - s < SUPPORT_MIN_THICKNESS) continue;
          sawSupport = true;
          expect(s).toBeLessThan(y - 0.3);
          // Support is not a mid-air cave ceiling — it tracks a lower shelf
          expect(s).toBeLessThanOrEqual(y - (STORY_RISE * 0.45 - 0.5));
        }
      }
      if (sawSupport) break;
    }
    expect(sawSupport).toBe(true);

    // Ship DungeonMap carries supportHeights; spawns stay canStep-connected
    const d = generateMapGenDungeon(42);
    expect(d.supportHeights).toBeTruthy();
    expect(d.supportHeights!.length).toBe(d.floorHeights.length);
    const pg = worldToGrid(d.playerSpawn.x, d.playerSpawn.z);
    const og = worldToGrid(d.opponentSpawn.x, d.opponentSpawn.z);
    const reached = walkConnected(
      d.tiles,
      d.floorHeights,
      pg.gx,
      pg.gz,
      d.width,
      d.height
    );
    expect(reached.has(og.gz * d.width + og.gx)).toBe(true);
  });

  it('walk pairs are ≤45° continuous or true cliffs (no half-ledges)', () => {
    const d = generateMapGenDungeon(42);
    let micro = 0;
    let steepOk = 0;
    for (let gz = 1; gz < d.height - 1; gz++) {
      for (let gx = 1; gx < d.width - 1; gx++) {
        const i = gz * d.width + gx;
        if (!isWalkableTile(d.tiles[i] as TileId)) continue;
        for (const [dx, dz] of [
          [1, 0],
          [0, 1],
        ] as const) {
          const ni = (gz + dz) * d.width + gx + dx;
          if (!isWalkableTile(d.tiles[ni] as TileId)) continue;
          const dy = Math.abs(d.floorHeights[i]! - d.floorHeights[ni]!);
          if (dy <= SLOPE_STEP_MAX + 1e-3) {
            steepOk++;
            // 45°: rise/run ≤ 1 when run = CELL_SIZE
            expect(dy).toBeLessThanOrEqual(SLOPE_STEP_MAX + 1e-3);
          } else {
            // Must be intentional cliff, not mid-band lip
            expect(dy).toBeGreaterThanOrEqual(1.2);
            micro += dy < DROP_MIN - 1e-3 ? 1 : 0;
          }
        }
      }
    }
    expect(steepOk).toBeGreaterThan(10);
    expect(micro).toBe(0);
  });
});

