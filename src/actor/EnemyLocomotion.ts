/**
 * Rival grounded/air locomotion on shared FighterBody.
 *
 * Frame spine:
 *   path/aim → dodge pulse → jump pulse → gait → fast-fall → compose intent → body
 */
import * as THREE from 'three';
import { FEEL } from '../data/feel';
import { wishTowardXZ, xzDist } from '../util/chaseXZ';
import {
  CELL_SIZE,
  MAX_WALK_STEP_UP,
  type DungeonMap,
} from '../world/dungeonTypes';
import {
  advanceWaypointIndex,
  canDirectStep,
  pathfindSeek,
  type WorldWaypoint,
} from '../world/dungeonPath';
import {
  sampleFloorHeight,
  type FloorSampleOpts,
} from '../world/walkable';
import type { FighterBody } from './FighterBody';
import { emptyMoveIntent } from './MoveIntent';
import {
  decideDodge,
  dodgeDirFromMode,
  type DodgeMode,
} from './enemyDodge';
import { decideGait } from './enemyGait';
import { composeEnemyMoveIntent } from './enemyIntent';
import { ENEMY_RANGE } from './enemyRanges';
import {
  canJumpDown,
  canJumpUp,
  shouldCommitTerrainJump,
  shouldFastFall,
} from './jumpReach';

/**
 * AI decision samples only — nav heightfield, never mesh Trimesh rays.
 * Feet plant still goes through FighterBody → Rapier mesh (accurate).
 */
const NAV_FLOOR: FloorSampleOpts = { source: 'heightfield' };

export interface LocoCombatContext {
  playerChanneling: boolean;
  attackLatch: boolean;
  meleeOnCd: boolean;
  /** Haste/slow product only (1 = neutral). Required — not gait. */
  statusMoveMult: number;
}

const JUKE_PULSE_CD = 1.45;
const ROLL_PULSE_CD = FEEL.rollDuration + FEEL.rollCooldown + 0.05;
const AIR_DODGE_PULSE_CD =
  FEEL.airDodgeDuration + FEEL.airDodgeCooldown + 0.05;
const JUKE_CHANCE = 0.22;
/** Grounded + wishing but almost no slide progress → repath. */
const STUCK_SPEED_EPS = 0.02;
const STUCK_REPATH_SEC = 0.28;
/**
 * Pathfind flood is heavy (grid BFS + alloc). Honor CD even when path is
 * null — thrashing every frame on failed seek was free enemyAI death.
 */
const REPATH_CD_SEC = 0.55;
/** Aim/path resolve ~18 Hz; body still integrates every frame. */
const AIM_HZ = 18;
const AIM_PERIOD = 1 / AIM_HZ;

export class EnemyLocomotion {
  private readonly body: FighterBody;
  private dungeon: DungeonMap;
  private chasePath: WorldWaypoint[] | null = null;
  private chasePathIndex = 0;
  private chasePathTargetKey = '';
  /** Last seek reached the goal cell (walk+jump graph), not mere approach. */
  private chaseReachedGoal = false;
  private repathCd = 0;
  private jumpPulseCd = 0;
  private dodgePulseCd = 0;
  private stuckT = 0;
  private movingThisFrame = false;
  /** Latched aim between low-Hz path resolves. */
  private aimLatchX = 0;
  private aimLatchZ = 0;
  private aimLatchT = 0;
  private aimHasLatch = false;

  constructor(body: FighterBody, dungeon: DungeonMap) {
    this.body = body;
    this.dungeon = dungeon;
  }

  get moving(): boolean {
    return this.movingThisFrame;
  }

  setDungeon(d: DungeonMap): void {
    this.dungeon = d;
    this.body.setDungeon(d);
  }

  resetPath(): void {
    this.chasePath = null;
    this.chasePathIndex = 0;
    this.chasePathTargetKey = '';
    this.chaseReachedGoal = false;
    this.repathCd = 0;
    this.jumpPulseCd = 0;
    this.dodgePulseCd = 0;
    this.stuckT = 0;
    this.aimHasLatch = false;
    this.aimLatchT = 0;
  }

