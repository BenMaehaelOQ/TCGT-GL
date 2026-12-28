import * as THREE from 'three';
import { FEEL } from '../data/feel';
import type { SummonDef } from '../data/deck';
import { sampleFloorHeight, sampleFloorHeightSmooth } from '../world/walkable';
import type { DungeonMap } from '../world/dungeonTypes';

export type RitualOwner = 'player' | 'enemy';

export interface ActiveRitual {
  id: string;
  owner: RitualOwner;
  card: SummonDef;
  position: THREE.Vector3;
  radius: number;
  duration: number;
  progress: number; // 0..1
  phase: 'channeling' | 'handoff';
  handoffT: number;
}

export interface RitualCallbacks {
  onComplete: (ritual: ActiveRitual) => void;
  onInterrupt: (ritual: ActiveRitual, reason: string) => void;
}

let nextId = 1;

/**
 * Ground ritual circle: channel → handoff → complete.
 * Interrupt: opponent in radius, or explicit shatter.
 */
export class RitualSystem {
  private active: ActiveRitual | null = null;
  private ring: THREE.Mesh | null = null;
  private fill: THREE.Mesh | null = null;
  private group = new THREE.Group();
  private dungeon: DungeonMap | null = null;
  private cbs: RitualCallbacks | null = null;

  readonly root = this.group;

  setDungeon(d: DungeonMap | null): void {
    this.dungeon = d;
  }

  setCallbacks(cbs: RitualCallbacks): void {
    this.cbs = cbs;
  }

  get isChanneling(): boolean {
    return this.active?.phase === 'channeling';
  }

  get isBusy(): boolean {
    return this.active !== null;
  }

  getActive(): ActiveRitual | null {
    return this.active;
  }

  getActivePosition(): THREE.Vector3 | null {
    return this.active?.position.clone() ?? null;
  }

  /**
   * Place ritual at feet (clamped walkable). Returns false if blocked.
   */
  start(
    owner: RitualOwner,
    card: SummonDef,
    feet: THREE.Vector3,
    durationMult = 1,
    radiusMult = 1
  ): boolean {
    if (this.active) return false;

    const pos = feet.clone();
    if (this.dungeon) {
      // Pass feet Y so mesh plant casts near the body (not a high ray that
      // stops short of ground-level decks when maxDrop is limited).
      const h = sampleFloorHeightSmooth(this.dungeon, pos.x, pos.z, {
        bodyY: pos.y,
        grounded: true,
      });
      if (h == null) return false;
      pos.y = h;
    } else {
      pos.y = 0;
    }

    const base =
      owner === 'enemy' ? FEEL.enemyRitualDuration : FEEL.ritualDuration;
    const duration = base * durationMult;
    const radius = FEEL.ritualRadius * radiusMult;

    this.active = {
      id: `ritual_${nextId++}`,
      owner,
      card,
      position: pos,
      radius,
      duration,
      progress: 0,
      phase: 'channeling',
      handoffT: 0,
    };

    this.buildVisuals(pos, radius, owner);
    return true;
  }

  /** Enemy entered circle / telegraph hit / melee shatter. */
  interrupt(reason: string): void {
    if (!this.active || this.active.phase !== 'channeling') return;
    const r = this.active;
    this.clearVisuals();
    this.active = null;
    this.cbs?.onInterrupt(r, reason);
  }

  /** After manifest resolves (success or fail). */
  resolveHandoff(): void {
    if (!this.active || this.active.phase !== 'handoff') return;
    this.clearVisuals();
    this.active = null;
  }

  /**
   * @param intruderPos — foe who can shatter this ritual by stepping in
   *   (enemy for player rituals, player for enemy rituals)
   */
  update(dt: number, intruderPos: THREE.Vector3 | null): void {
    const r = this.active;
    if (!r) return;

    if (r.phase === 'channeling') {
      r.progress = Math.min(1, r.progress + dt / r.duration);
      this.updateVisuals(r.progress);

      // Proximity interrupt
      if (
        intruderPos &&
        intruderPos.distanceTo(r.position) <= r.radius
      ) {
        this.interrupt('proximity');
        return;
      }

      if (r.progress >= 1) {
        r.phase = 'handoff';
        r.handoffT = 0;
        this.cbs?.onComplete(r);
      }
      return;
    }

    // handoff linger
    r.handoffT += dt;
    this.updateVisuals(1 - Math.min(1, r.handoffT / 1.2));
    if (r.handoffT > 6) {
      // safety timeout
      this.clearVisuals();
      this.active = null;
    }
  }

  /** Check if a point is inside active player ritual (for collapse etc). */
  containsPoint(p: THREE.Vector3): boolean {
    if (!this.active) return false;
    return p.distanceTo(this.active.position) <= this.active.radius;
  }

  /**
   * Hard teardown — no interrupt callbacks.
   * Soft-reset / round clear use this; economy is restored via pool+hand reset.
   * Combat shatters go through interrupt() so spend can refund with toast.
   */
  clear(): void {
    this.clearVisuals();
    this.active = null;
  }

  private buildVisuals(pos: THREE.Vector3, radius: number, owner: RitualOwner): void {
    this.clearVisuals();
    const color = owner === 'player' ? 0x4a9eff : 0xff4a6c;

    const ringGeo = new THREE.RingGeometry(radius * 0.92, radius, 48);
    const ringMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ring = new THREE.Mesh(ringGeo, ringMat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.copy(pos);
    this.ring.position.y += 0.04;

    const fillGeo = new THREE.CircleGeometry(radius * 0.9, 48);
    const fillMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.15,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.fill = new THREE.Mesh(fillGeo, fillMat);
    this.fill.rotation.x = -Math.PI / 2;
    this.fill.position.copy(pos);
    this.fill.position.y += 0.03;
    this.fill.scale.setScalar(0.05);

    this.group.add(this.ring, this.fill);
  }

  private updateVisuals(progress: number): void {
    if (this.fill) {
      const s = Math.max(0.05, progress);
      this.fill.scale.setScalar(s);
      const mat = this.fill.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.12 + progress * 0.25;
    }
    if (this.ring) {
      this.ring.rotation.z += 0.01;
      const mat = this.ring.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.55 + progress * 0.35;
    }
  }

  private clearVisuals(): void {
    if (this.ring) {
      this.ring.geometry.dispose();
      (this.ring.material as THREE.Material).dispose();
      this.group.remove(this.ring);
      this.ring = null;
    }
    if (this.fill) {
      this.fill.geometry.dispose();
      (this.fill.material as THREE.Material).dispose();
      this.group.remove(this.fill);
      this.fill = null;
    }
  }
}

export function ritualDurationMultiplier(distanceToThreat: number): number {
  if (distanceToThreat < FEEL.rangeBrawlMax) return FEEL.ritualMultBrawl;
  if (distanceToThreat > FEEL.rangeFarMin) return FEEL.ritualMultFar;
  return 1;
}

// silence unused import when dungeon sample only used optionally
void sampleFloorHeight;
