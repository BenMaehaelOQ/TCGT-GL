import type * as THREE from 'three';
import type { BodyLockRequest } from '../actor/BodyLock';
import type { FieldOwner } from '../field/fieldOwner';

export type AbilitySlot = 0 | 1; // Q = 0, E = 1
export type { FieldOwner };

/**
 * Role of a combatant relative to the casting ClassAbilitySystem.
 * Never means world player/enemy — those are mapped once in buildCasterCallbacks.
 */
export type CasterRole = 'caster' | 'foe';

/**
 * Caster-centric ability callbacks (ARCH-003).
 *
 * Field systems speak only caster/foe. World side mapping lives in
 * `buildCasterCallbacks` — do not reintroduce player/enemy invert at call sites.
 *
 * ## Freeze (ARCH-020)
 * Do not add fields here without a home:
 * - HP / execute → DamageService
 * - motion (lock / fling / knock / place) → body ports (future split)
 * - queries (mana, curse, positions) → read surface
 * Optional fields are not for incomplete wiring.
 */
export interface AbilityCallbacks {
  onDamageFoeHp: (amount: number) => void;
  onDrainFoeMana: (amount: number) => void;
  onDamageCasterHp: (amount: number) => void;
  onGrantCasterMana: (amount: number) => void;
  /** Crow / lifesteal — heal caster HP. */
  onHealCasterHp?: (amount: number) => void;
  /** Body lock on the foe (stun / void_loop / limb_crunch / clear). */
  onFoeBodyLock: (req: BodyLockRequest) => void;
  /** Loft-fling the caster (self field effects). */
  onFlingCaster: (dir: THREE.Vector3, strength: number) => void;
  /** Linear knock on foe (world XZ dir unit * strength as speed impulse). */
  onKnockFoe?: (dirX: number, dirZ: number, speed: number) => void;
  /** Loft-fling foe (tornado spit / suction eject). */
  onFlingFoe?: (dirX: number, dirZ: number, strength: number) => void;
  /** Hard XZ place foe (event horizon clamp). Y unchanged. */
  onPlaceFoeXZ?: (x: number, z: number) => void;
  /** Force foe HP to 0 (cursed execute). */
  onExecuteFoe?: () => void;
  /** Caster current mana (begin gate). */
  casterMana: () => number;
  /** Caster max mana — water restore scales against missing. */
  casterMaxMana: () => number;
  /** Atomic full-cost spend for ability release / instant casts. */
  trySpendCasterMana: (amount: number) => boolean;
  /** Foe HP fraction 0..1 for execute gate. */
  foeHpFraction?: () => number;
  /** Foe has curse status. */
  foeHasCurse?: () => boolean;
  /** Foe burn DPS from status bag. */
  foeBurnDps?: () => number;
  /** Apply a short combat status (caster/foe roles, not world sides). */
  onStatus?: (
    target: CasterRole,
    id: 'haste' | 'burn' | 'curse' | 'slow',
    duration: number,
    strength: number
  ) => void;
  /** Active caster ritual feet (arcane) for gear fusion, or null. */
  casterRitualPos?: () => THREE.Vector3 | null;
  foePos: () => THREE.Vector3;
  casterPos: () => THREE.Vector3;
  /** Cast reticle / aim point (world). Instant spawns + skill-shot aim. */
  castAim?: () => THREE.Vector3;
  toast: (msg: string) => void;
}

/** Optional gear multipliers / unlocks (from GearLoadout.mods). */
export interface AbilityGearMods {
  poolDurationMult: number;
  tornadoRadiusMult: number;
  unlocks: ReadonlySet<string>;
  /** Registered unlock check (prefer over unlocks.has for known ids). */
  hasUnlock: (id: string) => boolean;
  /** Extensible mult lookup (default 1). */
  getMult: (key: string, fallback?: number) => number;
}

export type ActiveZoneKind =
  | 'water'
  | 'air'
  | 'fire'
  | 'death'
  | 'bog'
  | 'smoke'
  | 'ash';

export interface ActiveZone {
  id: number;
  kind: ActiveZoneKind;
  /** Caster who planted this zone (Air+Void role: caster vs foe of owner). */
  owner?: FieldOwner;
  pos: THREE.Vector3;
  radius: number;
  /**
   * Vertical hit volume height (meters) from floor.
   * Pillar/dome zones (air, smoke, waterspout) set this to match the visual.
   * Ground hazards default via INTERPLAY.groundHazardHeight when omitted.
   */
  columnHeight?: number;
  ttl: number;
  mesh: THREE.Object3D;
  pull?: number;
  chipMana?: number;
  /** One-shot fling strength when caster-side fighter enters (air). */
  fling?: number;
  flung?: boolean;
  /**
   * Air+Void suction gate: tornado is a **foe feeder** into the shaft.
   * Foe: no loft-fling + mild lift. Caster: full tornado loft/fling (escape).
   */
  suctionFeed?: boolean;
  /** Fraction of missing mana to restore on first step-in (water). */
  manaRestoreFrac?: number;
  restored?: boolean;
  /** Water+fire: interior DoT. */
  boiling?: boolean;
  boilTtl?: number;
  /** Live particle boil VFX (owned by FieldZoneSystem). */
  boilVfx?: import('../field/BoilVfx').BoilVfx;
  /** Generic punchy loop (fire patch, tornado, bog, smoke, etc.). */
  loopVfx?: import('../field/vfx/PunchyVfx').PunchyLoop;
  /** Air+death: orbiting crow flock (not risen pills). */
  crowFlock?: import('../field/crowFlock').CrowFlock;
  /** Pool rim blocks when true (bog decays this). */
  solidRim?: boolean;
  /** Seconds until solidRim becomes false. */
  wallDecayT?: number;
  /** Water+air lift mult active. */
  waterspout?: boolean;
  /** Fire+death: miasma is smoldering (phoenix fuel + risen burn). */
  smoldering?: boolean;
  /** Air storm derail. */
  derailT?: number;
  derailVx?: number;
  derailVz?: number;
  /** Smoke dome updraft remaining. */
  smokePhase?: 'up' | 'dome';
  smokeUpT?: number;
}

