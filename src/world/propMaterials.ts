/**
 * Apply biome FAL albedos onto placed Meshy GLBs when files exist.
 */
import * as THREE from 'three';
import { propAlbedoUrl } from './structureCatalog';

const texLoader = new THREE.TextureLoader();
const texCache = new Map<string, THREE.Texture>();

function loadTex(url: string): THREE.Texture {
  let t = texCache.get(url);
  if (t) return t;
  t = texLoader.load(url);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  texCache.set(url, t);
  return t;
}

/** Map structure/flora id → albedo file stem under prop-albedos/{pack}/. */
export function albedoStemForProp(propId: string): string | null {
  switch (propId) {
    case 'rock_cluster':
      return 'rock';
    case 'ruin_pillar':
      return 'ruin_stone';
    case 'shrine_small':
      return 'shrine_stone';
    case 'crate_stack':
      return 'crate_wood';
    case 'tree_pine':
    case 'tree_oak':
      return 'tree_bark'; // canopy can share bark tint multiply
    default:
      return null;
  }
}

/**
 * Replace mesh maps with FAL albedo if URL loads. Silent no-op on miss.
 */
export function applyPropAlbedo(
  root: THREE.Object3D,
  packId: string,
  propId: string
): void {
  const stem = albedoStemForProp(propId);
  if (!stem) return;
  const url = propAlbedoUrl(packId, stem);
  const map = loadTex(url);
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const mats = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material];
    for (const m of mats) {
      if (!m || !('map' in m)) continue;
      const mat = m as THREE.MeshStandardMaterial;
      mat.map = map;
      mat.color.setRGB(1.15, 1.15, 1.15);
      mat.emissive = mat.emissive ?? new THREE.Color(0x000000);
      if ('emissiveIntensity' in mat) {
        mat.emissiveIntensity = Math.max(mat.emissiveIntensity ?? 0, 0.08);
      }
      mat.needsUpdate = true;
    }
  });
}
