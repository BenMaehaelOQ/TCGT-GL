import { describe, expect, it } from 'vitest';
import { generateDungeon } from './DungeonGenerator';
import { initMeshCollision, meshCanOccupy } from './meshCollision';
import { buildArenaMesh, disposeArenaMesh } from './shellBuild';
import { getActiveSurfaceCollision } from './surfaceCollision';
import { sampleFloorHeight } from './walkable';

describe('spawn mesh occupy', () => {
  it('player and opponent spawns are free across seeds', async () => {
    await initMeshCollision();
    const blocked: number[] = [];
    for (const seed of [
      1, 7, 42, 99, 123, 777, 12345, 99999, 424242, 0xdead,
    ]) {
      const d = generateDungeon(seed);
      const root = buildArenaMesh(d);
      const cw =
        getActiveSurfaceCollision()?.mesh ??
        getActiveSurfaceCollision()?.cannon;
      if (!cw) {
        disposeArenaMesh(root);
        continue;
      }
      for (const label of ['player', 'opp'] as const) {
        const p = label === 'player' ? d.playerSpawn : d.opponentSpawn;
        const y =
          sampleFloorHeight(d, p.x, p.z, {
            bodyY: p.y + 1,
            grounded: true,
          }) ?? p.y;
        const ok = meshCanOccupy(cw, p.x, p.z, y, 0.4, true);
        if (!ok) blocked.push(seed);
      }
      disposeArenaMesh(root);
    }
    expect(blocked, `blocked seeds: ${blocked.join(',')}`).toEqual([]);
  }, 120_000);

  it('seed 1 player spawn is nudged free of walls', async () => {
    await initMeshCollision();
    const d = generateDungeon(1);
    const root = buildArenaMesh(d);
    const cw = getActiveSurfaceCollision()!.mesh!;
    const p = d.playerSpawn;
    const y =
      sampleFloorHeight(d, p.x, p.z, { bodyY: p.y + 1, grounded: true }) ??
      p.y;
    expect(meshCanOccupy(cw, p.x, p.z, y, 0.4, true)).toBe(true);
    disposeArenaMesh(root);
  }, 60_000);
});
