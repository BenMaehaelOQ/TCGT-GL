/**
 * v1 balance for INTERPLAY_SPEC — tune here, not in system ticks.
 *
 * Scale reference (player after normalizeAndGround):
 *   height ≈ 1.7m, body radius ≈ 0.4m
 * Base zones (classAbilities.json): pool r3.5, tornado r2.5 h≈3.5, fire r2,
 *   death r2.8, void r1.15 gap4.5.
 * Death+Void black hole outer = waterPoolRadius × blackHoleRadiusMult (8.75).
 */
export const INTERPLAY = {
  /**
   * On fuse START only (rising edge), floor participating zone / void TTL to this.
   * Single clock for all crosses (boil, spout, bog, smoke, smolder, blackbody,
   * suction, crow…). Never re-floor every frame while overlap lasts.
   */
  crossRefreshSec: 5.5,

  boilFoeHpPerSec: 4,
  boilSelfHpPerSec: 2,
  /** Full boil DoT window after fuse (aligned with crossRefreshSec). */
  boilDuration: 5.5,

  /** Water+Electric: splash on summons/risen in the pool. */
  chainSplashSummonHp: 5,
  /** Fighter standing in the pool gets zapped too (daisy chain hop). */
  chainSplashFoeHp: 4,
  /** Brief stun on foe when chain includes them. */
  chainSplashFoeStun: 0.25,
  /**
   * Spill / conduct expand from host pool radius.
   * Shared by Water+Electric chain splash and Water+Death bog.
   */
  chainSplashRadiusMult: 2.5,

  /** Spec 5.3: waterspout vertical boost over base air lift. */
  waterspoutLiftMult: 1.4,
  /** Soft XZ pull toward spout center (u/s). */
  waterspoutPull: 6.5,
  /**
   * Tornado pillar height = max(radius × mult, minHeight).
   * Must match visual cone so lift/chip/crow fill the full column
   * (old code used sphere radius ≈ visual mid-height → early exit).
   */
  tornadoHeightMult: 2.2,
  tornadoMinHeight: 4.5,
  /** Extra height when water+air tags waterspout. */
  waterspoutHeightMult: 1.25,
  /**
   * Ground hazards (fire/bog/water bowl/death) vertical band —
   * covers standing + short jump, not a full pillar.
   */
  groundHazardHeight: 2.2,

  /**
   * Bog spill radius = host pool × this (same as chain splash).
   * Spec was 2×; matched to electric spill at 2.5× for one readable field size.
   */
  bogRadiusMult: 2.5,
  /** Spec 5.4: 20% slow → moveMult 0.8. */
  bogSlowMult: 0.8,
  bogTtl: 7.5,
  /** Rim stays solid this long, then collapses so bog water “leaks” out. */
  bogWallDecaySec: 1.6,

  waterfallManaPerSec: 0.5,

  /** Spec 5.6: burst in 8–12 band. */
  detonateBurstHp: 12,
  /**
   * Fire+Electric blast knock — XZ shove speed.
   * Applied after fling; while air-dodging upgrades airDodgeSpeedOverride
   * (no knockT slide). Grounded-only fallback uses sustained knockT.
   */
  detonateKnockSpeed: 36,
  /** Upward loft + AirDodge via onFlingFoe (compose with detonateKnockSpeed). */
  detonateFlingStrength: 18,
  /**
   * Blast radius = fire.radius × this. Must cover a body next to the patch
   * (strike can be on the rim; knock uses patch center).
   */
  detonateBlastMult: 2.6,
  detonateSlack: 0.85,

  smokeDomeTtl: 8,
  /**
   * Fire+Air dome XZ radius = tornado.radius × this.
   * 3.9 = prior 5.2 × 0.75 (25% shrink after the big FOW pass).
   */
  smokeRadiusMult: 3.9,
  /**
   * Dome height (meters) = max(tornadoRadius × this, smokeMinHeight).
   * 3.3 = prior 4.4 × 0.75.
   */
  smokeHeightFromTornado: 3.3,
  /** Absolute floor so short tornados still make a readable tent. */
  smokeMinHeight: 6.75,

  phoenixSpeedMult: 2,
  phoenixDmgMult: 2,
  phoenixTtlMult: 0.5,
  /**
   * Time ash pile alone is on stage after corpse is gone, before re-rise load.
   * Sequence: full Dead anim → corpse dispose → ash appears → this hold → rise.
   */
  phoenixAshHoldSec: 1.05,
  /**
   * @deprecated use phoenixAshHoldSec — kept as alias for older call sites.
   */
  phoenixRiseDelaySec: 1.05,
  /** Risen HP/s while standing in fire (forces phoenix path). */
  risenFireDps: 3.5,
  /** Smoldering death zone: extra risen HP/s even off fire patch. */
  smolderRisenDps: 5,
  /** Burst HP on risen when grave first smolders (keep small — not a near-kill). */
  smolderIgniteBurst: 1.0,
  /**
   * After rise/ignite in fire: no fire/smolder DoT for this long.
   * Lets the empower plume read before phoenix can re-proc.
   */
  risenBurnGraceSec: 1.85,

  stormDerailSec: 3.2,
  stormGrowMult: 1.35,
  stormWanderSpeed: 4.2,

  /** Blackbody: fire patch within this × portal radius of shaft counts. */
  blackbodyFireNearMult: 2.25,
  /**
   * Residual DPS stored on the shaft when fire is consumed into blackbody.
   * Matches firePatchDpsAt (3) so drain still ticks after the plate is gone.
   * Applied as EXTRA void damage only — never added to burn status (burn is
   * ticked separately in CombatLoop; including it caused runaway instakills).
   */
  blackbodyFuelDps: 3,
  /** Fixed burn strength while blackbody drain is active (no escalate). */
  blackbodyBurnStrength: 3,

  /** Legacy column aura (unused once hunt pecks own the drain). */
  crowHpPerSec: 2,
  crowManaPerSec: 0.15,
  /**
   * Swain-style raven hunt (air∩death):
   * foe enters tornado → crows peel off and home;
   * on touch → peck HP/mana, steal a share back to caster.
   */
  crowHuntSpeed: 11,
  crowHitRadius: 0.95,
  /**
   * Per crow, once per hunt engagement (dive → peck → return).
   * 5 crows × 2 HP = 10 HP max per pass — not a 0.38s machine gun.
   */
  crowHitHp: 2,
  crowHitMana: 1,
  /** @deprecated pecks are once-per-hunt; kept for docs/tuning notes */
  crowHitCd: 0.38,
  /** Caster gains this much of each peck (2 HP → heal 1, 1 mana → +1). */
  crowStealHpFrac: 0.5,
  crowStealManaFrac: 1,
  /** Keep chase window after foe leaves column (unspent birds may still dive). */
  crowHuntLeashSec: 3.8,
  crowHarassOrbit: 0.55,

  /** Air+Void: expand void catch radius while tornado is near. */
  suctionCatchMult: 1.5,
  /**
   * Air+Void: XZ pull toward shaft (u/s scale).
   * Needs to beat residual air drift — was 3.2 and lost to tornado fling/lift.
   */
  suctionPull: 7.5,
  /**
   * Mild Y lift for **foe** inside a suction-feed tornado (not pillar loft).
   * Caster still gets full tornado loft. Keeps foe feet near catch band.
   */
  suctionFeedLift: 1.6,

  /**
   * Full-charge water pool radius (classAbilities water.spell.radius).
   * Death+Void black hole outer = this × blackHoleRadiusMult.
   */
  waterPoolRadius: 3.5,
  /** Death+Void black hole outer field (2.5 → 8.75). */
  blackHoleRadiusMult: 2.5,
  /** Inside this fraction of outer R, escape is impossible. */
  blackHoleEventHorizonFrac: 0.75,
  /** Soft pull at outer rim of black hole (u/s). Stronger closer. */
  blackHolePullAtEdge: 5.5,
  /** Pull at event horizon (must beat sprint ~7.5 + dodge). */
  blackHolePullAtHorizon: 22,
  /** Pull near singularity core. */
  blackHolePullAtCore: 34,
  /** Flat HP on black-hole catch (limb crunch) — not the low-HP execute. */
  blackHoleCatchDmg: 15,
  /**
   * At ≤ executeHpFrac, deal this flat damage (finish path).
   * Separate from blackHoleCatchDmg.
   */
  blackHoleExecuteDmg: 14,

  dischargeHp: 4,
  dischargeStun: 1.25,
  dischargeNearMult: 2,

  /**
   * Electric+Death shocked field (struck stones / shocked risen).
   * Radius matches full-charge water pool (classAbilities water.radius).
   */
  shockFieldRadius: 3.5,
  shockFieldPulseSec: 1.2,
  /** Brief stun on bodies in the field each pulse. */
  shockFieldMicroStun: 0.18,

  executeHpFrac: 0.15,

  zoneOverlapSlack: 0.35,
} as const;
