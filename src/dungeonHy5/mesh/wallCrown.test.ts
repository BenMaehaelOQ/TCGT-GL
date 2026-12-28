/**
 * Wall crown plant pads — jump landings on parapets.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { HY5_WALL_T } from '../config';
import { generateHy5Dungeon } from '../generate';
import { extrudeWallCrown, WALL_CROWN_WALK_M } from './extrude';
import { buildUnifiedHy5Mesh } from './build';
import { buildHy5Walls } from './walls';
import { buildFloorDeck } from '../floorDeck';
import { selectLiveWalls } from './liveWalls';

describe('wall crown plant pads', () => {
  it('crown top has +Y normal and spans void+walk', () => {
    const g = extrudeWallCrown(
      THREE as never,
      0,
      0,
      2,
      0,
      0,
      0,
      0,
      1, // into +Z
      3,
      false
    )!;
    const pos = g.getAttribute('position')!;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let y = 0;
    for (let i = 0; i < pos.count; i++) {
      minZ = Math.min(minZ, pos.getZ(i));
      maxZ = Math.max(maxZ, pos.getZ(i));
      y = pos.getY(i);
    }
    expect(y).toBeCloseTo(3, 5);
    // into walk +Z and void −Z
    expect(maxZ).toBeCloseTo(WALL_CROWN_WALK_M, 5);
    expect(minZ).toBeCloseTo(-HY5_WALL_T, 5);

    // +Y winding
    const idx = g.index!;
    const i0 = idx.getX(0);
    const i1 = idx.getX(1);
    const i2 = idx.getX(2);
    const ax = pos.getX(i1) - pos.getX(i0);
    const az = pos.getZ(i1) - pos.getZ(i0);
    const bx = pos.getX(i2) - pos.getX(i0);
    const bz = pos.getZ(i2) - pos.getZ(i0);
    const ny = az * bx - ax * bz; // cross y component in XZ: az*bx - ax*bz... 
    // n = a × b; ny = az*bx - ax*bz? ny = az * bx - ax * bz is wrong
    // ny = az * bx - ax * bz → actually ny = a.z*b.x - a.x*b.z
    const ny2 = az * bx - ax * bz;
    void ny;
    // a×b = (ay*bz - az*by, az*bx - ax*bz, ax*by - ay*bx)
    const nY = az * bx - ax * bz;
    // For horizontal top with a along +X, b into -Z-ish: ny > 0
    expect(nY).toBeGreaterThan(0);
    void ny2;
  });

  it('unified plant floors include crowns', () => {
    const d = generateHy5Dungeon(42, { levels: 3 });
    const deck = buildFloorDeck(d);
    const live = selectLiveWalls(d, deck);
    const walls = buildHy5Walls(THREE as never, d, deck, live);
    expect(walls.collisionCrowns.length).toBeGreaterThan(100);
    const built = buildUnifiedHy5Mesh(d, THREE as never)!;
    const floorTris =
      (built.collisionFloorMesh.geometry.index?.count ?? 0) / 3;
    expect(floorTris).toBeGreaterThan(500);
  });
});
