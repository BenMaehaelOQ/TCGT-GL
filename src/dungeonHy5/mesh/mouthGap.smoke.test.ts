/**
 * Slope↔room freeRim mouths must plant solid (no walk-through seam).
 */
import { describe, expect, it } from 'vitest';
import { generateDungeon } from '../../world/DungeonGenerator';
import { initMeshCollision } from '../../world/meshCollision';
import { buildArenaMesh, disposeArenaMesh } from '../../world/shellBuild';
import { sampleFloorHeight } from '../../world/walkable';
import { isHy5ShipMap } from '../ship';
import { isSloped } from '../types';
import { buildCorridorPath } from '../path';

describe('slope-room mouth seals', () => {
  it('sloped freeRim cross-section plants across full L–R', async () => {
    await initMeshCollision();
    const gaps: string[] = [];
    for (const seed of [42, 7, 99, 123, 777]) {
      const d = generateDungeon(seed);
      if (!isHy5ShipMap(d)) continue;
      const root = buildArenaMesh(d);
      const h = d.hy5;
      for (const c of h.rooms.filter(isSloped)) {
        const path = h.paths?.get(c.id) ?? buildCorridorPath(c, h);
        if (!path || path.stations.length < 4) continue;
        for (const si of [1, path.stations.length - 2]) {
          const S = path.stations[si]!;
          for (let w = 0; w <= 10; w++) {
            const t = w / 10;
            const x = S.L.x + (S.R.x - S.L.x) * t;
            const z = S.L.z + (S.R.z - S.L.z) * t;
            const y = sampleFloorHeight(d, x, z, {
              bodyY: S.y + 0.5,
              grounded: true,
            });
            if (y == null) {
              gaps.push(
                `seed${seed} c${c.id} s${si} w=${t.toFixed(2)} null`
              );
            } else if (Math.abs(y - S.y) > 0.5) {
              gaps.push(
                `seed${seed} c${c.id} s${si} w=${t.toFixed(2)} Δy=${(y - S.y).toFixed(2)}`
              );
            }
          }
        }
      }
      disposeArenaMesh(root);
    }
    expect(gaps.slice(0, 15), gaps.slice(0, 15).join('\n')).toEqual([]);
  }, 180_000);

  it('mouth ray pad→freeRim plants solid on sloped corridors', async () => {
    await initMeshCollision();
    const gaps: string[] = [];
    for (const seed of [42, 7, 99]) {
      const d = generateDungeon(seed);
      if (!isHy5ShipMap(d)) continue;
      const root = buildArenaMesh(d);
      const h = d.hy5;
      for (const c of h.rooms.filter(isSloped)) {
        const path = h.paths?.get(c.id) ?? buildCorridorPath(c, h);
        if (!path || path.stations.length < 4) continue;
        // A: station 0 → 1
        const A0 = path.stations[0]!;
        const A1 = path.stations[1]!;
        const steps = 12;
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const x = A0.c.x + (A1.c.x - A0.c.x) * t;
          const z = A0.c.z + (A1.c.z - A0.c.z) * t;
          const expectY = A0.y + (A1.y - A0.y) * t;
          const y = sampleFloorHeight(d, x, z, {
            bodyY: expectY + 0.5,
            grounded: true,
          });
          if (y == null) {
            gaps.push(`seed${seed} c${c.id} A t=${t.toFixed(2)} null`);
          }
        }
      }
      disposeArenaMesh(root);
    }
    expect(gaps.slice(0, 12), gaps.slice(0, 12).join('\n')).toEqual([]);
  }, 120_000);
});
