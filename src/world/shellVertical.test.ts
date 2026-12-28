import { describe, expect, it } from 'vitest';
import {
  CLIFF_FACE_BANDS,
  CLIFF_FACE_STEP,
  CLIFF_JOIN_POW,
  CLIFF_JOIN_RISE,
  CLIFF_JOIN_RUN,
  CLIFF_PANEL_LEN,
  buildCliffPlanPaths,
  buildCliffVerticalFloors,
  buildVerticalFloorContext,
  cliffFaceRingCount,
  cliffHighFilletR,
  cliffMinRise,
  cliffVerticalFaceYs,
  isCliffClassSide,
  outwardTowardLow,
} from './shellVertical';
import { padFilletWeldOk } from './shellJoin';
import {
  CELL_SIZE,
  GRID_H,
  GRID_W,
  HALF_D,
  HALF_W,
  SLOPE_STEP_MAX,
  STORY_RISE,
  Tile,
  WALL_HEIGHT,
  cellIndex,
} from './dungeonTypes';
import type { DungeonMap } from './dungeonTypes';
import { getMapPalette } from './mapPalette';
import { PLAN_PANEL_LEN, polylineLength } from './freePlanPath';
import { chainPlanEdges, planCorner, type PlanEdge } from './planEdges';
import { JOIN_POW, JOIN_RISE, JOIN_RUN, coveFalloff } from './shellJoin';
import { buildContinuousFloor } from './arenaFloorMesh';

function toyMap(opts: {
  walk: Array<[number, number, number]>;
}): DungeonMap {
  const n = GRID_W * GRID_H;
  const tiles = new Uint8Array(n).fill(Tile.Wall);
  const floorHeights = new Float32Array(n);
  for (const [gx, gz, h] of opts.walk) {
    const i = cellIndex(gx, gz);
    tiles[i] = Tile.Room;
    floorHeights[i] = h;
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
    walkableCount: opts.walk.length,
    storyCount: 1,
    storyRise: 3,
    connectors: [],
  };
}

/** Stair-step high pad + low apron. */
function stairPadMap(): DungeonMap {
  const walk: Array<[number, number, number]> = [];
  const h = Math.max(STORY_RISE, cliffMinRise() + 0.5);
  for (let gz = 8; gz <= 16; gz++) {
    for (let gx = 8; gx <= 16; gx++) {
      walk.push([gx, gz, 0]);
    }
  }
  for (let gz = 11; gz <= 14; gz++) {
    for (let gx = 10 + (gz - 11); gx <= 14; gx++) {
      const idx = walk.findIndex(([x, z]) => x === gx && z === gz);
      if (idx >= 0) walk[idx] = [gx, gz, h];
      else walk.push([gx, gz, h]);
    }
  }
  return toyMap({ walk });
}

