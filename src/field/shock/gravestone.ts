import * as THREE from 'three';
import { SMOLDER_STONE_H, SMOLDER_STONE_W } from '../smolderGrave';
import { loadVfxTexture, VFX_PLATES } from '../vfxAssets';

/** Fal face cards + electric material tint on a gravestone group. */
export function dressShockedGravestone(stoneRoot: THREE.Object3D): void {
  if (stoneRoot.userData.shockStoneDressed) return;
  stoneRoot.userData.shockStoneDressed = true;

  stoneRoot.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    if (m.name.startsWith('shock-') || m.name.startsWith('smolder-')) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const raw of mats) {
      const mat = raw as THREE.MeshStandardMaterial | THREE.MeshBasicMaterial;
      if (!mat || !('color' in mat)) continue;
      mat.color.lerp(new THREE.Color(0x1a1028), 0.65);
      if ('emissive' in mat) {
        const sm = mat as THREE.MeshStandardMaterial;
        sm.emissive.setHex(0x6644ff);
        sm.emissiveIntensity = Math.max(sm.emissiveIntensity, 0.9);
      }
    }
  });

  const mkCard = (z: number, name: string) => {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xcc88ff,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const card = new THREE.Mesh(
      new THREE.PlaneGeometry(SMOLDER_STONE_W, SMOLDER_STONE_H),
      mat
    );
    card.position.set(0, SMOLDER_STONE_H * 0.5, z);
    card.name = name;
    card.renderOrder = 5;
    stoneRoot.add(card);
    void loadVfxTexture(VFX_PLATES.shock_gravestone).then((tex) => {
      if (!stoneRoot.userData.shockStoneDressed) return;
      mat.map = tex;
      mat.color.setHex(0xffffff);
      mat.needsUpdate = true;
    });
  };
  mkCard(0.2, 'shock-stone-face');
  mkCard(-0.2, 'shock-stone-face-back');
}


export function tickShockedStone(
  stone: THREE.Object3D,
  dt: number,
  t: number
): void {
  for (const c of stone.children) {
    if (c.name === 'shock-stone-crown') {
      c.rotation.z += dt * ((c.userData.spin as number) ?? 2);
      const mat = (c as THREE.Mesh).material as THREE.MeshBasicMaterial;
      if (mat) mat.opacity = 0.45 + Math.sin(t * 8) * 0.3;
    }
    if (c.name.startsWith('shock-stone-face')) {
      const mat = (c as THREE.Mesh).material as THREE.MeshBasicMaterial;
      if (mat) mat.opacity = 0.85 + Math.sin(t * 5) * 0.1;
    }
  }
}
