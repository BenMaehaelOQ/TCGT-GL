import { describe, expect, it } from 'vitest';
import {
  ariseAnimHoldSeconds,
  attackAnimHoldSeconds,
  faceToward,
  planMinionChaseStep,
  playMinionLoco,
  unitTargetId,
  type MinionLocoRig,
} from './minionExecute';

describe('minionExecute', () => {
  it('planMinionChaseStep moves toward goal', () => {
    const s = planMinionChaseStep(0, 0, 10, 0, 5, 0.2, 1.5);
    expect(s.x).toBeGreaterThan(0);
    expect(s.arrived).toBe(false);
    expect(s.moving).toBe(true);
  });

  it('attackAnimHoldSeconds clamps to ≤0.55', () => {
    expect(attackAnimHoldSeconds(0)).toBe(0.45);
    expect(attackAnimHoldSeconds(2)).toBe(0.55);
    expect(attackAnimHoldSeconds(2.83)).toBe(0.55);
    expect(attackAnimHoldSeconds(0.3)).toBeCloseTo(0.3, 5);
  });

  it('ariseAnimHoldSeconds clamps to ≤1.0', () => {
    expect(ariseAnimHoldSeconds(0)).toBe(0.75);
    expect(ariseAnimHoldSeconds(1.87)).toBe(1.0);
    expect(ariseAnimHoldSeconds(0.4)).toBe(0.55);
    expect(ariseAnimHoldSeconds(0.8)).toBeCloseTo(0.8, 5);
  });

  it('unitTargetId only for unit kind', () => {
    expect(unitTargetId({ kind: 'unit', id: 'risen_1', x: 0, y: 0, z: 0 })).toBe(
      'risen_1'
    );
    expect(unitTargetId({ kind: 'fighter', x: 1, y: 0, z: 0 })).toBeNull();
  });

  it('faceToward', () => {
    expect(faceToward(0, 0, 0, 1)).toBeCloseTo(0, 5);
  });

  it('playMinionLoco leaves stuck Arise for Walking (grave bug regression)', () => {
    let active: string | null = 'Arise';
    const played: string[] = [];
    const rig: MinionLocoRig = {
      get activeClip() {
        return active;
      },
      hasClip: (k) => k === 'Walking' || k === 'Idle' || k === 'Arise',
      play: (k) => {
        active = String(k);
        played.push(String(k));
        return true;
      },
    };
    // Old grave setLoco early-returned when activeClip === Arise forever
    playMinionLoco(rig, true);
    expect(played).toEqual(['Walking']);
    expect(active).toBe('Walking');
  });
});