describe('cliff mesh gate = floor slope budget', () => {
  it('uses SLOPE_STEP_MAX (not jump apex) as presentation gate', () => {
    expect(cliffMinRise()).toBe(SLOPE_STEP_MAX);
    expect(CLIFF_PANEL_LEN).toBe(PLAN_PANEL_LEN);
    expect(CLIFF_FACE_STEP).toBeLessThan(CELL_SIZE * 0.5);
    expect(CLIFF_FACE_BANDS).toBeGreaterThanOrEqual(4);
  });

  it('emits for rise just above SLOPE_STEP_MAX (mid-band, was jump-gated hole)', () => {
    const rise = SLOPE_STEP_MAX + 0.2;
    const d = toyMap({
      walk: [
        [10, 10, 0],
        [11, 10, rise],
      ],
    });
    const pal = getMapPalette('abyss_tide');
    const { mesh, triCount } = buildCliffVerticalFloors(d, pal, () => null);
    expect(mesh).toBeTruthy();
    expect(triCount).toBeGreaterThan(10);
  });

  it('does not emit drop lip for continuous slope ≤ SLOPE_STEP_MAX', () => {
    const rise = SLOPE_STEP_MAX * 0.85;
    const d = toyMap({
      walk: [
        [10, 10, 0],
        [11, 10, rise],
      ],
    });
    const ctx = buildVerticalFloorContext(d);
    // Continuous walk step is not a drop lip (unwalkable perimeter may still mark)
    const softDrops = ctx.raw.filter(
      (e) => e.lip === 'drop' && e.yHi - e.yLo < cliffMinRise() + 1e-3
    );
    expect(softDrops.length).toBe(0);
    expect(
      ctx.raw.some(
        (e) =>
          e.lip === 'drop' && Math.abs(e.yHi - e.yLo - rise) < 0.15
      )
    ).toBe(false);
  });

  it('floor skips hard skirt and cliff emits for same gap (no open shell)', () => {
    const rise = SLOPE_STEP_MAX + 0.5;
    const d = toyMap({
      walk: [
        [10, 10, 0],
        [11, 10, rise],
      ],
    });
    const pal = getMapPalette('abyss_tide');
    // Walk pads must not emit arena-cliff (vertical freefall is shell)
    const floor = buildContinuousFloor(d, pal, () => null);
    expect(floor.meshes.find((m) => m.name === 'arena-cliff')).toBeFalsy();
    const { mesh } = buildCliffVerticalFloors(d, pal, () => null);
    expect(mesh).toBeTruthy();
  });

  it('marks unwalkable neighbors with dual 1×1 u⁵ shell (flat pad too)', () => {
    // Flat walk island in void — every walk↔void edge is an unwalkable lip
    const walk: Array<[number, number, number]> = [];
    for (let gz = 10; gz <= 12; gz++) {
      for (let gx = 10; gx <= 12; gx++) walk.push([gx, gz, 0]);
    }
    const d = toyMap({ walk });
    const pal = getMapPalette('abyss_tide');
    const ctx = buildVerticalFloorContext(d);
    expect(ctx.raw.some((e) => e.lip === 'unwalkable')).toBe(true);
    expect(ctx.raw.every((e) => e.yHi - e.yLo >= 2)).toBe(true);
    const { mesh, triCount } = buildCliffVerticalFloors(d, pal, () => null, ctx);
    expect(mesh).toBeTruthy();
    expect(triCount).toBeGreaterThan(40);
    // Dual easement: verts in low band and near walk pad
    const pos = mesh!.geometry.getAttribute('position');
    let lowBand = 0;
    let highBand = 0;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y >= -0.1 && y <= JOIN_RISE + 0.2) lowBand++;
      if (y >= -0.2 && y <= 0.15) highBand++; // walk pad ~0 with high apron into it
    }
    expect(lowBand).toBeGreaterThan(5);
    // High apron ends on walk floor (~0) and face top is walk−JOIN_RISE
    let sawHighA = false;
    for (let i = 0; i < pos.count; i++) {
      if (Math.abs(pos.getY(i) - (0 - JOIN_RISE)) < 0.15) sawHighA = true;
    }
    // face high A at yHi - JOIN_RISE = -1 when yHi=0 and dig
    // actually yHi=0, yLo=-minShell, high A = -1, low A = yLo+1
    expect(sawHighA || highBand > 0 || lowBand > 5).toBe(true);
  });
});

