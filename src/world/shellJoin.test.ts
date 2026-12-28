import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  CELL_SIZE,
  GRID_H,
  GRID_W,
  HALF_D,
  HALF_W,
  STORY_RISE,
  Tile,
  cellIndex,
  type DungeonMap,
} from './dungeonTypes';
import { buildWallLoopMesh, FACE_INSET } from './shellPaths';
import {
  JOIN_CROSS_SAMPLES,
  JOIN_CROSS_SAMPLES_AGGRESSIVE,
  JOIN_FILL_RUN,
  JOIN_POW,
  JOIN_RISE,
  JOIN_RUN,
  appendHighPadEasement,

  appendWeldedJoinApron,
  coveFalloff,
  joinArcStickToFloor,
  joinRibbonTris,
  wallFloorJoinArc,
  wallFloorMeshIntersectionY,
} from './shellJoin';
import { makeShellBucket } from './shellMesh';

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

describe('wallFloorJoin sweet spot (1m / pow5 / dense / exact floor)', () => {
  it('constants', () => {
    expect(JOIN_RISE).toBe(1);
    expect(JOIN_RUN).toBe(1);
    expect(JOIN_POW).toBe(5);
    // Dense enough for visible u^pow wall–floor cove
    expect(JOIN_CROSS_SAMPLES).toBeGreaterThanOrEqual(6);
    expect(JOIN_CROSS_SAMPLES_AGGRESSIVE).toBeGreaterThanOrEqual(
      JOIN_CROSS_SAMPLES
    );
    expect(JOIN_RUN).toBeGreaterThan(FACE_INSET * 3);
  });

  it('cove is deeper than x² at mid', () => {
    expect(coveFalloff(0.5)).toBeLessThan(0.25);
    expect(coveFalloff(0.5)).toBeCloseTo(Math.pow(0.5, 5), 10);
  });

  it('Point A is 1m above floor-mesh intersection', () => {
    const d = toyMap([
      [10, 10, 1.5],
      [11, 10, 1.5],
      [10, 11, 1.5],
      [11, 11, 1.5],
    ]);
    const x = -HALF_W + 10.5 * CELL_SIZE;
    const z = -HALF_D + 10.5 * CELL_SIZE;
    const o = wallFloorMeshIntersectionY(d, x, z, 0, 1, 0);
    const tris = joinRibbonTris(
      d,
      { x0: x, z0: z, x1: x + 0.4, z1: z, nx: 0, nz: 1 },
      1.5,
      1.5
    );
    expect(tris.length).toBeGreaterThan(0);
    let sawA = false;
    for (const tri of tris) {
      for (const p of tri) {
        if (
          Math.abs(p!.z - z) < 1e-4 &&
          Math.abs(p!.y - (o + JOIN_RISE)) < 0.05
        ) {
          sawA = true;
        }
      }
    }
    expect(sawA).toBe(true);
  });

  it('arc is floorY + rise·u^5 (flat floor)', () => {
    const a = { x: 0, y: JOIN_RISE, z: 0 };
    const b = { x: JOIN_RUN, y: 0, z: 0 };
    const arc = wallFloorJoinArc(a, b, 8);
    expect(arc[0]!.y).toBeCloseTo(JOIN_RISE, 5);
    expect(arc[arc.length - 1]!.y).toBeCloseTo(0, 5);
    for (let i = 1; i < arc.length - 1; i++) {
      const t = i / (arc.length - 1);
      const u = 1 - t;
      expect(arc[i]!.y).toBeCloseTo(coveFalloff(u) * JOIN_RISE, 5);
    }
  });

  it('u^pow cove has mid verts and B snaps to floor', () => {
    const d = toyMap([
      [10, 10, 1.5],
      [11, 10, 1.5],
      [10, 11, 1.5],
      [11, 11, 1.5],
    ]);
    const x = -HALF_W + 10.5 * CELL_SIZE;
    const z = -HALF_D + 10.5 * CELL_SIZE;
    const a = { x, y: 1.5 + JOIN_RISE, z };
    const b = { x, y: 1.5, z: z + JOIN_RUN };
    const arc = joinArcStickToFloor(
      a,
      b,
      JOIN_CROSS_SAMPLES,
      d,
      JOIN_RISE,
      JOIN_RUN,
      JOIN_POW,
      1.5
    );
    // Multi-sample curve (not A–B line only)
    expect(arc.length).toBeGreaterThan(4);
    expect(arc[0]!.y).toBeCloseTo(1.5 + JOIN_RISE, 5);
    expect(arc[arc.length - 1]!.y).toBeCloseTo(1.5, 5);
    // Mid cove below linear A→B chord (u^pow deeper than linear)
    const mid = arc[Math.floor(arc.length / 2)]!;
    const linearMid = 1.5 + JOIN_RISE * 0.5;
    expect(mid.y).toBeLessThan(linearMid - 0.05);
  });

  it('welded apron single-skirt B lands on column floor Y', () => {
    const d = toyMap([
      [10, 10, 2],
      [11, 10, 2],
      [10, 11, 2],
      [11, 11, 2],
    ]);
    const bucket = makeShellBucket();
    const x = -HALF_W + 10.5 * CELL_SIZE;
    const z = -HALF_D + 10.5 * CELL_SIZE;
    const aIdx = 0;
    bucket.positions.push(x, 2 + JOIN_RISE, z);
    bucket.uvs.push(0, 1);
    appendWeldedJoinApron(
      d,
      bucket,
      { x, z, aY: 2 + JOIN_RISE, aIdx, nx: 0, nz: 1, oY: 2 },
      {
        x: x + 0.5,
        z,
        aY: 2 + JOIN_RISE,
        aIdx,
        nx: 0,
        nz: 1,
        oY: 2,
      },
      JOIN_CROSS_SAMPLES,
      { maskHyperext: false }
    );
    // B verts (lowest Y near z+JOIN_RUN) must sit at floor 2.0
    const pos = bucket.positions;
    let bHits = 0;
    for (let i = 0; i < pos.length; i += 3) {
      const y = pos[i + 1]!;
      const pz = pos[i + 2]!;
      if (Math.abs(pz - (z + JOIN_RUN)) < 0.15 && Math.abs(y - 2) < 0.02) {
        bHits++;
      }
    }
    expect(bHits).toBeGreaterThan(0);
  });

  it('dual-easement shell includes aprons + welded index', () => {
    // Height drop so free-plan dual-easement shell emits
    const d = toyMap([
      [10, 10, 0],
      [11, 10, 0],
      [12, 10, 0],
      [10, 11, 3],
      [11, 11, 3],
      [12, 11, 3],
    ]);
    const { geometry } = buildWallLoopMesh(d, new THREE.MeshLambertMaterial());
    expect(geometry).not.toBeNull();
    const g = geometry!;
    expect(g.index!.count / 3).toBeGreaterThan(8);
    expect(g.getAttribute('normal')).toBeTruthy();
    expect(g.index!.count).toBeGreaterThan(g.getAttribute('position').count);
  });

  it('freefall high 1×1 B seats on pad floor Y (inward curved top)', () => {
    // High pad at y=3, low at 0 — freefall dual easement
    const d = toyMap([
      [10, 10, 0],
      [11, 10, 0],
      [12, 10, 0],
      [10, 11, 3],
      [11, 11, 3],
      [12, 11, 3],
      [10, 12, 3],
      [11, 12, 3],
      [12, 12, 3],
    ]);
    const { geometry } = buildWallLoopMesh(d, new THREE.MeshLambertMaterial());
    expect(geometry).not.toBeNull();
    const pos = geometry!.getAttribute('position');
    // High apron B: verts on pad floor (y≈3), not floating mid-air
    let onPadFloor = 0;
    let highA = 0;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (Math.abs(y - 3) <= 0.04) onPadFloor++;
      // High A ≈ pad − JOIN_RISE = 2
      if (Math.abs(y - (3 - JOIN_RISE)) <= 0.08) highA++;
    }
    expect(onPadFloor).toBeGreaterThan(8);
    expect(highA).toBeGreaterThan(4);
  });

  it('high pad easement B tracks uneven pad floor heightfield', () => {
    // Pad slopes: 3.0 and 2.7 — B must land on actual floor, not frozen 3.0
    const d = toyMap([
      [10, 10, 0],
      [11, 10, 0],
      [10, 11, 3.0],
      [11, 11, 2.7],
      [10, 12, 3.0],
      [11, 12, 2.7],
    ]);
    const bucket = makeShellBucket();
    // Fake freefall high-A face verts at pad−rise
    const i0 = 0;
    bucket.positions.push(0, 3 - JOIN_RISE, 0, 1, 2.7 - JOIN_RISE, 0);
    bucket.uvs.push(0, 1, 1, 1);
    appendHighPadEasement(
      d,
      bucket,
      {
        x: 0,
        z: 0,
        yHi: 3,
        outNx: 0,
        outNz: -1, // toward low −z → into pad +z
        faceIdx: i0,
        u: 0,
      },
      {
        x: 1,
        z: 0,
        yHi: 2.7,
        outNx: 0,
        outNz: -1,
        faceIdx: 1,
        u: 1,
      },
      1,
      { maskHyperext: false }
    );
    // B at +JOIN_RUN in z should sit on floor (~3 or ~2.7), not float
    const pos = bucket.positions;
    let bOnFloor = 0;
    for (let i = 0; i < pos.length; i += 3) {
      const y = pos[i + 1]!;
      const z = pos[i + 2]!;
      if (z < JOIN_RUN * 0.5) continue;
      // Near B plan depth
      if (Math.abs(y - 3) < 0.08 || Math.abs(y - 2.7) < 0.08) bOnFloor++;
    }
    expect(bOnFloor).toBeGreaterThan(0);
  });

  it('high pad B follows per-column free-plan into-pad (not panel average)', () => {
    // 90° corner: averaged outN would push B NE; free-plan keeps each leg's B on its axis
    const d = toyMap([
      [10, 10, 0],
      [11, 10, 0],
      [10, 11, 3],
      [11, 11, 3],
      [12, 11, 3],
      [10, 12, 3],
      [11, 12, 3],
      [12, 12, 3],
    ]);
    const bucket = makeShellBucket();
    const face0 = 0;
    const face1 = 1;
    // Seed face verts at pad−rise
    bucket.positions.push(0, 3 - JOIN_RISE, 0, JOIN_RUN, 3 - JOIN_RISE, 0);
    bucket.uvs.push(0, 1, 0.5, 1);
    const run = JOIN_FILL_RUN;
    // col0 out = +Z (toward low south), col1 out = +X (toward low east)
    appendHighPadEasement(
      d,
      bucket,
      {
        x: 0,
        z: 0,
        yHi: 3,
        outNx: 0,
        outNz: 1,
        faceIdx: face0,
        u: 0,
      },
      {
        x: JOIN_RUN,
        z: 0,
        yHi: 3,
        outNx: 1,
        outNz: 0,
        faceIdx: face1,
        u: 0.5,
      },
      8,
      { run, maskHyperext: false }
    );
    // Collect B-end verts near pad Y with max plan offset from face
    const pos = bucket.positions;
    const bEnds: Array<{ x: number; z: number }> = [];
    for (let i = 0; i < pos.length; i += 3) {
      const x = pos[i]!;
      const y = pos[i + 1]!;
      const z = pos[i + 2]!;
      if (y < 2.9) continue;
      const d0 = Math.hypot(x - 0, z - 0);
      const d1 = Math.hypot(x - JOIN_RUN, z - 0);
      if (d0 > run * 0.85 || d1 > run * 0.85) bEnds.push({ x, z });
    }
    expect(bEnds.length).toBeGreaterThanOrEqual(2);
    // col0 into pad = −out = −Z → B ≈ (0, −run)
    const near0 = bEnds.find(
      (p) => Math.abs(p.x) < 0.2 && Math.abs(p.z + run) < 0.25
    );
    // col1 into pad = −X → B ≈ (JOIN_RUN − run, 0) = (0, 0) wait JOIN_RUN - JOIN_FILL_RUN
    const bx1 = JOIN_RUN - run;
    const near1 = bEnds.find(
      (p) => Math.abs(p.x - bx1) < 0.25 && Math.abs(p.z) < 0.25
    );
    expect(near0).toBeTruthy();
    expect(near1).toBeTruthy();
    // Averaged seam would put both B on the bisector (−X−Z) — must not dominate
    const averaged = bEnds.filter(
      (p) => p.x < -run * 0.35 && p.z < -run * 0.35
    );
    expect(averaged.length).toBe(0);
  });

  it('shared column low apron B coincides across two panels (one freeform lip)', () => {
    const d = toyMap([
      [10, 10, 0],
      [11, 10, 0],
      [12, 10, 0],
      [10, 11, 0],
      [11, 11, 0],
      [12, 11, 0],
    ]);
    // Disable weld so each panel's B push is visible; production welds these.
    const bucket = makeShellBucket({ weld: false });
    // Corner column at origin, n bisector of +X and +Z walk normals
    // Panel A: west→corner (cols with n=(0,1) and n=(√2/2,√2/2))
    // Panel B: corner→north (cols with n=(√2/2,√2/2) and n=(1,0))
    const cornerN = { nx: Math.SQRT1_2, nz: Math.SQRT1_2 };
    const aIdx = 0;
    bucket.positions.push(0, JOIN_RISE, 0);
    bucket.uvs.push(0.5, 1);
    const run = JOIN_FILL_RUN;
    const mk = (
      x: number,
      z: number,
      nx: number,
      nz: number,
      aIdx: number
    ) => ({ x, z, aY: JOIN_RISE, aIdx, nx, nz, oY: 0 });
    // Two panels sharing corner column (aIdx 0) with same free-plan n
    appendWeldedJoinApron(
      d,
      bucket,
      mk(-JOIN_RUN, 0, 0, 1, aIdx),
      mk(0, 0, cornerN.nx, cornerN.nz, aIdx),
      6,
      { run, maskHyperext: false, u0: 0, u1: 0.5 }
    );
    const afterFirst = bucket.positions.length;
    appendWeldedJoinApron(
      d,
      bucket,
      mk(0, 0, cornerN.nx, cornerN.nz, aIdx),
      mk(0, JOIN_RUN, 1, 0, aIdx),
      6,
      { run, maskHyperext: false, u0: 0.5, u1: 1 }
    );
    // Expected shared B at corner: origin + cornerN * run
    const bx = cornerN.nx * run;
    const bz = cornerN.nz * run;
    const nearB = (from: number, to: number) => {
      let hit = 0;
      for (let i = from; i < to; i += 3) {
        const x = bucket.positions[i]!;
        const y = bucket.positions[i + 1]!;
        const z = bucket.positions[i + 2]!;
        if (y > 0.15) continue;
        if (Math.hypot(x - bx, z - bz) < 0.12) hit++;
      }
      return hit;
    };
    // Both panels must land B on the same freeform lip point
    expect(nearB(0, afterFirst)).toBeGreaterThan(0);
    expect(nearB(afterFirst, bucket.positions.length)).toBeGreaterThan(0);
  });

  // Option A: dig→wall-floor tilted skirts deleted — cliff|wall is L/R face loft only.
});
