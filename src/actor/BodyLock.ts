/**
 * First-class crowd-control / body ownership channel.
 * Systems request locks; FighterBody honors them during integrate.
 *
 * ## Lock kind priority (ARCH-001)
 * Higher wins when applying a new request (`FighterBody.applyLock`):
 *
 *   **limb_crunch > void_loop > stun > none**
 *
 * - **stun** — max remaining TTL with prior stun; **ignored** while
 *   void_loop or limb_crunch is active (cannot preempt freefall/crunch).
 * - **void_loop** — replaces stun; body owns Y-wrap freefall + pose;
 *   **system re-applies duration each frame** while catch holds
 *   (VoidPortalSystem while locked — TTL tracks remaining void plant).
 * - **limb_crunch** — Death+Void black hole pin + mesh squash; replaces
 *   void_loop; age preserved on refresh; body owns pin/scale, system owns
 *   catch tax / finish and when to clear.
 * - **none** — clear + soft-land if leaving void/crunch.
 *
 * Control gate (player + rival): any non-`none` kind blocks wish/AI input
 * via `lockBlocksControl`.
 *
 * ## Void / BH TTL ownership
 * - **Plant TTL** — VoidPortalSystem `active.ttl` (void shaft lifetime).
 * - **void_loop body TTL** — refreshed from remaining plant TTL while
 *   catch holds; body counts down only if system stops re-applying.
 * - **limb_crunch body TTL** — set on catch; system may refresh; BH field
 *   lives for remaining void plant once armed (death zone already consumed).
 * - **Suction / BH arm flags** — continuous geometry (ARCH-004 single path);
 *   not body-lock kinds.
 */

export type BodyLock =
  | { kind: 'none' }
  | { kind: 'stun'; ttl: number }
  | {
      kind: 'void_loop';
      ttl: number;
      /** Tracked shaft center XZ. */
      cx: number;
      cz: number;
      portalBottomY: number;
      portalTopY: number;
    }
  /**
   * Death+Void black hole: pin to singularity and squash (limb crunch).
   * Not the void portal Y-wrap freefall.
   */
  | {
      kind: 'limb_crunch';
      ttl: number;
      cx: number;
      cz: number;
      /** Singularity world Y. */
      coreY: number;
      /** Seconds since enter — drives squash curve. */
      age: number;
    };

/**
 * Request shape from combat systems (duration, not remaining ttl).
 * ARCH-006: preferred name is BodyLockRequest (works for player + rival).
 */
export type BodyLockRequest =
  | { kind: 'none' }
  | { kind: 'stun'; duration: number }
  | {
      kind: 'void_loop';
      duration: number;
      cx: number;
      cz: number;
      portalBottomY: number;
      portalTopY: number;
      /** Initial downward speed when entering the loop (default 3). */
      seedVy?: number;
    }
  | {
      kind: 'limb_crunch';
      duration: number;
      cx: number;
      cz: number;
      coreY: number;
    };

/** @deprecated use BodyLockRequest — alias for one-release compatibility. */
export type EnemyBodyLockRequest = BodyLockRequest;

export function noneLock(): BodyLock {
  return { kind: 'none' };
}

/**
 * Blocks wish input / AI brain (stun freeze, void fall, or black-hole crunch).
 * Used on **player and rival** under locks (ARCH-006 rename from lockSuppressesAi).
 */
export function lockBlocksControl(lock: BodyLock): boolean {
  return (
    lock.kind === 'stun' ||
    lock.kind === 'void_loop' ||
    lock.kind === 'limb_crunch'
  );
}

/** @deprecated use lockBlocksControl */
export const lockSuppressesAi = lockBlocksControl;

/**
 * Non-euclidean Y wrap for the void fall loop.
 * Crossing the bottom while falling → reappear at top (preserve overshoot).
 * Crossing the top while rising → reappear at bottom.
 */
export function wrapVoidY(
  y: number,
  vy: number,
  bottom: number,
  top: number
): { y: number; wrapped: boolean } {
  if (!(top > bottom)) return { y, wrapped: false };
  const span = top - bottom;
  if (vy <= 0 && y <= bottom) {
    // Map overshoot below bottom into the same offset below top
    let ny = y + span;
    // Guard extreme multi-wrap in one frame
    while (ny <= bottom) ny += span;
    return { y: ny, wrapped: true };
  }
  if (vy > 0 && y >= top) {
    let ny = y - span;
    while (ny >= top) ny -= span;
    return { y: ny, wrapped: true };
  }
  return { y, wrapped: false };
}

/**
 * Mesh scale for limb-crunch visual (squash → compact).
 * Keeps enough height so the head can stay readable above the singularity.
 */
export function limbCrunchScale(age: number): {
  x: number;
  y: number;
  z: number;
} {
  // Phase 1 (0–0.45s): vertical crush, lateral bulge (limbs fold)
  // Phase 2 (0.45+): keep collapsing sideways but floor Y scale so head peeks
  const t = Math.max(0, age);
  if (t < 0.45) {
    const u = t / 0.45;
    return {
      x: 1 + u * 0.7,
      y: 1 - u * 0.45,
      z: 1 + u * 0.7,
    };
  }
  const u = Math.min(1, (t - 0.45) / 0.9);
  const ease = u * u;
  const sx = (1 + 0.7) * (1 - ease) + 0.22 * ease;
  const sy = (1 - 0.45) * (1 - ease) + 0.38 * ease; // never fully flat
  return { x: sx, y: sy, z: sx };
}

/** Approx standing height (feet origin → head) for peek placement. */
export const LIMB_CRUNCH_STAND_H = 1.7;
/** Black-hole core radius + margin — head sits above this. */
export const LIMB_CRUNCH_CORE_R = 0.42;
/** How far the head pokes past the black shell. */
export const LIMB_CRUNCH_HEAD_PEEK = 0.22;

/** Compact HUD / debug label. */
export function lockHudLabel(lock: BodyLock): string | null {
  if (lock.kind === 'stun') return `stun${lock.ttl.toFixed(1)}`;
  if (lock.kind === 'void_loop') return `void${lock.ttl.toFixed(1)}`;
  if (lock.kind === 'limb_crunch') return `crunch${lock.ttl.toFixed(1)}`;
  return null;
}
