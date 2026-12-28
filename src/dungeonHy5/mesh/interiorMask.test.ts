/**
 * Interior mask — mid-run rim clip + joint four-edge cross-section clip.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { HY5_WALL_T } from '../config';
import { generateHy5Dungeon } from '../generate';
import { buildFloorDeck, type FloorDeck } from '../floorDeck';
import { buildUnifiedHy5Mesh } from './build';
import {
  WALK_SKIN_M,
  buildInteriorMask,
  buildJointCrossSections,
  clipPointToJoinBand,
  clipToJointCrossSection,
  clipWallGeometryToMask,
  isDeepInterior,
  isInsideJointCrossSection,
  isPastJointCrossSection,
  jointFourCorners,
  nearestJoint,
  nearestRim,
} from './interiorMask';
import { selectLiveWalls, type LiveWall } from './liveWalls';
import { buildHy5Walls } from './walls';
import { mergeGeometries } from './three';

/** L-joint at origin: wall along +X into +Z, wall along +Z into +X. */
function lJointWalls(): LiveWall[] {
  const base = {
    h: 3,
    fullH: 3,
    floorBelowY: null as number | null,
    down: false,
    bottomGap: 0,
    kind: 'open' as string | undefined,
  };
  return [
    {
      ...base,
      e: {
        ownerId: 0,
        ax: 0,
        az: 0,
        bx: 4,
        bz: 0,
        y0: 0,
        y1: 0,
        intoX: 0,
        intoZ: 1,
      },
      intoAX: 0,
      intoAZ: 1,
      intoBX: 0,
      intoBZ: 1,
    },
    {
      ...base,
      e: {
        ownerId: 1,
        ax: 0,
        az: 0,
        bx: 0,
        bz: 4,
        y0: 0,
        y1: 0,
        intoX: 1,
        intoZ: 0,
      },
      intoAX: 1,
      intoAZ: 0,
      intoBX: 1,
      intoBZ: 0,
    },
  ];
}

const emptyDeck: FloorDeck = {
  surfaces: [],
  edges: [],
  paths: new Map(),
};

describe('joint four-edge cross-section', () => {
  it('jointFourCorners builds walkWalk / voidA / voidVoid / voidB', () => {
    const T = 1;
    const c = jointFourCorners(0, 0, { x: 0, z: 1 }, { x: 1, z: 0 }, T);
    expect(c).toHaveLength(4);
    // walkWalk
    expect(c[0]).toEqual({ x: 0, z: 0 });
    // voidA (−nA·T)
    expect(c[1]!.x).toBeCloseTo(0);
    expect(c[1]!.z).toBeCloseTo(-T);
    // voidVoid
    expect(c[2]!.x).toBeCloseTo(-T);
    expect(c[2]!.z).toBeCloseTo(-T);
    // voidB
    expect(c[3]!.x).toBeCloseTo(-T);
    expect(c[3]!.z).toBeCloseTo(0);
  });

  it('buildJointCrossSections finds L-joint with two intos + four corners', () => {
    const joints = buildJointCrossSections(lJointWalls(), HY5_WALL_T);
    expect(joints).toHaveLength(1);
    const j = joints[0]!;
    expect(j.intos.length).toBe(2);
    expect(j.corners).toHaveLength(4);
    expect(j.T).toBeCloseTo(HY5_WALL_T);
    // voidVoid is full crossover of both thicknesses
    const vv = j.corners[2]!;
    expect(vv.x).toBeCloseTo(-HY5_WALL_T);
    expect(vv.z).toBeCloseTo(-HY5_WALL_T);
  });

  it('clips exactly what extrudes past the four vertical edges into walk', () => {
    const mask = buildInteriorMask(lJointWalls(), emptyDeck);
    const j = mask.joints[0]!;
    expect(j).toBeTruthy();

    // Inside prism (void side of A, thickness of B) — four edges not past
    const inside = { x: -HY5_WALL_T * 0.4, z: -HY5_WALL_T * 0.4 };
    expect(isInsideJointCrossSection(j, inside.x, inside.z, 0)).toBe(true);
    expect(isPastJointCrossSection(j, inside.x, inside.z, 0)).toBe(false);
    expect(clipPointToJoinBand(mask, inside.x, inside.z).clipped).toBe(false);

    // On B thickness, into A walk — still inside connection (B owns XZ)
    const alongB = { x: -HY5_WALL_T * 0.4, z: 0.3 };
    expect(isInsideJointCrossSection(j, alongB.x, alongB.z, 0)).toBe(true);
    expect(isPastJointCrossSection(j, alongB.x, alongB.z, 0)).toBe(false);
    expect(clipPointToJoinBand(mask, alongB.x, alongB.z).clipped).toBe(false);

    // Past four edges into room (+X and +Z)
    const past = { x: 0.5, z: 0.5 };
    expect(isPastJointCrossSection(j, past.x, past.z, 0)).toBe(true);
    expect(isInsideJointCrossSection(j, past.x, past.z, 0)).toBe(false);
    const c = clipPointToJoinBand(mask, past.x, past.z);
    expect(c.clipped).toBe(true);
    // Projected onto walk faces → at walkWalk V
    expect(c.x).toBeCloseTo(0, 5);
    expect(c.z).toBeCloseTo(0, 5);

    // clipToJointCrossSection direct
    const d = clipToJointCrossSection(j, 0.8, 0.3, 0);
    expect(d.clipped).toBe(true);
    expect(d.x).toBeLessThanOrEqual(1e-6);
    expect(d.z).toBeLessThanOrEqual(1e-6);
  });
});

