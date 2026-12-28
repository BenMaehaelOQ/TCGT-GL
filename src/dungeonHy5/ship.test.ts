import { beforeAll, describe, expect, it } from 'vitest';
import { generateDungeon, shipOk } from '../world/DungeonGenerator';
import { buildArenaMesh, disposeArenaMesh } from '../world/shellBuild';
import { worldToGrid } from '../world/dungeonTypes';
import { initMeshCollision } from '../world/meshCollision';
import { walkConnected } from '../world/walkable';
import { isHy5ShipMap } from './ship';

describe('hy5 sole ship (mapGen off)', () => {
  beforeAll(async () => {
    await initMeshCollision();
  });

  it('generateDungeon is hy5 ship map', () => {
    const d = generateDungeon(42);
    expect(isHy5ShipMap(d)).toBe(true);
    if (!isHy5ShipMap(d)) return;
    expect(d.hy5.seed).toBe(d.seed);
    expect(d.rooms.some((r) => r.kind === 'hallway')).toBe(true);
    expect(d.rooms.every((r) => r.kind !== 'tunnel')).toBe(true);
  });

  it('shipOk multi-level and connected', () => {
    for (const seed of [1, 7, 42, 99]) {
      const d = generateDungeon(seed);
      expect(shipOk(d)).toBe(true);
      const pg = worldToGrid(d.playerSpawn.x, d.playerSpawn.z);
      const og = worldToGrid(d.opponentSpawn.x, d.opponentSpawn.z);
      const reached = walkConnected(
        d.tiles,
        d.floorHeights,
        pg.gx,
        pg.gz,
        d.width,
        d.height
      );
      expect(reached.has(og.gz * d.width + og.gx)).toBe(true);
    }
  });

  it('buildArenaMesh is pure hy5 continuous (no free-plan)', () => {
    const d = generateDungeon(42);
    const root = buildArenaMesh(d);
    expect(root.userData.worldMode).toBe('hy5');
    expect(root.getObjectByName('hy5-arena')).toBeTruthy();
    // Collision twin is userData only (not scene-graph — FPS)
    expect(root.userData.hy5CollisionMesh).toBeTruthy();
    expect(root.getObjectByName('hy5-collision')).toBeFalsy();
    expect(root.getObjectByName('arena-shell-wall')).toBeFalsy();
    expect(root.getObjectByName('arena-shell-cliff')).toBeFalsy();
    // Upright shell + rim slabs (no 5u join)
    const vis = root.userData.hy5VisualTriCount as number;
    const coll = root.userData.hy5CollisionTriCount as number;
    expect(vis).toBeGreaterThan(4_000);
    expect(coll).toBeGreaterThan(1_000);
    disposeArenaMesh(root);
  });
});
