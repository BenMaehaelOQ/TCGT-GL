import { beforeAll, describe, expect, it } from 'vitest';
import { generateDungeon } from './DungeonGenerator';
import { buildArenaMesh, disposeArenaMesh } from './shellBuild';
import { getMapPalette, type MapPaletteId } from './mapPalette';
import { initMeshCollision } from './meshCollision';

describe('present restore smoke', () => {
  beforeAll(async () => {
    await initMeshCollision();
  });

  it('has floor + wall meshes, skybox urls, and floor props', () => {
    const d = generateDungeon(42);
    const root = buildArenaMesh(d);
    const floor = root.getObjectByName('hy5-arena-floor') as { isMesh?: boolean; userData: { losShell?: boolean } } | undefined;
    const wall = root.getObjectByName('hy5-arena') as { isMesh?: boolean; userData: { losShell?: boolean } } | undefined;
    expect(floor?.isMesh).toBe(true);
    expect(wall?.isMesh).toBe(true);
    expect(floor?.userData.losShell).toBe(true);
    expect(wall?.userData.losShell).toBe(true);
    expect(root.userData.hy5Present).toBe(true);
    const pal = getMapPalette(root.userData.mapPaletteId as MapPaletteId);
    expect(pal.skybox).toContain('sky_equirect');
    expect(pal.textures?.wall).toBeTruthy();
    expect(pal.textures?.grass).toBeTruthy();
    expect(root.getObjectByName('arena-structures')).toBeTruthy();
    const structs = root.getObjectByName('arena-structures')!;
    expect(structs.children.length).toBeGreaterThan(5);
    disposeArenaMesh(root);
  });
});
