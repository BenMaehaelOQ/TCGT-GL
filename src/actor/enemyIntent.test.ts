import { describe, expect, it } from 'vitest';
import { composeEnemyMoveIntent } from './enemyIntent';

describe('composeEnemyMoveIntent', () => {
  it('sprint on ground when gait sprint and not dodging', () => {
    const i = composeEnemyMoveIntent({
      wishX: 1,
      wishZ: 0,
      jumpPressed: false,
      gait: 'sprint',
      grounded: true,
      fastFall: false,
      dodgePressed: false,
    });
    expect(i.sprintHeld).toBe(true);
    expect(i.crouchHeld).toBe(false);
    expect(i.dodgePressed).toBe(false);
    expect(i.wishX).toBe(1);
  });

  it('clears sprint when dodge pressed', () => {
    const i = composeEnemyMoveIntent({
      wishX: 0,
      wishZ: -1,
      jumpPressed: false,
      gait: 'sprint',
      grounded: true,
      fastFall: false,
      dodgePressed: true,
    });
    expect(i.sprintHeld).toBe(false);
    expect(i.dodgePressed).toBe(true);
    expect(i.dodgeX).toBe(0);
    expect(i.dodgeZ).toBe(-1);
  });

  it('ground crouch from gait', () => {
    const i = composeEnemyMoveIntent({
      wishX: 0,
      wishZ: 0,
      jumpPressed: false,
      gait: 'crouch',
      grounded: true,
      fastFall: false,
      dodgePressed: false,
    });
    expect(i.crouchHeld).toBe(true);
    expect(i.sprintHeld).toBe(false);
  });

  it('air crouchHeld only from fast-fall (not gait crouch)', () => {
    const noFall = composeEnemyMoveIntent({
      wishX: 0,
      wishZ: 1,
      jumpPressed: false,
      gait: 'crouch',
      grounded: false,
      fastFall: false,
      dodgePressed: false,
    });
    expect(noFall.crouchHeld).toBe(false);
    expect(noFall.sprintHeld).toBe(false);

    const fall = composeEnemyMoveIntent({
      wishX: 0,
      wishZ: 1,
      jumpPressed: false,
      gait: 'walk',
      grounded: false,
      fastFall: true,
      dodgePressed: false,
    });
    expect(fall.crouchHeld).toBe(true);
  });

  it('passes jumpPressed through', () => {
    const i = composeEnemyMoveIntent({
      wishX: 0.5,
      wishZ: 0.5,
      jumpPressed: true,
      gait: 'walk',
      grounded: true,
      fastFall: false,
      dodgePressed: false,
    });
    expect(i.jumpPressed).toBe(true);
  });
});
