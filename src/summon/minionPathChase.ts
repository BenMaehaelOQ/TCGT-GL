/**
 * Minion path chase — dungeonPath primitives only.
 * CD-gated repath (goal hop must NOT bypass CD).
 * Jump edges from pathfindSeek are flagged for a thin ballistic step.
 * @see docs/ZOMBIE_MASTER.md / repath+jump plan
 */
import {
  advanceWaypointIndex,
  canDirectStep,
  pathfindSeek,
  type WorldWaypoint,
} from '../world/dungeonPath';
import type { DungeonMap } from '../world/dungeonTypes';
import { canJumpDown, canJumpUp } from '../world/heightJump';
import { planMinionChaseStep } from './minionExecute';

/** Coarse goal quantize — fine cells repath every strafe step. */
const GOAL_CELL = 3.5;
const REPATH_CD = 0.9;
const STUCK_SPEED_EPS = 0.04;
const STUCK_REPATH_SEC = 0.4;
const WP_REACH = 0.65;
const BEESLINE_DIST = 8;

export interface MinionPathState {
  waypoints: WorldWaypoint[] | null;
  index: number;
  /** Goal key of last successful pathfind (not updated until repath). */
  goalKey: string;
  repathCd: number;
  stuckT: number;
  /** Ballistic Y velocity while airborne. */
  vy: number;
  airborne: boolean;
}

export function emptyMinionPathState(): MinionPathState {
  return {
    waypoints: null,
    index: 0,
    goalKey: '',
    repathCd: 0,
    stuckT: 0,
    vy: 0,
    airborne: false,
  };
}

export function goalKeyOf(x: number, z: number): string {
  const gx = Math.round(x / GOAL_CELL);
  const gz = Math.round(z / GOAL_CELL);
  return `${gx},${gz}`;
}

export interface MinionPathStepInput {
  x: number;
  z: number;
  /** Current feet Y (floor or air). */
  y: number;
  goalX: number;
  goalZ: number;
  moveSpeed: number;
  stopRadius: number;
  dt: number;
  dungeon: DungeonMap | null;
  path: MinionPathState;
}

export interface MinionPathStepResult {
  x: number;
  z: number;
  facing: number;
  moving: boolean;
  arrived: boolean;
  usedPath: boolean;
  /** Next path waypoint floor Y if jump edge (commit jump). */
  jumpToY: number | null;
  /** Current steer target (waypoint or goal). */
  steerX: number;
  steerZ: number;
}

/**
 * Plan XZ chase + repath. Mutates path repath/stuck/goalKey.
 * Jump commit is detected here; ballistic integrate is caller's job.
 */
export function stepMinionPathChase(
  input: MinionPathStepInput
): MinionPathStepResult {
  const {
    x,
    z,
    y,
    goalX,
    goalZ,
    moveSpeed,
    stopRadius,
    dt,
    dungeon,
    path,
  } = input;

  // No repath while airborne — freeze plan until land
  if (path.airborne) {
    path.repathCd = Math.max(0, path.repathCd - dt);
    let steerX = goalX;
    let steerZ = goalZ;
    let usedPath = false;
    if (path.waypoints && path.waypoints.length > 0) {
      path.index = advanceWaypointIndex(
        path.waypoints,
        x,
        z,
        path.index,
        WP_REACH
      );
      const wp =
        path.waypoints[Math.min(path.index, path.waypoints.length - 1)]!;
      steerX = wp.x;
      steerZ = wp.z;
      usedPath = true;
    }
    const stepped = planMinionChaseStep(
      x,
      z,
      steerX,
      steerZ,
      moveSpeed,
      dt,
      usedPath ? 0.15 : stopRadius
    );
    return {
      x: stepped.x,
      z: stepped.z,
      facing: Math.atan2(steerX - x, steerZ - z),
      moving: true,
      arrived: false,
      usedPath,
      jumpToY: null,
      steerX,
      steerZ,
    };
  }

  path.repathCd = Math.max(0, path.repathCd - dt);

  const distGoal = Math.hypot(goalX - x, goalZ - z);
  if (distGoal <= stopRadius) {
    path.waypoints = null;
    path.index = 0;
    path.stuckT = 0;
    return {
      x,
      z,
      facing: Math.atan2(goalX - x, goalZ - z),
      moving: false,
      arrived: true,
      usedPath: false,
      jumpToY: null,
      steerX: goalX,
      steerZ: goalZ,
    };
  }

  let steerX = goalX;
  let steerZ = goalZ;
  let usedPath = false;
  let jumpToY: number | null = null;

  if (dungeon) {
    const gKey = goalKeyOf(goalX, goalZ);
    const goalMoved = gKey !== path.goalKey;

    const direct = canDirectStep(dungeon, x, z, goalX, goalZ);
    if (direct && distGoal < BEESLINE_DIST) {
      path.waypoints = null;
      path.index = 0;
      // Do not update goalKey here — beesline is not a pathfind
    } else {
      const noPath = !path.waypoints || path.waypoints.length === 0;
      const stuckRepath =
        path.repathCd <= 0 && path.stuckT >= STUCK_REPATH_SEC;
      // Critical: goalMoved alone must NOT bypass repathCd
      const goalRepath = goalMoved && path.repathCd <= 0;

      if (noPath || stuckRepath || goalRepath) {
        const seek = pathfindSeek(dungeon, x, z, goalX, goalZ);
        path.waypoints = seek?.path ?? null;
        path.index = 0;
        path.goalKey = gKey;
        path.repathCd = REPATH_CD;
        path.stuckT = 0;
      }
      // else: keep old waypoints; goalKey stays until next pathfind

      if (path.waypoints && path.waypoints.length > 0) {
        path.index = advanceWaypointIndex(
          path.waypoints,
          x,
          z,
          path.index,
          WP_REACH
        );
        const i = Math.min(path.index, path.waypoints.length - 1);
        const wp = path.waypoints[i]!;
        steerX = wp.x;
        steerZ = wp.z;
        usedPath = true;

        // Jump edge: next waypoint (or current) height needs air
        const nextI = Math.min(i + 1, path.waypoints.length - 1);
        const next = path.waypoints[nextI]!;
        const toY = next.y;
        if (canJumpUp(y, toY) || canJumpDown(y, toY)) {
          // Only commit when near the lip (horizontal)
          const gap = Math.hypot(next.x - x, next.z - z);
          if (gap < 2.8) jumpToY = toY;
        } else if (canJumpUp(y, wp.y) || canJumpDown(y, wp.y)) {
          const gap = Math.hypot(wp.x - x, wp.z - z);
          if (gap < 2.8) jumpToY = wp.y;
        }
      }
    }
  }

  const stepped = planMinionChaseStep(
    x,
    z,
    steerX,
    steerZ,
    moveSpeed,
    dt,
    usedPath ? 0.15 : stopRadius
  );

  const moved = Math.hypot(stepped.x - x, stepped.z - z);
  if (moved < STUCK_SPEED_EPS * Math.max(dt, 1e-3) * 60) {
    path.stuckT += dt;
  } else {
    path.stuckT = 0;
  }

  return {
    x: stepped.x,
    z: stepped.z,
    facing: Math.atan2(steerX - x, steerZ - z),
    moving: stepped.moving || moved > 1e-4,
    arrived: !usedPath && stepped.arrived,
    usedPath,
    jumpToY,
    steerX,
    steerZ,
  };
}

/** Pure: should we start a jump for this height edge? */
export function shouldCommitMinionJump(
  fromY: number,
  toY: number
): boolean {
  return canJumpUp(fromY, toY) || canJumpDown(fromY, toY);
}
