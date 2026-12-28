/**
 * Runtime camera→player see-through.
 *
 * Free-plan: dual-layer instanced ghost walls/pillars.
 * Hy5 continuous shell: opaque dither LOS tube when cam→player hits
 * wall/pillar **or** a walkable floor slab (multi-story decks).
 */
import * as THREE from 'three';
import {
  findPrimaryOccluders,
  MAX_OCCLUDERS,
  MODEL_LOS_HEIGHT,
  queryCameraOccluders,
  type OccluderHit,
} from './cameraOcclusionQuery';
import {
  createInstanceOpacityAttribute,
  enableInstanceOpacity,
} from './instanceOpacityMaterial';
import {
  enableLosShellGhost,
  isLosShellMesh,
  losShellRoleForMesh,
  updateLosShellGhost,
  type LosShellGhostHandle,
  LOS_GHOST_OPACITY,
} from './losShellGhost';
import type { DungeonMap } from '../world/dungeonTypes';

const FADE_IN_SPEED = 12;
const FADE_OUT_SPEED = 8;
const HYSTERESIS_S = 0.08;
const OPACITY_EPS = 0.002;
/** Below this residual opacity we still treat as "in the soft window". */
const GHOST_SHOW_MAX = 0.999;

interface InstanceRef {
  mesh: THREE.InstancedMesh;
  instanceId: number;
  kind: 'wall' | 'pillar';
  /** World matrix while fully opaque (restored when leaving the window). */
  baseMatrix: THREE.Matrix4;
}

interface Linger {
  targetOpacity: number;
  timeLeft: number;
}

interface GhostLayer {
  mesh: THREE.InstancedMesh;
  opacityAttr: THREE.InstancedBufferAttribute;
  mat: THREE.MeshStandardMaterial;
}

export class CameraOcclusionSystem {
  private arenaRoot: THREE.Object3D | null = null;
  private cellToInstances = new Map<number, InstanceRef[]>();
  private activeTargets = new Map<number, number>();
  private linger = new Map<number, Linger>();
  private current = new Map<number, number>();
  /** Cells currently scale-hidden on the opaque bulk mesh. */
  private hidden = new Set<number>();

  private wallGhost: GhostLayer | null = null;
  private pillarGhost: GhostLayer | null = null;
  private ghostRoot: THREE.Group | null = null;
  private shellGhosts: LosShellGhostHandle[] = [];