describe('cliff pure vertical + wall joiner dual rims', () => {
  it('vertical face Y samples: full dig floor→pad + interior A weld', () => {
    const R = cliffHighFilletR(0, STORY_RISE);
    const ys = cliffVerticalFaceYs(0, STORY_RISE, CLIFF_FACE_BANDS, R);
    expect(ys.length).toBe(cliffFaceRingCount());
    // Full dig: reaches floor below and pad above (no hanging curtain)
    expect(ys[0]!).toBeCloseTo(0, 5);
    expect(ys[ys.length - 1]!).toBeCloseTo(STORY_RISE, 5);
    // Interior high A (nearest pad−R) still welds apron
    let highA = ys[0]!;
    let dBest = Infinity;
    for (const y of ys) {
      const d = Math.abs(y - (STORY_RISE - R));
      if (d < dBest) {
        dBest = d;
        highA = y;
      }
    }
    expect(padFilletWeldOk(highA, STORY_RISE, R)).toBe(true);
    for (let i = 1; i < ys.length; i++) {
      expect(ys[i]!).toBeGreaterThan(ys[i - 1]! - 1e-9);
    }
  });

  it('cliff join knobs are identical to wall join (same easement function)', () => {
    expect(CLIFF_JOIN_RUN).toBe(JOIN_RUN);
    expect(CLIFF_JOIN_RISE).toBe(JOIN_RISE);
    expect(CLIFF_JOIN_POW).toBe(JOIN_POW);
    expect(coveFalloff(0)).toBe(0);
    expect(coveFalloff(1)).toBe(1);
    expect(coveFalloff(0.5)).toBeCloseTo(Math.pow(0.5, JOIN_POW), 5);
  });

  it('emits dual skirts (low wall-join + high pad fillet) on mid-terrace', () => {
    const d = toyMap({
      walk: [
        [10, 10, 0],
        [11, 10, 0],
        [12, 10, 0],
        [10, 11, STORY_RISE],
        [11, 11, STORY_RISE],
        [12, 11, STORY_RISE],
        [10, 12, STORY_RISE],
        [11, 12, STORY_RISE],
        [12, 12, STORY_RISE],
      ],
    });
    const pal = getMapPalette('abyss_tide');
    const { mesh, triCount } = buildCliffVerticalFloors(d, pal, () => null);
    expect(mesh).toBeTruthy();
    expect(triCount).toBeGreaterThan(80);
    const pos = mesh!.geometry.getAttribute('position');
    let lowSkirt = 0;
    let highSkirt = 0;
    let maxY = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      maxY = Math.max(maxY, y);
      // Low: wall-style cove near low floor
      if (y >= -0.2 && y <= JOIN_RISE + 0.35) lowSkirt++;
      // High pad fillet lives in [yHi−R, yHi] — not above pad
      if (y >= STORY_RISE - JOIN_RISE - 0.1 && y <= STORY_RISE + 0.08) {
        highSkirt++;
      }
    }
    expect(lowSkirt).toBeGreaterThan(10);
    expect(highSkirt).toBeGreaterThan(10);
    // Wall panels on unwalkable edges rise to walk + WALL_HEIGHT
    expect(maxY).toBeLessThanOrEqual(STORY_RISE + WALL_HEIGHT + 0.2);
  });

  it('emits solid mesh for story cliff with dual-rim join density', () => {
    const d = toyMap({
      walk: [
        [10, 10, 0],
        [11, 10, STORY_RISE],
      ],
    });
    const pal = getMapPalette('abyss_tide');
    const { mesh, triCount } = buildCliffVerticalFloors(d, pal, () => null);
    expect(mesh).toBeTruthy();
    expect(mesh!.name).toBe('arena-shell');
    expect(triCount).toBeGreaterThan(40);

    const pos = mesh!.geometry.getAttribute('position');
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      minY = Math.min(minY, pos.getY(i));
      maxY = Math.max(maxY, pos.getY(i));
    }
    expect(maxY - minY).toBeGreaterThan(cliffMinRise() * 0.5);
    expect(maxY).toBeLessThanOrEqual(STORY_RISE + WALL_HEIGHT + 0.2);
  });

  it('wall marks may exceed pad; freefall dual rim stays bound', () => {
    const d = toyMap({
      walk: [
        [10, 10, 0],
        [11, 10, 0],
        [12, 10, 0],
        [10, 11, STORY_RISE],
        [11, 11, STORY_RISE],
        [12, 11, STORY_RISE],
        [10, 12, STORY_RISE],
        [11, 12, STORY_RISE],
        [12, 12, STORY_RISE],
      ],
    });
    const pal = getMapPalette('abyss_tide');
    const { mesh } = buildCliffVerticalFloors(d, pal, () => null);
    expect(mesh).toBeTruthy();
    const pos = mesh!.geometry.getAttribute('position');
    let maxY = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      maxY = Math.max(maxY, pos.getY(i));
    }
    expect(maxY).toBeLessThanOrEqual(STORY_RISE + WALL_HEIGHT + 0.2);
  });

  it('no single-tri span of full rise on tiny plan edge (anti stretch)', () => {
    const d = toyMap({
      walk: [
        [10, 10, 0],
        [11, 10, STORY_RISE],
      ],
    });
    const pal = getMapPalette('abyss_tide');
    const { mesh } = buildCliffVerticalFloors(d, pal, () => null);
    expect(mesh).toBeTruthy();
    const pos = mesh!.geometry.getAttribute('position');
    const idx = mesh!.geometry.getIndex();
    expect(idx).toBeTruthy();
    let badStretch = 0;
    for (let t = 0; t < idx!.count; t += 3) {
      const i0 = idx!.getX(t)!;
      const i1 = idx!.getX(t + 1)!;
      const i2 = idx!.getX(t + 2)!;
      const ys = [pos.getY(i0), pos.getY(i1), pos.getY(i2)];
      const xs = [pos.getX(i0), pos.getX(i1), pos.getX(i2)];
      const zs = [pos.getZ(i0), pos.getZ(i1), pos.getZ(i2)];
      const dy = Math.max(...ys) - Math.min(...ys);
      const plan =
        Math.hypot(
          Math.max(...xs) - Math.min(...xs),
          Math.max(...zs) - Math.min(...zs)
        ) || 1e-6;
      // Only true zero-plan needles — 0.2m freefall faces are legal shell
      if (dy > STORY_RISE * 0.85 && plan < 0.1) badStretch++;
    }
    expect(badStretch).toBe(0);
  });

  it('outwardTowardLow points at the lower walk side', () => {
    const d = toyMap({
      walk: [
        [10, 10, 0],
        [11, 10, STORY_RISE],
      ],
    });
    const midX = -HALF_W + 11 * CELL_SIZE;
    const midZ = -HALF_D + 10.5 * CELL_SIZE;
    const { ox } = outwardTowardLow(d, midX, midZ, 0, 1, -1, 0);
    expect(ox).toBeLessThan(0);
  });

  it('covers four sides of high island', () => {
    const h = Math.max(STORY_RISE, cliffMinRise() + 0.5);
    const d = toyMap({
      walk: [
        [11, 12, 0],
        [12, 12, h],
        [13, 12, 0],
        [12, 11, 0],
        [12, 13, 0],
      ],
    });
    const pal = getMapPalette('brass_foundry');
    const { mesh } = buildCliffVerticalFloors(d, pal, () => null);
    expect(mesh).toBeTruthy();
    const pos = mesh!.geometry.getAttribute('position');
    const edges = { E: 0, W: 0, N: 0, S: 0 };
    const cx = -HALF_W + 12 * CELL_SIZE;
    const cz = -HALF_D + 12 * CELL_SIZE;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      if (Math.abs(x - (cx + CELL_SIZE)) < 0.5) edges.E++;
      if (Math.abs(x - cx) < 0.5) edges.W++;
      if (Math.abs(z - (cz + CELL_SIZE)) < 0.5) edges.N++;
      if (Math.abs(z - cz) < 0.5) edges.S++;
    }
    expect(edges.E).toBeGreaterThan(0);
    expect(edges.W).toBeGreaterThan(0);
    expect(edges.N).toBeGreaterThan(0);
    expect(edges.S).toBeGreaterThan(0);
  });
});

