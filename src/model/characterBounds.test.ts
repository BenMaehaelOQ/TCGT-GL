import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { computeCharacterBounds, groundToFloor, normalizeAndGround } from './characterBounds';

function makeHipRootCharacter(): THREE.Group {
  // Synthetic "Meshy-like" rig: hips at origin, feet at y=-0.9, head at y=0.8
  const root = new THREE.Group();
  const armature = new THREE.Group();
  armature.name = 'Armature';
  root.add(armature);

  const hips = new THREE.Bone();
  hips.name = 'Hips';
  hips.position.set(0, 0, 0);
  armature.add(hips);

  const footL = new THREE.Bone();
  footL.name = 'Foot_L';
  footL.position.set(0.1, -0.9, 0.1);
  hips.add(footL);

  const footR = new THREE.Bone();
  footR.name = 'Foot_R';
  footR.position.set(-0.1, -0.9, 0.1);
  hips.add(footR);

  const head = new THREE.Bone();
  head.name = 'Head';
  head.position.set(0, 0.8, 0);
  hips.add(head);

  root.updateMatrixWorld(true);
  return root;
}

describe('characterBounds', () => {
  it('sees feet below hips for hip-origin rigs', () => {
    const root = makeHipRootCharacter();
    const box = computeCharacterBounds(root);
    expect(box.min.y).toBeCloseTo(-0.9, 4);
    expect(box.max.y).toBeCloseTo(0.8, 4);
  });

  it('grounds so lowest bone is at y=0', () => {
    const root = makeHipRootCharacter();
    groundToFloor(root);
    const box = computeCharacterBounds(root);
    expect(box.min.y).toBeCloseTo(0, 3);
    expect(box.max.y).toBeCloseTo(1.7, 3);
  });

  it('normalizeAndGround hits target height with feet on floor', () => {
    const root = makeHipRootCharacter();
    normalizeAndGround(root, 1.7);
    const box = computeCharacterBounds(root);
    expect(box.min.y).toBeCloseTo(0, 2);
    expect(box.max.y - box.min.y).toBeCloseTo(1.7, 2);
  });
});
