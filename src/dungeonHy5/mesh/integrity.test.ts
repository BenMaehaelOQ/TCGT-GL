/**
 * Map integrity — void gate must keep walls; fat bury must not return.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { generateHy5Dungeon } from '../generate';
import { buildFloorDeck, deckEdgeTouchesVoid } from '../floorDeck';
import {
  COPLANAR_JOIN_M,
  CORRIDOR_Y_HW_SLACK,
  CORRIDOR_Y_INFLATE_M,
  CORRIDOR_Y_SAMPLE_HW,
  HY5_LOFT_WIDTH_SAMPLES,
  HY5_WALL_T,
  HY5_WORLD_SCALE,
  VOID_PROBE_M,
} from '../config';
import { corridorFloorYAt } from '../path';
import { buildHy5Walls } from './walls';
import { buildUnifiedHy5Mesh } from './build';
import { isCorridor, isOpen } from '../types';
import { buildHy5Floors } from './floors';
import { selectLiveWalls } from './liveWalls';
import { mergeGeometries } from './three';

function freeRunArcS(
  path: {
    stations: readonly {
      s: number;
      L: { x: number; z: number };
      R: { x: number; z: number };
    }[];
    gradeT0: number;
    gradeT1: number;
  },
  e: { ax: number; az: number; bx: number; bz: number }
): number {
  const mx = (e.ax + e.bx) * 0.5;
  const mz = (e.az + e.bz) * 0.5;
  let bestS = 0.5;
  let bestD = Infinity;
  for (let i = 0; i < path.stations.length - 1; i++) {
    const a = path.stations[i]!;
    const b = path.stations[i + 1]!;
    for (const side of ['L', 'R'] as const) {
      const A = side === 'L' ? a.L : a.R;
      const B = side === 'L' ? b.L : b.R;
      const dx = B.x - A.x;
      const dz = B.z - A.z;
      const L2 = dx * dx + dz * dz || 1;
      let t = ((mx - A.x) * dx + (mz - A.z) * dz) / L2;
      t = Math.max(0, Math.min(1, t));
      const dist = Math.hypot(mx - (A.x + dx * t), mz - (A.z + dz * t));
      if (dist < bestD) {
        bestD = dist;
        bestS = a.s + (b.s - a.s) * t;
      }
    }
  }
  return bestS;
}

describe('hy5 map integrity (void gate keeps walls)', () => {
  it('void contract is unitless hw + tight coplanar (not meters-as-slack)', () => {
    expect(CORRIDOR_Y_HW_SLACK).toBe(1);
    expect(CORRIDOR_Y_SAMPLE_HW).toBe(1);
    expect(CORRIDOR_Y_INFLATE_M).toBeCloseTo(0.06 * HY5_WORLD_SCALE, 5);
    // Coplanar is a ΔY band — tracks vertical scale, not plan
    expect(COPLANAR_JOIN_M).toBeCloseTo(0.22 * 1.25, 5);
    // Must not look like the old 1.08×scale meter-as-multiplier
    expect(CORRIDOR_Y_SAMPLE_HW).toBeLessThan(1.05);
  });

  it('visual walls are upright shells (no free-end cylinders, no 5u join)', () => {
    expect(HY5_LOFT_WIDTH_SAMPLES).toBe(7);
  });

  it('collision: floors+crowns for plant; rim slabs for lateral', () => {
    const d = generateHy5Dungeon(42, { levels: 3 });
    const deck = buildFloorDeck(d);
    const live = selectLiveWalls(d, deck);
    const floorParts = buildHy5Floors(THREE as never, d);
    const walls = buildHy5Walls(THREE as never, d, deck, live);
    const floorsMerged = mergeGeometries(THREE as never, floorParts, {
      weld: true,
      weldEps: 1e-3,
    });
    const wallsMerged = mergeGeometries(THREE as never, walls.geos, {
      weld: true,
      weldEps: 1e-3,
    });
    expect(floorsMerged).toBeTruthy();
    expect(wallsMerged).toBeTruthy();
    // Free-end plugs seal paper end faces for Trimesh lateral
    expect(walls.endcapPlugs.length).toBeGreaterThan(0);
    expect(walls.stats.endcaps).toBeGreaterThan(0);
    expect(walls.endcapPlugs.length).toBe(walls.stats.endcaps);
    expect(walls.collisionSlabs.length).toBeGreaterThan(100);
    expect(walls.collisionCrowns.length).toBeGreaterThan(50);

    const built = buildUnifiedHy5Mesh(d, THREE as never)!;
    const visF = floorsMerged!.getAttribute('position')!;
    const collF = built.collisionFloorMesh.geometry.getAttribute('position')!;
    const collW = built.collisionWallMesh.geometry.getAttribute('position')!;
    // Plant floors include parapet crowns → more verts than pad floors alone
    expect(collF.count).toBeGreaterThan(visF.count);
    expect(collW.count).toBeGreaterThan(100);
    expect(built.collisionTriCount).toBeGreaterThan(1000);
  });

  it('seed 42 live wall segment count is frozen (void/select must not drift)', () => {
    // Baseline after cut-off-lobe void fix (exterior-only bury). ±1 = regression.
    // Plan ×1.5 vs v0.35.1 shifts a few void-probe edge cases
    const SEED42_LIVE = 655;
    const d = generateHy5Dungeon(42, { levels: 3 });
    const walls = buildHy5Walls(THREE as never, d);
    expect(walls.stats.liveWalls).toBe(SEED42_LIVE);
    expect(walls.geos.length).toBe(SEED42_LIVE);
  });

  it('pad lobes cut off by corridor tails keep exterior walls', () => {
    // Corridor through a pad must not strip walls on the cut-off pocket rim.
    // Mid-on-ribbon bury + fat path.outline poly caused 0% wall on cut-offs.
    for (const seed of [7, 99, 123, 3635542151]) {
      const d = generateHy5Dungeon(seed, { levels: 3 });
      const deck = buildFloorDeck(d);
      const walls = buildHy5Walls(THREE as never, d, deck);
      const liveKeys = new Set(
        walls.live.walls
          .filter((w) => w.h >= 0.15)
          .map(
            (w) =>
              `${w.e.ownerId}:${w.e.ax.toFixed(2)},${w.e.az.toFixed(2)},${w.e.bx.toFixed(2)},${w.e.bz.toFixed(2)}`
          )
      );
      for (const room of d.rooms.filter(isOpen)) {
        if (room.outline.length < 3) continue;
        // Open edges with exterior void: must mostly live
        let extVoid = 0;
        let extLive = 0;
        for (const e of deck.edges) {
          if (e.ownerId !== room.id) continue;
          if (!deckEdgeTouchesVoid(e, deck.surfaces, VOID_PROBE_M, deck.paths))
            continue;
          extVoid++;
          const key = `${e.ownerId}:${e.ax.toFixed(2)},${e.az.toFixed(2)},${e.bx.toFixed(2)},${e.bz.toFixed(2)}`;
          if (liveKeys.has(key)) extLive++;
        }
        if (extVoid < 4) continue;
        expect(
          extLive / extVoid,
          `seed ${seed} room ${room.id} open exterior live ${extLive}/${extVoid}`
        ).toBeGreaterThan(0.85);
      }
    }
  });

  it('void-neighbor edges still become walls (seed 42)', () => {
    const d = generateHy5Dungeon(42, { levels: 3 });
    const deck = buildFloorDeck(d);
    let voidEdges = 0;
    let edgeLen = 0;
    for (const e of deck.edges) {
      edgeLen += Math.hypot(e.bx - e.ax, e.bz - e.az);
      if (deckEdgeTouchesVoid(e, deck.surfaces, VOID_PROBE_M, deck.paths)) {
        voidEdges++;
      }
    }
    const walls = buildHy5Walls(THREE as never, d, deck);
    // Doorway carve can drop a few; not half the void set
    expect(walls.stats.liveWalls).toBeGreaterThanOrEqual(voidEdges * 0.85);
    expect(walls.stats.liveWalls).toBeLessThanOrEqual(voidEdges + 5);
    expect(HY5_WALL_T).toBeCloseTo(1.875, 5); // 1.0 × HY5_XZ_SCALE
    expect(edgeLen).toBeGreaterThan(100);
    // Absolute floor — void+live must not both collapse under fat bury
    expect(voidEdges).toBeGreaterThan(450);
    expect(walls.stats.liveWalls).toBeGreaterThan(400);
  });

  it('corridor free-run rails mostly void (walls kept)', () => {
    for (const seed of [42, 1, 7, 99]) {
      const d = generateHy5Dungeon(seed, { levels: 3 });
      const deck = buildFloorDeck(d);
      let freeE = 0;
      let freeV = 0;
      for (const e of deck.edges) {
        const path = deck.paths.get(e.ownerId);
        if (!path) continue;
        const s = freeRunArcS(path, e);
        if (s < path.gradeT0 || s > path.gradeT1) continue;
        freeE++;
        if (deckEdgeTouchesVoid(e, deck.surfaces, VOID_PROBE_M, deck.paths)) {
          freeV++;
        }
      }
      expect(freeE, `seed ${seed} free-run edges`).toBeGreaterThan(20);
      expect(
        freeV / freeE,
        `seed ${seed} free-run void ${freeV}/${freeE}`
      ).toBeGreaterThan(0.88);
    }
  });

  it('open exterior (not on corridor ribbon) mostly walls', () => {
    for (const seed of [42, 1, 7, 99]) {
      const d = generateHy5Dungeon(seed, { levels: 3 });
      const deck = buildFloorDeck(d);
      let farE = 0;
      let farV = 0;
      for (const e of deck.edges) {
        const own = deck.surfaces.find((s) => s.id === e.ownerId);
        if (own?.kind !== 'open') continue;
        const mx = (e.ax + e.bx) * 0.5;
        const mz = (e.az + e.bz) * 0.5;
        const y = (e.y0 + e.y1) * 0.5;
        let onRibbon = false;
        for (const [id, path] of deck.paths) {
          if (id === e.ownerId) continue;
          const fy = corridorFloorYAt(
            path,
            mx,
            mz,
            CORRIDOR_Y_HW_SLACK,
            false,
            CORRIDOR_Y_INFLATE_M
          );
          if (fy != null && Math.abs(fy - y) < COPLANAR_JOIN_M) {
            onRibbon = true;
            break;
          }
        }
        if (onRibbon) continue; // real mouth — no wall by design
        farE++;
        if (deckEdgeTouchesVoid(e, deck.surfaces, VOID_PROBE_M, deck.paths)) {
          farV++;
        }
      }
      expect(farE, `seed ${seed} exterior open edges`).toBeGreaterThan(40);
      // Organic pad-pad joins still bury some; fat bury used to wreck these
      expect(
        farV / farE,
        `seed ${seed} exterior open void ${farV}/${farE}`
      ).toBeGreaterThan(0.6);
    }
  });

  it('corridor paths keep full station runs (no loft clip in mesh)', () => {
    const d = generateHy5Dungeon(42, { levels: 3 });
    for (const c of d.rooms.filter(isCorridor)) {
      const path = d.paths?.get(c.id);
      expect(path).toBeTruthy();
      expect(path!.stations.length).toBeGreaterThanOrEqual(4);
      expect(path!.gradeT0).toBeGreaterThan(0.02);
      expect(path!.gradeT1).toBeLessThan(0.98);
    }
  });

  it('unified mesh builds visual + slab collision twin', () => {
    const d = generateHy5Dungeon(42, { levels: 3 });
    const mesh = buildUnifiedHy5Mesh(d, THREE as never);
    expect(mesh).not.toBeNull();
    expect(mesh!.triCount).toBeGreaterThan(4_000);
    expect(mesh!.wallStats.liveWalls).toBeGreaterThan(100);
    expect(mesh!.collisionMesh).toBeTruthy();
    expect(mesh!.collisionFloorMesh).toBeTruthy();
    expect(mesh!.collisionWallMesh).toBeTruthy();
    expect(mesh!.collisionTriCount).toBeGreaterThan(1_000);
    expect(mesh!.wallStats.liveWalls).toBeGreaterThan(400);
  });
});
