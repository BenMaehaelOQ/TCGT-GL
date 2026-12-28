import * as THREE from 'three';

const _v = new THREE.Vector3();

/**
 * Bounds that actually see skinned feet. Plain Box3.setFromObject often
 * collapses to the bind origin on Meshy rigs (hips ≈ world 0), so grounding
 * leaves the waist on the floor.
 */
export function computeCharacterBounds(root: THREE.Object3D): THREE.Box3 {
  root.updateMatrixWorld(true);

  // Push skeleton matrices current
  root.traverse((obj) => {
    const mesh = obj as THREE.SkinnedMesh;
    if (mesh.isSkinnedMesh && mesh.skeleton) {
      mesh.skeleton.update();
    }
  });

  const box = new THREE.Box3();
  let hasPoint = false;

  root.traverse((obj) => {
    const bone = obj as THREE.Bone;
    if (bone.isBone) {
      bone.getWorldPosition(_v);
      if (hasPoint) box.expandByPoint(_v);
      else {
        box.set(_v.clone(), _v.clone());
        hasPoint = true;
      }
      return;
    }

    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry) {
      const geo = mesh.geometry;
      if (!geo.boundingBox) geo.computeBoundingBox();
      if (geo.boundingBox && !geo.boundingBox.isEmpty()) {
        const b = geo.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
        if (hasPoint) box.union(b);
        else {
          box.copy(b);
          hasPoint = true;
        }
      }
    }
  });

  if (!hasPoint || !Number.isFinite(box.min.y)) {
    // last resort
    return new THREE.Box3().setFromObject(root);
  }
  return box;
}

export function findArmatureNode(root: THREE.Object3D): THREE.Object3D | null {
  const named = root.getObjectByName('Armature');
  if (named) return named;
  let found: THREE.Object3D | null = null;
  root.traverse((o) => {
    if (found) return;
    if (/armature/i.test(o.name)) found = o;
  });
  if (found) return found;
  // First child that owns a skinned mesh
  for (const child of root.children) {
    let skinned = false;
    child.traverse((n) => {
      if ((n as THREE.SkinnedMesh).isSkinnedMesh) skinned = true;
    });
    if (skinned) return child;
  }
  return null;
}

/**
 * Scale armature (not root) to target height, then drop so lowest bone/mesh = y0
 * in the root's parent space (usually world if root at origin).
 */
export function normalizeAndGround(
  root: THREE.Object3D,
  targetHeightM: number
): void {
  root.updateMatrixWorld(true);
  let box = computeCharacterBounds(root);
  const height = Math.max(box.max.y - box.min.y, 1e-3);

  const armature = findArmatureNode(root);
  const scaleTarget = armature ?? root;
  scaleTarget.scale.multiplyScalar(targetHeightM / height);
  root.updateMatrixWorld(true);

  box = computeCharacterBounds(root);
  if (Number.isFinite(box.min.y)) {
    root.position.y -= box.min.y;
    root.updateMatrixWorld(true);
  }
}

/** Re-snap feet to ground after a pose/anim change (no rescale). */
export function groundToFloor(root: THREE.Object3D): void {
  root.updateMatrixWorld(true);
  const box = computeCharacterBounds(root);
  if (!Number.isFinite(box.min.y)) return;
  if (Math.abs(box.min.y) < 1e-4) return;
  root.position.y -= box.min.y;
  root.updateMatrixWorld(true);
}
