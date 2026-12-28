/**
 * Water+Void pressure-seal waterfall column — fal texture on a cylinder.
 * Visually ties top/bottom portals so the sealed shaft reads as one object.
 */
import * as THREE from 'three';
import { loadVfxTexture } from './vfxAssets';

export const VOID_WATERFALL_TEX = '/vfx/cross/void_waterfall/waterfall.png';

export interface WaterfallColumn {
  mesh: THREE.Group;
  tick(dt: number): void;
  dispose(): void;
}

/**
 * Local-space column: bottom at y=0, top at y=height, radius around Y.
 * Parent should sit at plant feet.
 */
export function createWaterfallColumn(
  radius: number,
  height: number
): WaterfallColumn {
  const root = new THREE.Group();
  root.name = 'void-waterfall';

  const mat = new THREE.MeshBasicMaterial({
    color: 0x66aadd,
    transparent: true,
    opacity: 0.55,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });

  // Open cylinder — curtain between portals
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(
      radius * 0.92,
      radius * 0.98,
      height,
      28,
      1,
      true
    ),
    mat
  );
  mesh.position.y = height * 0.5;
  mesh.renderOrder = 3;
  root.add(mesh);

  // Inner brighter sheet (slightly smaller)
  const matIn = mat.clone();
  matIn.opacity = 0.4;
  matIn.color.setHex(0xaeefff);
  const inner = new THREE.Mesh(
    new THREE.CylinderGeometry(
      radius * 0.72,
      radius * 0.78,
      height * 0.98,
      20,
      1,
      true
    ),
    matIn
  );
  inner.position.y = height * 0.5;
  inner.renderOrder = 3;
  root.add(inner);

  void loadVfxTexture(VOID_WATERFALL_TEX)
    .then((tex) => {
      // Clone so offset scroll doesn't fight other users
      const t0 = tex.clone();
      t0.wrapS = t0.wrapT = THREE.RepeatWrapping;
      t0.repeat.set(2, 1.4);
      t0.needsUpdate = true;
      const t1 = tex.clone();
      t1.wrapS = t1.wrapT = THREE.RepeatWrapping;
      t1.repeat.set(2.4, 1.6);
      t1.needsUpdate = true;

      mat.map = t0;
      mat.color.setHex(0xffffff);
      mat.opacity = 0.88;
      mat.transparent = true;
      mat.alphaTest = 0.04;
      mat.needsUpdate = true;

      matIn.map = t1;
      matIn.color.setHex(0xffffff);
      matIn.opacity = 0.55;
      matIn.transparent = true;
      matIn.alphaTest = 0.04;
      matIn.needsUpdate = true;
    })
    .catch(() => {
      /* solid fallback cyan stays */
    });

  return {
    mesh: root,
    tick(dt: number) {
      // Scroll water down the shaft
      const m0 = mat.map;
      const m1 = matIn.map;
      if (m0) {
        m0.offset.y = (m0.offset.y - dt * 0.95) % 1;
        m0.needsUpdate = true;
      }
      if (m1) {
        m1.offset.y = (m1.offset.y - dt * 1.25) % 1;
        m1.needsUpdate = true;
      }
      root.rotation.y += dt * 0.35;
    },
    dispose() {
      root.removeFromParent();
      for (const m of [mesh, inner]) {
        m.geometry.dispose();
        const mat = m.material as THREE.MeshBasicMaterial;
        // don't dispose shared source texture from cache — only clones on mat
        mat.map = null;
        mat.dispose();
      }
    },
  };
}