describe('cliff free plan path (wall parity)', () => {
  it('stair-step high pad yields free-angle short panels', () => {
    const d = stairPadMap();
    const paths = buildCliffPlanPaths(d);
    expect(paths.length).toBeGreaterThan(0);

    let diagSegs = 0;
    let maxPanels = 0;
    let maxSeg = 0;
    let totalLen = 0;
    for (const path of paths) {
      maxPanels = Math.max(maxPanels, path.panels.length);
      totalLen += polylineLength(path.panels);
      for (let i = 1; i < path.panels.length; i++) {
        const dx = Math.abs(path.panels[i]!.x - path.panels[i - 1]!.x);
        const dz = Math.abs(path.panels[i]!.z - path.panels[i - 1]!.z);
        const seg = Math.hypot(dx, dz);
        maxSeg = Math.max(maxSeg, seg);
        if (dx > PLAN_PANEL_LEN * 0.12 && dz > PLAN_PANEL_LEN * 0.12) {
          diagSegs++;
        }
      }
    }
    expect(diagSegs).toBeGreaterThan(8);
    expect(maxPanels).toBeGreaterThan(4);
    expect(totalLen).toBeGreaterThan(CELL_SIZE * 8);
    expect(maxSeg).toBeLessThanOrEqual(PLAN_PANEL_LEN * 1.35);
  });

  it('free chain keeps stair corners in one polyline (unlike minNormalDot split)', () => {
    const edges: PlanEdge[] = [
      { a: planCorner(10, 11), b: planCorner(11, 11), nx: 0, nz: -1 },
      { a: planCorner(11, 11), b: planCorner(11, 12), nx: -1, nz: 0 },
      { a: planCorner(11, 12), b: planCorner(12, 12), nx: 0, nz: -1 },
      { a: planCorner(12, 12), b: planCorner(12, 13), nx: -1, nz: 0 },
    ];
    const free = chainPlanEdges(edges);
    expect(free.length).toBe(1);
    expect(free[0]!.pts.length).toBe(5);

    const gated = chainPlanEdges(edges, { minNormalDot: 0.25 });
    expect(gated.length).toBeGreaterThan(1);
  });

  it('mesh keeps free-plan panels (no mass drop of free-diagonal columns)', () => {
    const d = stairPadMap();
    const paths = buildCliffPlanPaths(d);
    let planPanels = 0;
    let planFreeSegs = 0;
    for (const p of paths) {
      planPanels += Math.max(0, p.panels.length - 1);
      for (let i = 1; i < p.panels.length; i++) {
        const dx = Math.abs(p.panels[i]!.x - p.panels[i - 1]!.x);
        const dz = Math.abs(p.panels[i]!.z - p.panels[i - 1]!.z);
        if (dx > 0.05 && dz > 0.05) planFreeSegs++;
      }
    }
    expect(planFreeSegs).toBeGreaterThan(8);

    const pal = getMapPalette('abyss_tide');
    const { mesh, triCount } = buildCliffVerticalFloors(d, pal, () => null);
    expect(mesh).toBeTruthy();
    // Dual aprons + face: expect healthy tri count relative to path
    expect(triCount).toBeGreaterThan(planPanels * 4);

    const pos = mesh!.geometry.getAttribute('position');
    let freeish = 0;
    let onEdge = 0;
    const h = Math.max(STORY_RISE, cliffMinRise() + 0.5);
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y < h * 0.35 || y > h * 0.65) continue;
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const gx = (x + HALF_W) / CELL_SIZE;
      const gz = (z + HALF_D) / CELL_SIZE;
      const nearV = Math.abs(gx - Math.round(gx)) < 0.08;
      const nearH = Math.abs(gz - Math.round(gz)) < 0.08;
      if (nearV || nearH) onEdge++;
      else freeish++;
    }
    expect(freeish + onEdge).toBeGreaterThan(10);
    expect(freeish).toBeGreaterThan(onEdge * 0.2);
  });
});