  /**
   * Chase `target`. Body owns FEEL gait; status mult is external only.
   */
  tick(
    dt: number,
    target: THREE.Vector3,
    playerPos: THREE.Vector3,
    combat: LocoCombatContext
  ): boolean {
    this.movingThisFrame = false;
    this.repathCd = Math.max(0, this.repathCd - dt);
    this.jumpPulseCd = Math.max(0, this.jumpPulseCd - dt);
    this.dodgePulseCd = Math.max(0, this.dodgePulseCd - dt);
    this.aimLatchT = Math.max(0, this.aimLatchT - dt);

    const statusMult = Math.max(
      0.05,
      combat.statusMoveMult * FEEL.enemyMoveMult
    );
    this.body.setExternalMoveMult(statusMult);

    const distTarget = xzDist(
      this.body.position.x,
      this.body.position.z,
      target.x,
      target.z
    );
    const dPlayer = xzDist(
      this.body.position.x,
      this.body.position.z,
      playerPos.x,
      playerPos.z
    );
    const prevX = this.body.position.x;
    const prevZ = this.body.position.z;
    const playerFloorY =
      sampleFloorHeight(this.dungeon, playerPos.x, playerPos.z, NAV_FLOOR) ??
      playerPos.y;

    // 1) Dodge pulse
    const dodge = this.decideDodgePulse(dPlayer, combat);

    // 2) Path / aim (before gait needs pathLen)
    const aim = this.resolveAim(target);
    const pathLen =
      this.chasePath != null ? this.chasePath.length : null;

    // Floor heights — hold-close only on same walk band so ledge chase can jump
    const myFloorY =
      sampleFloorHeight(
        this.dungeon,
        this.body.position.x,
        this.body.position.z,
        NAV_FLOOR
      ) ?? this.body.position.y;
    const targetFloorY =
      sampleFloorHeight(this.dungeon, target.x, target.z, NAV_FLOOR) ??
      target.y;
    const verticalChase =
      canJumpUp(myFloorY, targetFloorY) ||
      canJumpDown(myFloorY, targetFloorY);

    // 3) Wish — follow path aim (never beesline through walls on vertical chase)
    let wishX = 0;
    let wishZ = 0;
    if (dodge.pressed && dodge.mode) {
      const ddir = dodgeDirFromMode(
        dodge.mode,
        playerPos.x - this.body.position.x,
        playerPos.z - this.body.position.z
      );
      wishX = ddir.x;
      wishZ = ddir.z;
    } else if (distTarget > 1e-4) {
      const w = wishTowardXZ(
        this.body.position.x,
        this.body.position.z,
        aim.x,
        aim.z
      );
      wishX = w.wishX;
      wishZ = w.wishZ;
    }

    // Same-floor face-hug only. Different story → keep path wish + jump.
    const holdClose =
      distTarget <= ENEMY_RANGE.holdClose &&
      !dodge.pressed &&
      this.body.grounded &&
      !verticalChase &&
      Math.abs(myFloorY - targetFloorY) <= MAX_WALK_STEP_UP;
    if (holdClose) {
      this.chasePath = null;
      this.chasePathIndex = 0;
      this.chaseReachedGoal = false;
      wishX = 0;
      wishZ = 0;
    } else if (
      distTarget <= ENEMY_RANGE.holdClose &&
      !dodge.pressed &&
      !this.body.grounded
    ) {
      // Air: home onto target body, not a stale waypoint
      const w = wishTowardXZ(
        this.body.position.x,
        this.body.position.z,
        target.x,
        target.z
      );
      wishX = w.wishX;
      wishZ = w.wishZ;
    }

    // 4) Jump pulse — allowed while close if height gap is jumpable
    const jumpPressed =
      !dodge.pressed && this.decideJumpPulse(target, wishX, wishZ);

    // 5) Gait
    const dodging =
      dodge.pressed ||
      this.body.rolling ||
      this.body.airDodgeTimer > 0;
    const gait = decideGait({
      grounded: this.body.grounded,
      dodging,
      distTarget,
      dPlayer,
      pathLen: holdClose ? null : pathLen,
      playerChanneling: combat.playerChanneling,
      attackLatch: combat.attackLatch,
      meleeOnCd: combat.meleeOnCd,
    });

    // 6) Fast-fall + compose
    const fastFall = shouldFastFall({
      grounded: this.body.grounded,
      velocityY: this.body.velocity.y,
      bodyY: this.body.position.y,
      targetFloorY: playerFloorY,
    });
    const intent = composeEnemyMoveIntent({
      wishX,
      wishZ,
      jumpPressed,
      gait,
      grounded: this.body.grounded,
      fastFall,
      dodgePressed: dodge.pressed,
    });

    this.body.update(dt, intent);

    const movedDist = Math.hypot(
      this.body.position.x - prevX,
      this.body.position.z - prevZ
    );
    const moved = movedDist > 1e-4;
    // Wall-face stuck: force repath (path may be stale / aim into barrier)
    if (
      this.body.grounded &&
      !dodge.pressed &&
      wishX * wishX + wishZ * wishZ > 1e-4 &&
      movedDist < STUCK_SPEED_EPS
    ) {
      this.stuckT += dt;
      if (this.stuckT > STUCK_REPATH_SEC) {
        this.repathCd = 0;
        this.chasePath = null;
        this.chasePathTargetKey = '';
        this.chaseReachedGoal = false;
        this.stuckT = 0;
        // Force next resolveAim to repath (don't wait out aim latch)
        this.aimLatchT = 0;
        this.aimHasLatch = false;
      }
    } else {
      this.stuckT = 0;
    }

    this.movingThisFrame =
      moved ||
      !this.body.grounded ||
      this.body.rolling ||
      this.body.airDodgeTimer > 0 ||
      this.body.crouching ||
      this.body.sprinting;
    return this.movingThisFrame;
  }

