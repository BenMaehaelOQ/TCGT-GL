import * as THREE from 'three';
import { loadGltf } from '../model/glbCache';
import type { GearItem } from './GearLoadout';

/**
 * Optional relic mesh attached to a fighter root when gear has modelUrl.
 * Fail-soft: missing GLB clears the slot without throwing.
 */
export class GearVisual {
  private readonly attach = new THREE.Group();
  private mesh: THREE.Object3D | null = null;
  private url: string | null = null;
  private parent: THREE.Object3D | null = null;
  private gen = 0;

  constructor() {
    this.attach.name = 'gear-visual';
    // Shoulder / back offset in local fighter space
    this.attach.position.set(0.32, 1.15, -0.12);
    this.attach.rotation.y = 0.4;
  }

  /**
   * Bind to a fighter root and show the equipped item's model (if any).
   * Pass item=null or parent=null to clear.
   */
  set(parent: THREE.Object3D | null, item: GearItem | null): void {
    const url = item?.modelUrl?.trim() || null;
    if (!parent || !url) {
      this.clear();
      return;
    }
    if (this.parent === parent && this.url === url && this.mesh) return;

    if (this.parent !== parent) {
      this.detachFromParent();
      this.parent = parent;
      parent.add(this.attach);
    }
    this.url = url;
    const gen = ++this.gen;
    void this.loadMesh(url, gen);
  }

  clear(): void {
    this.gen++;
    this.url = null;
    this.disposeMesh();
    this.detachFromParent();
  }

  dispose(): void {
    this.clear();
  }

  private detachFromParent(): void {
    if (this.parent) {
      this.parent.remove(this.attach);
      this.parent = null;
    }
  }

  private disposeMesh(): void {
    if (!this.mesh) return;
    this.attach.remove(this.mesh);
    this.mesh.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.geometry?.dispose();
        const mat = m.material;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else mat?.dispose();
      }
    });
    this.mesh = null;
  }

  private async loadMesh(url: string, gen: number): Promise<void> {
    try {
      const gltf = await loadGltf(url);
      if (gen !== this.gen || this.url !== url) return;
      this.disposeMesh();
      const root = gltf.scene.clone(true);
      // Normalize roughly to a small shoulder prop
      root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(root);
      const size = new THREE.Vector3();
      box.getSize(size);
      const maxDim = Math.max(size.x, size.y, size.z, 0.01);
      root.scale.multiplyScalar(0.35 / maxDim);
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.castShadow = true;
          m.receiveShadow = true;
        }
      });
      this.mesh = root;
      this.attach.add(root);
    } catch (err) {
      console.warn('gear visual load failed', url, err);
      if (gen === this.gen) this.disposeMesh();
    }
  }
}
