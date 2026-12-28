import { describe, expect, it } from 'vitest';
import { generateDungeon } from './DungeonGenerator';
import {
  CELL_SIZE,
  GRID_H,
  GRID_W,
  HALF_D,
  HALF_W,
  STORY_RISE,
  Tile,
  cellIndex,
  isWalkableTile,
  type DungeonMap,
  type TileId,
} from './dungeonTypes';
import {
  appendWalkPadFloorToShell,
  cellPadYs,
  padCornerPlaneY,
} from './shellFloorPads';
import { SLOPE_STEP_MAX } from './dungeonTypes';
import { sampleHeightField } from './floorHeightField';
import { makeShellBucket } from './shellMesh';
import { extrudeAlongWallFreePlan } from './shellPaths';
import { JOIN_RUN } from './shellJoin';
import { buildContinuousFloor } from './arenaFloorMesh';
import { getMapPalette } from './mapPalette';

function toyMap(walk: Array<[number, number, number]>): DungeonMap {
  const n = GRID_W * GRID_H;
  const tiles = new Uint8Array(n).fill(Tile.Void);
  const floorHeights = new Float32Array(n);
  for (const [gx, gz, h] of walk) {
    tiles[cellIndex(gx, gz)] = Tile.Room;
    floorHeights[cellIndex(gx, gz)] = h;
  }
  for (const [gx, gz, h] of walk) {
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const i = cellIndex(gx + dx, gz + dz);
      if (tiles[i] === Tile.Void) {
        tiles[i] = Tile.Wall;
        floorHeights[i] = h;
      }
    }
  }
  return {
    seed: 1,
    width: GRID_W,
    height: GRID_H,
    tiles,
    floorHeights,
    rooms: [],
    waterCenter: { x: 0, y: 0, z: 0 },
    fireCenter: { x: 0, y: 0, z: 0 },
    playerSpawn: { x: 0, y: 0, z: 0 },
    opponentSpawn: { x: 0, y: 0, z: 0 },
    playerFacing: 0,
    opponentFacing: 0,
    ritualSites: [],
    walkableCount: walk.length,
    storyCount: 1,
    storyRise: STORY_RISE,
    connectors: [],
  };
}

function pointInTri(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number
): boolean {
  const v0x = cx - ax,
    v0z = cz - az;
  const v1x = bx - ax,
    v1z = bz - az;
  const v2x = px - ax,
    v2z = pz - az;
  const dot00 = v0x * v0x + v0z * v0z;
  const dot01 = v0x * v1x + v0z * v1z;
  const dot02 = v0x * v2x + v0z * v2z;
  const dot11 = v1x * v1x + v1z * v1z;
  const dot12 = v1x * v2x + v1z * v2z;
  const inv = 1 / Math.max(1e-18, dot00 * dot11 - dot01 * dot01);
  const u = (dot11 * dot02 - dot01 * dot12) * inv;
  const v = (dot00 * dot12 - dot01 * dot02) * inv;
  return u >= -1e-4 && v >= -1e-4 && u + v <= 1 + 1e-4;
}