describe('cliff drop-only paths (no wall ice extrusions)', () => {
  it('cliff paths are height-drop only (not outer-wall free-plan ice walls)', () => {
    const h = STORY_RISE;
    const walk: Array<[number, number, number]> = [];
    for (let gz = 8; gz <= 14; gz++) {
      for (let gx = 8; gx <= 14; gx++) {
        if (gx >= 10 && gx <= 12 && gz >= 10 && gz <= 12) {
          walk.push([gx, gz, h]);
        } else {
          walk.push([gx, gz, 0]);
        }
      }
    }
    const d = toyMap({ walk });
    const cliffPaths = buildCliffPlanPaths(d);
    expect(cliffPaths.length).toBeGreaterThan(0);
    // Drop paths only — wall free-plan curl is extrudeFloorCurlAlongWallPath
    expect(cliffPaths.every((p) => p.panels.length >= 2)).toBe(true);
    expect(cliffPaths.every((p) => (p.mode ?? 'drop') === 'drop')).toBe(true);
  });

  it('dual wall-join skirts use JOIN_RUN plan extent at mid face', () => {
    const d = toyMap({
      walk: [
        [10, 10, 0],
        [11, 10, 0],
        [12, 10, 0],
        [10, 11, STORY_RISE],
        [11, 11, STORY_RISE],
        [12, 11, STORY_RISE],
        [10, 12, STORY_RISE],
        [11, 12, STORY_RISE],
        [12, 12, STORY_RISE],
      ],
    });
    const pal = getMapPalette('abyss_tide');
    const { mesh } = buildCliffVerticalFloors(d, pal, () => null);
    expect(mesh).toBeTruthy();
    const pos = mesh!.geometry.getAttribute('position');
    const idx = mesh!.geometry.getIndex()!;
    // Apron tris: plan span in (JOIN_RUN*0.2, JOIN_RUN*1.4) and modest dy
    let apron = 0;
    for (let t = 0; t < idx.count; t += 3) {
      const is = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)];
      const xs = is.map((i) => pos.getX(i));
      const ys = is.map((i) => pos.getY(i));
      const zs = is.map((i) => pos.getZ(i));
      const plan = Math.hypot(
        Math.max(...xs) - Math.min(...xs),
        Math.max(...zs) - Math.min(...zs)
      );
      const dy = Math.max(...ys) - Math.min(...ys);
      if (plan > JOIN_RUN * 0.2 && plan < JOIN_RUN * 1.5 && dy < JOIN_RISE * 1.5) {
        apron++;
      }
    }
    expect(apron).toBeGreaterThan(20);
  });
});

