/**
 * Shared minion move / attack timing helpers (D1).
 * Hosts still own presentation (rig / playClip); geometry + hold math live here.
 */
import type { AnimClipKey } from '../anim/types';
import { stepTowardXZ } from '../util/chaseXZ';
import type { MinionAttackTarget } from './minionTypes';

/** Minimal rig surface for shared loco (CharacterRig or risen wrappers). */
export interface MinionLocoRig {
  activeClip: AnimClipKey | string | null;
  hasClip(key: AnimClipKey | string): boolean;
  play(key: AnimClipKey | string, opts?: { loop?: boolean; fade?: number }): boolean;
}

export interface MinionStepResult {
  x: number;
  z: number;
  /** Distance remaining to goal after step (pre-stop). */
  dist: number;
  arrived: boolean;
  /** True when still closing (should play walk). */
  moving: boolean;
  facing: number;
}

/**
 * Plan one XZ chase step (no dungeon slide — host may slide afterward).
 */
export function planMinionChaseStep(
  x: number,
  z: number,
  tx: number,
  tz: number,
  moveSpeed: number,
  dt: number,
  stopRadius: number
): MinionStepResult {
  const stepped = stepTowardXZ(x, z, tx, tz, moveSpeed, dt, { stopRadius });
  const facing = Math.atan2(tx - x, tz - z);
  return {
    x: stepped.x,
    z: stepped.z,
    dist: stepped.dist,
    arrived: stepped.arrived,
    moving: !stepped.arrived && stepped.dist > stopRadius,
    facing,
  };
}

/**
 * Attack one-shot hold from clip duration.
 * Slice B: ≤0.55s — full Attack clip (~2.8s) freezes units (never hold full).
 */
export function attackAnimHoldSeconds(clipDuration: number): number {
  if (!(clipDuration > 0)) return 0.45;
  return Math.min(0.55, clipDuration);
}

/**
 * Arise spawn hold. Slice A: ≤1.0s so rise → walk doesn't feel like a freeze.
 * Clip still plays; brain unlocks early and loco can interrupt.
 */
export function ariseAnimHoldSeconds(clipDuration: number): number {
  if (!(clipDuration > 0)) return 0.75;
  return Math.min(1.0, Math.max(0.55, clipDuration));
}

/** Unit id when target is a minion; null for fighter. */
export function unitTargetId(target: MinionAttackTarget): string | null {
  return target.kind === 'unit' ? target.id : null;
}

export function faceToward(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number
): number {
  return Math.atan2(toX - fromX, toZ - fromZ);
}

/**
 * Shared walk/idle presentation for deck + grave.
 *
 * Do NOT gate on `activeClip === 'Arise'|'Attack'`. One-shots leave
 * activeKey stuck on the finished clip; callers gate with animHold only.
 * Grave used to early-return on Arise → float-T-pose beesline forever.
 */
export function playMinionLoco(rig: MinionLocoRig, moving: boolean): void {
  if (moving) {
    if (rig.hasClip('Running') && rig.activeClip !== 'Running') {
      rig.play('Running');
    } else if (rig.hasClip('Walking') && rig.activeClip !== 'Walking') {
      rig.play('Walking');
    } else if (!rig.hasClip('Running') && !rig.hasClip('Walking') && rig.hasClip('Idle')) {
      rig.play('Idle');
    }
  } else if (rig.hasClip('Idle') && rig.activeClip !== 'Idle') {
    rig.play('Idle');
  } else if (
    !rig.hasClip('Idle') &&
    rig.hasClip('Walking') &&
    rig.activeClip !== 'Walking'
  ) {
    rig.play('Walking');
  }
}
