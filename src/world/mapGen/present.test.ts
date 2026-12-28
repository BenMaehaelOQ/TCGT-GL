import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { generateMapGenDungeon } from './generate';
import { isMapGenPresentDungeon } from './present';
import { buildWallLoopMesh } from '../shellPaths';
import { buildContinuousFloor } from '../arenaFloorMesh';
import { getMapPalette } from '../mapPalette';

describe('mapGen ship mesh', () => {
  it('detects mapGen dungeons', () => {
    const d = generateMapGenDungeon(42);
    expect(isMapGenPresentDungeon(d)).toBe(true);
    expect(d.rooms.some((r) => r.kind === 'clearing')).toBe(true);
    expect(d.rooms.every((r) => r.kind !== 'tunnel')).toBe(true);
  });

  it('solid walk pads + wall loops', () => {
    const d = generateMapGenDungeon(42);
    const pal = getMapPalette('abyss_tide');
    const floor = buildContinuousFloor(d, pal, () => null);
    expect(floor.meshes.length).toBeGreaterThan(0);
    expect(floor.triCount).toBeGreaterThan(20);
    const walls = buildWallLoopMesh(
      d,
      new THREE.MeshBasicMaterial({ color: 0x888888 })
    );
    expect(walls.mesh).toBeTruthy();
  });
});
