import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { classifyTrack, prepareClip, type HipsBind } from './clipPrep';

const hips: HipsBind = {
  local: new THREE.Vector3(0, 60, 0),
  trackName: 'Hips.position',
};

describe('classifyTrack', () => {
  it('flags scale / hips / other', () => {
    expect(classifyTrack('Hips.scale')).toBe('scale');
    expect(classifyTrack('Hips.position')).toBe('hipsPos');
    expect(classifyTrack('Spine.position')).toBe('otherPos');
    expect(classifyTrack('Hips.quaternion')).toBe('other');
  });
});

describe('prepareClip hips policy', () => {
  it('pins Idle to rest local Y', () => {
    const rawPos = new THREE.VectorKeyframeTrack(
      'Hips.position',
      [0, 1],
      [0, 62, 0, 0, 58, 0]
    );
    const quat = new THREE.QuaternionKeyframeTrack(
      'Hips.quaternion',
      [0, 1],
      [0, 0, 0, 1, 0, 0, 0, 1]
    );
    const prepared = prepareClip(
      new THREE.AnimationClip('Idle', 1, [rawPos, quat]),
      'Idle',
      hips
    );
    const pos = prepared.tracks.find((t) => t.name === 'Hips.position')!;
    expect(pos.values[1]).toBeCloseTo(60, 5);
    expect(pos.values[4]).toBeCloseTo(60, 5);
  });

  it('reanchors SpellCast onto rest using clip f0 (pepe lower hips)', () => {
    // Pepe spell starts ~49 vs idle rest ~60
    const rawPos = new THREE.VectorKeyframeTrack(
      'Hips.position',
      [0, 0.5, 1],
      [0, 49, 0, 0, 37, 0, 0, 50, 0]
    );
    const quat = new THREE.QuaternionKeyframeTrack(
      'Hips.quaternion',
      [0, 1],
      [0, 0, 0, 1, 0, 0, 0, 1]
    );
    const prepared = prepareClip(
      new THREE.AnimationClip('Cast', 1, [rawPos, quat]),
      'SpellCast6',
      hips
    );
    const pos = prepared.tracks.find((t) => t.name === 'Hips.position')!;
    // f0 → rest
    expect(pos.values[1]).toBeCloseTo(60, 5);
    // relative: 37-49 = -12 → 48
    expect(pos.values[4]).toBeCloseTo(48, 5);
    // 50-49 = +1 → 61
    expect(pos.values[7]).toBeCloseTo(61, 5);
  });

  it('pins RollDodge low', () => {
    const quat = new THREE.QuaternionKeyframeTrack(
      'Hips.quaternion',
      [0, 1],
      [0, 0, 0, 1, 0, 0, 0, 1]
    );
    const prepared = prepareClip(
      new THREE.AnimationClip('Roll', 1, [quat]),
      'RollDodge',
      hips
    );
    const pos = prepared.tracks.find((t) => t.name.endsWith('.position'))!;
    expect(pos.values[1]).toBeCloseTo(60 * 0.36, 5);
  });

  it('reanchors Attack hips quat so f0 matches bind rest (zombie tilt)', () => {
    const rest = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(0.2, 0.1, 0.3)
    );
    const f0 = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(0.9, -0.4, 0.2)
    );
    const mid = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(1.1, 0.2, 0.5)
    );
    const bind: HipsBind = {
      local: new THREE.Vector3(0, 60, 0),
      trackName: 'Hips.position',
      quat: rest.clone(),
      quatTrackName: 'Hips.quaternion',
    };
    const prepared = prepareClip(
      new THREE.AnimationClip('Attack', 1, [
        new THREE.QuaternionKeyframeTrack(
          'Hips.quaternion',
          [0, 0.5],
          [f0.x, f0.y, f0.z, f0.w, mid.x, mid.y, mid.z, mid.w]
        ),
      ]),
      'Attack',
      bind,
      { reanchorHipsQuat: true }
    );
    const qTrack = prepared.tracks.find((t) =>
      t.name.endsWith('.quaternion')
    )!;
    // f0 → rest
    expect(qTrack.values[0]).toBeCloseTo(rest.x, 5);
    expect(qTrack.values[1]).toBeCloseTo(rest.y, 5);
    expect(qTrack.values[2]).toBeCloseTo(rest.z, 5);
    expect(qTrack.values[3]).toBeCloseTo(rest.w, 5);
    // mid keeps relative: rest * inv(f0) * mid  (not equal to mid or rest)
    const outMid = new THREE.Quaternion(
      qTrack.values[4]!,
      qTrack.values[5]!,
      qTrack.values[6]!,
      qTrack.values[7]!
    );
    expect(outMid.angleTo(rest)).toBeGreaterThan(0.05);
    expect(outMid.angleTo(mid)).toBeGreaterThan(0.05);
  });
});
