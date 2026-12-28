/**
 * ARCH-012: shared locomotion visual drive (player + rival).
 * One path through resolveLocoClip + CharacterRig.applyClip.
 */
import * as THREE from 'three';
import type { AnimClipKey } from '../anim/types';
import { resolveLocoClip } from '../anim/locoGraph';
import { FEEL } from '../data/feel';
import type { CharacterRig } from '../model/CharacterRig';
import type { FighterBody } from './FighterBody';

export interface DriveLocoVisualOpts {
  body: FighterBody;
  rig: CharacterRig;
  dt: number;
  /** Horizontal move intent or loco.moving. */
  hasMove: boolean;
  hSpeed: number;
  attacking: boolean;
  casting: boolean;
  /**
   * Enemy ability windup: freeze Attack pose (not in loco graph).
   * When set, skips resolveLocoClip.
   */
  holdAttackPose?: boolean;
}

/**
 * Drive rig clips from body state. Mutates body airClip / jump seq latches.
 */
export function driveLocoVisual(opts: DriveLocoVisualOpts): void {
  const { body: b, rig, dt } = opts;
  if (!rig.isLoaded) return;

  if (opts.holdAttackPose && rig.hasClip('Attack')) {
    rig.applyClip({
      key: 'Attack',
      loop: false,
      blend: 0.1,
      oneShot: true,
      scrubTime: 0.12,
      timeScale: 0,
    });
    rig.update(dt);
    return;
  }

  let crouchDir = 0;
  if (b.crouching && opts.hasMove) {
    const faceFwd = new THREE.Vector3(
      -Math.sin(b.facing),
      0,
      -Math.cos(b.facing)
    );
    crouchDir = b.wish.dot(faceFwd);
  }

  let timeToLanding = 1;
  if (!b.grounded) {
    const g = b.fastFalling
      ? FEEL.gravity * FEEL.fastFallGravityMult
      : FEEL.gravity;
    const y = b.position.y - b.groundYSample;
    const v = b.velocity.y;
    const disc = v * v + 2 * g * y;
    if (disc >= 0 && g > 0) {
      timeToLanding = Math.max(0.08, (-v + Math.sqrt(disc)) / g);
    }
  }

  const moving = opts.hasMove && opts.hSpeed > 0.2;
  const result = resolveLocoClip({
    grounded: b.grounded,
    crouching: b.crouching,
    fastFalling: b.fastFalling,
    rolling: b.rolling,
    attacking: opts.attacking,
    casting: opts.casting,
    moving,
    sprinting: b.sprinting,
    hasMoveInput: opts.hasMove,
    horizontalSpeed: opts.hSpeed,
    verticalVelocity: b.velocity.y,
    airTime: b.airTime,
    timeToLanding,
    jumpSeq: b.jumpSeq,
    crouchDir,
    airClip: b.airClip,
    lastJumpSeq: b.lastJumpSeq,
    usingDiveLand: b.usingDiveLand,
    hasClip: (k: AnimClipKey) => rig.hasClip(k),
  });

  b.airClip = result.airClip;
  b.lastJumpSeq = result.lastJumpSeq;
  b.usingDiveLand = result.usingDiveLand;

  const req = result.request;
  let timeScale = req.timeScale;
  if (req.key === 'RollDodge') timeScale = b.rollTimeScale;
  else if (req.key === 'AirDodge') timeScale = b.airDodgeTimeScale;

  let blend = req.blend;
  const prev = rig.activeClip;
  if (prev === 'RollDodge' && req.key !== 'RollDodge' && !req.oneShot) {
    blend = Math.max(blend, 0.2);
  }
  if ((prev === 'Jump' || prev === 'Fall') && req.key === 'AirDodge') {
    blend = Math.max(blend, 0.14);
  }
  if (prev === 'Jump' && req.key === 'Fall') {
    blend = Math.max(blend, 0.16);
  }
  if (prev === 'AirDodge' && !req.oneShot) {
    blend = Math.max(blend, 0.16);
  }

  rig.applyClip({
    key: req.key,
    loop: req.loop,
    blend,
    timeScale,
    oneShot: req.oneShot,
    scrubTime: req.scrubTime,
    startTime: req.startTime,
  });
  rig.update(dt);
}
