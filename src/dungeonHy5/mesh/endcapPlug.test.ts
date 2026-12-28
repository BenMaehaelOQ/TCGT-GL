/**
 * Free-end solid plugs — Trimesh lateral must not walk through endcaps.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  buildCannonMeshWorld,
  cannonCanOccupy,
  cannonSlideMove,
  initMeshCollision,
} from '../../world/cannonCollision';
import {
  extrudeFreeEndSolidPlug,
  extrudeWallSlab,
  FREE_END_PLUG_DEPTH_M,
} from './extrude';
import { mergeGeometries } from './three';

describe('free-end solid plugs', () => {
  beforeAll(async () => {
    await initMeshCollision();
  });

  it('FREE_END_PLUG_DEPTH_M is keep-out seal, not door-fill', () => {
    // Door width is 2.5m scaled; two plugs must leave body diameter
    expect(FREE_END_PLUG_DEPTH_M).toBeLessThan(0.35);
    expect(FREE_END_PLUG_DEPTH_M).toBeGreaterThanOrEqual(0.15);
  });

  it('cannot walk through free end along free axis', () => {
    // Wall along Z at rim x=0, into +X, free ends z=±1
    const slab = extrudeWallSlab(
      THREE as never,
      0,
      -1,
      0,
      1,
      0,
      0,
      1,
      0,
      3,
      false,
      undefined,
      undefined,
      undefined,
      undefined,
      true,
      true
    )!;
    const plugB = extrudeFreeEndSolidPlug(
      THREE as never,
      0,
      1,
      1,
      0,
      0,
      1,
      0,
      3,
      false
    )!;
    const plugA = extrudeFreeEndSolidPlug(
      THREE as never,
      0,
      -1,
      1,
      0,
      0,
      -1,
      0,
      3,
      false
    )!;
    const merged = mergeGeometries(
      THREE as never,
      [slab, plugA, plugB],
      { weld: true, weldEps: 1e-3 }
    )!;
    const wall = new THREE.Mesh(merged as unknown as THREE.BufferGeometry);
    wall.updateMatrixWorld(true);

    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(20, 0.2, 20),
      new THREE.MeshBasicMaterial()
    );
    floor.position.y = -0.1;
    floor.updateMatrixWorld(true);
    const cw = buildCannonMeshWorld(floor, wall)!;
    const r = 0.4;
    const feetY = 0.2;

    // Free-end approach from +Z. Plug apex ≈ z=1 + FREE_END_PLUG_DEPTH + pad.
    const plugApex = 1 + FREE_END_PLUG_DEPTH_M + 0.04;
    const keep = r + 0.02;
    expect(cannonCanOccupy(cw, 0, plugApex + keep + 0.15, feetY, r, true)).toBe(
      true
    );
    expect(cannonCanOccupy(cw, 0, plugApex + keep * 0.5, feetY, r, true)).toBe(
      false
    );
    // On the free plane / inside plug volume
    expect(cannonCanOccupy(cw, 0, 1.05, feetY, r, true)).toBe(false);

    let z = plugApex + keep + 0.5;
    for (let i = 0; i < 40; i++) {
      const s = cannonSlideMove(cw, 0, z, 0, -0.12, feetY, r, true);
      z = s.z;
    }
    // Must not cross free plane z=1 into the wall segment
    expect(z).toBeGreaterThanOrEqual(1 + keep - 0.08);

    // Walk-side face still solid
    let x = 1.2;
    for (let i = 0; i < 25; i++) {
      const s = cannonSlideMove(cw, x, 0, -0.12, 0, feetY, r, true);
      x = s.x;
    }
    expect(x).toBeGreaterThanOrEqual(keep - 0.08);
  });
});