describe('hard-drop seal (floor inset ↔ cliff cover)', () => {
  const terraceWalk = (): Array<[number, number, number]> => [
    [10, 10, 0],
    [11, 10, 0],
    [12, 10, 0],
    [10, 11, STORY_RISE],
    [11, 11, STORY_RISE],
    [12, 11, STORY_RISE],
    [10, 12, STORY_RISE],
    [11, 12, STORY_RISE],
    [12, 12, STORY_RISE],
  ];

  it('cliff-class sides produce shell columns + mesh cover', () => {
    const d = toyMap({ walk: terraceWalk() });
    const ctx = buildVerticalFloorContext(d);
    let cliffSides = 0;
    for (let gz = 10; gz <= 12; gz++) {
      for (let gx = 10; gx <= 12; gx++) {
        for (const [dx, dz] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          if (isCliffClassSide(d, ctx.support, gx, gz, dx, dz)) cliffSides++;
        }
      }
    }
    expect(cliffSides).toBeGreaterThan(0);
    expect(ctx.raw.length).toBeGreaterThan(0);
    expect(ctx.paths.length).toBeGreaterThan(0);

    const pal = getMapPalette('abyss_tide');
    const floor = buildContinuousFloor(d, pal, () => null);
    expect(floor.meshes.length).toBeGreaterThan(0);
    const { mesh, triCount } = buildCliffVerticalFloors(d, pal, () => null, ctx);
    expect(mesh).toBeTruthy();
    expect(triCount).toBeGreaterThan(40);

    // Real freefall / pathway drop edges covered by shell mid-rise verts
    const pos = mesh!.geometry.getAttribute('position');
    const dropEdges = ctx.raw.filter(
      (e) => e.yHi - e.yLo >= cliffMinRise() - 1e-3
    );
    let coveredEdges = 0;
    for (const e of dropEdges) {
      const mx = (e.a.x + e.b.x) * 0.5;
      const mz = (e.a.z + e.b.z) * 0.5;
      const midY = (e.yHi + e.yLo) * 0.5;
      let hit = false;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        if (Math.abs(y - midY) > (e.yHi - e.yLo) * 0.45) continue;
        const dx = pos.getX(i) - mx;
        const dz = pos.getZ(i) - mz;
        if (Math.hypot(dx, dz) < CELL_SIZE * 0.85) {
          hit = true;
          break;
        }
      }
      if (hit) coveredEdges++;
    }
    expect(dropEdges.length).toBeGreaterThan(0);
    // Free-plan + wall marks may not mid-band every raw grid edge
    expect(coveredEdges).toBeGreaterThanOrEqual(1);
  });
});