describe('shellFloorPads welded walk pads', () => {
  it('fills the whole cell (pad spans full cell size)', () => {
    const walk: Array<[number, number, number]> = [];
    for (let gz = 10; gz <= 14; gz++) {
      for (let gx = 10; gx <= 14; gx++) walk.push([gx, gz, 0]);
    }
    const d = toyMap(walk);
    const bucket = makeShellBucket();
    appendWalkPadFloorToShell(d, bucket);
    const pos = bucket.positions;
    const x0 = -HALF_W + 12 * CELL_SIZE;
    const x1 = x0 + CELL_SIZE;
    const z0 = -HALF_D + 12 * CELL_SIZE;
    const z1 = z0 + CELL_SIZE;
    let minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity;
    let n = 0;
    for (let i = 0; i < pos.length; i += 3) {
      const x = pos[i]!;
      const z = pos[i + 2]!;
      if (x < x0 - 0.02 || x > x1 + 0.02 || z < z0 - 0.02 || z > z1 + 0.02) {
        continue;
      }
      n++;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
    expect(n).toBeGreaterThanOrEqual(4);
    expect(maxX - minX).toBeGreaterThan(CELL_SIZE * 0.95);
    expect(maxZ - minZ).toBeGreaterThan(CELL_SIZE * 0.95);
  });

  it('continuous slope neighbors share exact corner Y (no protruding T-junction)', () => {
    // Soft height gradient within walk step budget
    const step = SLOPE_STEP_MAX * 0.4;
    const walk: Array<[number, number, number]> = [];
    for (let i = 0; i < 6; i++) {
      walk.push([10 + i, 12, i * step]);
      walk.push([10 + i, 13, i * step + step * 0.2]);
    }
    const d = toyMap(walk);
    let checked = 0;
    for (let i = 0; i < 5; i++) {
      const gx = 10 + i;
      const a = cellPadYs(d, gx, 12);
      const b = cellPadYs(d, gx + 1, 12);
      expect(a).toBeTruthy();
      expect(b).toBeTruthy();
      // Shared east edge of a = west edge of b
      expect(a!.y10).toBeCloseTo(b!.y00, 5);
      expect(a!.y11).toBeCloseTo(b!.y01, 5);
      checked += 2;
    }
    expect(checked).toBe(10);

    // Gen seeds: continuous walk neighbors must match (was pick()-guard mismatch)
    for (const seed of [42, 1, 7]) {
      const g = generateDungeon(seed);
      let mismatch = 0;
      let cont = 0;
      for (let gz = 1; gz < g.height - 1; gz++) {
        for (let gx = 1; gx < g.width - 1; gx++) {
          if (!isWalkableTile(g.tiles[cellIndex(gx, gz)] as TileId)) continue;
          if (!isWalkableTile(g.tiles[cellIndex(gx + 1, gz)] as TileId)) {
            continue;
          }
          const ha = g.floorHeights[cellIndex(gx, gz)] ?? 0;
          const hb = g.floorHeights[cellIndex(gx + 1, gz)] ?? 0;
          if (Math.abs(ha - hb) > SLOPE_STEP_MAX + 1e-4) continue; // freefall
          const a = cellPadYs(g, gx, gz);
          const b = cellPadYs(g, gx + 1, gz);
          if (!a || !b) continue;
          cont++;
          if (
            Math.abs(a.y10 - b.y00) > 1e-4 ||
            Math.abs(a.y11 - b.y01) > 1e-4
          ) {
            mismatch++;
          }
        }
      }
      expect(cont).toBeGreaterThan(50);
      expect(mismatch).toBe(0);
    }
  });

  it('total mesh integrity: pad corners ≡ heightfield on continuous slopes (zero lifted lips)', () => {
    // Soft ramp — pad mesh corners must equal sampleHeightField (apron B source)
    const step = SLOPE_STEP_MAX * 0.35;
    const walk: Array<[number, number, number]> = [];
    for (let i = 0; i < 8; i++) {
      for (let j = 0; j < 4; j++) {
        walk.push([10 + i, 10 + j, i * step + j * step * 0.15]);
      }
    }
    const d = toyMap(walk);
    let checked = 0;
    let mism = 0;
    let maxDy = 0;
    for (let i = 0; i < 7; i++) {
      for (let j = 0; j < 3; j++) {
        const gx = 10 + i;
        const gz = 10 + j;
        const ys = cellPadYs(d, gx, gz);
        expect(ys).toBeTruthy();
        const x0 = -HALF_W + gx * CELL_SIZE;
        const z0 = -HALF_D + gz * CELL_SIZE;
        const corners: Array<[number, number, number]> = [
          [x0, ys!.y00, z0],
          [x0 + CELL_SIZE, ys!.y10, z0],
          [x0 + CELL_SIZE, ys!.y11, z0 + CELL_SIZE],
          [x0, ys!.y01, z0 + CELL_SIZE],
        ];
        for (const [x, y, z] of corners) {
          const h = sampleHeightField(d, x, z);
          expect(h).not.toBeNull();
          checked++;
          const dy = Math.abs(h! - y);
          if (dy > 1e-5) {
            mism++;
            maxDy = Math.max(maxDy, dy);
          }
        }
      }
    }
    expect(checked).toBe(7 * 3 * 4);
    expect(mism).toBe(0);
    expect(maxDy).toBe(0);

    // Gen seeds: interior of continuous (non-freefall) cells — pad bilinear
    // matches sampleHeightField (exact grid lines can land in a freefall
    // neighbor cell; product integrity is the shared meshCornerY surface).
    const eps = CELL_SIZE * 1e-4;
    for (const seed of [42, 1, 7, 99]) {
      const g = generateDungeon(seed);
      let cont = 0;
      let dual = 0;
      for (let gz = 1; gz < g.height - 1; gz++) {
        for (let gx = 1; gx < g.width - 1; gx++) {
          if (!isWalkableTile(g.tiles[cellIndex(gx, gz)] as TileId)) continue;
          const ha = g.floorHeights[cellIndex(gx, gz)] ?? 0;
          // Skip freefall-adjacent (ortho + diagonal) — disc / story seams
          let nearFall = false;
          for (const [dx, dz] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
            [1, 1],
            [1, -1],
            [-1, 1],
            [-1, -1],
          ] as const) {
            if (
              !isWalkableTile(g.tiles[cellIndex(gx + dx, gz + dz)] as TileId)
            ) {
              continue;
            }
            const hb = g.floorHeights[cellIndex(gx + dx, gz + dz)] ?? 0;
            if (Math.abs(hb - ha) > SLOPE_STEP_MAX + 1e-4) nearFall = true;
          }
          if (nearFall) continue;

          const ys = cellPadYs(g, gx, gz);
          if (!ys) continue;
          const x0 = -HALF_W + gx * CELL_SIZE;
          const z0 = -HALF_D + gz * CELL_SIZE;
          // Sample just inside the cell so floor() stays on this panel
          const probes: Array<[number, number, number]> = [
            [x0 + eps, ys.y00, z0 + eps],
            [x0 + CELL_SIZE - eps, ys.y10, z0 + eps],
            [x0 + CELL_SIZE - eps, ys.y11, z0 + CELL_SIZE - eps],
            [x0 + eps, ys.y01, z0 + CELL_SIZE - eps],
          ];
          // Bilinear of pad corners at each probe (tx,tz near 0/1)
          for (const [x, , z] of probes) {
            const tx = (x - x0) / CELL_SIZE;
            const tz = (z - z0) / CELL_SIZE;
            const y0 = ys.y00 * (1 - tx) + ys.y10 * tx;
            const y1 = ys.y01 * (1 - tx) + ys.y11 * tx;
            const yPad = y0 * (1 - tz) + y1 * tz;
            const h = sampleHeightField(g, x, z);
            if (h == null) continue;
            cont++;
            if (Math.abs(h - yPad) > 1e-4) dual++;
          }
        }
      }
      expect(cont).toBeGreaterThan(200);
      expect(dual).toBe(0);
    }
  });

  it('shell lip on slopes: B exact weld + full apron ribbon (no mid holes)', () => {
    // Ramp against a wall lip
    const step = SLOPE_STEP_MAX * 0.4;
    const walk: Array<[number, number, number]> = [];
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 5; j++) {
        walk.push([10 + i, 10 + j, i * step]);
      }
    }
    const d = toyMap(walk);
    const wall = makeShellBucket();
    extrudeAlongWallFreePlan(d, { wall, cliff: makeShellBucket() });
    const afterApron = (wall.positions.length / 3) | 0;
    appendWalkPadFloorToShell(d, wall);
    const pos = wall.positions;
    const skirtB = wall.skirtB;
    expect(skirtB && skirtB.length >= 3).toBe(true);

    // Every B is an exact mesh vert
    let exact = 0;
    for (let s = 0; s < skirtB!.length; s += 3) {
      const bx = skirtB![s]!,
        by = skirtB![s + 1]!,
        bz = skirtB![s + 2]!;
      let best = Infinity;
      for (let i = 0; i < pos.length; i += 3) {
        best = Math.min(
          best,
          Math.hypot(pos[i]! - bx, pos[i + 1]! - by, pos[i + 2]! - bz)
        );
      }
      if (best <= 1e-9) exact++;
    }
    expect(exact).toBe((skirtB!.length / 3) | 0);

    // Pad-only verts: against **nearest** B only (along a sloping lip, mid-edge
    // Y is a lerp — comparing every B falsely flags continuous ramps).
    let padFloat = 0;
    let maxPadFloat = 0;
    for (let i = afterApron; i < pos.length / 3; i++) {
      const x = pos[i * 3]!,
        y = pos[i * 3 + 1]!,
        z = pos[i * 3 + 2]!;
      let bestD = 0.05;
      let bestY = y;
      let best3 = Infinity;
      for (let s = 0; s < skirtB!.length; s += 3) {
        const bx = skirtB![s]!,
          by = skirtB![s + 1]!,
          bz = skirtB![s + 2]!;
        const d3 = Math.hypot(x - bx, y - by, z - bz);
        if (d3 < best3) best3 = d3;
        const dPlan = Math.hypot(x - bx, z - bz);
        if (dPlan < bestD) {
          bestD = dPlan;
          bestY = by;
        }
      }
      if (best3 <= 1e-9) continue; // exact weld
      if (bestD >= 0.05) continue;
      const dY = Math.abs(y - bestY);
      if (dY > 1e-6 && dY < 0.15) {
        padFloat++;
        maxPadFloat = Math.max(maxPadFloat, dY);
      }
    }
    expect(padFloat).toBe(0);
    expect(maxPadFloat).toBe(0);

    // Gen seeds: pad vs nearest B — no ≥2mm dual surface in the lip zone
    for (const seed of [42, 1, 7, 99]) {
      const g = generateDungeon(seed);
      const w = makeShellBucket();
      extrudeAlongWallFreePlan(g, { wall: w, cliff: makeShellBucket() });
      const apronN = (w.positions.length / 3) | 0;
      appendWalkPadFloorToShell(g, w);
      const p = w.positions;
      const sb = w.skirtB ?? [];
      let floats = 0;
      let maxF = 0;
      for (let i = apronN; i < p.length / 3; i++) {
        const x = p[i * 3]!,
          y = p[i * 3 + 1]!,
          z = p[i * 3 + 2]!;
        let bestD = 0.05;
        let bestY = y;
        let best3 = Infinity;
        for (let s = 0; s < sb.length; s += 3) {
          const bx = sb[s]!,
            by = sb[s + 1]!,
            bz = sb[s + 2]!;
          const d3 = Math.hypot(x - bx, y - by, z - bz);
          if (d3 < best3) best3 = d3;
          const dPlan = Math.hypot(x - bx, z - bz);
          if (dPlan < bestD) {
            bestD = dPlan;
            bestY = by;
          }
        }
        if (best3 <= 1e-9 || bestD >= 0.05) continue;
        const dY = Math.abs(y - bestY);
        if (dY >= 0.002 && dY < 0.2) {
          floats++;
          maxF = Math.max(maxF, dY);
        }
      }
      expect(floats).toBe(0);
      expect(maxF).toBe(0);
    }
  });

  it('high pad pure plane does not dig toward freefall (cliff top)', () => {
    const d = toyMap([
      [10, 10, 0],
      [11, 10, STORY_RISE],
      [12, 10, STORY_RISE],
      [11, 11, STORY_RISE],
      [12, 11, STORY_RISE],
    ]);
    const y = padCornerPlaneY(d, 11, 10, 0, 0);
    expect(y).toBeCloseTo(STORY_RISE, 5);

    const bucket = makeShellBucket();
    appendWalkPadFloorToShell(d, bucket);
    // High cell AABB corners must stay on the high plane (no dig to freefall)
    const x0 = -HALF_W + 11 * CELL_SIZE;
    const x1 = x0 + CELL_SIZE;
    const z0 = -HALF_D + 10 * CELL_SIZE;
    const z1 = z0 + CELL_SIZE;
    const pos = bucket.positions;
    let highCorners = 0;
    let minY = Infinity;
    for (let i = 0; i < pos.length; i += 3) {
      const x = pos[i]!,
        vy = pos[i + 1]!,
        z = pos[i + 2]!;
      const onCorner =
        (Math.abs(x - x0) < 1e-6 || Math.abs(x - x1) < 1e-6) &&
        (Math.abs(z - z0) < 1e-6 || Math.abs(z - z1) < 1e-6);
      if (!onCorner) continue;
      if (vy < STORY_RISE * 0.5) continue;
      highCorners++;
      minY = Math.min(minY, vy);
    }
    expect(highCorners).toBeGreaterThan(0);
    expect(minY).toBeGreaterThan(STORY_RISE - 0.05);
  });

  it('covers walk cell centers on a flat room', () => {
    const walk: Array<[number, number, number]> = [];
    for (let gz = 10; gz <= 14; gz++) {
      for (let gx = 10; gx <= 14; gx++) walk.push([gx, gz, 0]);
    }
    const d = toyMap(walk);
    const bucket = makeShellBucket();
    appendWalkPadFloorToShell(d, bucket);
    const pos = bucket.positions;
    const idx = bucket.indices;
    let covered = 0;
    for (const [gx, gz] of walk) {
      const cx = -HALF_W + (gx + 0.5) * CELL_SIZE;
      const cz = -HALF_D + (gz + 0.5) * CELL_SIZE;
      for (let t = 0; t < idx.length; t += 3) {
        const i0 = idx[t]! * 3,
          i1 = idx[t + 1]! * 3,
          i2 = idx[t + 2]! * 3;
        if (
          pointInTri(
            cx,
            cz,
            pos[i0]!,
            pos[i0 + 2]!,
            pos[i1]!,
            pos[i1 + 2]!,
            pos[i2]!,
            pos[i2 + 2]!
          )
        ) {
          covered++;
          break;
        }
      }
    }
    expect(covered).toBe(walk.length);
  });

  it('pads land on same wall bucket as skirts (shell path)', () => {
    const d = generateDungeon(42);
    const wall = makeShellBucket();
    const cliff = makeShellBucket();
    extrudeAlongWallFreePlan(d, { wall, cliff });
    const skirtTris = wall.indices.length / 3;
    const padTris = appendWalkPadFloorToShell(d, wall);
    expect(padTris).toBeGreaterThan(d.walkableCount);
    expect(wall.indices.length / 3).toBe(skirtTris + padTris);
    expect(cliff.indices.length).toBeGreaterThan(0);
  });

  it('edge pad corners snap near curtain B (lip weld zone)', () => {
    const walk: Array<[number, number, number]> = [];
    for (let gz = 10; gz <= 13; gz++) {
      for (let gx = 10; gx <= 13; gx++) walk.push([gx, gz, 0]);
    }
    const d = toyMap(walk);
    const wall = makeShellBucket();
    extrudeAlongWallFreePlan(d, { wall, cliff: makeShellBucket() });
    appendWalkPadFloorToShell(d, wall);

    // Use extruded skirtB catalog (mesh truth), not a second free-plan rebuild —
    // collectFloorBRings re-samples and can drift after finalize (review #8 dual path).
    const skirtB = wall.skirtB;
    expect(skirtB && skirtB.length >= 3).toBe(true);
    let nearB = 0;
    const pos = wall.positions;
    for (let i = 0; i < pos.length; i += 3) {
      const x = pos[i]!;
      const z = pos[i + 2]!;
      for (let s = 0; s < skirtB!.length; s += 3) {
        if (Math.hypot(skirtB![s]! - x, skirtB![s + 2]! - z) < JOIN_RUN * 0.15) {
          nearB++;
          break;
        }
      }
      if (nearB) break;
    }
    expect(nearB).toBeGreaterThan(0);
  });

  it('every skirtB has exact mesh vert; no pad float near B', () => {
    const walk: Array<[number, number, number]> = [];
    for (let gz = 10; gz <= 14; gz++) {
      for (let gx = 10; gx <= 14; gx++) walk.push([gx, gz, 0]);
    }
    const d = toyMap(walk);
    const wall = makeShellBucket();
    extrudeAlongWallFreePlan(d, { wall, cliff: makeShellBucket() });
    expect(wall.skirtB && wall.skirtB.length >= 3).toBe(true);
    const before = wall.positions.length;
    appendWalkPadFloorToShell(d, wall);
    const pos = wall.positions;
    const N = pos.length / 3;
    const skirtB = wall.skirtB!;

    // 1) Every apron B is an exact mesh vertex (weld identity)
    let bExact = 0;
    let bFloat = 0;
    let maxBFloat = 0;
    for (let s = 0; s < skirtB.length; s += 3) {
      const bx = skirtB[s]!,
        by = skirtB[s + 1]!,
        bz = skirtB[s + 2]!;
      let best = Infinity;
      for (let i = 0; i < N; i++) {
        const dist = Math.hypot(
          pos[i * 3]! - bx,
          pos[i * 3 + 1]! - by,
          pos[i * 3 + 2]! - bz
        );
        if (dist < best) best = dist;
      }
      if (best <= 1e-9) bExact++;
      else {
        bFloat++;
        maxBFloat = Math.max(maxBFloat, best);
      }
    }
    expect(bExact).toBe((skirtB.length / 3) | 0);
    expect(bFloat).toBe(0);

    // 2) New pad verts must not float 1mm–5cm off a skirt B in Y while
    //    nearly co-located in plan (second surface). Gap-fill edge verts
    //    may sit near B in plan at the pad edge — that's intentional.
    let nearFloat = 0;
    for (let i = before / 3; i < N; i++) {
      const x = pos[i * 3]!;
      const y = pos[i * 3 + 1]!;
      const z = pos[i * 3 + 2]!;
      for (let s = 0; s < skirtB.length; s += 3) {
        const dPlan = Math.hypot(skirtB[s]! - x, skirtB[s + 2]! - z);
        const dY = Math.abs(skirtB[s + 1]! - y);
        if (dPlan < 0.02 && dY > 1e-9 && dY < 0.05) nearFloat++;
      }
    }
    expect(nearFloat).toBe(0);
  });

  it('single floor layer + skirt B catalog recorded', () => {
    const d = generateDungeon(42);
    const wall = makeShellBucket();
    extrudeAlongWallFreePlan(d, { wall, cliff: makeShellBucket() });
    const padTris = appendWalkPadFloorToShell(d, wall);
    // ~2 tris/cell + lip segment strips (not densify lattice)
    expect(padTris / d.walkableCount).toBeLessThan(6.0);
    expect(padTris / d.walkableCount).toBeGreaterThan(1.5);
    expect((wall.skirtB?.length ?? 0) / 3).toBeGreaterThan(10);
  });

  it('single floor layer: no densify stack (AABB + border fans only)', () => {
    const walk: Array<[number, number, number]> = [];
    for (let gz = 10; gz <= 14; gz++) {
      for (let gx = 10; gx <= 14; gx++) walk.push([gx, gz, 0]);
    }
    const d = toyMap(walk);
    const bucket = makeShellBucket();
    const padTris = appendWalkPadFloorToShell(d, bucket);
    // Interior AABB (2) + border center-fans (≤4 without B) — not densify
    expect(padTris).toBeGreaterThanOrEqual(walk.length * 2 - 4);
    expect(padTris).toBeLessThanOrEqual(walk.length * 4 + 4);
  });

  it('no square walk holes: 5×5 samples per cell stay under pad', () => {
    const d = generateDungeon(42);
    const wall = makeShellBucket();
    extrudeAlongWallFreePlan(d, { wall, cliff: makeShellBucket() });
    const padIdx0 = wall.indices.length;
    appendWalkPadFloorToShell(d, wall);
    const pos = wall.positions;
    const idx = wall.indices;
    let total = 0;
    let miss = 0;
    for (let gz = 0; gz < d.height; gz++) {
      for (let gx = 0; gx < d.width; gx++) {
        if (!isWalkableTile(d.tiles[cellIndex(gx, gz)] as TileId)) continue;
        const x0 = -HALF_W + gx * CELL_SIZE;
        const z0 = -HALF_D + gz * CELL_SIZE;
        for (let iz = 0; iz <= 4; iz++) {
          for (let ix = 0; ix <= 4; ix++) {
            const x = x0 + (ix / 4) * CELL_SIZE;
            const z = z0 + (iz / 4) * CELL_SIZE;
            total++;
            let ok = false;
            for (let t = padIdx0; t < idx.length; t += 3) {
              const i0 = idx[t]! * 3,
                i1 = idx[t + 1]! * 3,
                i2 = idx[t + 2]! * 3;
              if (
                pointInTri(
                  x,
                  z,
                  pos[i0]!,
                  pos[i0 + 2]!,
                  pos[i1]!,
                  pos[i1 + 2]!,
                  pos[i2]!,
                  pos[i2 + 2]!
                )
              ) {
                ok = true;
                break;
              }
            }
            if (!ok) miss++;
          }
        }
      }
    }
    expect(total).toBeGreaterThan(1000);
    // Outward seats + AABB fallback: no square walk holes
    expect(miss).toBe(0);
  });

  it('most skirtB are exact pad-tri verts (lip join)', () => {
    const d = generateDungeon(42);
    const wall = makeShellBucket();
    extrudeAlongWallFreePlan(d, { wall, cliff: makeShellBucket() });
    const padIdx0 = wall.indices.length;
    appendWalkPadFloorToShell(d, wall);
    const pos = wall.positions;
    const idx = wall.indices;
    const skirtB = wall.skirtB!;
    let exact = 0;
    const n = (skirtB.length / 3) | 0;
    for (let s = 0; s < skirtB.length; s += 3) {
      const bx = skirtB[s]!,
        by = skirtB[s + 1]!,
        bz = skirtB[s + 2]!;
      for (let t = padIdx0; t < idx.length; t += 3) {
        const i0 = idx[t]! * 3,
          i1 = idx[t + 1]! * 3,
          i2 = idx[t + 2]! * 3;
        const hit =
          Math.hypot(pos[i0]! - bx, pos[i0 + 1]! - by, pos[i0 + 2]! - bz) <=
            1e-9 ||
          Math.hypot(pos[i1]! - bx, pos[i1 + 1]! - by, pos[i1 + 2]! - bz) <=
            1e-9 ||
          Math.hypot(pos[i2]! - bx, pos[i2 + 1]! - by, pos[i2 + 2]! - bz) <=
            1e-9;
        if (hit) {
          exact++;
          break;
        }
      }
    }
    // Vast majority of lip B welded into floor tris (was ~6% with AABB-only)
    expect(exact / n).toBeGreaterThan(0.9);
  });

  it('extension→floor: samples from each B toward nearest walk cell are under pad', () => {
    // Catches chunk-shaped voids between freeform B and square cell edges
    // that pure walk-cell grids miss.
    const d = generateDungeon(342450542);
    const wall = makeShellBucket();
    extrudeAlongWallFreePlan(d, { wall, cliff: makeShellBucket() });
    const padIdx0 = wall.indices.length;
    appendWalkPadFloorToShell(d, wall);
    const pos = wall.positions;
    const idx = wall.indices;
    const skirtB = wall.skirtB!;
    expect(skirtB.length).toBeGreaterThan(30);

    const underPad = (x: number, z: number) => {
      for (let t = padIdx0; t < idx.length; t += 3) {
        const i0 = idx[t]! * 3,
          i1 = idx[t + 1]! * 3,
          i2 = idx[t + 2]! * 3;
        if (
          pointInTri(
            x,
            z,
            pos[i0]!,
            pos[i0 + 2]!,
            pos[i1]!,
            pos[i1 + 2]!,
            pos[i2]!,
            pos[i2 + 2]!
          )
        ) {
          return true;
        }
      }
      return false;
    };

    let open = 0;
    let samples = 0;
    for (let s = 0; s < skirtB.length; s += 3) {
      const bx = skirtB[s]!,
        by = skirtB[s + 1]!,
        bz = skirtB[s + 2]!;
      // Nearest walk cell center
      let bestGx = -1,
        bestGz = -1,
        bestD = Infinity;
      for (let gz = 0; gz < d.height; gz++) {
        for (let gx = 0; gx < d.width; gx++) {
          if (!isWalkableTile(d.tiles[cellIndex(gx, gz)] as TileId)) continue;
          const cx = -HALF_W + (gx + 0.5) * CELL_SIZE;
          const cz = -HALF_D + (gz + 0.5) * CELL_SIZE;
          const h = d.floorHeights[cellIndex(gx, gz)] ?? 0;
          if (Math.abs(h - by) > 2) continue;
          const dd = Math.hypot(cx - bx, cz - bz);
          if (dd < bestD) {
            bestD = dd;
            bestGx = gx;
            bestGz = gz;
          }
        }
      }
      if (bestGx < 0 || bestD > CELL_SIZE * Math.SQRT2 + 0.5) continue;
      const cx = -HALF_W + (bestGx + 0.5) * CELL_SIZE;
      const cz = -HALF_D + (bestGz + 0.5) * CELL_SIZE;
      // 4 samples along B → cell center (the extension strip)
      for (let k = 0; k <= 4; k++) {
        const t = k / 4;
        const x = bx + (cx - bx) * t;
        const z = bz + (cz - bz) * t;
        samples++;
        if (!underPad(x, z)) open++;
      }
    }
    expect(samples).toBeGreaterThan(100);
    // Skirt-first band + snaps: allow tiny FP/edge noise only
    expect(open / samples).toBeLessThan(0.005);
  });

  it('every skirtB has floor within one chunk diagonal', async () => {
    const { CHUNK_DIAG } = await import('./shellFloorPads');
    const d = generateDungeon(42);
    const wall = makeShellBucket();
    extrudeAlongWallFreePlan(d, { wall, cliff: makeShellBucket() });
    const padIdx0 = wall.indices.length;
    appendWalkPadFloorToShell(d, wall);
    const pos = wall.positions;
    const idx = wall.indices;
    const skirtB = wall.skirtB!;
    expect(skirtB.length).toBeGreaterThan(30);

    const distToSeg = (
      px: number,
      pz: number,
      ax: number,
      az: number,
      bx: number,
      bz: number
    ) => {
      const dx = bx - ax,
        dz = bz - az,
        l2 = dx * dx + dz * dz;
      if (l2 < 1e-18) return Math.hypot(px - ax, pz - az);
      let t = ((px - ax) * dx + (pz - az) * dz) / l2;
      t = Math.max(0, Math.min(1, t));
      return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
    };

    let far = 0;
    for (let s = 0; s < skirtB.length; s += 3) {
      const bx = skirtB[s]!,
        by = skirtB[s + 1]!,
        bz = skirtB[s + 2]!;
      let best = Infinity;
      let covered = false;
      for (let t = padIdx0; t < idx.length; t += 3) {
        const i0 = idx[t]! * 3,
          i1 = idx[t + 1]! * 3,
          i2 = idx[t + 2]! * 3;
        const ax = pos[i0]!,
          ay = pos[i0 + 1]!,
          az = pos[i0 + 2]!;
        const px = pos[i1]!,
          py = pos[i1 + 1]!,
          pz = pos[i1 + 2]!;
        const cx = pos[i2]!,
          cy = pos[i2 + 1]!,
          cz = pos[i2 + 2]!;
        const e1x = px - ax,
          e1y = py - ay,
          e1z = pz - az;
        const e2x = cx - ax,
          e2y = cy - ay,
          e2z = cz - az;
        const cny = e1z * e2x - e1x * e2z;
        const cnx = e1y * e2z - e1z * e2y;
        const cnz = e1x * e2y - e1y * e2x;
        const nl = Math.hypot(cnx, cny, cnz) || 1;
        if (Math.abs(cny / nl) < 0.35) continue;
        best = Math.min(
          best,
          distToSeg(bx, bz, ax, az, px, pz),
          distToSeg(bx, bz, px, pz, cx, cz),
          distToSeg(bx, bz, cx, cz, ax, az)
        );
        if (
          pointInTri(bx, bz, ax, az, px, pz, cx, cz) &&
          Math.abs((ay + py + cy) / 3 - by) < 2
        ) {
          covered = true;
          break;
        }
      }
      if (!covered && best > CHUNK_DIAG) far++;
    }
    expect(far).toBe(0);
  });

  it('lip reach is ≥ one chunk diagonal', async () => {
    const { CHUNK_DIAG } = await import('./shellFloorPads');
    expect(CHUNK_DIAG).toBeCloseTo(CELL_SIZE * Math.SQRT2, 5);
  });

  it('seed 42: ≥98% walk centers under shell pad tris', () => {
    const d = generateDungeon(42);
    const wall = makeShellBucket();
    extrudeAlongWallFreePlan(d, { wall, cliff: makeShellBucket() });
    const padIdx0 = wall.indices.length;
    appendWalkPadFloorToShell(d, wall);
    const pos = wall.positions;
    const idx = wall.indices;
    let walk = 0;
    let covered = 0;
    for (let gz = 0; gz < d.height; gz++) {
      for (let gx = 0; gx < d.width; gx++) {
        if (!isWalkableTile(d.tiles[cellIndex(gx, gz)] as TileId)) continue;
        walk++;
        const cx = -HALF_W + (gx + 0.5) * CELL_SIZE;
        const cz = -HALF_D + (gz + 0.5) * CELL_SIZE;
        for (let t = padIdx0; t < idx.length; t += 3) {
          const i0 = idx[t]! * 3,
            i1 = idx[t + 1]! * 3,
            i2 = idx[t + 2]! * 3;
          const ay = pos[i0 + 1]!,
            by = pos[i1 + 1]!,
            cy = pos[i2 + 1]!;
          if (Math.max(ay, by, cy) - Math.min(ay, by, cy) > CELL_SIZE) continue;
          if (
            pointInTri(
              cx,
              cz,
              pos[i0]!,
              pos[i0 + 2]!,
              pos[i1]!,
              pos[i1 + 2]!,
              pos[i2]!,
              pos[i2 + 2]!
            )
          ) {
            covered++;
            break;
          }
        }
      }
    }
    expect(covered / walk).toBeGreaterThanOrEqual(0.98);
  });

  it('buildContinuousFloor emits wall-rock pad mesh for tests', () => {
    const d = generateDungeon(1);
    const pal = getMapPalette('abyss_tide');
    const { meshes, triCount } = buildContinuousFloor(d, pal, () => null);
    expect(triCount).toBeGreaterThan(20);
    expect(meshes[0]?.name).toBe('arena-floor');
  });
});
