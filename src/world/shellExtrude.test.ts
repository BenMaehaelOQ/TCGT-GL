import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  GRID_H,
  GRID_W,
  STORY_RISE,
  Tile,
  cellIndex,
  type DungeonMap,
} from './dungeonTypes';
import {
  JOIN_RISE,
  JOIN_RUN,
  clampPadFilletR,
  isApronSampleInBand,
  padFilletWeldOk,
} from './shellJoin';
import { makeShellBucket } from './shellMesh';
import {
  blendCliffWallColumn,
  buildFreefallFace,
  dualEndedStraightCenterParam,
  easeInOutSmoother,
  extrudeShell,
  freefallEaseYs,
  isFreefallDig,
  shellFaceRings,
  snapNeighborShellColumns,
  wallFloorToAYs,
  type ShellColumn,
} from './shellExtrude';
import { SLOPE_STEP_MAX } from './dungeonTypes';
import { PLAN_B_MIN_SEG } from './freePlanPath';
import { JOIN_POW } from './shellJoin';
import {
  geometryHasLocalShellUvs,
  geometryVerticalUvCollapse,
} from './meshTexturing';

function toy(walk: Array<[number, number, number]>): DungeonMap {
  const n = GRID_W * GRID_H;
  const tiles = new Uint8Array(n).fill(Tile.Void);
  const floorHeights = new Float32Array(n);
  for (const [gx, gz, h] of walk) {
    tiles[cellIndex(gx, gz)] = Tile.Room;
    floorHeights[cellIndex(gx, gz)] = h;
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

function bucketToGeo(bucket: ReturnType<typeof makeShellBucket>) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(bucket.positions, 3)
  );
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(bucket.uvs, 2));
  geo.setIndex(bucket.indices);
  return geo;
}

