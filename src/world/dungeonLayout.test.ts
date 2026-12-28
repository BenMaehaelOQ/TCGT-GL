import { describe, expect, it } from 'vitest';
import { GRID_H, GRID_W, Tile, cellIndex } from './dungeonTypes';
import { digCorridor } from './dungeonLayout';

function hallCenters(tiles: Uint8Array): { x: number; z: number }[] {
  const pts: { x: number; z: number }[] = [];
  for (let z = 0; z < GRID_H; z++) {
    for (let x = 0; x < GRID_W; x++) {
      if (tiles[cellIndex(x, z)] === Tile.Hall) pts.push({ x, z });
    }
  }
  return pts;
}

/**
 * True if a cardinal path from A to B alternates headings (stair-step).
 * Used only as a negative shape check on the dig centerline reconstruct.
 */
function pathHasStairStep(path: { x: number; z: number }[]): boolean {
  if (path.length < 3) return false;
  const dirs: string[] = [];
  for (let i = 1; i < path.length; i++) {
    const dx = path[i]!.x - path[i - 1]!.x;
    const dz = path[i]!.z - path[i - 1]!.z;
    if (dx === 0 && dz === 0) continue;
    dirs.push(`${Math.sign(dx)},${Math.sign(dz)}`);
  }
  let flips = 0;
  for (let i = 1; i < dirs.length; i++) {
    if (dirs[i] !== dirs[i - 1]) flips++;
  }
  // More than one heading change ⇒ stair-step or multi-bend
  return flips > 1;
}

describe('digCorridor', () => {
  it('digs axis-straight when endpoints share a row', () => {
    const tiles = new Uint8Array(GRID_W * GRID_H).fill(Tile.Void);
    let calls = 0;
    digCorridor(tiles, () => {
      calls++;
      return 0.5;
    }, 5, 10, 15, 10, 1);
    // Straight run never needs bend RNG for direction (may not call rng at all)
    void calls;
    for (let x = 5; x <= 15; x++) {
      expect(tiles[cellIndex(x, 10)]).toBe(Tile.Hall);
    }
  });

  it('digs a single L (at most one bend), never stair-step', () => {
    const tiles = new Uint8Array(GRID_W * GRID_H).fill(Tile.Void);
    // Fixed rng → X-first L: (5,8) → (12,8) → (12,14)
    digCorridor(tiles, () => 0.2, 5, 8, 12, 14, 1);

    // Both legs present
    for (let x = 5; x <= 12; x++) {
      expect(tiles[cellIndex(x, 8)]).toBe(Tile.Hall);
    }
    for (let z = 8; z <= 14; z++) {
      expect(tiles[cellIndex(12, z)]).toBe(Tile.Hall);
    }

    // Reconstruct centerline: only cells on the L, ordered
    const path: { x: number; z: number }[] = [];
    for (let x = 5; x <= 12; x++) path.push({ x, z: 8 });
    for (let z = 9; z <= 14; z++) path.push({ x: 12, z });
    expect(pathHasStairStep(path)).toBe(false);

    // Diagonal cell of a stair-step (e.g. 6,9) should stay void
    expect(tiles[cellIndex(6, 9)]).toBe(Tile.Void);
    expect(tiles[cellIndex(7, 10)]).toBe(Tile.Void);
  });

  it('Z-first L when rng ≥ 0.5', () => {
    const tiles = new Uint8Array(GRID_W * GRID_H).fill(Tile.Void);
    digCorridor(tiles, () => 0.9, 5, 8, 12, 14, 1);
    for (let z = 8; z <= 14; z++) {
      expect(tiles[cellIndex(5, z)]).toBe(Tile.Hall);
    }
    for (let x = 5; x <= 12; x++) {
      expect(tiles[cellIndex(x, 14)]).toBe(Tile.Hall);
    }
  });

  it('does not create multi-alternation corridors on random seeds', () => {
    // Smoke: for several rng streams, hall cells stay on the L hull
    for (let seed = 0; seed < 8; seed++) {
      const tiles = new Uint8Array(GRID_W * GRID_H).fill(Tile.Void);
      let u = seed * 0.13;
      digCorridor(
        tiles,
        () => {
          u = (u + 0.37) % 1;
          return u;
        },
        4,
        6,
        18,
        20,
        1
      );
      const halls = hallCenters(tiles);
      // Every hall cell is on x=4 (vertical leg) or z=6 (horiz) or x=18 or z=20
      // depending on bend order — on the two axis-aligned legs of some L.
      for (const p of halls) {
        const onL =
          (p.z === 6 && p.x >= 4 && p.x <= 18) ||
          (p.x === 18 && p.z >= 6 && p.z <= 20) ||
          (p.x === 4 && p.z >= 6 && p.z <= 20) ||
          (p.z === 20 && p.x >= 4 && p.x <= 18);
        expect(onL).toBe(true);
      }
    }
  });
});
