import type { AnimClipKey } from './types';

export type AirClipLatch = 'jump' | 'fall' | 'airDodge' | null;

/** Snapshot of player motion for pure clip selection. */
export interface LocoNormState {
  grounded: boolean;
  crouching: boolean;
  fastFalling: boolean;
  rolling: boolean;
  /** Melee one-shot latch. */
  attacking: boolean;
  /** Ritual / class channel loop (SpellCast). */
  casting: boolean;
  moving: boolean;
  sprinting: boolean;
  hasMoveInput: boolean;
  horizontalSpeed: number;
  verticalVelocity: number;
  airTime: number;
  timeToLanding: number;
  jumpSeq: number;
  /** Directional crouch bias: -1 back, 0 idle, +1 forward. */
  crouchDir: number;
  airClip: AirClipLatch;
  lastJumpSeq: number;
  usingDiveLand: boolean;
  hasClip: (key: AnimClipKey) => boolean;
}

export interface ClipRequest {
  key: AnimClipKey;
  loop: boolean;
  blend: number;
  timeScale: number;
  oneShot?: boolean;
  /** Absolute mixer time for scrubbed jump. */
  scrubTime?: number;
  startTime?: number;
}

export interface LocoGraphResult {
  request: ClipRequest;
  airClip: AirClipLatch;
  lastJumpSeq: number;
  usingDiveLand: boolean;
}

const V_REST = 0.12;
const V_IDLE = 0.4;
const V_WALK_TIER = 4;
const V_RUN_TIER = 8;

/**
 * Pure locomotion/air anim priority for Phase B.
 * Priority: roll → air → rest → crouch loco → ground loco
 */
