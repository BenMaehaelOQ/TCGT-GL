import { describe, expect, it } from 'vitest';
import {
  generateDungeon,
  generatePlanarDungeon,
  STORY_RISE,
} from './generate';
import { computeBevel, FLOOR_H, FLOOR_BEVEL, PARAPET_H, WALL_BEVEL, WALL_T } from './extrude';
import {
  buildStackedFacadePlan,
  collectWallCorners,
  collectWallEdges,
  isJumpUpLanding,
  wallHeightForStory,
} from './walls';
import { buildSolidMap, cellKey } from './shapes';
import { moduleStory } from './types';

describe('aframe multi-level dungeon', () => {
  it('is deterministic for a seed', () => {
    const a = generateDungeon({ seed: 42 });
    const b = generateDungeon({ seed: 42 });
    expect(a.modules).toEqual(b.modules);
    expect(a.connectors).toEqual(b.connectors);
    expect(a.stories).toEqual(b.stories);
  });

  it('places start and grows modules', () => {
    const d = generateDungeon({ seed: 7 });
    expect(d.modules.some((m) => m.kind === 'start')).toBe(true);
    expect(d.modules.length).toBeGreaterThanOrEqual(6);
  });

  it('stacks 3 stories by default', () => {
    const d = generateDungeon({ seed: 42 });
    expect(d.stories).toEqual([-1, 0, 1]);
    expect(d.storyY?.[-1]).toBe(-STORY_RISE);
    expect(d.storyY?.[0]).toBe(0);
    expect(d.storyY?.[1]).toBe(STORY_RISE);
    for (const s of [-1, 0, 1] as const) {
      expect(d.modules.some((m) => moduleStory(m) === s)).toBe(true);
    }
  });

  it('supports 2 levels', () => {
    const d = generateDungeon({ seed: 3, levels: 2 });
    expect(d.stories).toEqual([0, 1]);
    expect(d.modules.every((m) => moduleStory(m) === 0 || moduleStory(m) === 1))
      .toBe(true);
  });

  it('planar opt is single story', () => {
    const d = generateDungeon({ seed: 9, multiLevel: false });
    expect(d.stories).toEqual([0]);
    expect(d.modules.every((m) => moduleStory(m) === 0)).toBe(true);
  });

  it('wall height reaches only the floor above', () => {
    const d = generateDungeon({ seed: 42 });
    // Between stories: STORY_RISE (floor top → floor top)
    expect(wallHeightForStory(d, -1)).toBeCloseTo(STORY_RISE, 5);
    expect(wallHeightForStory(d, 0)).toBeCloseTo(STORY_RISE, 5);
    // Top story: parapet
    expect(wallHeightForStory(d, 1)).toBeCloseTo(PARAPET_H, 5);
  });

  it('jump-up landings (run-under or lower approach) have no upper walls', () => {
    let sawJump = false;
    for (const seed of [1, 7, 42, 99, 123, 256]) {
      const d = generateDungeon({ seed });
      const walls = collectWallEdges(d);
      for (const story of d.stories) {
        if (story === Math.min(...d.stories)) continue;
        const solidHi = buildSolidMap(d, story);
        // storyBelow via sorted
        const sorted = [...d.stories].sort((a, b) => a - b);
        const idx = sorted.indexOf(story);
        if (idx <= 0) continue;
        const below = sorted[idx - 1]!;
        const solidLo = buildSolidMap(d, below);

        for (const m of d.modules) {
          if (moduleStory(m) !== story) continue;
          for (let gz = m.z0; gz <= m.z1; gz++) {
            for (let gx = m.x0; gx <= m.x1; gx++) {
              if (!isJumpUpLanding(solidHi, solidLo, gx, gz)) continue;
              sawJump = true;
              const local = walls.find(
                (w) =>
                  !w.stacked &&
                  w.story === story &&
                  w.gx === gx &&
                  w.gz === gz
              );
              expect(local).toBeUndefined();
            }
          }
        }
      }
    }
    expect(sawJump).toBe(true);
  });

  it('stacked facade: lower owns continuous extrude when both exteriors align', () => {
    let sawStack = false;
    for (const seed of [1, 7, 42, 99, 123, 256, 777, 999]) {
      const d = generateDungeon({ seed });
      const walls = collectWallEdges(d);
      // Real stacked = multi-story continuous height on a face
      for (const w of walls) {
        if (!w.stacked) continue;
        sawStack = true;
        expect(w.height).toBeGreaterThan(STORY_RISE + FLOOR_H * 0.5);
      }
      // Suppressed vertical neighbors must not re-emit on the same face
      const { lowerOwns } = buildStackedFacadePlan(d);
      for (const k of lowerOwns) {
        const [hiStr, rest] = k.split(':');
        const hi = Number(hiStr);
        const [gx, gz, facing] = rest!.split(',').map(Number);
        const upperLocal = walls.find(
          (w) =>
            w.story === hi &&
            w.gx === gx &&
            w.gz === gz &&
            w.facing === facing
        );
        expect(upperLocal).toBeUndefined();
      }
    }
    expect(sawStack).toBe(true);
  });

  it('lower wall climbs all void levels until a floor (or top parapet)', () => {
    let sawMultiVoid = false;
    let sawSingleVoid = false;
    let sawPierceUpper = false;
    for (const seed of [1, 7, 42, 99, 123, 256, 777, 999, 1234]) {
      const d = generateDungeon({ seed, levels: 3 });
      const walls = collectWallEdges(d);
      const solidGround = buildSolidMap(d, 0);
      const solidUpper = buildSolidMap(d, 1);

      for (const w of walls) {
        if (w.story !== -1) continue;
        const g = solidGround.has(cellKey(w.gx, w.gz));
        const u = solidUpper.has(cellKey(w.gx, w.gz));
        if (!g && !u) {
          // Void on ground AND upper — full climb through both wall heights
          sawMultiVoid = true;
          const expected =
            wallHeightForStory(d, -1) +
            wallHeightForStory(d, 0) +
            wallHeightForStory(d, 1);
          expect(w.height).toBeCloseTo(expected, 5);
          expect(w.stacked).toBe(true);
        } else if (!g && u) {
          // Void ground, solid upper. If upper is also exterior on this face,
          // owner pierces upper wall band (full continuous). Else stop at floor.
          const upExt = !solidUpper.has(
            cellKey(
              w.gx + (w.facing === 1 ? 1 : w.facing === 3 ? -1 : 0),
              w.gz + (w.facing === 0 ? 1 : w.facing === 2 ? -1 : 0)
            )
          );
          if (upExt) {
            sawPierceUpper = true;
            const expected =
              wallHeightForStory(d, -1) +
              wallHeightForStory(d, 0) +
              wallHeightForStory(d, 1);
            expect(w.height).toBeCloseTo(expected, 5);
          } else {
            sawSingleVoid = true;
            const expected =
              wallHeightForStory(d, -1) + wallHeightForStory(d, 0);
            expect(w.height).toBeCloseTo(expected, 5);
          }
        }
      }
    }
    expect(sawMultiVoid || sawSingleVoid || sawPierceUpper).toBe(true);
  });

  it('jump-up open rims apply on every layer (not just top)', () => {
    let sawGround = false;
    let sawUpper = false;
    for (const seed of [1, 7, 42, 99, 123]) {
      const d = generateDungeon({ seed, levels: 3 });
      const walls = collectWallEdges(d);
      const sorted = [...d.stories].sort((a, b) => a - b);
      for (const story of sorted) {
        const idx = sorted.indexOf(story);
        if (idx <= 0) continue;
        const below = sorted[idx - 1]!;
        const solidHi = buildSolidMap(d, story);
        const solidLo = buildSolidMap(d, below);
        for (const m of d.modules) {
          if (moduleStory(m) !== story) continue;
          for (let gz = m.z0; gz <= m.z1; gz++) {
            for (let gx = m.x0; gx <= m.x1; gx++) {
              if (!isJumpUpLanding(solidHi, solidLo, gx, gz)) continue;
              const local = walls.find(
                (w) =>
                  !w.stacked &&
                  w.story === story &&
                  w.gx === gx &&
                  w.gz === gz
              );
              expect(local).toBeUndefined();
              if (story === 0) sawGround = true;
              if (story === 1) sawUpper = true;
            }
          }
        }
      }
    }
    expect(sawGround || sawUpper).toBe(true);
  });

  it('modules do not overlap within a story', () => {
    for (const seed of [1, 42, 99]) {
      const d = generateDungeon({ seed });
      for (const story of d.stories) {
        const cells = new Map<string, number>();
        for (const m of d.modules) {
          if (moduleStory(m) !== story) continue;
          if (m.kind === 'corridor' && m.name === 'cyclic_path') continue;
          for (let gz = m.z0; gz <= m.z1; gz++) {
            for (let gx = m.x0; gx <= m.x1; gx++) {
              const k = `${gx},${gz}`;
              // Corridors may overlap rooms? generator forbids place on occupied
              // All modules mark occupied — so no overlap
              expect(cells.has(k)).toBe(false);
              cells.set(k, m.id);
            }
          }
        }
      }
    }
  });

  it('planar growth links sockets', () => {
    const d = generatePlanarDungeon({ seed: 11 });
    const linked = d.connectors.filter((c) => !c.free);
    expect(linked.length).toBeGreaterThan(0);
  });

  it('emits beveled outer-corner joints where two walls meet', () => {
    const d = generateDungeon({ seed: 126637335 });
    const edges = collectWallEdges(d);
    const corners = collectWallCorners(edges);
    expect(corners.length).toBeGreaterThan(0);
    // Every corner has positive height and a valid corner id
    for (const c of corners) {
      expect(c.height).toBeGreaterThan(0.1);
      expect([0, 1, 2, 3]).toContain(c.corner);
    }
    // Seed from the screenshot should produce at least a few convex turns
    expect(corners.length).toBeGreaterThanOrEqual(4);
  });

  it('one wall per face column — vertical neighbors suppressed', () => {
    for (const seed of [42, 126637335, 7]) {
      const d = generateDungeon({ seed });
      const walls = collectWallEdges(d);
      const col = new Map<string, number>();
      for (const w of walls) {
        const k = `${w.gx},${w.gz},${w.facing}`;
        col.set(k, (col.get(k) ?? 0) + 1);
      }
      for (const [, n] of col) {
        expect(n).toBe(1);
      }
    }
  });

  it('computeBevel keeps mid silhouette and fits thin walls', () => {
    const floor = computeBevel(FLOOR_H, 1.2, 1.0, FLOOR_BEVEL);
    expect(floor.bevelEnabled).toBe(true);
    expect(floor.bevelOffset).toBeCloseTo(-floor.bevelSize, 5);
    expect(floor.depth + 2 * floor.bevelThickness).toBeCloseTo(FLOOR_H, 5);

    const wall = computeBevel(4, 1.2, WALL_T * 0.5, WALL_BEVEL);
    expect(wall.bevelEnabled).toBe(true);
    expect(wall.bevelSize).toBeLessThan(WALL_T * 0.5);
    expect(wall.bevelOffset).toBeCloseTo(-wall.bevelSize, 5);

    // Too thin to bevel cleanly
    const tiny = computeBevel(0.05, 0.02, 0.02, WALL_BEVEL);
    expect(tiny.bevelEnabled).toBe(false);
  });

  it('void exterior with no higher solid climbs full height', () => {
    const d = generateDungeon({ seed: 126637335, levels: 3 });
    const walls = collectWallEdges(d);
    const solidBy = new Map(
      ([-1, 0, 1] as const).map((s) => [s, buildSolidMap(d, s)] as const)
    );
    const full =
      wallHeightForStory(d, -1) +
      wallHeightForStory(d, 0) +
      wallHeightForStory(d, 1);
    let saw = false;
    for (const w of walls) {
      if (w.story !== -1) continue;
      const k = cellKey(w.gx, w.gz);
      if (solidBy.get(0)!.has(k) || solidBy.get(1)!.has(k)) continue;
      // no vertical solid neighbor above — full void climb
      expect(w.height).toBeCloseTo(full, 5);
      saw = true;
    }
    expect(saw).toBe(true);
  });
});