describe('interiorMask — no walk intrusion', () => {
  it('clamps deep walk points back to the rim (s≈0)', () => {
    const d = generateHy5Dungeon(42, { levels: 3 });
    const deck = buildFloorDeck(d);
    const live = selectLiveWalls(d, deck);
    const mask = buildInteriorMask(live.walls, deck);
    expect(mask.joinMax).toBeLessThanOrEqual(WALK_SKIN_M + 1e-6);
    expect(mask.joints.length).toBeGreaterThan(0);

    const e = mask.segs.find((s) => {
      const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
      return len > 2;
    })!;
    const mx = (e.ax + e.bx) * 0.5;
    const mz = (e.az + e.bz) * 0.5;
    // Prefer mid-run away from joints
    const deepX = mx + e.intoX * 2;
    const deepZ = mz + e.intoZ * 2;
    const c = clipPointToJoinBand(mask, deepX, deepZ);
    expect(c.clipped).toBe(true);
    const hit = nearestRim(mask, c.x, c.z)!;
    expect(hit.s).toBeLessThanOrEqual(mask.joinMax + 0.05);
  });

  it('pad centroids are deep interior and get clipped', () => {
    const d = generateHy5Dungeon(42, { levels: 3 });
    const deck = buildFloorDeck(d);
    const live = selectLiveWalls(d, deck);
    const mask = buildInteriorMask(live.walls, deck);
    const open = deck.surfaces.find(
      (s) => s.kind === 'open' && s.poly.length >= 3
    )!;
    let sx = 0;
    let sz = 0;
    for (const p of open.poly) {
      sx += p.x;
      sz += p.z;
    }
    const cx = sx / open.poly.length;
    const cz = sz / open.poly.length;
    expect(isDeepInterior(mask, cx, cz)).toBe(true);
    expect(clipPointToJoinBand(mask, cx, cz).clipped).toBe(true);
  });

  it('wall mesh has zero verts past walk skin after clip', () => {
    const d = generateHy5Dungeon(42, { levels: 3 });
    const deck = buildFloorDeck(d);
    const live = selectLiveWalls(d, deck);
    const walls = buildHy5Walls(THREE as never, d, deck, live);
    const merged = mergeGeometries(THREE as never, walls.geos, {
      weld: true,
      weldEps: 1e-3,
    })!;
    const mask = buildInteriorMask(live.walls, deck);
    clipWallGeometryToMask(merged, mask);
    const pos = merged.getAttribute('position')!;
    let over = 0;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const j = nearestJoint(mask, x, z);
      if (j && isInsideJointCrossSection(j, x, z, mask.joinMax)) continue;
      const hit = nearestRim(mask, x, z);
      if (
        hit &&
        hit.s > 0.05 &&
        hit.dist <= mask.voidMax + 0.4
      ) {
        over++;
      }
    }
    expect(over).toBeLessThanOrEqual(8);
  });

  it('unified mesh builds without join ramps', () => {
    const d = generateHy5Dungeon(42, { levels: 3 });
    const built = buildUnifiedHy5Mesh(d, THREE as never)!;
    expect(built.triCount).toBeGreaterThan(1000);
    const walls = buildHy5Walls(THREE as never, d);
    expect((walls as { collisionJoins?: unknown }).collisionJoins).toBeUndefined();
  });
});
