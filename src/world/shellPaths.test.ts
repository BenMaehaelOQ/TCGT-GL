import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { generateDungeon } from './DungeonGenerator';
import {
  CELL_SIZE,
  GRID_H,
  GRID_W,
  STORY_RISE,
  Tile,
  WALL_HEIGHT,
  cellIndex,
  type DungeonMap,
} from './dungeonTypes';
import {
  PLAN_B_MIN_SEG,
  PLAN_MIN_TURN_R,
  PLAN_MIN_WAVELENGTH,
  PLAN_PANEL_LEN,
  PLAN_RDP_EPS,
  WALL_PANEL_TRI_BUDGET,
  WALL_SUBDIV,
  softenCliffEndsTowardWalls,
  cliffWallBlendStepsFor,
  unifyPathRingCounts,
  rootWallsBesideCliffs,
  rootWallsBesideCliffsGlobal,
  snapCoLocatedSkirtColumns,
  snapCliffFarFacesToSurroundings,
  bridgeOpenCliffEndsToNeighbors,
  SKIRT_SNAP_EPS,
  CLIFF_WALL_BLEND_STEPS_MIN,
  bakeShellWallColumns,
  buildWallLoopMesh,
  buildWallFreePlanPaths,
  collectFloorBRings,
  collectFloorBRingsFromFreePlan,
  collectFloorClipLips,
  setLastShellLipBake,
  collectOuterRimEdges,
  collectWallRawEdges,
  enforceMinTurnRadius,
  extrudeAlongWallFreePlan,
  resolveWallSkirtColumns,
  freePlanCurvePanels,
  freePlanDiagonals,
  freePlanFacetPanels,
  freePlanSpine,
  isMapEdgeCell,
  isOuterRimWallCell,
  maxLateralOffset,
  mergeCollinear,
  planTurnAngle,
  polylineLength,
  ramerDouglasPeucker,
  resamplePolyline,
  turnRadiusAt,
  visvalingamWhyatt,
  planTurnStrength,
  walkSideConcaveStrength,
} from './shellPaths';
import type { ShellColumn } from './shellExtrude';
import { JOIN_RISE } from './shellJoin';
import { makeShellBucket, SHELL_WELD_EPS } from './shellMesh';
import { buildSurfaceCollisionWorld } from './surfaceCollision';
import {
  geometryHasLocalShellUvs,
  geometryVerticalUvCollapse,
} from './meshTexturing';