  private readonly tmpModel = new THREE.Vector3();
  private readonly zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);

  bindArena(root: THREE.Object3D | null): void {
    this.teardownGhosts();
    this.teardownShellGhosts();
    this.restoreAllOpaque();
    this.arenaRoot = root;
    this.cellToInstances.clear();
    this.activeTargets.clear();
    this.linger.clear();
    this.current.clear();
    this.hidden.clear();
    if (!root) return;

    root.traverse((obj) => {
      if (isLosShellMesh(obj)) {
        const mesh = obj as THREE.Mesh;
        const role = losShellRoleForMesh(mesh);
        const mats = Array.isArray(mesh.material)
          ? mesh.material
          : [mesh.material];
        for (const m of mats) {
          if (!m) continue;
          const h = enableLosShellGhost(m, {
            ghostOpacity: LOS_GHOST_OPACITY,
            role,
          });
          if (h) this.shellGhosts.push(h);
        }
      }

      const mesh = obj as THREE.InstancedMesh;
      if (!mesh.isInstancedMesh) return;
      const kind = mesh.userData.occluder as string | undefined;
      if (kind !== 'wall' && kind !== 'pillar') return;
      const cells = mesh.userData.cellIndices as number[] | undefined;
      if (!cells?.length) return;

      for (let i = 0; i < cells.length; i++) {
        const ci = cells[i]!;
        const baseMatrix = new THREE.Matrix4();
        mesh.getMatrixAt(i, baseMatrix);
        let list = this.cellToInstances.get(ci);
        if (!list) {
          list = [];
          this.cellToInstances.set(ci, list);
        }
        list.push({
          mesh,
          instanceId: i,
          kind,
          baseMatrix,
        });
      }

      if (kind === 'wall' && !this.wallGhost) {
        this.wallGhost = this.makeGhostLayer(mesh, 'wall-ghost');
      }
      if (kind === 'pillar' && !this.pillarGhost) {
        this.pillarGhost = this.makeGhostLayer(mesh, 'pillar-ghost');
      }
    });

    if (this.wallGhost || this.pillarGhost) {
      this.ghostRoot = new THREE.Group();
      this.ghostRoot.name = 'camera-occlusion-ghosts';
      if (this.wallGhost) this.ghostRoot.add(this.wallGhost.mesh);
      if (this.pillarGhost) this.ghostRoot.add(this.pillarGhost.mesh);
      root.add(this.ghostRoot);
    }
  }

  private makeGhostLayer(
    source: THREE.InstancedMesh,
    name: string
  ): GhostLayer {
    const geo = source.geometry.clone();
    // Drop any stale attrs from older builds
    if (geo.getAttribute('instanceOpacity')) {
      geo.deleteAttribute('instanceOpacity');
    }
    const srcMat = source.material as THREE.MeshStandardMaterial;
    const mat = srcMat.clone();
    enableInstanceOpacity(mat);
    mat.depthWrite = false;
    mat.transparent = true;

    const capacity = Math.min(
      MAX_OCCLUDERS,
      Math.max(1, source.count)
    );
    const mesh = new THREE.InstancedMesh(geo, mat, capacity);
    mesh.name = name;
    mesh.count = 0;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    const opacityAttr = createInstanceOpacityAttribute(capacity);
    mesh.geometry.setAttribute('instanceOpacity', opacityAttr);
    return { mesh, opacityAttr, mat };
  }

  /**
   * After chase camera update. `playerFeet` = body origin; model point is
   * feet + MODEL_LOS_HEIGHT (not combat aim).
   */
  tick(
    cameraPos: THREE.Vector3,
    playerFeet: THREE.Vector3,
    dungeon: DungeonMap,
    dt: number
  ): void {
    if (!this.arenaRoot) return;

    this.tmpModel.set(
      playerFeet.x,
      playerFeet.y + MODEL_LOS_HEIGHT,
      playerFeet.z
    );

    const cam = {
      x: cameraPos.x,
      y: cameraPos.y,
      z: cameraPos.z,
    };
    const model = {
      x: this.tmpModel.x,
      y: this.tmpModel.y,
      z: this.tmpModel.z,
    };

    // Hy5 shell LOS:
    // - Wall materials: always on (continuous mesh ≠ grid Wall tiles; gating
    //   left same-story walls fully opaque especially with cam close/clipped).
    // - Floor materials: only when cam→player hits a deck slab (multi-story).
    if (this.shellGhosts.length > 0) {
      const floorBlocked =
        findPrimaryOccluders(cam, model, dungeon).length > 0;
      for (const h of this.shellGhosts) {
        updateLosShellGhost(h, cameraPos, this.tmpModel, floorBlocked);
      }
    }

    if (this.cellToInstances.size === 0) return;

    const hits = queryCameraOccluders({
      cameraPos: cam,
      playerModelPoint: model,
      dungeon,
      ghostFloor: LOS_GHOST_OPACITY,
    });

    this.applyHits(hits, dt);
  }

  private applyHits(hits: OccluderHit[], dt: number): void {
    const nextActive = new Map<number, number>();
    for (const h of hits) {
      nextActive.set(h.cellIndex, h.targetOpacity);
    }

    for (const [ci, op] of this.activeTargets) {
      if (!nextActive.has(ci)) {
        this.linger.set(ci, { targetOpacity: op, timeLeft: HYSTERESIS_S });
      }
    }
    this.activeTargets = nextActive;

    for (const ci of this.activeTargets.keys()) {
      this.linger.delete(ci);
    }

    for (const [ci, L] of this.linger) {
      L.timeLeft -= dt;
      if (L.timeLeft <= 0) this.linger.delete(ci);
    }

    const desired = new Map<number, number>();
    for (const [ci, op] of this.activeTargets) desired.set(ci, op);
    for (const [ci, L] of this.linger) {
      if (!desired.has(ci)) desired.set(ci, L.targetOpacity);
    }
    for (const ci of this.current.keys()) {
      if (!desired.has(ci)) desired.set(ci, 1);
    }

    for (const [ci, target] of desired) {
      const cur = this.current.get(ci) ?? 1;
      const speed = target < cur - OPACITY_EPS ? FADE_IN_SPEED : FADE_OUT_SPEED;
      const k = 1 - Math.exp(-speed * dt);
      let next = cur + (target - cur) * k;
      if (Math.abs(next - target) < OPACITY_EPS) next = target;

      if (Math.abs(next - cur) < OPACITY_EPS && next >= GHOST_SHOW_MAX && target >= GHOST_SHOW_MAX) {
        if (this.current.has(ci) || this.hidden.has(ci)) {
          this.current.delete(ci);
          this.showOpaque(ci);
        }
        continue;
      }

      this.current.set(ci, next);
      if (next < GHOST_SHOW_MAX) {
        this.hideOpaque(ci);
      } else {
        this.showOpaque(ci);
      }
    }

    this.rebuildGhostMeshes();
  }

  private hideOpaque(cellIndex: number): void {
    if (this.hidden.has(cellIndex)) return;
    const refs = this.cellToInstances.get(cellIndex);
    if (!refs) return;
    for (const r of refs) {
      r.mesh.setMatrixAt(r.instanceId, this.zeroMat);
      r.mesh.instanceMatrix.needsUpdate = true;
    }
    this.hidden.add(cellIndex);
  }

  private showOpaque(cellIndex: number): void {
    if (!this.hidden.has(cellIndex)) return;
    const refs = this.cellToInstances.get(cellIndex);
    if (!refs) return;
    for (const r of refs) {
      r.mesh.setMatrixAt(r.instanceId, r.baseMatrix);
      r.mesh.instanceMatrix.needsUpdate = true;
    }
    this.hidden.delete(cellIndex);
  }

  private rebuildGhostMeshes(): void {
    const wallSlots: { mat: THREE.Matrix4; opacity: number }[] = [];
    const pillarSlots: { mat: THREE.Matrix4; opacity: number }[] = [];

    for (const [ci, opacity] of this.current) {
      if (opacity >= GHOST_SHOW_MAX) continue;
      const refs = this.cellToInstances.get(ci);
      if (!refs) continue;
      for (const r of refs) {
        const slot = { mat: r.baseMatrix, opacity };
        if (r.kind === 'wall') wallSlots.push(slot);
        else pillarSlots.push(slot);
      }
    }

    this.fillGhost(this.wallGhost, wallSlots);
    this.fillGhost(this.pillarGhost, pillarSlots);
  }

  private fillGhost(
    layer: GhostLayer | null,
    slots: { mat: THREE.Matrix4; opacity: number }[]
  ): void {
    if (!layer) return;
    const n = Math.min(slots.length, layer.mesh.instanceMatrix.count);
    layer.mesh.count = n;
    for (let i = 0; i < n; i++) {
      const s = slots[i]!;
      layer.mesh.setMatrixAt(i, s.mat);
      layer.opacityAttr.setX(i, s.opacity);
    }
    // Clear unused (avoid stale ghosts if count drops without matrix wipe)
    for (let i = n; i < layer.mesh.instanceMatrix.count; i++) {
      layer.mesh.setMatrixAt(i, this.zeroMat);
      layer.opacityAttr.setX(i, 1);
    }
    layer.mesh.instanceMatrix.needsUpdate = true;
    layer.opacityAttr.needsUpdate = true;
    layer.mesh.visible = n > 0;
  }

  private restoreAllOpaque(): void {
    for (const ci of [...this.hidden]) {
      this.showOpaque(ci);
    }
    this.hidden.clear();
  }

  private teardownGhosts(): void {
    if (this.ghostRoot && this.arenaRoot) {
      this.arenaRoot.remove(this.ghostRoot);
    }
    for (const layer of [this.wallGhost, this.pillarGhost]) {
      if (!layer) continue;
      layer.mesh.geometry.dispose();
      layer.mat.dispose();
    }
    this.wallGhost = null;
    this.pillarGhost = null;
    this.ghostRoot = null;
  }

  private teardownShellGhosts(): void {
    for (const h of this.shellGhosts) h.restore();
    this.shellGhosts = [];
  }

  dispose(): void {
    this.restoreAllOpaque();
    this.teardownGhosts();
    this.teardownShellGhosts();
    this.arenaRoot = null;
    this.cellToInstances.clear();
    this.activeTargets.clear();
    this.linger.clear();
    this.current.clear();
    this.hidden.clear();
  }
}