export function resolveLocoClip(s: LocoNormState): LocoGraphResult {
  let airClip = s.airClip;
  let lastJumpSeq = s.lastJumpSeq;
  let usingDiveLand = s.usingDiveLand;

  // --- Roll one-shot (timeScale set by driver to match physics window) ---
  if (s.rolling && s.hasClip('RollDodge')) {
    return {
      request: {
        key: 'RollDodge',
        loop: false,
        blend: 0.08,
        timeScale: 1, // overridden by driver: clipDur / rollDuration
        oneShot: true,
      },
      airClip,
      lastJumpSeq,
      usingDiveLand,
    };
  }

  // --- Air (before melee) — fling / air-dodge / freefall must cancel attack pose ---
  if (!s.grounded) {
    if (s.jumpSeq !== lastJumpSeq) {
      airClip = 'jump';
      lastJumpSeq = s.jumpSeq;
      usingDiveLand = false;
    }
    if (!airClip) {
      airClip = s.verticalVelocity > 0.35 ? 'jump' : 'fall';
    }
    // Don't clobber air-dodge latch with fall on apex
    if (airClip === 'jump' && s.verticalVelocity <= 0) {
      airClip = 'fall';
    }

    // Air dodge latch — blend harder out of jump/fall so it doesn't pop
    if (airClip === 'airDodge' && s.hasClip('AirDodge')) {
      return {
        request: {
          key: 'AirDodge',
          loop: false,
          blend: 0.14,
          timeScale: 1,
          oneShot: true,
        },
        airClip,
        lastJumpSeq,
        usingDiveLand,
      };
    }

    // Fast-fall dive pose — short blend into a mid-clip freefall pose, then hold.
    if (s.fastFalling && s.hasClip('DiveLand')) {
      const firstEnter = !usingDiveLand;
      usingDiveLand = true;
      return {
        request: {
          key: 'DiveLand',
          loop: false,
          blend: 0.1,
          timeScale: 1,
          oneShot: true,
          startTime: firstEnter ? 0.35 : undefined,
        },
        airClip: airClip === 'airDodge' ? 'airDodge' : 'fall',
        lastJumpSeq,
        usingDiveLand,
      };
    }

    if (airClip === 'jump' && s.hasClip('Jump')) {
      // Play Jump forward (not freeze-scrub). Long Meshy jump packs (~3.7s);
      // slightly higher rate so takeoff pose reads before apex → Fall.
      return {
        request: {
          key: 'Jump',
          loop: false,
          blend: 0.08,
          timeScale: 1.45,
          oneShot: true,
        },
        airClip,
        lastJumpSeq,
        usingDiveLand,
      };
    }

    if (s.hasClip('Fall')) {
      return {
        request: {
          key: 'Fall',
          loop: true,
          // Longer blend when dropping out of Jump so limbs don't snap
          blend: airClip === 'fall' && s.airTime > 0.05 ? 0.16 : 0.14,
          timeScale: 1,
        },
        airClip: 'fall',
        lastJumpSeq,
        usingDiveLand,
      };
    }
  } else {
    // Keep airClip through landing roll handoff if roll owns the frame
    if (!s.rolling) {
      airClip = null;
      usingDiveLand = false;
    }
  }

  // --- Melee one-shot (ground only — air / fling already returned above) ---
  if (s.attacking && s.grounded && s.hasClip('Attack')) {
    return {
      request: {
        key: 'Attack',
        loop: false,
        blend: 0.06,
        timeScale: 2,
        oneShot: true,
      },
      airClip,
      lastJumpSeq,
      usingDiveLand,
    };
  }

  // --- Ritual / ability cast loop (ground only; air keeps freefall) ---
  if (s.casting && s.grounded) {
    const castKey =
      (s.hasClip('SpellCast6') && 'SpellCast6') ||
      (s.hasClip('SpellCast3') && 'SpellCast3') ||
      (s.hasClip('SpellCast8') && 'SpellCast8') ||
      (s.hasClip('RitualCast') && 'RitualCast') ||
      null;
    if (castKey) {
      return {
        request: {
          key: castKey,
          loop: true,
          blend: 0.14,
          timeScale: 1,
        },
        airClip,
        lastJumpSeq,
        usingDiveLand,
      };
    }
  }

  // --- Rest ---
  const atRest =
    s.grounded &&
    !s.rolling &&
    (!s.hasMoveInput || s.horizontalSpeed <= V_REST) &&
    !s.crouching;

  if (atRest) {
    if (s.hasClip('Idle')) {
      return {
        request: { key: 'Idle', loop: true, blend: 0.2, timeScale: 1 },
        airClip,
        lastJumpSeq,
        usingDiveLand,
      };
    }
    return {
      request: { key: 'Walking', loop: true, blend: 0.2, timeScale: 0.05 },
      airClip,
      lastJumpSeq,
      usingDiveLand,
    };
  }

  // --- Crouch ---
  if (s.grounded && s.crouching) {
    if (s.horizontalSpeed > V_IDLE || s.hasMoveInput) {
      const key: AnimClipKey =
        s.crouchDir < -0.2
          ? s.hasClip('CrouchWalkBackward')
            ? 'CrouchWalkBackward'
            : 'CrouchWalkForward'
          : s.hasClip('CrouchWalkForward')
            ? 'CrouchWalkForward'
            : 'CrouchIdle';
      if (s.hasClip(key)) {
        return {
          request: { key, loop: true, blend: 0.14, timeScale: 1 },
          airClip,
          lastJumpSeq,
          usingDiveLand,
        };
      }
    }
    if (s.hasClip('CrouchIdle')) {
      return {
        request: { key: 'CrouchIdle', loop: true, blend: 0.14, timeScale: 1 },
        airClip,
        lastJumpSeq,
        usingDiveLand,
      };
    }
  }

  // --- Ground loco ---
  // Prefer Walking for normal move. Meshy action_id=2 ("run") is often Alert
  // (near-idle) on playables — never promote it over a real walk just because
  // hasMoveInput is true. Sprint / high speed → RunFast; Running is last resort.
  const speed = s.horizontalSpeed;
  let key: AnimClipKey = 'Walking';
  let ref = FEEL_WALK;

  if (s.sprinting || speed >= V_RUN_TIER) {
    key = s.hasClip('RunFast')
      ? 'RunFast'
      : s.hasClip('Running')
        ? 'Running'
        : 'Walking';
    ref = FEEL_RUN_FAST;
  } else if (speed >= V_WALK_TIER) {
    // Mid/jog band: real run if present, else walk (not Alert-as-Running)
    key = s.hasClip('RunFast')
      ? 'RunFast'
      : s.hasClip('Walking')
        ? 'Walking'
        : 'Running';
    ref = FEEL_RUN;
  } else {
    // Walk band (incl. hasMoveInput at low speed)
    key = s.hasClip('Walking')
      ? 'Walking'
      : s.hasClip('RunFast')
        ? 'RunFast'
        : 'Running';
    ref = FEEL_WALK;
  }

  if (!s.hasClip(key)) {
    key = s.hasClip('Walking')
      ? 'Walking'
      : s.hasClip('RunFast')
        ? 'RunFast'
        : s.hasClip('Running')
          ? 'Running'
          : 'Idle';
  }

  const timeScale = clamp(speed / ref, 0.45, 2.8);
  return {
    request: { key, loop: true, blend: 0.14, timeScale },
    airClip,
    lastJumpSeq,
    usingDiveLand,
  };
}

// Local stride refs (also in stride.json on packs) — avoid circular import from feel for now
const FEEL_WALK = 2.6;
const FEEL_RUN = 7.5;
const FEEL_RUN_FAST = 10.9;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
