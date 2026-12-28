/**
 * Collision slabs: neighbor ends share exact verts (welded mesh, no mid backends).
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { extrudeWallSlab } from './extrude';
import { mergeGeometries } from './three';
import { generateHy5Dungeon } from '../generate';
import { buildHy5Walls } from './walls';
import { buildUnifiedHy5Mesh } from './build';

describe('collision slab shared joints', () => {
  it('two mitered segments share corner verts after weld (no mid-run endcaps)', () => {
    // L-shaped walls meeting at origin: into mitered along (1,1)/√2
    const inv = Math.SQRT1_2;
    const a = extrudeWallSlab(
      THREE as never,
      0,
      0,
      2,
      0,
      0,
      0,
      0,
      1,
      2,
      false,
      inv,
      inv, // into A (miter)
      0,
      1, // into B
      false, // no free end at joint
      true // free at far B
    )!;
    const b = extrudeWallSlab(
      THREE as never,
      0,
      0,
      0,
      2,
      0,
      0,
      1,
      0,
      2,
      false,
      inv,
      inv, // into A miter same as a.intoA
      1,
      0,
      false,
      true
    )!;

    const raw = mergeGeometries(THREE as never, [a.clone(), b.clone()], {
      weld: false,
    })!;
    const welded = mergeGeometries(THREE as never, [a, b], {
      weld: true,
      weldEps: 1e-3,
    })!;
    // Shared corner walk/void × bot/top = 4 verts collapse across segs
    expect(welded.getAttribute('position')!.count).toBeLessThan(
      raw.getAttribute('position')!.count
    );
    // At least the joint corner positions exist once each
    const pos = welded.getAttribute('position')!;
    const keys = new Set<string>();
    for (let i = 0; i < pos.count; i++) {
      keys.add(
        `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`
      );
    }
    expect(keys.size).toBe(pos.count); // no spatial dups left
  });

  it('seed 42 collision walls weld: unique positions ≈ vert count', () => {
    const d = generateHy5Dungeon(42, { levels: 3 });
    const walls = buildHy5Walls(THREE as never, d);
    const merged = mergeGeometries(THREE as never, walls.collisionSlabs, {
      weld: true,
      weldEps: 1e-3,
    })!;
    const pos = merged.getAttribute('position')!;
    const keys = new Set<string>();
    for (let i = 0; i < pos.count; i++) {
      keys.add(
        `${Math.round(pos.getX(i) * 1e3)},${Math.round(pos.getY(i) * 1e3)},${Math.round(pos.getZ(i) * 1e3)}`
      );
    }
    // Welded lattice: almost no leftover spatial duplicates
    expect(1 - keys.size / pos.count).toBeLessThan(0.02);
  });

  it('unified mesh collision walls are fewer verts than raw slab concat', () => {
    const d = generateHy5Dungeon(42, { levels: 3 });
    const walls = buildHy5Walls(THREE as never, d);
    let rawVerts = 0;
    for (const g of walls.collisionSlabs) {
      rawVerts += g.getAttribute('position')!.count;
    }
    const built = buildUnifiedHy5Mesh(d, THREE as never)!;
    const collW = built.collisionWallMesh.geometry.getAttribute('position')!;
    expect(collW.count).toBeLessThan(rawVerts);
    expect(collW.count).toBeGreaterThan(rawVerts * 0.4); // not over-collapsed
  });
});
