import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FEEL } from '../data/feel';
import { FighterBody } from './FighterBody';
import { emptyMoveIntent, type MoveIntent } from './MoveIntent';

function intent(partial: Partial<MoveIntent> = {}): MoveIntent {
  return { ...emptyMoveIntent(), ...partial };
}

describe('FighterBody', () => {
  it('jumps when jumpPressed on grounded', () => {
    const b = new FighterBody({ groundY: 0 });
    b.update(1 / 60, intent({ jumpPressed: true }));
    expect(b.grounded).toBe(false);
    // Same frame applies jump then gravity (legacy player parity)
    expect(b.velocity.y).toBeCloseTo(FEEL.jumpSpeed - FEEL.gravity / 60, 5);
    const yVel = b.velocity.y;
    // No second press — gravity only (re-press would double-jump)
    b.update(1 / 60, intent());
    expect(b.velocity.y).toBeLessThan(yVel);
  });

  it('does not re-plant and zero vy on small-dt jump frames', () => {
    // 240Hz-class step: first-frame lift is well under the 0.12m air stick band.
    const dt = 1 / 240;
    const b = new FighterBody({ groundY: 0 });
    b.update(dt, intent({ jumpPressed: true }));
    expect(b.grounded).toBe(false);
    expect(b.velocity.y).toBeGreaterThan(FEEL.jumpSpeed * 0.9);
    expect(b.position.y).toBeGreaterThan(0);
  });

  it('buffers early jump press until land', () => {
    const dt = 1 / 60;
    const b = new FighterBody({ groundY: 0 });
    // Ground jump + double jump → no air jumps left
    b.update(dt, intent({ jumpPressed: true }));
    b.update(dt, intent());
    expect(b.grounded).toBe(false);
    b.update(dt, intent({ jumpPressed: true }));
    b.update(dt, intent());
    expect(b.jumpSeq).toBe(2);

    // Fall from low height; one press with no air jump left → buffer only
    b.position.y = 0.35;
    b.velocity.y = -6;
    b.update(dt, intent({ jumpPressed: true }));
    // No further presses — buffer alone should fire ground jump on land
    let jumpedFromBuffer = false;
    for (let i = 0; i < 15; i++) {
      const yBefore = b.velocity.y;
      b.update(dt, intent());
      if (b.velocity.y > yBefore + FEEL.jumpSpeed * 0.5) {
        jumpedFromBuffer = true;
        break;
      }
    }
    expect(jumpedFromBuffer).toBe(true);
    expect(b.jumpSeq).toBe(3);
  });

  it('coyote: ground jump shortly after walk-off', () => {
    const b = new FighterBody({ groundY: 0 });
    // Establish grounded so coyote refreshes
    b.update(1 / 60, intent());
    expect(b.grounded).toBe(true);
    // Walk off: leave support without jumping
    b.grounded = false;
    b.position.y = 0.3;
    b.velocity.y = -0.5;
    // Within coyote window, first press is full ground jump (not double)
    b.update(1 / 60, intent({ jumpPressed: true }));
    expect(b.velocity.y).toBeCloseTo(FEEL.jumpSpeed - FEEL.gravity / 60, 4);
    expect(b.jumpSeq).toBe(1);
  });

  it('run is default; crouch is slower', () => {
    const run = new FighterBody({ groundY: 0 });
    for (let i = 0; i < 30; i++) {
      run.update(1 / 60, intent({ wishZ: -1, sprintHeld: false }));
    }
    expect(run.sprinting).toBe(true);
    const runSpeed = Math.hypot(run.velocity.x, run.velocity.z);

    const crouch = new FighterBody({ groundY: 0 });
    for (let i = 0; i < 30; i++) {
      crouch.update(1 / 60, intent({ wishZ: -1, crouchHeld: true }));
    }
    const crouchSpeed = Math.hypot(crouch.velocity.x, crouch.velocity.z);
    expect(runSpeed).toBeGreaterThan(crouchSpeed);
    expect(runSpeed).toBeGreaterThan(FEEL.moveSpeed * FEEL.sprintMult * 0.85);
  });

  it('rolls on dodge while grounded', () => {
    const b = new FighterBody({ groundY: 0 });
    b.update(1 / 60, intent({ dodgePressed: true, wishX: 1 }));
    expect(b.rolling).toBe(true);
    expect(b.iFrames).toBe(true);
  });

  it('air-dodges when dodge in air', () => {
    const b = new FighterBody({ groundY: 0 });
    b.update(1 / 60, intent({ jumpPressed: true }));
    b.update(1 / 60, intent({ jumpPressed: false }));
    expect(b.grounded).toBe(false);
    b.update(1 / 60, intent({ dodgePressed: true, wishZ: -1 }));
    expect(b.airDodgeTimer).toBeGreaterThan(0);
    expect(b.iFrames).toBe(true);
  });

  it('refreshes air-dodge cooldown after double jump', () => {
    const b = new FighterBody({ groundY: 0 });
    b.update(1 / 60, intent({ jumpPressed: true }));
    b.update(1 / 60, intent({ jumpPressed: false }));
    b.update(1 / 60, intent({ dodgePressed: true, wishX: 1 }));
    // Finish air-dodge into cooldown
    while (b.airDodgeTimer > 0) b.update(1 / 60, intent());
    expect(b.airDodgeCd).toBeGreaterThan(0);
    // Double jump should clear CD
    b.update(1 / 60, intent({ jumpPressed: true }));
    expect(b.airDodgeCd).toBe(0);
    b.update(1 / 60, intent({ jumpPressed: false, dodgePressed: true, wishZ: -1 }));
    expect(b.airDodgeTimer).toBeGreaterThan(0);
  });

  it('runs at sprint speed without holding sprint', () => {
    const b = new FighterBody({ groundY: 0 });
    for (let i = 0; i < 40; i++) {
      b.update(1 / 60, intent({ wishZ: -1, sprintHeld: false }));
    }
    const spd = Math.hypot(b.velocity.x, b.velocity.z);
    expect(spd).toBeGreaterThan(FEEL.moveSpeed * FEEL.sprintMult * 0.85);
  });

  it('fast-falls past apex with crouch', () => {
    const b = new FighterBody({ groundY: 0 });
    b.position.y = 3;
    b.velocity.y = -1;
    b.grounded = false;
    const vy0 = b.velocity.y;
    b.update(0.05, intent({ crouchHeld: true, jumpPressed: false }));
    expect(b.fastFalling).toBe(true);
    expect(b.velocity.y).toBeLessThan(
      vy0 - FEEL.gravity * FEEL.fastFallGravityMult * 0.05 + 0.01
    );
  });

  it('fling sets air-dodge override', () => {
    const b = new FighterBody({ groundY: 0 });
    b.fling(null, 8);
    expect(b.grounded).toBe(false);
    expect(b.airDodgeTimer).toBeGreaterThan(0);
    expect(b.airDodgeSpeedOverride).toBeGreaterThan(0);
  });

  it('knockLinear sets horizontal velocity and ungrounds', () => {
    const b = new FighterBody({ groundY: 0 });
    b.knockLinear(1, 0, 12);
    expect(b.grounded).toBe(false);
    expect(b.velocity.x).toBeCloseTo(12, 5);
    expect(b.velocity.z).toBeCloseTo(0, 5);
    expect(b.isKnocking).toBe(true);
  });

  it('knockLinear after fling upgrades XZ without arming knockT', () => {
    const b = new FighterBody({ groundY: 0 });
    b.fling(new THREE.Vector3(1, 0, 0), 18);
    const loftY = b.velocity.y;
    const airT = b.airDodgeTimer;
    expect(airT).toBeGreaterThan(0);
    expect(b.isKnocking).toBe(false);

    b.knockLinear(1, 0, 36);
    // Still air-dodging / lofting — not a ground knock slide
    expect(b.isKnocking).toBe(false);
    expect(b.airDodgeTimer).toBe(airT);
    expect(b.velocity.y).toBeCloseTo(loftY, 5);
    expect(b.airDodgeSpeedOverride).toBeGreaterThanOrEqual(36);
    expect(b.velocity.x).toBeGreaterThanOrEqual(36 - 1e-6);
    expect(Math.abs(b.velocity.z)).toBeLessThan(1e-5);
  });

  it('fling clears stun so blast loft survives the next integrate', () => {
    const b = new FighterBody({ groundY: 0 });
    b.applyLock({ kind: 'stun', duration: 0.7 });
    expect(b.bodyLock.kind).toBe('stun');

    b.fling(new THREE.Vector3(1, 0, 0), 18);
    b.knockLinear(1, 0, 36);
    expect(b.bodyLock.kind).toBe('none');
    expect(b.airDodgeTimer).toBeGreaterThan(0);
    const vx = b.velocity.x;
    const vy = b.velocity.y;
    expect(vx).toBeGreaterThan(30);
    expect(vy).toBeGreaterThan(5);

    // Stun path would zero motion — blast must keep air-dodge
    b.update(1 / 60, intent());
    expect(b.bodyLock.kind).toBe('none');
    expect(b.airDodgeTimer).toBeGreaterThan(0);
    expect(Math.hypot(b.velocity.x, b.velocity.z)).toBeGreaterThan(20);
    expect(b.velocity.y).toBeGreaterThan(0);
  });

  it('placeXZ hard-sets feet XZ', () => {
    const b = new FighterBody({ groundY: 0 });
    b.position.set(1, 2, 3);
    b.placeXZ(9, 7);
    expect(b.position.x).toBe(9);
    expect(b.position.z).toBe(7);
    expect(b.position.y).toBe(2);
  });

  it('knockAwayFrom runs short knock window', () => {
    const b = new FighterBody({ groundY: 0 });
    b.position.set(0, 0, 0);
    b.knockAwayFrom(-1, 0, 3.8);
    expect(b.isKnocking).toBe(true);
    b.update(0.1, intent());
    expect(b.isKnocking).toBe(true);
    b.update(0.25, intent());
    expect(b.isKnocking).toBe(false);
  });

  it('respawnAt zeros motion', () => {
    const b = new FighterBody({ groundY: 0 });
    b.velocity.set(3, 5, 1);
    b.respawnAt({ x: 1, y: 2, z: 3 }, 0.5);
    expect(b.position.x).toBe(1);
    expect(b.position.y).toBe(2);
    expect(b.velocity.length()).toBe(0);
    expect(b.grounded).toBe(true);
    expect(b.facing).toBe(0.5);
  });


  it('stun lock freezes and expires', () => {
    const b = new FighterBody({ groundY: 0 });
    b.applyLock({ kind: 'stun', duration: 0.1 });
    expect(b.bodyLock.kind).toBe('stun');
    b.update(0.05, intent({ wishX: 1 }));
    expect(b.velocity.length()).toBe(0);
    b.update(0.06, intent({ wishX: 1 }));
    expect(b.bodyLock.kind).toBe('none');
  });

  it('stun over open void displaces to lowest floor once (no void kill)', () => {
    const floorHeights = new Float32Array([3, 1, 5, 2]);
    const dungeon = {
      width: 2,
      height: 2,
      tiles: new Uint8Array(4),
      floorHeights,
      playerSpawn: { x: 0, y: 3, z: 0 },
      opponentSpawn: { x: 1, y: 3, z: 1 },
      playerFacing: 0,
      opponentFacing: Math.PI,
    } as unknown as import('../world/dungeonTypes').DungeonMap;

    const b = new FighterBody({ groundY: 8, dungeon, voidRespawn: 'player' });
    b.position.set(0, 8, 0);
    b.applyLock({ kind: 'stun', duration: 0.5 });

    // No mesh plant under feet in unit test → heightfield min (1)
    expect(b.position.y).toBeCloseTo(1, 5);
    expect(b.grounded).toBe(true);
    expect(b.bodyLock.kind).toBe('stun'); // lock kept (not void-cleared)
    expect(b.consumeStunDisplace()).toBe(true);
    expect(b.consumeStunDisplace()).toBe(false); // one-shot

    // Later stun ticks must not re-arm damage
    b.update(0.05, intent());
    expect(b.consumeStunDisplace()).toBe(false);
  });

  it('void_loop wraps Y and ignores floor snap', () => {
    const b = new FighterBody({ groundY: 0 });
    b.applyLock({
      kind: 'void_loop',
      duration: 2,
      cx: 1,
      cz: 2,
      portalBottomY: 0,
      portalTopY: 4,
      seedVy: 4,
    });
    expect(b.bodyLock.kind).toBe('void_loop');
    expect(b.grounded).toBe(false);
    expect(b.airClip).toBe('airDodge');
    expect(b.position.x).toBe(1);
    expect(b.position.z).toBe(2);
    // Mid-shaft start
    expect(b.position.y).toBeCloseTo(2, 5);

    // Simulate until past bottom
    let wrapped = false;
    let prevY = b.position.y;
    for (let i = 0; i < 120; i++) {
      b.update(1 / 60, intent());
      if (b.position.y > prevY + 1.5 && b.velocity.y < 0) {
        wrapped = true;
        break;
      }
      prevY = b.position.y;
    }
    expect(wrapped).toBe(true);
    expect(b.grounded).toBe(false);
    expect(b.position.y).toBeGreaterThan(0);
    expect(b.position.y).toBeLessThanOrEqual(4.05);
  });

  it('clearing void_loop soft-lands', () => {
    const b = new FighterBody({ groundY: 0 });
    b.applyLock({
      kind: 'void_loop',
      duration: 2,
      cx: 0,
      cz: 0,
      portalBottomY: 0,
      portalTopY: 4,
      seedVy: 3,
    });
    b.clearLock();
    expect(b.bodyLock.kind).toBe('none');
    expect(b.grounded).toBe(true);
    expect(b.position.y).toBe(0);
  });

  it('double jump only once per airtime', () => {
    const b = new FighterBody({ groundY: 0 });
    // Ground jump
    b.update(1 / 60, intent({ jumpPressed: true }));
    expect(b.grounded).toBe(false);
    const afterGround = b.velocity.y;
    expect(afterGround).toBeGreaterThan(0);

    // No press — gravity only (does not re-trigger)
    b.update(1 / 60, intent());
    expect(b.velocity.y).toBeLessThan(afterGround);

    // Mid-air jump (double)
    b.velocity.y = -2; // past apex-ish so boost is obvious
    b.update(1 / 60, intent({ jumpPressed: true }));
    expect(b.velocity.y).toBeCloseTo(
      FEEL.doubleJumpSpeed - FEEL.gravity / 60,
      4
    );
    expect(b.jumpSeq).toBe(2);

    // Third press does nothing mid-air (buffers, but no air jump left)
    b.velocity.y = -3;
    const beforeThird = b.velocity.y;
    b.update(1 / 60, intent({ jumpPressed: true }));
    // Gravity only — no second double jump
    expect(b.velocity.y).toBeCloseTo(beforeThird - FEEL.gravity / 60, 4);
    expect(b.jumpSeq).toBe(2);

    // Expire jump buffer high above ground — land catch must not eat the
    // stale press as a ground jump while the buffer is still live.
    b.position.y = 8;
    b.velocity.y = 0;
    for (let i = 0; i < Math.ceil(FEEL.jumpBuffer * 60) + 2; i++) {
      b.update(1 / 60, intent());
    }
    expect(b.jumpSeq).toBe(2);
    expect(b.grounded).toBe(false);

    // Land resets — ground jump works again
    b.position.y = 0;
    b.velocity.set(0, 0, 0);
    b.grounded = true;
    b.update(1 / 60, intent({ jumpPressed: true }));
    expect(b.jumpSeq).toBe(3);
    expect(b.grounded).toBe(false);
  });

  it('anti-snap: diagonal wish does not hard-set velocity in one frame', () => {
    const b = new FighterBody({ groundY: 0 });
    // Build full speed on +Z
    for (let i = 0; i < 30; i++) {
      b.update(1 / 60, intent({ wishZ: 1 }));
    }
    const speedBefore = Math.hypot(b.velocity.x, b.velocity.z);
    expect(speedBefore).toBeGreaterThan(FEEL.moveSpeed * 0.85);
    const angBefore = Math.atan2(b.velocity.x, b.velocity.z);

    // One frame of 45° diagonal wish
    const inv = Math.SQRT1_2;
    b.update(1 / 60, intent({ wishX: inv, wishZ: inv }));
    const speedAfter = Math.hypot(b.velocity.x, b.velocity.z);
    const angAfter = Math.atan2(b.velocity.x, b.velocity.z);

    // Must NOT equal unit-diagonal * maxSpeed exactly
    const hardX = inv * FEEL.moveSpeed;
    const hardZ = inv * FEEL.moveSpeed;
    expect(b.velocity.x).not.toBeCloseTo(hardX, 3);
    expect(b.velocity.z).not.toBeCloseTo(hardZ, 3);

    // Angle change in one frame < full 45° hard snap
    let dAng = angAfter - angBefore;
    dAng = Math.atan2(Math.sin(dAng), Math.cos(dAng));
    expect(Math.abs(dAng)).toBeLessThan(Math.PI / 4 - 0.05);
    // Still carrying most of prior speed (momentum)
    expect(speedAfter).toBeGreaterThan(speedBefore * 0.75);
  });

  it('facing does not jump full 45° in one frame when wish does', () => {
    const b = new FighterBody({ groundY: 0 });
    // Face +Z with motion so facing tracks wish
    for (let i = 0; i < 30; i++) {
      b.update(1 / 60, intent({ wishZ: 1 }));
    }
    // Settle facing fully toward +Z
    for (let i = 0; i < 60; i++) {
      b.update(1 / 60, intent({ wishZ: 1 }));
    }
    const faceBefore = b.facing;
    expect(faceBefore).toBeCloseTo(Math.atan2(0, 1), 2);

    const inv = Math.SQRT1_2;
    b.update(1 / 60, intent({ wishX: inv, wishZ: inv }));
    let dFace = b.facing - faceBefore;
    dFace = Math.atan2(Math.sin(dFace), Math.cos(dFace));
    // faceTurnRate * dt at 60fps << 45°
    expect(Math.abs(dFace)).toBeLessThan(Math.PI / 4 - 0.05);
    expect(Math.abs(dFace)).toBeLessThanOrEqual(
      FEEL.faceTurnRate / 60 + 1e-6
    );
  });

  it('landing retains horizontal speed fraction when no wish', () => {
    const b = new FighterBody({ groundY: 0 });
    b.position.y = 0.05;
    b.grounded = false;
    b.velocity.set(6, -4, 0);
    b.update(1 / 60, intent());
    // Should have landed (y≈0) and kept landSpeedRetain of horiz
    expect(b.grounded).toBe(true);
    const h = Math.hypot(b.velocity.x, b.velocity.z);
    // land retain 0.6 of 6 = 3.6 (friction only after land next frames)
    expect(h).toBeCloseTo(6 * FEEL.landSpeedRetain, 1);
  });
});
