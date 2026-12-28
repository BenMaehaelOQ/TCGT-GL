import * as THREE from 'three';
import { loadGltf } from '../model/glbCache';
import type { SummonSystem } from '../summon/SummonSystem';
import type { DungeonMap } from '../world/dungeonTypes';
import { sampleFloorHeightSmooth } from '../world/walkable';
import type { AbilityCallbacks, AbilityGearMods } from './abilityTypes';
import { disposeObject } from './abilityVisuals';

/** Fresh identity gear — never share a Set across instances (B9). */
function identityGearMods(): AbilityGearMods {
  return {
    poolDurationMult: 1,
    tornadoRadiusMult: 1,
    unlocks: new Set(),
    hasUnlock: () => false,
    getMult: (_k, fallback = 1) => fallback,
  };
}

/**
 * Shared ability runtime: scene root, callbacks, dungeon, prop cache.
 */
export class AbilityRuntime {
  readonly root = new THREE.Group();
  cbs: AbilityCallbacks | null = null;
  dungeon: DungeonMap | null = null;
  summons: SummonSystem | null = null;
  gear: AbilityGearMods = identityGearMods();

  private basinProto: THREE.Object3D | null = null;
  private propCache = new Map<string, THREE.Object3D>();
  private propLoading = new Map<string, Promise<THREE.Object3D | null>>();

  setDungeon(d: DungeonMap | null): void {
    this.dungeon = d;
  }

  setCallbacks(cbs: AbilityCallbacks): void {
    this.cbs = cbs;
  }

  setSummons(s: SummonSystem | null): void {
    this.summons = s;
  }

  setGearMods(mods: AbilityGearMods): void {
    this.gear = mods;
  }

  dispose(obj: THREE.Object3D): void {
    disposeObject(this.root, obj);
  }

  snapFloor(pos: THREE.Vector3): void {
    const h = this.floorY(pos.x, pos.z);
    if (h != null) pos.y = h;
  }

  floorY(x: number, z: number): number | null {
    if (!this.dungeon) return 0;
    return sampleFloorHeightSmooth(this.dungeon, x, z);
  }

  async attachWaterBasin(
    parent: THREE.Group,
    radius: number,
    basinUrl: string
  ): Promise<void> {
    try {
      // Prefer shared prop cache (preloaded LODs) over a second basin-only path.
      const proto = await this.loadPropNormalized(basinUrl);
      if (!proto || !parent.parent) return;
      if (!this.basinProto) {
        proto.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) {
            const mat = m.material as THREE.MeshStandardMaterial;
            if (mat && 'emissive' in mat) {
              mat.emissive = new THREE.Color(0x114466);
              mat.emissiveIntensity = 0.25;
              mat.metalness = Math.min(mat.metalness ?? 0.2, 0.35);
              mat.roughness = Math.min(mat.roughness ?? 0.5, 0.55);
            }
          }
        });
        this.basinProto = proto;
      }
      const clone = this.basinProto.clone(true);
      clone.scale.multiplyScalar(radius * 2);
      parent.add(clone);
    } catch (err) {
      console.warn('water basin load failed', err);
    }
  }

  async loadPropNormalized(url: string): Promise<THREE.Object3D | null> {
    const hit = this.propCache.get(url);
    if (hit) return hit;
    let pending = this.propLoading.get(url);
    if (!pending) {
      pending = loadGltf(url)
        .then((gltf) => {
          const s = gltf.scene;
          s.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(s);
          const size = new THREE.Vector3();
          box.getSize(size);
          const maxXZ = Math.max(size.x, size.z, 0.01);
          s.scale.multiplyScalar(1 / maxXZ);
          const center = box.getCenter(new THREE.Vector3()).multiplyScalar(1 / maxXZ);
          s.position.sub(center);
          s.updateMatrixWorld(true);
          const b2 = new THREE.Box3().setFromObject(s);
          s.position.y -= b2.min.y;
          s.traverse((o) => {
            const m = o as THREE.Mesh;
            if (m.isMesh) {
              m.castShadow = true;
              m.receiveShadow = true;
            }
          });
          this.propCache.set(url, s);
          return s;
        })
        .catch((err) => {
          console.warn('ability prop load failed', url, err);
          this.propLoading.delete(url);
          return null;
        });
      this.propLoading.set(url, pending);
    }
    return pending;
  }

  async attachProp(
    parent: THREE.Object3D,
    url: string,
    scale: number
  ): Promise<void> {
    const proto = await this.loadPropNormalized(url);
    if (!proto || !parent.parent) return;
    const clone = proto.clone(true);
    clone.scale.multiplyScalar(scale);
    parent.add(clone);
  }
}