  private decideDodgePulse(
    dPlayer: number,
    combat: LocoCombatContext
  ): { pressed: boolean; mode: DodgeMode | null } {
    if (this.dodgePulseCd > 0) return { pressed: false, mode: null };
    if (this.body.rolling || this.body.airDodgeTimer > 0) {
      return { pressed: false, mode: null };
    }

    const grounded = this.body.grounded;
    const canDodge = grounded
      ? this.body.rollCd <= 0
      : this.body.airDodgeCd <= 0;

    const allowOpportunisticJuke =
      grounded &&
      !combat.meleeOnCd &&
      !combat.attackLatch &&
      !combat.playerChanneling &&
      dPlayer < ENEMY_RANGE.juke &&
      Math.random() < JUKE_CHANCE;

    const decision = decideDodge({
      grounded,
      canDodge,
      dPlayer,
      playerChanneling: combat.playerChanneling,
      attackLatch: combat.attackLatch,
      meleeOnCd: combat.meleeOnCd,
      allowOpportunisticJuke,
      falling: !grounded && this.body.velocity.y <= 0.05,
    });
    if (!decision) return { pressed: false, mode: null };

    this.dodgePulseCd =
      decision.kind === 'juke'
        ? JUKE_PULSE_CD
        : decision.kind === 'air'
          ? AIR_DODGE_PULSE_CD
          : ROLL_PULSE_CD;
    return { pressed: true, mode: decision.mode };
  }

  idle(dt: number): void {
    this.movingThisFrame = false;
    this.body.setExternalMoveMult(FEEL.enemyMoveMult);
    if (!this.body.grounded) {
      this.body.update(dt, {
        ...emptyMoveIntent(),
        crouchHeld: this.body.velocity.y <= 0.05,
      });
    } else {
      this.body.update(dt, emptyMoveIntent());
    }
  }

  knockSlide(dt: number, dirX: number, dirZ: number, speed: number): void {
    const len = Math.hypot(dirX, dirZ) || 1;
    this.body.setExternalMoveMult(Math.max(0.05, speed / FEEL.moveSpeed));
    this.body.update(dt, {
      wishX: dirX / len,
      wishZ: dirZ / len,
      jumpPressed: false,
      crouchHeld: false,
      sprintHeld: false,
      dodgePressed: false,
    });
    this.movingThisFrame = true;
  }

