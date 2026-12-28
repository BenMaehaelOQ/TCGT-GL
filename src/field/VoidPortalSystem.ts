/**
 * Void portal core (ARCH-009): plant / TTL / catch / clear + lock ownership.
 * Continuous fuses: `void/suctionField`, `void/blackHoleField`, `void/blackbodyDrain`.
 */
import * as THREE from 'three';
import type { ClassDef } from '../ability/AbilityCatalog';
import type { AbilityRuntime } from '../ability/AbilityRuntime';
import type { FieldZoneSystem } from './FieldZoneSystem';
import { INTERPLAY } from './interplay/balance';
import { detectVoidCatch, detectVoidEnd } from './interplay/detect';
import type { ZoneSnap } from './interplay/types';
import { punchyBurst } from './vfx/PunchyVfx';
import {
  spawnDischargeCharge,
  spawnDischargeExit,
} from './vfx/dischargeExit';
import type { ActiveVoid } from './void/activeVoid';
import {
  armBlackHoleSingularity,
  stepBlackHoleField,
  tryBlackHoleExecute,
} from './void/blackHoleField';
import {
  ensureBlackbodyLoopVfx,
  stepBlackbodyDrain,
} from './void/blackbodyDrain';
import { plantVoidShaft } from './void/plantVoid';
import { stepSuctionPull, suctionCatchRadius } from './void/suctionField';
import { beginVoidCatch, foeSnap } from './void/voidCatch';

export type { ActiveVoid } from './void/activeVoid';

/**
 * Void — planted shaft (skill-shot). No XZ chase.
 * Core owns plant/TTL/catch/clear + body-lock refresh while locked.
 */
export class VoidPortalSystem {
  private active: ActiveVoid | null = null;
  private readonly rt: AbilityRuntime;
  private zones: FieldZoneSystem | null = null;
  /** Peer zones from FieldWorld (ARCH-018). */
  private worldZones: (() => ZoneSnap[]) | null = null;
  private sealWaterById: ((id: number) => boolean) | null = null;
  private consumeGravesNear:
    | ((x: number, z: number, radius: number) => void)
    | null = null;

  constructor(rt: AbilityRuntime) {
    this.rt = rt;
  }

  wire(
    zones: FieldZoneSystem,
    worldZones?: () => ZoneSnap[],
    sealWaterById?: (id: number) => boolean,
    consumeGravesNear?: (x: number, z: number, radius: number) => void
  ): void {
    this.zones = zones;
    this.worldZones = worldZones ?? null;
    this.sealWaterById = sealWaterById ?? null;
    this.consumeGravesNear = consumeGravesNear ?? null;
  }

  get busy(): boolean {
    return this.active != null;
  }

  get busyReason(): string | null {
    return this.active ? 'Void portal already active' : null;
  }

  get snapshot(): ActiveVoid | null {
    return this.active;
  }

  /**
   * Electric impact near shaft — arm discharge (rising edge only).
   * Spawns charge VFX so the setup is readable before void ends.
   */
  markElectricNear(): void {
    if (!this.active) return;
    if (this.active.electricNear) return; // already armed
    this.active.electricNear = true;

    const floorY = this.rt.floorY(this.active.cx, this.active.cz) ?? 0;
    this.active.dischargeChargeVfx?.dispose();
    this.active.dischargeChargeVfx = spawnDischargeCharge(
      this.rt.root,
      this.active.cx,
      floorY,
      this.active.cz,
      this.active.portalRadius,
      this.active.portalGap
    );
    this.rt.cbs?.toast('Void charged!');
  }

  /**
   * Continuous Air+Void arm/clear. Pure state + optional rising-edge present.
   * BH mode refuses suction layering.
   */
  setSuctionArmed(active: boolean): boolean {
    if (!this.active) return false;
    if (this.active.pullMode === 'blackHole' || this.active.blackHole) {
      this.active.suctionMult = 1;
      return false;
    }
    const was = this.active.pullMode === 'suction';
    if (active) {
      this.active.suctionMult = INTERPLAY.suctionCatchMult;
      this.active.pullMode = 'suction';
      if (!was) {
        this.active.horizonCaptured = false;
        this.onSuctionRisingEdge();
        return true;
      }
      return false;
    }
    // Falling edge
    if (was) {
      this.active.suctionMult = 1;
      this.active.pullMode = 'none';
      this.active.horizonCaptured = false;
    } else {
      this.active.suctionMult = 1;
    }
    return false;
  }