export interface Fireball {
  mesh: THREE.Object3D;
  core: THREE.Mesh;
  shell: THREE.Mesh;
  embers: THREE.Points;
  smoke: THREE.Points;
  /** Optional — omitted for FPS (point lights per ball are expensive). */
  light: THREE.PointLight | null;
  vel: THREE.Vector3;
  damage: number;
  patchR: number;
  patchTtl: number;
  alive: boolean;
  age: number;
  emberAges: Float32Array;
  smokeAges: Float32Array;
  radius: number;
}

export interface Raincloud {
  mesh: THREE.Object3D;
  /** Fixed skill-shot aim (world). */
  aim: THREE.Vector3;
  ttl: number;
  strikeCd: number;
  strikeEvery: number;
  strikeR: number;
  damage: number;
  stun: number;
  /** Remaining paid strikes (1 per channel second). */
  strikesLeft: number;
}

export interface GraveStone {
  mesh: THREE.Object3D;
  pos: THREE.Vector3;
  riseIn: number;
  done: boolean;
  /** Lightning tagged stone before rise — applied when zombie spawns. */
  pendingShockStun?: number;
  /** Yaw toward foe (stone face + crawl axis). */
  faceYaw?: number;
  /** Dirt pile in front of stone — lives for whole rise + load. */
  mound?: THREE.Object3D;
}

/**
 * Death-risen unit. `mesh` is feet-origin (CharacterRig root or pill group).
 * Optional rig hooks keep CharacterRig out of this types file.
 */
export interface RisenPill {
  id: number;
  mesh: THREE.Object3D;
  pos: THREE.Vector3;
  hp: number;
  attackCd: number;
  ttl: number;
  moveSpeed: number;
  attackDmg: number;
  phoenixUsed: boolean;
  /**
   * Shock stun remaining (seconds). Must countdown each tick —
   * latching forever freezes the brain (shocked flag).
   */
  shockStun: number;
  burning: boolean;
  /** Body ember re-pulse cooldown while burning. */
  burnVfxT?: number;
  /**
   * Seconds of immunity to fire/smolder DoT after rise / ignite.
   * Stops empower→instant death→phoenix floor kit same frame as rise plume.
   */
  burnGrace: number;
  /**
   * One-shot anim lockout (arise / attack / scream / electrocution).
   * While > 0, loco must not stomp the clip.
   */
  animHold: number;
  /** Once-per-life engage scream. */
  hasScreamed?: boolean;
  /**
   * Path chase scratch (optional). Filled by host; same helper as deck summons.
   * Typed loosely so abilityTypes stays free of summon path imports.
   */
  path?: {
    waypoints: { x: number; y: number; z: number; gx: number; gz: number }[] | null;
    index: number;
    goalKey: string;
    repathCd: number;
    stuckT: number;
  };
  /**
   * Dirt/stone presence through Arise (card-shared). Host-owned dispose.
   * Typed as unknown to avoid circular imports from abilityTypes.
   */
  spawnPresence?: unknown;
  /** Floor Y after crawl (restore when presence ends). */
  spawnFloorY?: number;
  /** Playing Dead before dispose. */
  dying: boolean;
  deathT: number;
  /** Drive loco mixer when risen uses a real GLB. */
  updateRig?: (dt: number) => void;
  /** Set walking vs idle from chase state (no-ops during animHold). */
  setLoco?: (moving: boolean) => void;
  /** Fire a one-shot / loop clip by runtime key name. */
  playClip?: (
    key: string,
    opts?: { loop?: boolean; oneShot?: boolean; blend?: number }
  ) => boolean;
  hasClip?: (key: string) => boolean;
  clipDuration?: (key: string) => number;
  /** Dispose CharacterRig (geometry leave-cache-safe). */
  disposeRig?: () => void;
}

/** Temporary field ally — steam wisp or gear Rune Ember. */
export interface SteamWisp {
  mesh: THREE.Object3D;
  pos: THREE.Vector3;
  ttl: number;
  attackCd: number;
  hpDmg: number;
  manaDrain: number;
}
