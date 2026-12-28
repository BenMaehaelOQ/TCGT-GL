import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { SummonDef } from '../data/deck';
import { RitualSystem } from './RitualSystem';
import { generateDungeon } from '../world/DungeonGenerator';
import { initMeshCollision } from '../world/meshCollision';
import { buildArenaMesh, disposeArenaMesh } from '../world/shellBuild';
import { sampleFloorHeight, sampleFloorHeightSmooth } from '../world/walkable';

const card = {
  id: 't',
  slug: 'test',
  name: 'Test',
  cost: 1,
  hp: 10,
  attack: 1,
  role: 'melee',
  modelSlug: 'skeleton',
} as unknown as SummonDef;

describe('ritual plant at spawn', () => {
  it('plants without bodyY (high cast still reaches ground deck)', async () => {
    await initMeshCollision();
    const d = generateDungeon(42);
    const root = buildArenaMesh(d);
    const { x, y, z } = d.playerSpawn;
    const noBody = sampleFloorHeight(d, x, z);
    const smooth = sampleFloorHeightSmooth(d, x, z);
    expect(noBody).not.toBeNull();
    expect(smooth).not.toBeNull();
    expect(Math.abs(noBody! - y)).toBeLessThan(0.5);
    disposeArenaMesh(root);
  });

  it('RitualSystem.start succeeds at player spawn', async () => {
    await initMeshCollision();
    const d = generateDungeon(42);
    const root = buildArenaMesh(d);
    const { x, y, z } = d.playerSpawn;
    const r = new RitualSystem();
    r.setDungeon(d);
    const ok = r.start('player', card, new THREE.Vector3(x, y, z));
    disposeArenaMesh(root);
    expect(ok).toBe(true);
  });
});
