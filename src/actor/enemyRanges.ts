/**
 * Shared combat-range bands for rival AI (ARCH-011).
 * Single source — no magic distance literals in EnemyController / brain.
 */
export const ENEMY_RANGE = {
  /** Hold feet near chase target (ground). */
  holdClose: 2.0,
  /** Opportunistic side juke. */
  juke: 2.05,
  /** Post-melee / melee-CD face-hug. */
  meleeFaceHug: 2.4,
  /** Channel: closer than this → dodge away (ground). */
  channelAway: 2.8,
  /** Channel pressure radius (ground). */
  channel: 5.0,
  /** Channel pressure radius (air). */
  channelAir: 5.5,
  /** Air channel: closer → away. */
  channelAirAway: 3.0,
  /** Attack-latch crouch band. */
  latchCrouch: 3.4,
  /** Falling into brawl → air-dodge away. */
  fallBrawl: 3.2,
  /**
   * Path length → sprint / jump-up shortcut.
   * Lower = prefer ledge jumps over long stair detours more often.
   */
  longPath: 7,
  /** Path length → jump-down shortcut over long ramp detours. */
  longPathJumpDown: 9,

  // --- Combat commit bands (were magic literals in EnemyController) ---
  /** Melee + cleave commit distance. */
  meleeCommit: 2.9,
  /** Face player when this close. */
  facePlayer: 4.5,
  /** Prefer player ritual over player when ritual is this much closer. */
  ritualTargetBias: 2,
  /** Approach own active ritual if farther than this. */
  ownRitualApproach: 1.2,
  /** Class ability cast band. */
  abilityMin: 3.5,
  abilityMax: 18,
} as const;

/**
 * Cadence for rival AI decisions.
 * Melee CD matches player MELEE.cd (set in controller from shared constant).
 * Ability spacing uses catalog per-slot CD only — no global tax.
 */
export const ENEMY_CADENCE = {
  /** Mirrors player meleeResolve.MELEE.cd */
  meleeCd: 0.55,
  attackLatch: 0.85,
  ritualCdBase: 14,
  ritualCdSpan: 8,
  ritualJitter: 4,
  ritualMinMana: 4,
  channelTargetFracMin: 0.55,
  channelTargetFracSpan: 0.4,
  /** Brief pre-cast hold for anim — not a second cooldown tax. */
  abilityWindup: 0.32,
} as const;
