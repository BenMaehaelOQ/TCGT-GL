import * as THREE from 'three';
import type { DungeonMap } from '../world/dungeonTypes';

/**
 * Placeholder rival for Phase D — static mesh at opponent spawn.
 * Later swapped for a full CharacterRig + AI.
 */
export class EnemyDummy {
  readonly root = new THREE.Group();
  private mesh: THREE.Object3D;

  constructor() {
    this.root.name = 'enemy-dummy';
    const body = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.35, 0.9, 4, 8),
      new THREE.MeshStandardMaterial({
        color: 0xa04050,
        roughness: 0.65,
        metalness: 0.1,
        emissive: 0x400018,
        emissiveIntensity: 0.25,
      })
    );
    body.position.y = 0.9;
    body.castShadow = true;
    this.mesh = body;
    this.root.add(body);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.7, 24),
      new THREE.MeshBasicMaterial({
        color: 0xff4a6c,
        transparent: true,
        opacity: 0.5,
        side: THREE.DoubleSide,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    this.root.add(ring);
  }

  place(dungeon: DungeonMap): void {
    const s = dungeon.opponentSpawn;
    this.root.position.set(s.x, s.y, s.z);
    this.root.rotation.y = dungeon.opponentFacing;
  }

  /** World center mass for targeting. */
  get aimPoint(): THREE.Vector3 {
    return new THREE.Vector3(
      this.root.position.x,
      this.root.position.y + 1.0,
      this.root.position.z
    );
  }

  flashHit(): void {
    const mat = (this.mesh as THREE.Mesh).material as THREE.MeshStandardMaterial;
    const prev = mat.emissiveIntensity;
    mat.emissiveIntensity = 1.2;
    setTimeout(() => {
      mat.emissiveIntensity = prev;
    }, 80);
  }

  dispose(): void {
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.geometry?.dispose();
        const mat = m.material;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else mat?.dispose();
      }
    });
  }
}