  /** Rising-edge only: toast + VFX (not called every continuous refresh frame). */
  private onSuctionRisingEdge(): void {
    if (!this.active) return;
    this.extendTtl(INTERPLAY.crossRefreshSec);
    punchyBurst(this.rt.root, {
      x: this.active.cx,
      y: 0,
      z: this.active.cz,
      radius: this.active.portalRadius * 1.4,
      plume: 'void_swirl',
      fleck: 'wind_ribbon',
      plumeColor: 0xaa66ff,
      fleckColor: 0xccffff,
      ringColor: 0x8866ff,
      power: 1.2,
      lift: 0.6,
      plumeN: 10,
      fleckN: 10,
    });
    this.rt.cbs?.toast('Suction gate!');
  }

  /** @deprecated use setSuctionArmed — kept for apply host edge toast path */
  setSuction(active: boolean): boolean {
    return this.setSuctionArmed(active);
  }

  /** Death+Void black hole — rising edge singularity. */
  setBlackHole(active: boolean): boolean {
    if (!this.active || !active) return false;
    const was = this.active.blackHole;
    this.active.blackHole = true;
    this.active.suctionMult = 1;
    this.active.pullMode = 'blackHole';
    if (!was) {
      this.extendTtl(INTERPLAY.crossRefreshSec);
      this.active.horizonCaptured = false;
      armBlackHoleSingularity(
        this.active,
        this.rt,
        this.consumeGravesNear
      );
      this.rt.cbs?.toast('Black hole!');
      return true;
    }
    return false;
  }

  /** Continuous frame refresh — no toast spam. */
  refreshSuction(active: boolean): void {
    this.setSuctionArmed(active);
  }

  refreshBlackHole(active: boolean): void {
    if (active) this.setBlackHole(true);
  }

  extendTtl(minSec: number): void {
    if (!this.active) return;
    this.active.ttl = Math.max(this.active.ttl, minSec);
  }

  /** Fire near shaft — arm blackbody (rising edge). */
  chargeBlackbody(fireId: number): boolean {
    if (!this.active) return false;
    if (fireId >= 0) {
      this.active.blackbodyFuelDps = Math.max(
        this.active.blackbodyFuelDps,
        INTERPLAY.blackbodyFuelDps
      );
    }
    const was = this.active.blackbodyCharged;
    this.active.blackbodyCharged = true;
    if (was) return false;
    this.extendTtl(INTERPLAY.crossRefreshSec);
    if (!this.active.blackbodyToastShown) {
      this.active.blackbodyToastShown = true;
      this.rt.cbs?.toast('Blackbody charged!');
    }
    punchyBurst(this.rt.root, {
      x: this.active.cx,
      y: 0.2,
      z: this.active.cz,
      radius: this.active.portalRadius * 1.3,
      plume: 'ember',
      fleck: 'void_swirl',
      plumeColor: 0xff4400,
      fleckColor: 0xaa44ff,
      ringColor: 0xff2200,
      power: 1.35,
      lift: 2.2,
      plumeN: 14,
      fleckN: 12,
    });
    ensureBlackbodyLoopVfx(this.active);
    return true;
  }

  get isBlackbodyCharged(): boolean {
    return this.active?.blackbodyCharged ?? false;
  }

  clear(): void {
    if (!this.active) return;
    const was = this.active.wasLocked || this.active.locked;
    const electric = this.active.electricNear;
    const cx = this.active.cx;
    const cz = this.active.cz;
    const portalR = this.active.portalRadius;
    const floorY = this.rt.floorY(cx, cz) ?? 0;
    const foe = this.rt.cbs?.foePos() ?? null;

    this.active.loopVfx?.dispose();
    this.active.waterfallVfx?.dispose();
    this.active.waterfallCol?.dispose();
    this.active.blackbodyVfx?.dispose();
    this.active.dischargeChargeVfx?.dispose();
    this.active.dischargeChargeVfx = undefined;
    this.active.blackHoleFx?.dispose();
    this.active.blackHoleFx = undefined;
    this.rt.cbs?.onFoeBodyLock({ kind: 'none' });
    this.rt.dispose(this.active.group);
    this.active = null;
    if (was && electric && this.rt.cbs) {
      for (const r of detectVoidEnd(electric, cx, cz, true)) {
        if (r.kind === 'discharge_exit') {
          this.rt.cbs.onDamageFoeHp(INTERPLAY.dischargeHp);
          this.rt.cbs.onFoeBodyLock({
            kind: 'stun',
            duration: INTERPLAY.dischargeStun,
          });
          this.rt.cbs.toast('Discharge exit!');
          spawnDischargeExit(
            this.rt.root,
            { x: cx, y: floorY, z: cz },
            portalR,
            foe
              ? { x: foe.x, y: foe.y, z: foe.z }
              : null
          );
        }
      }
    }
  }

