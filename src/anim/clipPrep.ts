import * as THREE from 'three';
import type { AnimClipKey } from './types';

const HIPS_NAME = 'Hips';

/** Pin hips to skeleton rest (hop-free loco / combat). */
const REST_PIN = new Set<AnimClipKey>([
  'DiveLand',
  'AirDodge',
  'JumpOver',
  'Idle',
  'Walking',
  'Running',
  'RunFast',
  'CrouchIdle',
  'CrouchWalkForward',
  'CrouchWalkBackward',
  'Fall',
  'Attack',
  'RitualCast',
]);

/**
 * Jump: keep relative hips motion (takeoff bob) when the pack has Hips.position.
 * Pure-rotation jump packs (pepe/WW Jump_with_Arms_Open) skip hips injection so
 * we don't flatten the pose against a false pin.
 */
const JUMP_REANCHOR = new Set<AnimClipKey>(['Jump']);

/**
 * Spell casts: re-anchor hips T onto model rest using clip f0 as base.
 * Pepe-native Charged_Spell_Cast packs (action 125/126) are bind-compatible
 * quats (~1–40° of idle rest) but still bob hips Y ~5–13 under bind — reanchor
 * keeps f0 planted without killing cast motion. Do NOT reintroduce foreign
 * mage_soell packs (action 132–137) — those were the malformed-hips source.
 */
const SPELL_REANCHOR = new Set<AnimClipKey>([
  'SpellCast3',
  'SpellCast6',
  'SpellCast8',
]);

/**
 * Undead / minion one-shots: Meshy packs often animate hips in absolute pack
 * space so the body orbits the waist instead of feet-on-floor. Re-anchor to
 * model rest like spells (keep relative bob, plant f0).
 */
const UNDEAD_REANCHOR = new Set<AnimClipKey>([
  'Arise',
  'Dead',
  'ZombieScream',
  'Electrocution',
]);

/** Crouch pin for floor rolls. */
const CROUCH_PIN = new Set<AnimClipKey>(['RollDodge']);

export interface HipsBind {
  local: THREE.Vector3;
  trackName: string;
  /** Bone-local rest orientation (zombie Attack re-anchor). */
  quat?: THREE.Quaternion;
  quatTrackName?: string;
}

export interface PrepareClipOpts {
  /**
   * Re-anchor Hips.quaternion so f0 matches bind rest (keeps relative kick).
   * Zombie Meshy Attack is quat-only and tips the whole body without this.
   */
  reanchorHipsQuat?: boolean;
}

export function prepareClip(
  clip: THREE.AnimationClip,
  key: AnimClipKey,
  hips: HipsBind | null,
  opts?: PrepareClipOpts
): THREE.AnimationClip {
  const tracks: THREE.KeyframeTrack[] = [];
  let authoredHips: THREE.VectorKeyframeTrack | null = null;
  const authoredHipsQuats: THREE.QuaternionKeyframeTrack[] = [];
  const reanchorQuat = opts?.reanchorHipsQuat === true;

  for (const track of clip.tracks) {
    const { name } = track;
    if (/\.scale$/.test(name)) continue;

    const isPos = /\.position$/.test(name);
    const isHipsPos = isPos && name.includes(HIPS_NAME);
    const isHipsQuat =
      /\.quaternion$/.test(name) && name.includes(HIPS_NAME);

    if (isPos && !isHipsPos) continue;

    if (isHipsPos) {
      if (track instanceof THREE.VectorKeyframeTrack) {
        authoredHips = track;
      }
      continue; // re-inject below
    }

    if (reanchorQuat && isHipsQuat) {
      if (track instanceof THREE.QuaternionKeyframeTrack) {
        authoredHipsQuats.push(track);
      }
      continue; // re-inject below
    }

    tracks.push(track);
  }

  if (hips) {
    if (CROUCH_PIN.has(key)) {
      tracks.push(makeHipsPinTrack(hips, clip.duration, 0.36));
    } else if (
      SPELL_REANCHOR.has(key) ||
      JUMP_REANCHOR.has(key) ||
      UNDEAD_REANCHOR.has(key)
    ) {
      if (authoredHips) {
        tracks.push(reanchorHipsToRest(authoredHips, hips));
      } else if (SPELL_REANCHOR.has(key) || UNDEAD_REANCHOR.has(key)) {
        // Quat-only: pin rest so feet stay floor-relative.
        tracks.push(makeHipsPinTrack(hips, clip.duration, 1));
      }
    } else if (REST_PIN.has(key)) {
      tracks.push(makeHipsPinTrack(hips, clip.duration, 1));
    }
  }

  if (reanchorQuat && hips?.quat && hips.quatTrackName) {
    if (authoredHipsQuats.length > 0) {
      for (const qTrack of authoredHipsQuats) {
        tracks.push(
          reanchorHipsQuatToRest(qTrack, hips.quat, hips.quatTrackName)
        );
      }
    } else {
      // No authored hips quat — pin rest orientation
      tracks.push(makeHipsQuatPinTrack(hips, clip.duration));
    }
  }

  return new THREE.AnimationClip(key, clip.duration, tracks);
}

