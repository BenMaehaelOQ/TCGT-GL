/**
 * Active void plant state (shared by core + fuse steppers).
 */
import type * as THREE from 'three';
import { INTERPLAY } from '../interplay/balance';
import type { BlackHoleFx } from '../blackHoleVfx';
import type { WaterfallColumn } from '../voidWaterfall';
import type { PunchyLoop } from '../vfx/PunchyVfx';

export interface ActiveVoid {
  group: THREE.Group;
  topPortal: THREE.Group;
  bottomPortal: THREE.Group;
  ttl: number;
  portalGap: number;
  portalRadius: number;
  seedFallSpeed: number;
  cx: number;
  cz: number;
  locked: boolean;
  /** Water+void pressure seal. */
  pressureSeal: boolean;
  waterfall: boolean;
  hostWaterId: number | null;
  electricNear: boolean;
  /** >1 while Air+Void suction gate is armed (catch mult). */
  suctionMult: number;
  /** Death+Void black hole well is armed. */
  blackHole: boolean;
  /**
   * Active continuous pull fuse — exclusive mode for horizon latch.
   * Replaces dual boolean interpretation of suctionMult + blackHole for clamp.
   */
  pullMode: 'none' | 'suction' | 'blackHole';
  /** Once inside the active pull mode's event horizon, cannot leave until cleared. */
  horizonCaptured: boolean;
  wasLocked: boolean;
  /** Fire near shaft — blackbody armed. */
  blackbodyCharged: boolean;
  /**
   * Residual fire DPS stored when a fire patch is consumed into the shaft.
   * Keeps blackbody drain alive after consumeZone removes the ground plate.
   */
  blackbodyFuelDps: number;
  blackbodyToastShown: boolean;
  blackbodyDrainToast: boolean;
  blackHoleExecuted: boolean;
  loopVfx?: PunchyLoop;
  waterfallVfx?: PunchyLoop;
  waterfallCol?: WaterfallColumn;
  blackbodyVfx?: PunchyLoop;
  /** Electric+Void arm — spark/void charge loop on the shaft. */
  dischargeChargeVfx?: PunchyLoop;
  blackHoleFx?: BlackHoleFx;
  blackHoleT: number;
}

/** Match water inner bowl for scale. */
export const POOL_INNER = 0.85;

/** Death+Void black hole outer radius (2.5 × water pool). */
export function blackHoleOuterRadius(): number {
  return INTERPLAY.waterPoolRadius * INTERPLAY.blackHoleRadiusMult;
}