  private resolveAim(target: THREE.Vector3): { x: number; z: number } {
    // Low-Hz latch: reuse last aim unless CD expired or we never latched.
    // Body still slides every frame toward the latched point.
    if (this.aimHasLatch && this.aimLatchT > 0) {
      // Still advance along an existing path so we don't stall on a waypoint
      if (this.chasePath && this.chasePath.length > 0) {
        this.chasePathIndex = advanceWaypointIndex(
          this.chasePath,
          this.body.position.x,
          this.body.position.z,
          this.chasePathIndex
        );
        const wp =
          this.chasePath[
            Math.min(this.chasePathIndex, this.chasePath.length - 1)
          ]!;
        const next =
          this.chasePath[
            Math.min(this.chasePathIndex + 1, this.chasePath.length - 1)
          ]!;
        const near =
          xzDist(wp.x, wp.z, this.body.position.x, this.body.position.z) < 1.1;
        this.aimLatchX = near ? next.x : wp.x;
        this.aimLatchZ = near ? next.z : wp.z;
      }
      return { x: this.aimLatchX, z: this.aimLatchZ };
    }

    const key = `${Math.round(target.x * 2)}_${Math.round(target.z * 2)}`;
    const adjacent = canDirectStep(
      this.dungeon,
      this.body.position.x,
      this.body.position.z,
      target.x,
      target.z
    );

    if (adjacent) {
      this.chasePath = null;
      this.chasePathIndex = 0;
      this.chaseReachedGoal = true;
    } else if (this.chasePathTargetKey !== key || this.repathCd <= 0) {
      // One flood: full multi-tool path or jump-aware approach.
      // Always set CD — even when seek fails / returns null path — so we
      // never pathfind every frame (was free enemyAI death).
      const seek = pathfindSeek(
        this.dungeon,
        this.body.position.x,
        this.body.position.z,
        target.x,
        target.z
      );
      this.chasePath = seek?.path ?? null;
      this.chaseReachedGoal = seek?.reachedGoal ?? false;
      this.chasePathIndex = 0;
      this.chasePathTargetKey = key;
      this.repathCd = REPATH_CD_SEC;
    }

    // No path → last resort beesline. Prefer waypoints always.
    let aimX = target.x;
    let aimZ = target.z;
    if (this.chasePath && this.chasePath.length > 0) {
      this.chasePathIndex = advanceWaypointIndex(
        this.chasePath,
        this.body.position.x,
        this.body.position.z,
        this.chasePathIndex
      );
      const wp =
        this.chasePath[
          Math.min(this.chasePathIndex, this.chasePath.length - 1)
        ]!;
      const next =
        this.chasePath[
          Math.min(this.chasePathIndex + 1, this.chasePath.length - 1)
        ]!;
      const near =
        xzDist(wp.x, wp.z, this.body.position.x, this.body.position.z) < 1.1;
      aimX = near ? next.x : wp.x;
      aimZ = near ? next.z : wp.z;
    }
    this.aimLatchX = aimX;
    this.aimLatchZ = aimZ;
    this.aimLatchT = AIM_PERIOD;
    this.aimHasLatch = true;
    return { x: aimX, z: aimZ };
  }

  /**
   * Sample world → pure shouldCommitTerrainJump. Local ledge probes are NOT
   * gated on distance-to-target (that regression killed far-chase terrain jumps).
   */
  private decideJumpPulse(
    target: THREE.Vector3,
    wishX: number,
    wishZ: number
  ): boolean {
    if (!this.body.grounded || this.jumpPulseCd > 0 || this.body.rolling) {
      return false;
    }

    const x = this.body.position.x;
    const z = this.body.position.z;
    const myY =
      sampleFloorHeight(this.dungeon, x, z, NAV_FLOOR) ?? this.body.position.y;
    const targetY =
      sampleFloorHeight(this.dungeon, target.x, target.z, NAV_FLOOR) ??
      target.y;
    const gap = xzDist(x, z, target.x, target.z);
    // Full multi-tool path to goal (or adjacent walk) — not mere approach
    const hasWalkPath =
      this.chaseReachedGoal ||
      canDirectStep(this.dungeon, x, z, target.x, target.z);

    const probeX = x + wishX * CELL_SIZE * 0.75;
    const probeZ = z + wishZ * CELL_SIZE * 0.75;
    const farX = x + wishX * CELL_SIZE * 0.85;
    const farZ = z + wishZ * CELL_SIZE * 0.85;
    const wishProbeY = sampleFloorHeight(
      this.dungeon,
      probeX,
      probeZ,
      NAV_FLOOR
    );
    const wishProbeFarY = sampleFloorHeight(
      this.dungeon,
      farX,
      farZ,
      NAV_FLOOR
    );

    const commit = shouldCommitTerrainJump({
      gapToTarget: gap,
      myFloorY: myY,
      targetFloorY: targetY,
      hasWalkPath,
      wishX,
      wishZ,
      wishProbeY,
      wishProbeFarY,
      canWalkToWishFar: canDirectStep(this.dungeon, x, z, farX, farZ),
      pathLen: this.chasePath != null ? this.chasePath.length : null,
      straightCells: Math.max(1, Math.round(gap / CELL_SIZE)),
      longPathThreshold: ENEMY_RANGE.longPath,
      longPathJumpDownThreshold: ENEMY_RANGE.longPathJumpDown,
    });

    if (commit) {
      this.jumpPulseCd = 0.55;
      return true;
    }
    return false;
  }
}