/** rest + (sample - sample0) in bone-local space. */
function reanchorHipsToRest(
  track: THREE.VectorKeyframeTrack,
  hips: HipsBind
): THREE.VectorKeyframeTrack {
  const values = track.values.slice();
  if (values.length < 3) {
    return makeHipsPinTrack(hips, track.times[track.times.length - 1] ?? 1, 1);
  }
  const b0 = values[0]!;
  const b1 = values[1]!;
  const b2 = values[2]!;
  const rx = hips.local.x;
  const ry = hips.local.y;
  const rz = hips.local.z;
  for (let i = 0; i < values.length; i += 3) {
    values[i] = rx + (values[i]! - b0);
    values[i + 1] = ry + (values[i + 1]! - b1);
    values[i + 2] = rz + (values[i + 2]! - b2);
  }
  return new THREE.VectorKeyframeTrack(hips.trackName, track.times.slice(), values);
}

/**
 * rest * inv(f0) * sample — plants f0 upright on bind, keeps relative lean/kick.
 */
function reanchorHipsQuatToRest(
  track: THREE.QuaternionKeyframeTrack,
  rest: THREE.Quaternion,
  trackName: string
): THREE.QuaternionKeyframeTrack {
  const values = track.values.slice();
  if (values.length < 4) {
    return makeHipsQuatPinTrack(
      { local: new THREE.Vector3(), trackName: '', quat: rest, quatTrackName: trackName },
      track.times[track.times.length - 1] ?? 1
    );
  }
  const q0 = new THREE.Quaternion(
    values[0]!,
    values[1]!,
    values[2]!,
    values[3]!
  ).normalize();
  const inv0 = q0.clone().invert();
  const qRest = rest.clone().normalize();
  const sample = new THREE.Quaternion();
  const out = new THREE.Quaternion();
  for (let i = 0; i < values.length; i += 4) {
    sample.set(values[i]!, values[i + 1]!, values[i + 2]!, values[i + 3]!).normalize();
    // out = rest * inv(f0) * sample
    out.copy(qRest).multiply(inv0).multiply(sample);
    values[i] = out.x;
    values[i + 1] = out.y;
    values[i + 2] = out.z;
    values[i + 3] = out.w;
  }
  return new THREE.QuaternionKeyframeTrack(trackName, track.times.slice(), values);
}

function makeHipsPinTrack(
  hips: HipsBind,
  duration: number,
  yMult: number
): THREE.VectorKeyframeTrack {
  const y = hips.local.y * yMult;
  const x = hips.local.x;
  const z = hips.local.z;
  const t1 = Math.max(duration, 1e-3);
  return new THREE.VectorKeyframeTrack(
    hips.trackName,
    [0, t1],
    [x, y, z, x, y, z]
  );
}

function makeHipsQuatPinTrack(
  hips: HipsBind,
  duration: number
): THREE.QuaternionKeyframeTrack {
  const q = hips.quat ?? new THREE.Quaternion();
  const name = hips.quatTrackName ?? 'Hips.quaternion';
  const t1 = Math.max(duration, 1e-3);
  return new THREE.QuaternionKeyframeTrack(
    name,
    [0, t1],
    [q.x, q.y, q.z, q.w, q.x, q.y, q.z, q.w]
  );
}

export function classifyTrack(name: string): 'scale' | 'hipsPos' | 'otherPos' | 'other' {
  if (/\.scale$/.test(name)) return 'scale';
  if (/\.position$/.test(name)) {
    return name.includes(HIPS_NAME) ? 'hipsPos' : 'otherPos';
  }
  return 'other';
}