  spawn(def: ClassDef, castTarget: THREE.Vector3): boolean {
    if (this.active) return false;
    const planted = plantVoidShaft(
      this.rt,
      def,
      castTarget,
      this.zones,
      this.worldZones,
      this.sealWaterById
    );
    if (!planted) return false;
    this.active = planted;
    return true;
  }

  tick(dt: number): void {
    if (!this.active || !this.rt.cbs) return;

    this.active.ttl -= dt;
    if (this.active.ttl <= 0) {
      this.clear();
      return;
    }

    const cur = this.active;
    cur.loopVfx?.tick(dt);
    cur.waterfallVfx?.tick(dt);
    cur.waterfallCol?.tick(dt);
    cur.blackbodyVfx?.tick(dt);
    cur.dischargeChargeVfx?.tick(dt);
    cur.blackHoleT += dt;

    const floorY = this.rt.floorY(cur.cx, cur.cz) ?? 0;
    const bottomY = floorY;
    const topY = floorY + cur.portalGap;
    cur.group.position.set(cur.cx, floorY, cur.cz);
    if (cur.blackHoleFx) {
      cur.blackHoleFx.setWorldPos(cur.cx, floorY, cur.cz);
      cur.blackHoleFx.tick(dt, cur.blackHoleT);
    }
    cur.topPortal.position.set(0, cur.portalGap, 0);
    cur.bottomPortal.position.set(0, 0.04, 0);
    cur.topPortal.rotation.y += dt * 1.4;
    cur.bottomPortal.rotation.y -= dt * 1.1;

    const ep = this.rt.cbs.foePos();
    const startCatch = () =>
      beginVoidCatch(cur, ep, bottomY, topY, this.rt, this.zones);

    if (cur.blackHole) {
      stepBlackHoleField(cur, ep, {
        onKnockFoe: this.rt.cbs.onKnockFoe,
        onPlaceFoeXZ: this.rt.cbs.onPlaceFoeXZ,
        onBeginCatch: startCatch,
      });
      if (cur.locked) {
        const coreY = cur.blackHoleFx?.singularityY ?? 1.15;
        this.rt.cbs.onFoeBodyLock({
          kind: 'limb_crunch',
          duration: cur.ttl,
          cx: cur.cx,
          cz: cur.cz,
          coreY: floorY + coreY,
        });
        this.tickLockedContinuous(cur, ep, dt);
      }
      return;
    }

    stepSuctionPull(cur, ep, {
      onKnockFoe: this.rt.cbs.onKnockFoe,
      onPlaceFoeXZ: this.rt.cbs.onPlaceFoeXZ,
    });

    if (!cur.locked) {
      const dist = Math.hypot(ep.x - cur.cx, ep.z - cur.cz);
      if (dist <= suctionCatchRadius(cur)) startCatch();
      return;
    }

    this.rt.cbs.onFoeBodyLock({
      kind: 'void_loop',
      duration: cur.ttl,
      cx: cur.cx,
      cz: cur.cz,
      portalBottomY: bottomY,
      portalTopY: topY,
    });
    this.tickLockedContinuous(cur, ep, dt);
  }

  private tickLockedContinuous(
    cur: ActiveVoid,
    ep: THREE.Vector3,
    dt: number
  ): void {
    if (!this.rt.cbs) return;

    if (cur.waterfall) {
      this.rt.cbs.onDrainFoeMana(INTERPLAY.waterfallManaPerSec * dt);
    }

    stepBlackbodyDrain({
      cur,
      ep,
      dt,
      rt: this.rt,
      zones: this.zones,
      worldZones: () => this.worldZones?.() ?? [],
      ensureBlackbodyVfx: () => {
        this.chargeBlackbody(-1);
      },
    });

    if (cur.blackHole) {
      tryBlackHoleExecute(cur, ep, this.rt);
    } else {
      const snap = foeSnap(ep, cur, this.rt, this.zones);
      for (const r of detectVoidCatch(snap)) {
        if (r.kind === 'cursed_execute') {
          this.rt.cbs.onExecuteFoe?.();
          this.rt.cbs.toast('Cursed execute!');
        }
      }
    }

    if (cur.pressureSeal && cur.hostWaterId != null) {
      const sealed = this.zones?.sealWaterRim(cur.hostWaterId) ?? false;
      if (!sealed) this.sealWaterById?.(cur.hostWaterId);
    }
  }
}
