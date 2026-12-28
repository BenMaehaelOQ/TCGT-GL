import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  enableLosShellGhost,
  isLosShellMesh,
  losShellRoleForMesh,
  LOS_GHOST_OPACITY,
  LOS_GHOST_WALL_RADIUS_M,
  updateLosShellGhost,
} from './losShellGhost';

describe('losShellGhost', () => {
  it('marks hy5-arena as shell mesh', () => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
    m.name = 'hy5-arena';
    expect(isLosShellMesh(m)).toBe(true);
  });

  it('classifies floor vs wall role by mesh name', () => {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
    wall.name = 'hy5-arena';
    expect(losShellRoleForMesh(wall)).toBe('wall');
    const floor = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
    floor.name = 'hy5-arena-floor';
    expect(losShellRoleForMesh(floor)).toBe('floor');
  });

  it('wall shells stay tube-on even when floor gate is false (close-cam fix)', () => {
    const mat = new THREE.MeshStandardMaterial({ color: 0x888888 });
    const h = enableLosShellGhost(mat, { role: 'wall' })!;
    expect(h.role).toBe('wall');
    expect(h.uRadius.value).toBeCloseTo(LOS_GHOST_WALL_RADIUS_M, 5);
    expect(h.uEnabled.value).toBe(1);

    const cam = new THREE.Vector3(0, 2, 5);
    const player = new THREE.Vector3(0, 1, 0);
    // Floor gate false — walls must still dither (hy5 has no Tile.Wall)
    updateLosShellGhost(h, cam, player, false);
    expect(h.uEnabled.value).toBe(1);
    expect(mat.transparent).toBe(false);
    expect(mat.depthWrite).toBe(true);
  });

  it('floor shells only enable when deck gate is true', () => {
    const mat = new THREE.MeshStandardMaterial({ color: 0x888888 });
    const h = enableLosShellGhost(mat, { role: 'floor' })!;
    expect(h.role).toBe('floor');
    expect(h.uEnabled.value).toBe(0);

    const cam = new THREE.Vector3(0, 2, 5);
    const player = new THREE.Vector3(0, 1, 0);
    updateLosShellGhost(h, cam, player, false);
    expect(h.uEnabled.value).toBe(0);
    updateLosShellGhost(h, cam, player, true);
    expect(h.uEnabled.value).toBe(1);
    expect(h.uGhostOpacity.value).toBeCloseTo(LOS_GHOST_OPACITY, 5);
    expect(mat.transparent).toBe(false);
  });

  it('restore only disables tube; material stays opaque', () => {
    const mat = new THREE.MeshStandardMaterial({ color: 0x888888 });
    const h = enableLosShellGhost(mat, { role: 'wall' })!;
    updateLosShellGhost(h, new THREE.Vector3(), new THREE.Vector3(0, 1, 0), true);
    h.restore();
    expect(h.uEnabled.value).toBe(0);
    expect(mat.transparent).toBe(false);
  });
});