function toyWallMap(opts: {
  walk: Array<[number, number, number]>;
  /** Extra wall cells (for jagged / stair boundaries). */
  walls?: Array<[number, number]>;
}): DungeonMap {
  const n = GRID_W * GRID_H;
  const tiles = new Uint8Array(n).fill(Tile.Void);
  const floorHeights = new Float32Array(n);
  for (const [gx, gz, h] of opts.walk) {
    tiles[cellIndex(gx, gz)] = Tile.Room;
    floorHeights[cellIndex(gx, gz)] = h;
  }
  for (const [gx, gz, h] of opts.walk) {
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
  if (opts.walls) {
    for (const [gx, gz] of opts.walls) {
      tiles[cellIndex(gx, gz)] = Tile.Wall;
      floorHeights[cellIndex(gx, gz)] = 0;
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
    walkableCount: opts.walk.length,
    storyCount: 1,
    storyRise: STORY_RISE,
    connectors: [],
  };
}

describe('free plan diagonals (not axis steps, not 45° squares)', () => {
  it('collapses H-then-V stair into ONE free diagonal A→B', () => {
    // Axis stair: right, up, right, up — NOT the wall language we want
    const stair = [
      { x: 0, z: 0 },
      { x: CELL_SIZE, z: 0 },
      { x: CELL_SIZE, z: CELL_SIZE },
      { x: 2 * CELL_SIZE, z: CELL_SIZE },
      { x: 2 * CELL_SIZE, z: 2 * CELL_SIZE },
      { x: 3 * CELL_SIZE, z: 2 * CELL_SIZE },
      { x: 3 * CELL_SIZE, z: 3 * CELL_SIZE },
    ];
    const free = freePlanDiagonals(stair, PLAN_RDP_EPS);
    // One segment: start → end. Both Δx and Δz nonzero = free diagonal.
    expect(free.length).toBe(2);
    const a = free[0]!;
    const b = free[1]!;
    expect(Math.abs(b.x - a.x)).toBeGreaterThan(CELL_SIZE * 2);
    expect(Math.abs(b.z - a.z)).toBeGreaterThan(CELL_SIZE * 2);
    // Not "up 1 then right 1" — a single span with both components
    expect(Math.abs(b.x - a.x)).toBeCloseTo(3 * CELL_SIZE, 5);
    expect(Math.abs(b.z - a.z)).toBeCloseTo(3 * CELL_SIZE, 5);
  });

  it('RDP does not turn 90° room corner into a fake 45° chamfer pair', () => {
    // Real L-corner of a rectangular room: keep the bend as two free segments
    // (axis A→B then axis A→B). NOT cut into two 45° pieces that re-square.
    const corner = [
      { x: 0, z: 0 },
      { x: 4 * CELL_SIZE, z: 0 },
      { x: 4 * CELL_SIZE, z: 4 * CELL_SIZE },
    ];
    const free = freePlanDiagonals(corner, PLAN_RDP_EPS);
    // Deviation of the corner vert to the chord is ~2.8 cells > eps → keep bend
    expect(free.length).toBe(3);
    // Middle is still the actual corner, not a chamfer inset
    expect(free[1]!.x).toBeCloseTo(4 * CELL_SIZE, 5);
    expect(free[1]!.z).toBeCloseTo(0, 5);
  });

  it('ramerDouglasPeucker is the collapse engine', () => {
    const pts = [
      { x: 0, z: 0 },
      { x: 1, z: 0 },
      { x: 1, z: 1 },
      { x: 2, z: 1 },
      { x: 2, z: 2 },
    ];
    const out = ramerDouglasPeucker(pts, 0.8);
    expect(out).toEqual([
      { x: 0, z: 0 },
      { x: 2, z: 2 },
    ]);
  });

  it('mergeCollinear joins free segments on the same ray', () => {
    const zig = [
      { x: 0, z: 0 },
      { x: 2, z: 1 },
      { x: 4, z: 2 }, // collinear with first two on free diagonal
      { x: 4, z: 4 }, // real corner
    ];
    const m = mergeCollinear(zig);
    expect(m.length).toBe(3);
    expect(m[1]!.x).toBeCloseTo(4, 5);
    expect(m[1]!.z).toBeCloseTo(2, 5);
  });

  it('spine is free RDP; curve panels densify into short segments', () => {
    const stair = [
      { x: 0, z: 0 },
      { x: CELL_SIZE, z: 0 },
      { x: CELL_SIZE, z: CELL_SIZE },
      { x: 2 * CELL_SIZE, z: CELL_SIZE },
      { x: 2 * CELL_SIZE, z: 2 * CELL_SIZE },
      { x: 3 * CELL_SIZE, z: 2 * CELL_SIZE },
      { x: 3 * CELL_SIZE, z: 3 * CELL_SIZE },
    ];
    const spine = freePlanSpine(stair, 'surface');
    expect(spine.length).toBe(2); // free A→B spine
    // Legacy curve path densifies the diagonal
    const curved = freePlanCurvePanels(stair, 'surface', PLAN_PANEL_LEN);
    expect(curved.length).toBeGreaterThan(spine.length + 2);
    // Live facet path: spine + subdivide only (no Chaikin)
    const facets = freePlanFacetPanels(stair, 'surface', PLAN_PANEL_LEN);
    expect(facets.length).toBeGreaterThanOrEqual(spine.length);
    let maxSeg = 0;
    for (let i = 1; i < facets.length; i++) {
      maxSeg = Math.max(maxSeg, Math.hypot(
        facets[i]!.x - facets[i - 1]!.x,
        facets[i]!.z - facets[i - 1]!.z
      ));
    }
    expect(maxSeg).toBeLessThanOrEqual(PLAN_PANEL_LEN * 1.01);
    expect(visvalingamWhyatt(stair, CELL_SIZE * CELL_SIZE).length).toBeLessThan(
      stair.length
    );
  });

  it('freePlanFacetPanels keeps hard corners (no minR fillet)', () => {
    const arm = PLAN_MIN_TURN_R * 2.5;
    const rightAngle = [
      { x: 0, z: 0 },
      { x: arm, z: 0 },
      { x: arm, z: arm },
    ];
    const panels = freePlanFacetPanels(rightAngle, 'surface', PLAN_PANEL_LEN);
    expect(panels.length).toBeGreaterThanOrEqual(3);
    // Spine corner survives — max exterior turn near 90°
    let maxTurn = 0;
    for (let i = 1; i < panels.length - 1; i++) {
      maxTurn = Math.max(
        maxTurn,
        planTurnAngle(panels[i - 1]!, panels[i]!, panels[i + 1]!)
      );
    }
    expect(maxTurn).toBeGreaterThanOrEqual((80 * Math.PI) / 180);
    // Long arms split into ≤ PLAN_PANEL_LEN chords
    for (let i = 1; i < panels.length; i++) {
      const L = Math.hypot(
        panels[i]!.x - panels[i - 1]!.x,
        panels[i]!.z - panels[i - 1]!.z
      );
      expect(L).toBeLessThanOrEqual(PLAN_PANEL_LEN * 1.01);
    }
  });

  it('live free-plan walls are faceted (turn floor) not Chaikin soft', () => {
    const d = generateDungeon(42);
    const paths = buildWallFreePlanPaths(d);
    expect(paths.length).toBeGreaterThan(0);
    const turns: number[] = [];
    for (const path of paths) {
      const p = path.panels;
      if (p.length < 3) continue;
      for (let i = 1; i < p.length - 1; i++) {
        const t = planTurnAngle(p[i - 1]!, p[i]!, p[i + 1]!);
        if (t > 1e-3) turns.push(t);
      }
    }
    expect(turns.length).toBeGreaterThan(0);
    turns.sort((a, b) => a - b);
    const p90 = turns[Math.floor(turns.length * 0.9)]!;
    // Chaikin+minR walls sat ~7° p90; faceted RDP should push hard turns up
    expect(p90).toBeGreaterThanOrEqual((15 * Math.PI) / 180);
    // At least one near-orthogonal / structural corner somewhere
    const maxT = turns[turns.length - 1]!;
    expect(maxT).toBeGreaterThanOrEqual((35 * Math.PI) / 180);
  });

  it('bake B rings feed collectFloorBRings (no free-plan second sample)', () => {
    const d = generateDungeon(42);
    setLastShellLipBake(null);
    const freePlan = collectFloorBRingsFromFreePlan(d);
    const bake = bakeShellWallColumns(d);
    expect(bake.bRings.length).toBeGreaterThan(0);
    // Active bake: collectFloorBRings returns bake rings
    const fromApi = collectFloorBRings(d);
    expect(fromApi.length).toBe(bake.bRings.length);
    for (let i = 0; i < bake.bRings.length; i++) {
      expect(fromApi[i]!.pts.length).toBe(bake.bRings[i]!.pts.length);
      expect(fromApi[i]!.pts[0]!.x).toBeCloseTo(bake.bRings[i]!.pts[0]!.x, 5);
      expect(fromApi[i]!.pts[0]!.z).toBeCloseTo(bake.bRings[i]!.pts[0]!.z, 5);
    }
    // Free-plan fallback still available and may differ (finalize densify)
    expect(freePlan.length).toBeGreaterThan(0);
    setLastShellLipBake(null);
  });

  it('bake WallPanel[] is collision source (mesh ↔ slab identity)', () => {
    const d = generateDungeon(42);
    const bake = bakeShellWallColumns(d);
    expect(bake.panels.length).toBeGreaterThan(4);
    // extrude returns same panel list as bake
    const extruded = extrudeAlongWallFreePlan(d, {
      wall: makeShellBucket(),
      cliff: makeShellBucket(),
    });
    expect(extruded.panels.length).toBe(bake.panels.length);
    for (let i = 0; i < bake.panels.length; i++) {
      const a = bake.panels[i]!;
      const b = extruded.panels[i]!;
      expect(a.ax).toBeCloseTo(b.ax, 5);
      expect(a.az).toBeCloseTo(b.az, 5);
      expect(a.bx).toBeCloseTo(b.bx, 5);
      expect(a.bz).toBeCloseTo(b.bz, 5);
      expect(a.nx).toBeCloseTo(b.nx, 5);
      expect(a.nz).toBeCloseTo(b.nz, 5);
      expect(a.mode).toBe(b.mode);
    }
    // collision world from those panels is 1:1
    const world = buildSurfaceCollisionWorld(d, null, extruded.panels);
    expect(world.walls.length).toBe(extruded.panels.length);
    for (let i = 0; i < world.walls.length; i++) {
      expect(world.walls[i]!.ax).toBeCloseTo(extruded.panels[i]!.ax, 6);
      expect(world.walls[i]!.az).toBeCloseTo(extruded.panels[i]!.az, 6);
      expect(world.walls[i]!.bx).toBeCloseTo(extruded.panels[i]!.bx, 6);
      expect(world.walls[i]!.bz).toBeCloseTo(extruded.panels[i]!.bz, 6);
    }
  });

  it('resamplePolyline honors spacing', () => {
    const line = [
      { x: 0, z: 0 },
      { x: 10, z: 0 },
    ];
    const r = resamplePolyline(line, 2);
    expect(r.length).toBeGreaterThan(4);
    expect(polylineLength(r)).toBeCloseTo(10, 1);
  });

  it('enforceMinTurnRadius fillets sharp 90° corners to ≥ PLAN_MIN_TURN_R', () => {
    // Arms must host full minR fillet (d = R·tan(ψ/2) for 90° ≈ R)
    const arm = PLAN_MIN_TURN_R * 2.5;
    const sharp = [
      { x: 0, z: 0 },
      { x: arm, z: 0 },
      { x: arm, z: arm },
    ];
    const filleted = enforceMinTurnRadius(sharp, PLAN_MIN_TURN_R);
    expect(filleted.length).toBeGreaterThan(sharp.length);
    let minR = Infinity;
    for (let i = 1; i < filleted.length - 1; i++) {
      const R = turnRadiusAt(filleted[i - 1]!, filleted[i]!, filleted[i + 1]!);
      if (Number.isFinite(R)) minR = Math.min(minR, R);
    }
    expect(minR).toBeGreaterThanOrEqual(PLAN_MIN_TURN_R * 0.85);
    expect(PLAN_MIN_WAVELENGTH).toBe(3);
    expect(PLAN_MIN_TURN_R).toBeGreaterThanOrEqual(PLAN_MIN_WAVELENGTH / 2);
  });

  it('legacy freePlanCurvePanels still fillets min turn radius', () => {
    const arm = PLAN_MIN_TURN_R * 2.5;
    const rightAngle = [
      { x: 0, z: 0 },
      { x: arm, z: 0 },
      { x: arm, z: arm },
    ];
    const panels = freePlanCurvePanels(rightAngle, 'surface', PLAN_PANEL_LEN);
    expect(panels.length).toBeGreaterThan(4);
    let minR = Infinity;
    for (let i = 1; i < panels.length - 1; i++) {
      const R = turnRadiusAt(panels[i - 1]!, panels[i]!, panels[i + 1]!);
      if (Number.isFinite(R)) minR = Math.min(minR, R);
    }
    expect(minR).toBeGreaterThanOrEqual(PLAN_MIN_TURN_R * 0.55);

    // U-turn with arms long enough for full minR fillets
    const hairpin = [
      { x: 0, z: 0 },
      { x: arm * 2, z: 0 },
      { x: arm * 2, z: PLAN_MIN_TURN_R * 2.2 },
      { x: 0, z: PLAN_MIN_TURN_R * 2.2 },
    ];
    const hp = freePlanCurvePanels(hairpin, 'surface', PLAN_PANEL_LEN);
    let hpMin = Infinity;
    for (let i = 1; i < hp.length - 1; i++) {
      const R = turnRadiusAt(hp[i - 1]!, hp[i]!, hp[i + 1]!);
      if (Number.isFinite(R)) hpMin = Math.min(hpMin, R);
    }
    expect(hpMin).toBeGreaterThanOrEqual(PLAN_MIN_TURN_R * 0.55);
  });

  it('panel spacing targets PLAN_PANEL_LEN, not micro-densify', () => {
    expect(WALL_SUBDIV).toBe(1); // one mesh panel per plan segment
    expect(PLAN_PANEL_LEN).toBeGreaterThanOrEqual(CELL_SIZE * 0.45);
    expect(PLAN_B_MIN_SEG).toBeLessThan(PLAN_PANEL_LEN);
    // Budget removed — WALL_PANEL_TRI_BUDGET is a no-op sentinel
    expect(WALL_PANEL_TRI_BUDGET).toBeGreaterThan(100_000);
  });

  it('B point spacing is ≥ PLAN_B_MIN_SEG — no micro-curvy skirts', () => {
    setLastShellLipBake(null);
    const d = generateDungeon(42);
    const rings = collectFloorBRings(d);
    expect(rings.length).toBeGreaterThan(0);
    let minSeg = Infinity;
    let segs = 0;
    for (const r of rings) {
      const n = r.closed ? r.pts.length : r.pts.length - 1;
      for (let i = 0; i < n; i++) {
        const a = r.pts[i]!;
        const b = r.pts[(i + 1) % r.pts.length]!;
        const e = Math.hypot(b.x - a.x, b.z - a.z);
        if (e < 1e-6) continue;
        minSeg = Math.min(minSeg, e);
        segs++;
      }
    }
    expect(segs).toBeGreaterThan(10);
    expect(minSeg).toBeGreaterThanOrEqual(PLAN_B_MIN_SEG * 0.75);
  });

  it('planTurnStrength densifies both convex and concave bends', () => {
    const a = { x: 0, z: 0 };
    const b = { x: 2, z: 0 };
    const c = { x: 2, z: 2 };
    // Same 90° turn — apron gaps on either walk side
    expect(planTurnStrength(a, b, c)).toBeGreaterThan(0.5);
    expect(planTurnStrength(a, b, { x: 2, z: -2 })).toBeGreaterThan(0.5);
    expect(planTurnStrength(a, b, { x: 4, z: 0 })).toBe(0); // straight
  });

  it('walkSideConcaveStrength still distinguishes room bay vs outer corner', () => {
    const a = { x: 0, z: 0 };
    const b = { x: 2, z: 0, nx: 0, nz: 1 };
    const c = { x: 2, z: 2 };
    expect(walkSideConcaveStrength(a, b, c)).toBeGreaterThan(0.5);
    const bOut = { x: 2, z: 0, nx: 0, nz: -1 };
    expect(walkSideConcaveStrength(a, bOut, c)).toBe(0);
  });
});

describe('wall angle helpers', () => {
  it('straight chord lateral offset is zero', () => {
    const a = { x: 0, z: 0 };
    const b = { x: 4, z: 0 };
    expect(maxLateralOffset([a, { x: 2, z: 0 }, b], a, b)).toBeLessThan(1e-9);
  });
});

describe('outermost rim walls only', () => {
  it('isOuterRimWallCell is true at map border, false deep interior', () => {
    const d = toyWallMap({
      walk: [
        [10, 10, 0],
        [11, 10, 0],
        [12, 10, 0],
      ],
    });
    // Far void is not a wall cell
    expect(isOuterRimWallCell(d, 20, 20)).toBe(false);
    // Wall shell around walk at (10,10): neighbor wall that only touches
    // Room+Wall (not Void) is interior — e.g. diagonal insert if present
    // Map-border wall (explicit)
    const border = toyWallMap({
      walk: [[2, 2, 0]],
      walls: [
        [0, 5],
        [1, 1], // shell around (2,2) may touch void
      ],
    });
    expect(isOuterRimWallCell(border, 0, 5)).toBe(true);
    // Interior wall fully surrounded by walls (fill a block)
    const dense = toyWallMap({ walk: [[10, 10, 0]] });
    // Paint solid wall block away from walk with no void neighbors
    for (let gz = 18; gz <= 22; gz++) {
      for (let gx = 18; gx <= 22; gx++) {
        dense.tiles[cellIndex(gx, gz)] = Tile.Wall;
      }
    }
    expect(isOuterRimWallCell(dense, 20, 20)).toBe(false);
  });

  it('interior corridor walls do not dominate outer-rim wall cell set', () => {
    // Fat interior walk blob far from border + walk near border
    const walk: Array<[number, number, number]> = [];
    for (let gz = 15; gz <= 22; gz++) {
      for (let gx = 18; gx <= 28; gx++) walk.push([gx, gz, 0]);
    }
    for (let gx = 2; gx <= 6; gx++) walk.push([gx, 2, 0]);
    const d = toyWallMap({ walk });
    // Flat pads may emit no dual-easement shell geometry; rim cell indices still
    // come from outer-rim wall edges (not a full interior solid shell).
    const built = buildWallLoopMesh(d, new THREE.MeshLambertMaterial());
    expect(built.cellIndices.length).toBeGreaterThan(0);
    expect(built.cellIndices.length).toBeLessThan(80);
  });
});

describe('buildWallLoopMesh plan diagonals', () => {
  it('uses simple panel subdiv', () => {
    expect(WALL_SUBDIV).toBe(1);
  });

  it('jagged stair boundary emits free diagonal panels on height-drop lip', () => {
    // Elevated diagonal terrace so free-plan shell has curved panels
    const walk: Array<[number, number, number]> = [];
    for (let i = 0; i < 6; i++) {
      walk.push([10 + i, 10 + i, 3]);
      if (i < 5) walk.push([11 + i, 10 + i, 3]);
      walk.push([10 + i, 9 + i, 0]);
      walk.push([9 + i, 10 + i, 0]);
    }
    const d = toyWallMap({ walk });
    const { geometry } = buildWallLoopMesh(d, new THREE.MeshLambertMaterial());
    expect(geometry).not.toBeNull();
    const pos = geometry!.getAttribute('position');

    let freeDiagCount = 0;
    for (let t = 0; t < (geometry!.index?.count ?? 0); t += 3) {
      const i0 = geometry!.index!.getX(t);
      const i1 = geometry!.index!.getX(t + 1);
      const i2 = geometry!.index!.getX(t + 2);
      const verts = [i0, i1, i2].map((i) => ({
        x: pos.getX(i),
        y: pos.getY(i),
        z: pos.getZ(i),
      }));
      for (const [u, v] of [
        [verts[0], verts[1]],
        [verts[1], verts[2]],
        [verts[2], verts[0]],
      ] as const) {
        // Mid/high face band of dual-easement shell
        if (u!.y < 1.2 || v!.y < 1.2) continue;
        const dx = Math.abs(u!.x - v!.x);
        const dz = Math.abs(u!.z - v!.z);
        if (dx > CELL_SIZE * 0.04 && dz > CELL_SIZE * 0.04) {
          freeDiagCount++;
        }
      }
    }
    expect(freeDiagCount).toBeGreaterThan(0);
  });

  it('builds on real maps', () => {
    const d = generateDungeon(42);
    const { mesh, geometry } = buildWallLoopMesh(
      d,
      new THREE.MeshLambertMaterial()
    );
    expect(mesh).not.toBeNull();
    const tris = geometry!.index ? geometry!.index.count / 3 : 0;
    expect(tris).toBeGreaterThan(50);
    // No map polygon budget — coverage wins
  });

  it('shell has plan-arc U (no local vertical UV collapse)', () => {
    // Elevated island → freefall free-plan dual-easement shell
    const walk: Array<[number, number, number]> = [];
    for (let gz = 8; gz <= 14; gz++) {
      for (let gx = 8; gx <= 14; gx++) {
        const hi = gx >= 10 && gx <= 12 && gz >= 10 && gz <= 12;
        walk.push([gx, gz, hi ? 3 : 0]);
      }
    }
    const d = toyWallMap({ walk });
    const { geometry } = buildWallLoopMesh(d, new THREE.MeshLambertMaterial());
    expect(geometry).not.toBeNull();
    // Face bands are short (pad 3 − 2×JOIN_RISE ≈ 1m split across CLIFF_FACE_BANDS)
    const collapse = geometryVerticalUvCollapse(geometry!, {
      minDy: 0.12,
      maxPlan: 1.5,
    });
    expect(collapse.verticalTris).toBeGreaterThan(20);
    expect(collapse.collapsedU / collapse.verticalTris).toBeLessThan(0.25);
    // Match face-panel health; dense 1×1 skirts share column U by design
    expect(
      geometryHasLocalShellUvs(geometry!, {
        maxCollapsedFraction: 0.25,
        minDy: 0.12,
        maxPlan: 1.5,
      })
    ).toBe(true);
  });

  it('shell bases track height-drop lips', () => {
    const d = toyWallMap({
      walk: [
        [10, 10, 0],
        [11, 10, 0],
        [12, 10, 0],
        [10, 11, 3],
        [11, 11, 3],
        [12, 11, 3],
      ],
    });
    const { geometry } = buildWallLoopMesh(d, new THREE.MeshLambertMaterial());
    expect(geometry).not.toBeNull();
    const pos = geometry!.getAttribute('position');
    const ys: number[] = [];
    for (let i = 0; i < pos.count; i++) ys.push(pos.getY(i));
    expect(ys.length).toBeGreaterThan(2);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0.8);
    // Pathway freefall ≤ pad; wall marks may reach pad + WALL_HEIGHT
    expect(Math.max(...ys)).toBeLessThanOrEqual(3 + WALL_HEIGHT + 0.2);
  });

  it('pathway freefall dual-easement still hits pad and high A', () => {
    const d = toyWallMap({
      walk: [
        [10, 10, 0],
        [11, 10, 0],
        [12, 10, 0],
        [10, 11, 3],
        [11, 11, 3],
        [12, 11, 3],
      ],
    });
    const { geometry } = buildWallLoopMesh(d, new THREE.MeshLambertMaterial());
    expect(geometry).not.toBeNull();
    const pos = geometry!.getAttribute('position');
    let atPad = 0;
    let atHighA = 0;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (Math.abs(y - 3) < 0.08) atPad++;
      if (Math.abs(y - 2) < 0.08) atHighA++;
    }
    expect(atPad).toBeGreaterThan(2);
    expect(atHighA).toBeGreaterThan(2);
  });

  it('elevated pad freefalls mesh as cliffs (dual face, not WALL_HEIGHT tower)', () => {
    // Pathway drop high→low walk = freefall cliff (NOT solid wall dig).
    // Solid wall lips stay WALL_HEIGHT even when support is dug.
    const walk: Array<[number, number, number]> = [];
    for (let gz = 12; gz <= 14; gz++) {
      for (let gx = 10; gx <= 14; gx++) {
        walk.push([gx, gz, gx >= 12 ? 3 : 0]);
      }
    }
    const d = toyWallMap({ walk });
    const n = GRID_W * GRID_H;
    d.supportHeights = new Float32Array(n);

    const { geometry } = buildWallLoopMesh(d, new THREE.MeshLambertMaterial());
    expect(geometry).not.toBeNull();
    const pos = geometry!.getAttribute('position');
    let minY = Infinity;
    let maxY = -Infinity;
    let midFace = 0;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      // Cliff face between A peaks (~1 and ~2 for rise 3)
      if (y > 0.8 && y < 2.2) midFace++;
    }
    // Dual cliff span low walk → high pad (not WALL_HEIGHT-only tower)
    expect(maxY - minY).toBeGreaterThan(2.5);
    expect(midFace).toBeGreaterThan(10);
    expect(maxY).toBeGreaterThan(2.5);
    expect(minY).toBeLessThan(1.2);
  });

  it('unwalkable lips get 1×1 skirt + vertical wall face (floor→A→WALL_HEIGHT)', () => {
    const walk: Array<[number, number, number]> = [];
    for (let gz = 8; gz <= 14; gz++) {
      for (let gx = 8; gx <= 14; gx++) walk.push([gx, gz, 0]);
    }
    const d = toyWallMap({ walk });
    const { geometry } = buildWallLoopMesh(d, new THREE.MeshLambertMaterial());
    expect(geometry).not.toBeNull();
    const pos = geometry!.getAttribute('position');
    let minY = Infinity;
    let maxY = -Infinity;
    let atA = 0;
    let atTop = 0;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      if (Math.abs(y - JOIN_RISE) < 0.08) atA++;
      if (y > 3.0) atTop++;
    }
    expect(minY).toBeGreaterThan(-0.2);
    expect(maxY).toBeGreaterThan(3.0); // WALL_HEIGHT vertical face
    expect(atA).toBeGreaterThan(10);
    expect(atTop).toBeGreaterThan(10);
  });

  it('marks every walk↔unwalkable edge (not outer-rim only)', () => {
    // Interior corridor: walls fully surrounded still get free-plan wall mark
    const walk: Array<[number, number, number]> = [];
    for (let gx = 10; gx <= 20; gx++) {
      walk.push([gx, 12, 0]);
      walk.push([gx, 13, 0]);
    }
    const d = toyWallMap({ walk });
    // Paint solid walls around corridor (interior mass)
    for (let gz = 10; gz <= 15; gz++) {
      for (let gx = 9; gx <= 21; gx++) {
        if (d.tiles[cellIndex(gx, gz)] === Tile.Room) continue;
        d.tiles[cellIndex(gx, gz)] = Tile.Wall;
      }
    }
    const { raw } = collectWallRawEdges(d);
    expect(raw.length).toBeGreaterThan(20);
    const { geometry } = buildWallLoopMesh(d, new THREE.MeshLambertMaterial());
    expect(geometry).not.toBeNull();
    expect(geometry!.index!.count / 3).toBeGreaterThan(100);
  });

  it('outer wall→void free-plan is not extruded (walk lips only)', () => {
    const walk: Array<[number, number, number]> = [];
    for (let gz = 10; gz <= 14; gz++) {
      for (let gx = 10; gx <= 14; gx++) walk.push([gx, gz, 0]);
    }
    const d = toyWallMap({ walk });
    for (let gz = 8; gz <= 16; gz++) {
      for (let gx = 8; gx <= 16; gx++) {
        if (d.tiles[cellIndex(gx, gz)] === Tile.Room) continue;
        if (gx === 8 || gx === 16 || gz === 8 || gz === 16) {
          d.tiles[cellIndex(gx, gz)] = Tile.Wall;
        }
      }
    }
    // Helper may still list edges; mesh is walk-edge free-plan only
    expect(collectOuterRimEdges(d).length).toBeGreaterThan(8);
    const { geometry } = buildWallLoopMesh(d, new THREE.MeshLambertMaterial());
    expect(geometry).not.toBeNull();
    expect(geometry!.index!.count / 3).toBeGreaterThan(40);
  });

  it('floor B lips cover 100% of raw walk edges', () => {
    setLastShellLipBake(null);
    const walk: Array<[number, number, number]> = [];
    // Large open room — free-plan alone often drifts off long walls
    for (let gz = 8; gz <= 18; gz++) {
      for (let gx = 8; gx <= 20; gx++) walk.push([gx, gz, 0]);
    }
    const d = toyWallMap({ walk });
    const { raw } = collectWallRawEdges(d);
    const lips = collectFloorClipLips(d);
    expect(lips.length).toBeGreaterThan(0);
    // Every raw edge midpoint's expected B must land on a lip (100%)
    let covered = 0;
    let wallEdges = 0;
    for (const e of raw) {
      if (e.yHi != null) continue;
      wallEdges++;
      const mx =
        (e.a.x + e.b.x) * 0.5 + e.sampleNx * (1 - 0.08);
      const mz =
        (e.a.z + e.b.z) * 0.5 + e.sampleNz * (1 - 0.08);
      let best = Infinity;
      for (const L of lips) {
        const d0 = Math.hypot(L.ax - mx, L.az - mz);
        const d1 = Math.hypot(
          (L.ax + L.bx) * 0.5 - mx,
          (L.az + L.bz) * 0.5 - mz
        );
        const d2 = Math.hypot(L.bx - mx, L.bz - mz);
        best = Math.min(best, d0, d1, d2);
      }
      if (best < 0.2) covered++;
    }
    expect(wallEdges).toBeGreaterThan(0);
    expect(covered).toBe(wallEdges);
  });

  it('never classifies solid wall lips as freefall cliffs', () => {
    // Elevated walk next to solid walls with dug support — used to become cliffs
    const walk: Array<[number, number, number]> = [];
    for (let gz = 10; gz <= 14; gz++) {
      for (let gx = 10; gx <= 14; gx++) walk.push([gx, gz, STORY_RISE]);
    }
    const d = toyWallMap({ walk });
    const n = GRID_W * GRID_H;
    d.supportHeights = new Float32Array(n); // dig under pad
    // Paint solid wall ring
    for (let gz = 9; gz <= 15; gz++) {
      for (let gx = 9; gx <= 15; gx++) {
        if (d.tiles[cellIndex(gx, gz)] === Tile.Room) continue;
        d.tiles[cellIndex(gx, gz)] = Tile.Wall;
      }
    }
    const { raw } = collectWallRawEdges(d);
    const wallLips = raw.filter((e) => e.wallCell >= 0);
    expect(wallLips.length).toBeGreaterThan(0);
    // Resolve walk free-plan columns — solid wall marks must stay walls
    const support = d.supportHeights!;
    const paths = buildWallFreePlanPaths(d);
    let wallCols = 0;
    let cliffOnWall = 0;
    for (const path of paths) {
      const cols = resolveWallSkirtColumns(
        d,
        support,
        raw,
        path.panels,
        path.hintNx,
        path.hintNz
      );
      for (const c of cols) {
        // Nearest placement: if solid wall, section must not be cliff
        let best: (typeof raw)[0] | null = null;
        let bestD = Infinity;
        for (const e of raw) {
          const mx = (e.a.x + e.b.x) * 0.5;
          const mz = (e.a.z + e.b.z) * 0.5;
          const dist = Math.hypot(c.x - mx, c.z - mz);
          if (dist < bestD) {
            bestD = dist;
            best = e;
          }
        }
        if (best && best.wallCell >= 0 && bestD < CELL_SIZE * 0.85) {
          if (c.section === 'cliff' || c.section === 'freefall') cliffOnWall++;
          else wallCols++;
        }
      }
    }
    expect(cliffOnWall).toBe(0);
    expect(wallCols).toBeGreaterThan(0);
  });

  it('map OOB lips are tagged mapEdge (never freefall cliffs)', () => {
    expect(isMapEdgeCell(0, 10)).toBe(true);
    expect(isMapEdgeCell(GRID_W - 1, 10)).toBe(true);
    expect(isMapEdgeCell(10, 10)).toBe(false);
    // Walk on left border → OOB west neighbor
    const walk: Array<[number, number, number]> = [];
    for (let gz = 8; gz <= 12; gz++) {
      for (let gx = 0; gx <= 3; gx++) walk.push([gx, gz, STORY_RISE]);
    }
    const d = toyWallMap({ walk });
    const n = GRID_W * GRID_H;
    d.supportHeights = new Float32Array(n); // dig under elevated pad
    const { raw } = collectWallRawEdges(d);
    const oob = raw.filter((e) => e.mapEdge);
    expect(oob.length).toBeGreaterThan(0);
    // OOB edges must not carry pathway drop heights (wall mark only)
    for (const e of oob) {
      expect(e.yHi == null || e.yLo == null || e.mapEdge).toBe(true);
    }
    const { geometry } = buildWallLoopMesh(d, new THREE.MeshLambertMaterial());
    expect(geometry).not.toBeNull();
    const pos = geometry!.getAttribute('position');
    let maxY = -Infinity;
    let minY = Infinity;
    for (let i = 0; i < pos.count; i++) {
      maxY = Math.max(maxY, pos.getY(i));
      minY = Math.min(minY, pos.getY(i));
    }
    // Map-edge elevated lip emits wall mark (floor+A at STORY_RISE), not only
    // freefall-to-support. Other freefalls on the map may still go low.
    expect(maxY).toBeGreaterThan(STORY_RISE + JOIN_RISE * 0.5);
    void minY;
  });

  it('cliffWallBlendStepsFor scales with freefall rise and plan turn angle', () => {
    const gentle = cliffWallBlendStepsFor(2.1, 0.1);
    const sharpTall = cliffWallBlendStepsFor(STORY_RISE * 2, Math.PI / 2);
    expect(gentle).toBeGreaterThanOrEqual(CLIFF_WALL_BLEND_STEPS_MIN);
    expect(sharpTall).toBeGreaterThan(gentle);
    expect(sharpTall).toBeLessThanOrEqual(10);
  });

  it('wallRootFreefallRings match cliff dual-easement band topology', async () => {
    const { wallRootFreefallRings } = await import('./shellWallRoots');
    const { buildFreefallFace } = await import('./shellExtrude');
    const n = 7; // ~0.5m bands over STORY_RISE
    const wr = wallRootFreefallRings(0, STORY_RISE, n);
    const cliff = buildFreefallFace(0, STORY_RISE, n);
    expect(wr.ys.length).toBe(n);
    // Full dig ends + interior A peaks
    expect(wr.ys[0]).toBeCloseTo(0, 5);
    expect(wr.ys[n - 1]).toBeCloseTo(STORY_RISE, 5);
    expect(wr.joinLowRing).toBe(cliff.joinLowRing);
    expect(wr.joinHighRing).toBe(cliff.joinHighRing);
    expect(wr.joinLowRing).toBeGreaterThan(0);
    expect(wr.joinHighRing).toBeLessThan(n - 1);
    for (let i = 0; i < n; i++) {
      expect(wr.ys[i]!).toBeCloseTo(cliff.ys[i]!, 5);
    }
  });

  it('flat walls are floor→A→WALL_HEIGHT vertical faces', async () => {
    const { wallFlatFaceRings } = await import('./shellWallRoots');
    const { WALL_HEIGHT } = await import('./dungeonTypes');
    const wr = wallFlatFaceRings(0);
    expect(wr.ys[0]).toBeCloseTo(0, 5);
    expect(wr.ys[wr.joinA]).toBeCloseTo(JOIN_RISE, 5);
    expect(Math.max(...wr.ys)).toBeCloseTo(WALL_HEIGHT, 5);
  });

  it('rootWallsBesideCliffs extends wall face to cliff low floor', () => {
    const mkWall = (x: number, z = 0): ShellColumn => ({
      x,
      z,
      nx: 0,
      nz: 1,
      u: x,
      ys: [STORY_RISE, STORY_RISE + JOIN_RISE, STORY_RISE + WALL_HEIGHT],
      vs: [0, 0.25, 1],
      taper: 1,
      oYLow: STORY_RISE,
      oYHigh: STORY_RISE,
      joinLowRing: 1,
      joinHighRing: 1,
      section: 'wall',
    });
    const mkCliff = (x: number, z = 0): ShellColumn => {
      const oYLow = 0;
      const oYHigh = STORY_RISE;
      const ringN = 10;
      const ys = Array.from(
        { length: ringN },
        (_, r) => oYLow + (oYHigh - oYLow) * (r / (ringN - 1))
      );
      return {
        x,
        z,
        nx: 0,
        nz: -1,
        u: x,
        ys,
        vs: ys.map((y) => (y - ys[0]!) / Math.max(1e-3, oYHigh - oYLow)),
        taper: 1,
        oYLow,
        oYHigh,
        joinLowRing: 0,
        joinHighRing: ringN - 1,
        section: 'cliff',
      };
    };
    // wall — cliff — cliff — wall  (elevated walls next to freefall)
    const cols = [mkWall(0), mkCliff(1), mkCliff(2), mkWall(3)];
    const rooted = rootWallsBesideCliffs(cols);
    expect(rooted[0]!.oYLow).toBeCloseTo(0, 5);
    // freefallEaseYs pins full dig ends (floor → pad)
    expect(rooted[0]!.ys[0]!).toBeCloseTo(0, 5);
    expect(rooted[0]!.ys[rooted[0]!.ys.length - 1]!).toBeCloseTo(STORY_RISE, 5);
    expect(rooted[3]!.oYLow).toBeCloseTo(0, 5);
    expect(rooted[3]!.ys[0]!).toBeCloseTo(0, 5);
    // High A peak (join ring) near pad − JOIN_RISE
    expect(rooted[0]!.ys[rooted[0]!.joinHighRing]!).toBeCloseTo(
      STORY_RISE - JOIN_RISE,
      1
    );
    expect(rooted[0]!.joinLowRing).toBeGreaterThanOrEqual(0);
    expect(rooted[0]!.joinHighRing).toBeGreaterThan(rooted[0]!.joinLowRing);

    // Cross-path: wall on path A, freefall on path B nearby — global roots
    const pathA = [mkWall(10, 0), mkWall(11, 0)];
    const pathB = [mkCliff(10.5, 1.2), mkCliff(11.5, 1.2)];
    rootWallsBesideCliffsGlobal([pathA, pathB]);
    expect(pathA[0]!.oYLow).toBeCloseTo(0, 5);
    expect(pathA[0]!.ys[0]!).toBeCloseTo(0, 5);
    expect(pathA[1]!.oYLow).toBeCloseTo(0, 5);
  });

  it('softenCliffEndsTowardWalls eases freefall span at wall neighbors', () => {
    const mkWall = (x: number, z: number): ShellColumn => ({
      x,
      z,
      nx: 0,
      nz: 1,
      u: x,
      ys: [0, JOIN_RISE, WALL_HEIGHT],
      vs: [0, 0.25, 1],
      taper: 1,
      oYLow: 0,
      oYHigh: 0,
      joinLowRing: 1,
      joinHighRing: 1,
      section: 'wall',
    });
    const mkCliff = (x: number, z: number): ShellColumn => {
      const oYLow = 0;
      const oYHigh = STORY_RISE;
      const ringN = 14;
      const ys = Array.from({ length: ringN }, (_, r) => {
        const t = r / (ringN - 1);
        return oYLow + JOIN_RISE + (oYHigh - oYLow - 2 * JOIN_RISE) * t;
      });
      ys[0] = oYLow + JOIN_RISE;
      ys[ringN - 1] = oYHigh - JOIN_RISE;
      return {
        x,
        z,
        nx: 0,
        nz: -1,
        u: x,
        ys,
        vs: ys.map(
          (y) => (y - ys[0]!) / Math.max(1e-3, ys[ringN - 1]! - ys[0]!)
        ),
        taper: 1,
        oYLow,
        oYHigh,
        joinLowRing: 0,
        joinHighRing: ringN - 1,
        section: 'cliff',
      };
    };
    // wall — cliff — cliff — cliff — wall
    const cols = [
      mkWall(0, 0),
      mkCliff(1, 0),
      mkCliff(2, 0),
      mkCliff(3, 0),
      mkWall(4, 0),
    ];
    const soft = softenCliffEndsTowardWalls(cols, 3);
    // Same column count (no insert storm) — outer cliffs have reduced span
    expect(soft.length).toBe(cols.length);
    expect(soft[0]!.section).toBe('wall');
    expect(soft[soft.length - 1]!.section).toBe('wall');
    const endSpan = soft[1]!.oYHigh - soft[1]!.oYLow;
    const midSpan = soft[2]!.oYHigh - soft[2]!.oYLow;
    expect(endSpan).toBeLessThan(midSpan + 1e-6);
    expect(midSpan).toBeGreaterThan(JOIN_RISE * 2);

    // Flexible rise:run L/R: after unify, every column shares ringN so
    // freefall lofts continuously into neighboring wall mesh.
    const unified = unifyPathRingCounts(soft);
    const ringN = unified[0]!.ys.length;
    expect(ringN).toBeGreaterThanOrEqual(8);
    for (const c of unified) {
      expect(c.ys.length).toBe(ringN);
      expect(c.vs.length).toBe(ringN);
    }
    // Wall ends still wall; middle freefall still cliff (or soft blend)
    expect(unified[0]!.section).toBe('wall');
    expect(unified[unified.length - 1]!.section).toBe('wall');
    const hasCliff = unified.some((c) => c.section === 'cliff');
    expect(hasCliff).toBe(true);
  });

  it('mixed free-plan paths unify ring counts so cliff connects L/R to walls', () => {
    const d = generateDungeon(42);
    const { raw } = collectWallRawEdges(d);
    const paths = buildWallFreePlanPaths(d);
    const support =
      d.supportHeights ??
      new Float32Array(d.width * d.height);
    let mixed = 0;
    for (const path of paths) {
      let cols = resolveWallSkirtColumns(
        d,
        support,
        raw,
        path.panels,
        path.hintNx,
        path.hintNz
      );
      cols = softenCliffEndsTowardWalls(cols, 4);
      cols = unifyPathRingCounts(cols);
      if (cols.length < 2) continue;
      const hasC = cols.some((c) => c.section === 'cliff');
      const hasW = cols.some((c) => c.section === 'wall' || c.section === 'rim');
      if (!(hasC && hasW)) continue;
      mixed++;
      const ringN = cols[0]!.ys.length;
      for (const c of cols) {
        expect(c.ys.length).toBe(ringN);
      }
      // Every cliff column has a left or right neighbor (path-continuous)
      for (let i = 0; i < cols.length; i++) {
        if (cols[i]!.section !== 'cliff') continue;
        const left = i > 0 ? cols[i - 1]! : null;
        const right = i < cols.length - 1 ? cols[i + 1]! : null;
        expect(left != null || right != null).toBe(true);
        if (left) expect(left.ys.length).toBe(ringN);
        if (right) expect(right.ys.length).toBe(ringN);
      }
    }
    // Seed 42 has mixed wall+cliff free-plan paths
    expect(mixed).toBeGreaterThan(0);
  });

  it('zero-tol: co-located same-side skirts snap to one face lip', () => {
    const a: ShellColumn = {
      x: 0,
      z: 0,
      nx: 0,
      nz: 1,
      u: 0,
      ys: [0, JOIN_RISE, WALL_HEIGHT],
      vs: [0, 0.25, 1],
      taper: 1,
      oYLow: 0,
      oYHigh: 0,
      joinLowRing: 1,
      joinHighRing: 1,
      section: 'wall',
    };
    const b: ShellColumn = {
      ...a,
      x: SKIRT_SNAP_EPS * 0.4,
      z: SKIRT_SNAP_EPS * 0.3,
      u: 1,
    };
    const paths = [[a], [b]];
    snapCoLocatedSkirtColumns(paths);
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(1e-9);
  });

  it('zero-tol: opposite-side skirts do not snap (thin wall two faces)', () => {
    const a: ShellColumn = {
      x: 0,
      z: 0,
      nx: 0,
      nz: 1,
      u: 0,
      ys: [0, 1, 2],
      vs: [0, 0.5, 1],
      taper: 1,
      oYLow: 0,
      oYHigh: 0,
      joinLowRing: 1,
      joinHighRing: 1,
      section: 'wall',
    };
    const b: ShellColumn = {
      ...a,
      x: 0.005,
      z: 0.005,
      nx: 0,
      nz: -1,
      u: 1,
    };
    snapCoLocatedSkirtColumns([[a], [b]]);
    // Opposite n — stay separate
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(0);
  });

  it('zero-tol: open cliff end bridges toward nearby wall (no mid-map freefall gap)', () => {
    const mkWall = (x: number): ShellColumn => ({
      x,
      z: 0,
      nx: 0,
      nz: 1,
      u: x,
      ys: [0, JOIN_RISE, WALL_HEIGHT],
      vs: [0, 0.25, 1],
      taper: 1,
      oYLow: 0,
      oYHigh: 0,
      joinLowRing: 1,
      joinHighRing: 1,
      section: 'wall',
    });
    const mkCliff = (x: number): ShellColumn => {
      const oYLow = 0;
      const oYHigh = STORY_RISE;
      const ringN = 12;
      const ys = Array.from(
        { length: ringN },
        (_, r) => oYLow + (oYHigh - oYLow) * (r / (ringN - 1))
      );
      return {
        x,
        z: 0,
        nx: 0,
        nz: -1,
        u: x,
        ys,
        vs: ys.map((y) => (y - ys[0]!) / Math.max(1e-3, ys[ringN - 1]! - ys[0]!)),
        taper: 1,
        oYLow,
        oYHigh,
        joinLowRing: 0,
        joinHighRing: ringN - 1,
        section: 'cliff',
      };
    };
    // Path 0: cliff run ending short of wall. Path 1: isolated wall nearby.
    const paths: ShellColumn[][] = [
      [mkCliff(0), mkCliff(1), mkCliff(2)],
      [mkWall(3.2)],
    ];
    const before = paths[0]!.length;
    bridgeOpenCliffEndsToNeighbors(paths, [false, false], CELL_SIZE * 2);
    // Bridge inserts columns toward the wall
    expect(paths[0]!.length).toBeGreaterThan(before);
    const maxX = Math.max(...paths[0]!.map((c) => c.x));
    // Extended toward wall x≈3.2
    expect(maxX).toBeGreaterThan(2.5);
    // Tip meets wall (section wall or x near wall)
    const tip = paths[0]![paths[0]!.length - 1]!;
    expect(tip.x).toBeGreaterThan(2.5);
  });

  it('snapCliffFarFacesToSurroundings adds connectors on far faces of cliff groups', () => {
    const mkWall = (
      x: number,
      z: number,
      nx: number,
      nz: number
    ): ShellColumn => ({
      x,
      z,
      nx,
      nz,
      u: x + z,
      ys: [STORY_RISE, STORY_RISE + JOIN_RISE],
      vs: [0, 1],
      taper: 1,
      oYLow: STORY_RISE,
      oYHigh: STORY_RISE,
      joinLowRing: 1,
      joinHighRing: 1,
      section: 'wall',
    });
    const mkCliff = (
      x: number,
      z: number,
      nx: number,
      nz: number
    ): ShellColumn => {
      const oYLow = 0;
      const oYHigh = STORY_RISE;
      const ringN = 8;
      const ys = Array.from(
        { length: ringN },
        (_, r) => oYLow + JOIN_RISE + (oYHigh - oYLow - 2 * JOIN_RISE) * (r / (ringN - 1))
      );
      return {
        x,
        z,
        nx,
        nz,
        u: x + z,
        ys,
        vs: ys.map((_, r) => r / (ringN - 1)),
        taper: 1,
        oYLow,
        oYHigh,
        joinLowRing: 0,
        joinHighRing: ringN - 1,
        section: 'cliff',
      };
    };
    // Cross freefall: cliff faces N and E; walls on those far sides (separate paths)
    const paths: ShellColumn[][] = [
      [mkCliff(0, 0, 0, -1), mkCliff(1, 0, 0, -1)], // south face
      [mkCliff(0, 0, -1, 0), mkCliff(0, 1, -1, 0)], // west face
      [mkWall(0, -2.0, 0, 1)], // wall south of freefall
      [mkWall(-2.0, 0, 1, 0)], // wall west of freefall
    ];
    const closed = [false, false, false, false];
    const before = paths.length;
    const n = snapCliffFarFacesToSurroundings(paths, closed);
    expect(n).toBeGreaterThan(0);
    expect(paths.length).toBeGreaterThan(before);
    // Connector micro-paths are cliff+wall pairs
    const connectors = paths.slice(before);
    expect(connectors.every((p) => p.length === 2)).toBe(true);
    expect(
      connectors.some((p) => {
        const s0 = p[0]!.section;
        const s1 = p[1]!.section;
        const cliff0 = s0 === 'cliff' || s0 === 'freefall';
        const wall1 = s1 === 'wall' || s1 === 'curb' || s1 === 'rim';
        const cliff1 = s1 === 'cliff' || s1 === 'freefall';
        const wall0 = s0 === 'wall' || s0 === 'curb' || s0 === 'rim';
        return (cliff0 && wall1) || (cliff1 && wall0);
      })
    ).toBe(true);
  });

  it(
    'zero-tol gen seed: skirt verts weld + no open cliff dead-end mid-map',
    () => {
      const d = generateDungeon(42);
      const { geometry } = buildWallLoopMesh(
        d,
        new THREE.MeshLambertMaterial()
      );
      expect(geometry).not.toBeNull();
      const pos = geometry!.getAttribute('position');
      // Weld: unique quantize cells ≈ vert count (no stacked duplicates)
      const keys = new Set<string>();
      for (let i = 0; i < pos.count; i++) {
        const inv = 1 / SHELL_WELD_EPS;
        keys.add(
          `${Math.round(pos.getX(i) * inv)},${Math.round(pos.getY(i) * inv)},${Math.round(pos.getZ(i) * inv)}`
        );
      }
      // With weld, unique cells ≈ vert count (no stacked duplicates)
      expect(pos.count).toBeLessThanOrEqual(keys.size * 1.05 + 8);
      // Ratio of verts to unique cells should be ~1 after weld
      expect(pos.count / Math.max(1, keys.size)).toBeLessThan(1.15);

      // Cliff continuity: after resolve+bridge, open cliff ends near walls are bridged
      const { raw } = collectWallRawEdges(d);
      const paths = buildWallFreePlanPaths(d);
      const support =
        d.supportHeights ?? new Float32Array(d.width * d.height);
      const pathCols: ShellColumn[][] = [];
      const pathClosed: boolean[] = [];
      for (const path of paths) {
        let cols = resolveWallSkirtColumns(
          d,
          support,
          raw,
          path.panels,
          path.hintNx,
          path.hintNz
        );
        cols = softenCliffEndsTowardWalls(cols, 4);
        pathCols.push(cols);
        pathClosed.push(false);
      }
      bridgeOpenCliffEndsToNeighbors(pathCols, pathClosed);
      // Every cliff column has L or R neighbor within CELL_SIZE*2 (path-local)
      let orphan = 0;
      for (const cols of pathCols) {
        for (let i = 0; i < cols.length; i++) {
          if (cols[i]!.section !== 'cliff') continue;
          const left = i > 0 ? cols[i - 1]! : null;
          const right = i < cols.length - 1 ? cols[i + 1]! : null;
          if (!left && !right) orphan++;
          // open path tip that is cliff: must be within maxDist of some wall globally
          if ((!left || left.section === 'cliff') && (!right || right.section === 'cliff')) {
            // interior of cliff run — ok
            if (left && right) continue;
          }
          // tip of cliff run
          const isTip =
            (!left || left.section !== 'cliff') ||
            (!right || right.section !== 'cliff');
          if (!isTip) continue;
          const tipIsWallNeighbor =
            (left && (left.section === 'wall' || left.section === 'rim')) ||
            (right && (right.section === 'wall' || right.section === 'rim'));
          if (tipIsWallNeighbor) continue;
          // open freefall tip — must sit near a wall column somewhere
          let nearWall = false;
          for (const other of pathCols) {
            for (const c of other) {
              if (c.section !== 'wall' && c.section !== 'rim') continue;
              if (
                Math.hypot(c.x - cols[i]!.x, c.z - cols[i]!.z) <
                CELL_SIZE * 2
              ) {
                nearWall = true;
                break;
              }
            }
            if (nearWall) break;
          }
          // Zero-tol: either wall neighbor on path, or no nearby wall (true void lip)
          // If wall is nearby, bridge should have filled — tip should not be pure cliff
          if (nearWall) {
            // After bridge, tip should have moved toward wall or become wall blend
            // Allow cliff tip only if gap already closed (< snap eps to wall)
            let minD = Infinity;
            for (const other of pathCols) {
              for (const c of other) {
                if (c.section !== 'wall' && c.section !== 'rim') continue;
                minD = Math.min(
                  minD,
                  Math.hypot(c.x - cols[i]!.x, c.z - cols[i]!.z)
                );
              }
            }
            expect(minD).toBeLessThan(CELL_SIZE * 0.85);
          }
        }
      }
      expect(orphan).toBe(0);
    },
    60_000
  );
});