describe('shellExtrude dual-easement section', () => {
  it('shellFaceRings: full dig ends + A peaks + long straight center', () => {
    const sec = shellFaceRings(0, STORY_RISE, 10, 0.22);
    expect(sec).not.toBeNull();
    // Face reaches floor below and pad above (no hanging curtain)
    expect(sec!.ys[0]).toBeCloseTo(0, 5);
    expect(sec!.ys[sec!.ys.length - 1]).toBeCloseTo(STORY_RISE, 5);
    // Apron A peaks sit interior (near JOIN_RISE offsets)
    expect(sec!.ys[sec!.joinLowRing]).toBeCloseTo(JOIN_RISE, 4);
    expect(sec!.ys[sec!.joinHighRing]).toBeCloseTo(STORY_RISE - JOIN_RISE, 4);
    expect(sec!.joinLowRing).toBeGreaterThan(0);
    expect(sec!.joinHighRing).toBeLessThan(sec!.ys.length - 1);
    expect(
      padFilletWeldOk(sec!.ys[sec!.joinHighRing]!, STORY_RISE, JOIN_RISE)
    ).toBe(true);
    const lo = sec!.ys[0]!;
    const hi = sec!.ys[sec!.ys.length - 1]!;
    const n = sec!.ys.length;
    // First step shorter than pure linear (ease near low end)
    const d0 = sec!.ys[1]! - lo;
    const lin = (hi - lo) / (n - 1);
    expect(d0).toBeLessThan(lin * 0.98);
    // Middle third ~ uniform (long straight center)
    const i0 = Math.floor(n * 0.35);
    const i1 = Math.floor(n * 0.65);
    const midSteps: number[] = [];
    for (let i = i0; i < i1; i++) {
      midSteps.push(sec!.ys[i + 1]! - sec!.ys[i]!);
    }
    const mean =
      midSteps.reduce((a, b) => a + b, 0) / Math.max(1, midSteps.length);
    for (const d of midSteps) {
      expect(Math.abs(d - mean)).toBeLessThan(mean * 0.35 + 1e-4);
    }
    expect(easeInOutSmoother(0.2)).toBeLessThan(0.2);
  });

  it('dualEndedStraightCenterParam: ends curve, middle identity', () => {
    expect(dualEndedStraightCenterParam(0)).toBe(0);
    expect(dualEndedStraightCenterParam(1)).toBe(1);
    // Middle is identity (long straight)
    expect(dualEndedStraightCenterParam(0.5, 0.2)).toBeCloseTo(0.5, 5);
    expect(dualEndedStraightCenterParam(0.4, 0.2)).toBeCloseTo(0.4, 5);
    // Near low end: below linear (denser)
    expect(dualEndedStraightCenterParam(0.1, 0.2)).toBeLessThan(0.1);
  });

  it('shellFaceRings null when rise too short for dual easement', () => {
    expect(shellFaceRings(0, 1.5, 4, 0.22)).toBeNull();
  });

  it('freefallEaseYs spans full dig floor→pad (never hangs short)', () => {
    const ys = freefallEaseYs(0, STORY_RISE, 12);
    expect(ys.length).toBe(12);
    expect(ys[0]).toBeCloseTo(0, 5);
    expect(ys[11]).toBeCloseTo(STORY_RISE, 5);
    for (let i = 1; i < ys.length; i++) {
      expect(ys[i]!).toBeGreaterThan(ys[i - 1]!);
    }
  });

  it('isFreefallDig: dig past slope budget is shell face, not walk ramp', () => {
    // Strictly above walk budget (same as classify / DROP boundary)
    expect(isFreefallDig(SLOPE_STEP_MAX)).toBe(false);
    expect(isFreefallDig(SLOPE_STEP_MAX + 0.01)).toBe(true);
    expect(isFreefallDig(SLOPE_STEP_MAX - 0.05)).toBe(false);
    expect(isFreefallDig(STORY_RISE)).toBe(true);
  });

  it('buildFreefallFace: full dig + interior A joins', () => {
    const face = buildFreefallFace(0, STORY_RISE, 12);
    expect(face.ys[0]).toBeCloseTo(0, 5);
    expect(face.ys[11]).toBeCloseTo(STORY_RISE, 5);
    expect(face.ys[face.joinLowRing]).toBeCloseTo(JOIN_RISE, 4);
    expect(face.ys[face.joinHighRing]).toBeCloseTo(STORY_RISE - JOIN_RISE, 4);
    expect(face.joinLowRing).toBeGreaterThan(0);
    expect(face.joinHighRing).toBeLessThan(11);
  });

  it('wallFloorToAYs is floor→A→WALL_HEIGHT (visible vertical face)', () => {
    const ys = wallFloorToAYs(2, 6);
    expect(ys[0]).toBeCloseTo(2, 5);
    expect(Math.max(...ys)).toBeCloseTo(2 + 3.6, 5); // WALL_HEIGHT
    // A peak interior near floor+JOIN_RISE
    expect(ys.some((y) => Math.abs(y - (2 + JOIN_RISE)) < 0.05)).toBe(true);
  });

  it('extrudes dual-easement shell; maxY ≤ pad', () => {
    const d = toy([
      [10, 10, 0],
      [11, 10, STORY_RISE],
    ]);
    const yLo = 0;
    const yHi = STORY_RISE;
    const sec = shellFaceRings(yLo, yHi, 4, 0.22)!;
    const columns: ShellColumn[] = [0, 1, 2].map((i) => ({
      x: 0,
      z: i * 0.5,
      nx: -1,
      nz: 0,
      u: i * 0.14,
      ys: sec.ys.slice(),
      vs: sec.vs.slice(),
      taper: 1,
      oYLow: yLo,
      oYHigh: yHi,
      joinLowRing: sec.joinLowRing,
      joinHighRing: sec.joinHighRing,
    }));
    const bucket = makeShellBucket();
    const { colRings } = extrudeShell(bucket, {
      dungeon: d,
      columns,
    });
    expect(colRings.length).toBe(3);
    expect(bucket.indices.length / 3).toBeGreaterThan(10);
    let maxY = -Infinity;
    for (let i = 1; i < bucket.positions.length; i += 3) {
      maxY = Math.max(maxY, bucket.positions[i]!);
    }
    expect(maxY).toBeLessThanOrEqual(yHi + 0.05);
    const geo = bucketToGeo(bucket);
    expect(geometryHasLocalShellUvs(geo)).toBe(true);
    expect(
      geometryVerticalUvCollapse(geo, {
        minDy: (yHi - yLo) * 0.3,
        maxPlan: 1.5,
      }).collapsedU
    ).toBe(0);
  });

  it('clampPadFilletR stays at JOIN_RISE family', () => {
    expect(clampPadFilletR(JOIN_RISE)).toBeCloseTo(JOIN_RISE, 5);
    expect(clampPadFilletR(0.1)).toBeGreaterThanOrEqual(0.35);
  });

  it('snapNeighborShellColumns blends floors and rebuilds ease (not pin-linear)', () => {
    const sec = shellFaceRings(0, STORY_RISE, 4, 0.22)!;
    const cols: ShellColumn[] = [0, 1, 2].map((i) => ({
      x: i * 0.5,
      z: 0,
      nx: 0,
      nz: 1,
      u: i * 0.1,
      ys: sec.ys.map((y) => y + (i === 1 ? 0.4 : 0)),
      vs: sec.vs.slice(),
      taper: 1,
      oYLow: i === 1 ? 0.3 : 0,
      oYHigh: STORY_RISE + (i === 1 ? 0.3 : 0),
      joinLowRing: sec.joinLowRing,
      joinHighRing: sec.joinHighRing,
      section: 'freefall' as const,
    }));
    // Fix mid column to still weld after intentional noise
    cols[1]!.ys[cols[1]!.joinLowRing] = cols[1]!.oYLow + JOIN_RISE;
    cols[1]!.ys[cols[1]!.joinHighRing] = cols[1]!.oYHigh - JOIN_RISE;
    const snapped = snapNeighborShellColumns(cols, false);
    expect(snapped[1]!.oYLow).toBeLessThan(0.3);
    expect(snapped[1]!.oYLow).toBeGreaterThan(0);
    for (const c of snapped) {
      // Full dig ends + interior A peaks near JOIN_RISE offsets
      expect(c.ys[0]).toBeCloseTo(c.oYLow, 4);
      expect(c.ys[c.ys.length - 1]).toBeCloseTo(c.oYHigh, 4);
      expect(c.ys[c.joinLowRing]).toBeCloseTo(c.oYLow + JOIN_RISE, 4);
      expect(c.ys[c.joinHighRing]).toBeCloseTo(c.oYHigh - JOIN_RISE, 4);
      expect(padFilletWeldOk(c.ys[c.joinHighRing]!, c.oYHigh, JOIN_RISE)).toBe(
        true
      );
      // Rebuilt ease matches freefallEaseYs from blended oY
      const expectYs = freefallEaseYs(c.oYLow, c.oYHigh, c.ys.length);
      for (let r = 0; r < c.ys.length; r++) {
        expect(c.ys[r]).toBeCloseTo(expectYs[r]!, 4);
      }
    }
    // Light plan blend only when neighbors differ in XZ (symmetric → unchanged)
    expect(snapped[1]!.x).toBeCloseTo(0.5, 5);
    // Asymmetric plan: mid drifts toward denser side
    const asym = snapNeighborShellColumns(
      [
        { ...cols[0]!, x: 0 },
        { ...cols[1]!, x: 0.5 },
        { ...cols[2]!, x: 0.7 },
      ],
      false
    );
    expect(asym[1]!.x).toBeLessThan(0.5);
    expect(asym[1]!.x).toBeGreaterThan(0.35);
  });

  it('isApronSampleInBand masks hyperextension past JOIN_RUN and Y band', () => {
    expect(
      isApronSampleInBand(0, 0, 0, JOIN_RISE, 0, 0, JOIN_RISE, JOIN_RUN)
    ).toBe(true);
    expect(
      isApronSampleInBand(0, 0, JOIN_RUN, 0, 0, 0, JOIN_RISE, JOIN_RUN)
    ).toBe(true);
    // Past plan run
    expect(
      isApronSampleInBand(0, 0, JOIN_RUN * 1.5, 0, 0, 0, JOIN_RISE, JOIN_RUN)
    ).toBe(false);
    // Above low-floor + rise (roof spike)
    expect(
      isApronSampleInBand(0, 0, 0.2, JOIN_RISE + 0.5, 0, 0, JOIN_RISE, JOIN_RUN)
    ).toBe(false);
  });

  it('blendCliffWallColumn smoothly lerps face (even plan, dig fades)', () => {
    const ease = freefallEaseYs(0, STORY_RISE, 8);
    const cliff: ShellColumn = {
      x: 0,
      z: 0,
      nx: 0,
      nz: -1,
      u: 0,
      ys: ease,
      vs: ease.map((_, i) => i / 7),
      taper: 1,
      oYLow: 0,
      oYHigh: STORY_RISE,
      joinLowRing: 0,
      joinHighRing: 7,
      section: 'cliff',
    };
    const wall: ShellColumn = {
      x: 1.2,
      z: 0,
      nx: 0,
      nz: 1,
      u: 1,
      ys: [STORY_RISE, STORY_RISE + 1, STORY_RISE + 3.6],
      vs: [0, 0.5, 1],
      taper: 1,
      oYLow: STORY_RISE,
      oYHigh: STORY_RISE,
      joinLowRing: 1,
      joinHighRing: 1,
      section: 'wall',
    };
    const a = blendCliffWallColumn(cliff, wall, 0.25, JOIN_POW);
    const b = blendCliffWallColumn(cliff, wall, 0.5, JOIN_POW);
    const c = blendCliffWallColumn(cliff, wall, 0.75, JOIN_POW);
    // Even plan spacing (no bow zig-zag)
    expect(b.x - a.x).toBeGreaterThan(0.05);
    expect(c.x - b.x).toBeGreaterThan(0.05);
    // Dig fades monotonically cliff → wall
    const dig = (col: ShellColumn) => col.oYHigh - col.oYLow;
    expect(dig(a)).toBeGreaterThan(dig(b) - 1e-6);
    expect(dig(b)).toBeGreaterThan(dig(c) - 1e-6);
    expect(dig(a)).toBeLessThan(STORY_RISE + 0.05);
    expect(dig(c)).toBeLessThan(dig(a));
  });

  it('Option A mixed cliff|wall: L/R face loft, no dig→floor ramp strip', () => {
    // dig→wall-floor tilted skirts deleted; short plan + story dig is shell face loft.
    const yLo = 0;
    const yHi = STORY_RISE;
    const face = buildFreefallFace(yLo, yHi, 8);
    const cliffCol: ShellColumn = {
      x: 0,
      z: 0,
      nx: 0,
      nz: -1,
      u: 0,
      ys: face.ys,
      vs: face.vs,
      taper: 1,
      oYLow: yLo,
      oYHigh: yHi,
      joinLowRing: face.joinLowRing,
      joinHighRing: face.joinHighRing,
      section: 'cliff',
    };
    // Wall: floor→A only (contract), shared ringN
    const wallYs = wallFloorToAYs(yHi, 8);
    const wallCol: ShellColumn = {
      x: 1.2, // plan << dig — would be illegal as walk ramp
      z: 0,
      nx: 0,
      nz: 1,
      u: 1,
      ys: wallYs,
      vs: wallYs.map((_, i) => i / 7),
      taper: 1,
      oYLow: yHi,
      oYHigh: yHi,
      joinLowRing: 7,
      joinHighRing: 7,
      section: 'wall',
    };
    const d = toy([
      [10, 10, 0],
      [11, 10, STORY_RISE],
    ]);
    const bucket = makeShellBucket({ weld: false });
    extrudeShell(bucket, {
      dungeon: d,
      columns: [cliffCol, wallCol],
    });
    // Face loft emits geometry (shell face — may be steep; not a walk ramp)
    expect(bucket.indices.length).toBeGreaterThan(0);
    const pos = bucket.positions;
    const idx = bucket.indices;
    let horizontalMidFins = 0;
    const midY0 = yLo + JOIN_RISE + 0.15;
    const midY1 = yHi - JOIN_RISE - 0.15;
    for (let t = 0; t < idx.length; t += 3) {
      const i0 = idx[t]!,
        i1 = idx[t + 1]!,
        i2 = idx[t + 2]!;
      const ys = [
        pos[i0 * 3 + 1]!,
        pos[i1 * 3 + 1]!,
        pos[i2 * 3 + 1]!,
      ];
      const dy = Math.max(...ys) - Math.min(...ys);
      const yMid = (ys[0]! + ys[1]! + ys[2]!) / 3;
      // Horizontal coplanar tri in freefall mid-band = fin signature
      if (dy < 0.02 && yMid > midY0 && yMid < midY1) {
        horizontalMidFins++;
      }
    }
    expect(horizontalMidFins).toBe(0);
    // Full dig face still present at cliff end (not A-to-A hang only)
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 1; i < pos.length; i += 3) {
      minY = Math.min(minY, pos[i]!);
      maxY = Math.max(maxY, pos[i]!);
    }
    expect(minY).toBeLessThanOrEqual(0.15);
    expect(maxY).toBeGreaterThan(yHi - 0.15);
  });

  it('freeform-min plan still extrudes full dig freefall face', () => {
    // Regression: minPlanForFace = 2×minSeg + shellFaceBands plan<0.36 killed these.
    const yLo = 0;
    const yHi = STORY_RISE;
    const face = buildFreefallFace(yLo, yHi, 10);
    const mk = (x: number): ShellColumn => ({
      x,
      z: 0,
      nx: 0,
      nz: -1,
      u: x,
      ys: face.ys.slice(),
      vs: face.vs.slice(),
      taper: 1,
      oYLow: yLo,
      oYHigh: yHi,
      joinLowRing: face.joinLowRing,
      joinHighRing: face.joinHighRing,
      section: 'cliff',
    });
    const d = toy([
      [10, 10, 0],
      [11, 10, STORY_RISE],
    ]);
    const bucket = makeShellBucket({ weld: false });
    extrudeShell(bucket, {
      dungeon: d,
      columns: [mk(0), mk(PLAN_B_MIN_SEG)],
    });
    expect(bucket.indices.length / 3).toBeGreaterThan(4);
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 1; i < bucket.positions.length; i += 3) {
      minY = Math.min(minY, bucket.positions[i]!);
      maxY = Math.max(maxY, bucket.positions[i]!);
    }
    expect(minY).toBeLessThanOrEqual(0.15);
    expect(maxY).toBeGreaterThan(yHi - 0.15);
  });

  it('mixed cliff|wall at 0.25m plan still face-lofts (no empty panel)', () => {
    const yLo = 0;
    const yHi = STORY_RISE;
    const face = buildFreefallFace(yLo, yHi, 8);
    const wallYs = wallFloorToAYs(yHi, 8);
    const d = toy([
      [10, 10, 0],
      [11, 10, STORY_RISE],
    ]);
    const bucket = makeShellBucket({ weld: false });
    extrudeShell(bucket, {
      dungeon: d,
      columns: [
        {
          x: 0,
          z: 0,
          nx: 0,
          nz: -1,
          u: 0,
          ys: face.ys,
          vs: face.vs,
          taper: 1,
          oYLow: yLo,
          oYHigh: yHi,
          joinLowRing: face.joinLowRing,
          joinHighRing: face.joinHighRing,
          section: 'cliff',
        },
        {
          x: 0.25,
          z: 0,
          nx: 0,
          nz: 1,
          u: 1,
          ys: wallYs,
          vs: wallYs.map((_, i) => i / 7),
          taper: 1,
          oYLow: yHi,
          oYHigh: yHi,
          joinLowRing: 7,
          joinHighRing: 7,
          section: 'wall',
        },
      ],
    });
    expect(bucket.indices.length).toBeGreaterThan(0);
  });
});
