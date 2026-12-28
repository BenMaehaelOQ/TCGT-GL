import { describe, expect, it } from 'vitest';
import { generateDungeon } from './DungeonGenerator';
import {
  CELL_SIZE,
  HALF_D,
  HALF_W,
  cellIndex,
  isWalkableTile,
  type TileId,
} from './dungeonTypes';
import { makeShellBucket } from './shellMesh';
import { extrudeAlongWallFreePlan } from './shellPaths';
import { ensureWalkableUnderShellLips } from './shellWalkExpand';
import { appendWalkPadFloorToShell } from './shellFloorPads';

describe('ensureWalkableUnderShellLips', () => {
  it('paints walkable under skirt B (no lip over pure void/wall)', () => {
    const d = generateDungeon(570434412);
    const wall = makeShellBucket();
    extrudeAlongWallFreePlan(d, { wall, cliff: makeShellBucket() });
    expect(wall.skirtB && wall.skirtB.length >= 3).toBe(true);

    const painted = ensureWalkableUnderShellLips(d, wall);
    expect(painted).toBeGreaterThanOrEqual(0);

    let overBlocking = 0;
    const skirtB = wall.skirtB!;
    for (let s = 0; s < skirtB.length; s += 3) {
      const bx = skirtB[s]!;
      const bz = skirtB[s + 2]!;
      const gx = Math.floor((bx + HALF_W) / CELL_SIZE);
      const gz = Math.floor((bz + HALF_D) / CELL_SIZE);
      if (gx <= 0 || gz <= 0 || gx >= d.width - 1 || gz >= d.height - 1) {
        continue; // map border ok
      }
      const t = d.tiles[cellIndex(gx, gz)] as TileId;
      if (!isWalkableTile(t)) overBlocking++;
    }
    // Every interior lip B should sit on (or in) a walkable cell
    expect(overBlocking).toBe(0);
  });

  it('floor pads after expand: B→walk strips covered on seed from gap shot', () => {
    const d = generateDungeon(570434412);
    const wall = makeShellBucket();
    extrudeAlongWallFreePlan(d, { wall, cliff: makeShellBucket() });
    ensureWalkableUnderShellLips(d, wall);
    const pad0 = wall.indices.length;
    appendWalkPadFloorToShell(d, wall);
    const pos = wall.positions;
    const idx = wall.indices;
    const skirtB = wall.skirtB!;

    const under = (x: number, z: number) => {
      for (let t = pad0; t < idx.length; t += 3) {
        const i0 = idx[t]! * 3,
          i1 = idx[t + 1]! * 3,
          i2 = idx[t + 2]! * 3;
        const ax = pos[i0]!,
          az = pos[i0 + 2]!;
        const bx = pos[i1]!,
          bz = pos[i1 + 2]!;
        const cx = pos[i2]!,
          cz = pos[i2 + 2]!;
        const area = Math.abs((bx - ax) * (cz - az) - (cx - ax) * (bz - az));
        if (area < 1e-8) continue;
        const v0x = cx - ax,
          v0z = cz - az;
        const v1x = bx - ax,
          v1z = bz - az;
        const v2x = x - ax,
          v2z = z - az;
        const dot00 = v0x * v0x + v0z * v0z;
        const dot01 = v0x * v1x + v0z * v1z;
        const dot02 = v0x * v2x + v0z * v2z;
        const dot11 = v1x * v1x + v1z * v1z;
        const dot12 = v1x * v2x + v1z * v2z;
        const det = dot00 * dot11 - dot01 * dot01;
        if (Math.abs(det) < 1e-18) continue;
        const inv = 1 / det;
        const u = (dot11 * dot02 - dot01 * dot12) * inv;
        const v = (dot00 * dot12 - dot01 * dot02) * inv;
        if (u >= -1e-4 && v >= -1e-4 && u + v <= 1 + 1e-4) return true;
      }
      return false;
    };

    let open = 0;
    let n = 0;
    for (let s = 0; s < skirtB.length; s += 3) {
      const bx = skirtB[s]!,
        by = skirtB[s + 1]!,
        bz = skirtB[s + 2]!;
      // cell under B must be walkable
      const gx = Math.floor((bx + HALF_W) / CELL_SIZE);
      const gz = Math.floor((bz + HALF_D) / CELL_SIZE);
      if (gx > 0 && gz > 0 && gx < d.width - 1 && gz < d.height - 1) {
        expect(isWalkableTile(d.tiles[cellIndex(gx, gz)] as TileId)).toBe(
          true
        );
      }
      // strip samples B → nearest walk center
      let cx = bx,
        cz = bz,
        best = Infinity;
      for (let gz2 = 0; gz2 < d.height; gz2++) {
        for (let gx2 = 0; gx2 < d.width; gx2++) {
          if (!isWalkableTile(d.tiles[cellIndex(gx2, gz2)] as TileId)) continue;
          const x = -HALF_W + (gx2 + 0.5) * CELL_SIZE;
          const z = -HALF_D + (gz2 + 0.5) * CELL_SIZE;
          if (Math.abs((d.floorHeights[cellIndex(gx2, gz2)] ?? 0) - by) > 2.5) {
            continue;
          }
          const dd = Math.hypot(x - bx, z - bz);
          if (dd < best) {
            best = dd;
            cx = x;
            cz = z;
          }
        }
      }
      for (let k = 0; k <= 4; k++) {
        const t = k / 4;
        n++;
        if (!under(bx + (cx - bx) * t, bz + (cz - bz) * t)) open++;
      }
    }
    expect(n).toBeGreaterThan(100);
    expect(open / n).toBeLessThan(0.02);
  });
});
