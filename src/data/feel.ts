/**
 * Feel-critical constants — single source for parity tuning.
 *
 * Jump apex = hy5 default wall height (WALL_DEFAULT_H = 3 × 1.25) + 0.25m
 * so grounded jump clears parapets with a little headroom.
 *   v = √(2 g h)
 */
/** Must track hy5 `WALL_DEFAULT_H` (3.0 × HY5_Y_SCALE). */
const WALL_HEIGHT_M = 3.0 * 1.25;
const JUMP_CLEAR_EXTRA_M = 0.25;
const JUMP_APEX_M = WALL_HEIGHT_M + JUMP_CLEAR_EXTRA_M;
const GRAVITY = 38;
/** Ground jump vy so apex = JUMP_APEX_M under constant g. */
const JUMP_SPEED = Math.sqrt(2 * GRAVITY * JUMP_APEX_M);

export const FEEL = {
  moveSpeed: 7.5,
  sprintMult: 1.45,
  crouchMult: 0.48,
  jumpSpeed: JUMP_SPEED,
  /** Mid-air jump impulse — slightly under ground jump. */
  doubleJumpSpeed: JUMP_SPEED * 0.88,
  /**
   * Early jump press window (s). Edge before land still fires ground jump on land.
   * ~7 frames @ 60fps — covers pre-land taps without feeling sticky.
   */
  jumpBuffer: 0.12,
  /**
   * Late jump grace after leaving ground without jumping (s).
   * Walk-off + Space a beat late still counts as ground jump.
   */
  coyoteTime: 0.1,
  /** Heavier pull — was 28 (floaty on continuous hy5). */
  gravity: GRAVITY,
  fastFallGravityMult: 2.6,
  /**
   * Quake-style ground accelerate (≈1/accel s from rest → max).
   * 12 → ~0.08s to walk top speed; softens cardinal↔diagonal snaps.
   */
  groundAccel: 12,
  /** Ground friction (drop = max(speed, stop) * friction * dt). */
  groundFriction: 8,
  /**
   * Limited air control — preserves horizontal speed, no hard air snap.
   * +15% with camera pan (0.00253 / LOOK_* +15%) so air wish tracks look.
   */
  airAccel: 2.875,
  /** Fraction of horizontal speed kept on land (then friction takes over). */
  landSpeedRetain: 0.6,
  /** Facing turn rate toward wish (rad/s) — no hard 45° mesh snap. */
  faceTurnRate: 12,
  rollSpeed: 13.5,
  rollDuration: 0.5,
  rollCooldown: 0.35,
  airDodgeSpeed: 11,
  airDodgeDuration: 0.45,
  airDodgeCooldown: 0.6,
  doubleTapWindow: 0.28,
  channelMoveMult: 0.45,
  /**
   * Ward channel rate: charges per second (2 → full 10 in 5s).
   * Mana still 1:1 per charge.
   */
  wardChargePerSec: 2,
  /** Hard cap on committed + building ward absorb (matches max mana). */
  wardMaxCharges: 10,
  /** Mana spent per charge while channeling R. */
  wardManaPerCharge: 1,
  /** Channel time (s). 20% of original 2.1 — match pace. */
  ritualDuration: 0.42,
  ritualRadius: 1.35,
  /** Rival channel (s) — same as player ritualDuration for capability parity. */
  enemyRitualDuration: 0.42,
  playerMaxMana: 35,
  playerManaRegen: 0.65,
  enemyMaxMana: 35,
  /** Mirror player mana economy (rival is capability-parity outside pathing). */
  enemyManaRegen: 0.65,
  tetherDrainPerSec: 0.22,
  /**
   * Default post-manifest freeze when no Arise clip (was 3.15 — felt broken).
   * Roles with ariseHoldUsesClip use clip duration instead.
   */
  summonSpawnHold: 0.55,
  summonSustainGrace: 2.625,
  /**
   * Shared board population per side: deck summons + grave risen.
   * Soft product cap (ritual + grave both check this).
   * Raised for multi-card deck scale (25–50 hand, many models).
   */
  maxMinionsPerSide: 16,
  /** Absolute safety — frame budget guard. */
  hardMaxMinionsPerSide: 40,
  /** Max concurrent GLB loads for ritual manifests (queue the rest). */
  maxConcurrentSummonLoads: 3,
  /** Beyond this XZ dist to fighter, brain may stagger (D3). */
  minionStaggerFarDist: 14,
  /** Far units re-decide every N frames (phase by unit id). */
  minionStaggerPeriod: 3,
  /**
   * @deprecated Prefer maxMinionsPerSide (shared board).
   * Kept equal so older call sites still cap correctly.
   */
  maxSummonsPerSide: 6,
  /** Field summon XZ chase speed (shared chaseXZ stepper). */
  summonMoveSpeed: 3.4,
  /** Hold feet / idle when this close to chase target. */
  summonStopRadius: 1.85,
  /** Melee pulse range (slightly > stop so arrived units still swing). */
  summonAttackRange: 2.35,
  summonAttackCd: 2.2,
  /** Prefer enemy summons inside this XZ band over the rival body. */
  summonEngageRadius: 9,
  /** card.attack × this → raw damage before FEEL.summonAttackHpMult. */
  summonAttackScale: 0.15,
  /** Minimum raw summon hit (pre HP mult). */
  summonAttackMin: 0.3,
  rangeBrawlMax: 3,
  rangeFarMin: 8,
  /**
   * Rival base external mult (walk/sprint still use FEEL speed × this).
   * Keeps AI slightly under full player walk so sprint remains a gear.
   */
  enemyMoveMult: 0.85,
  ritualMultFar: 1.25,
  ritualMultBrawl: 1.5,
  roundsToWin: 3,
  roundEndPause: 0.6,
  respawnDuration: 3,
  playerMaxHp: 100,
  enemyMaxHp: 100,
  /** HP scale: summon collectAttackDamage × this. */
  summonAttackHpMult: 4,
  enemyCleaveRange: 3.0,
  enemyCleaveHalfCone: 1.8,
  enemyCleaveDamage: 4,
} as const;
