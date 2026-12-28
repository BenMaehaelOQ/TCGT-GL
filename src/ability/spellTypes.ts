/**
 * Typed spell payloads — parse at catalog load, systems consume typed spells.
 * Routing is data-driven: cast mode + system id (not MageClass if-chains).
 */

export type SpellCastMode =
  | 'channel'
  | 'hold_charge'
  | 'auto_channel'
  | 'instant';

export type SpellSystemId =
  | 'water_pool'
  | 'tornado'
  | 'fireball'
  | 'raincloud'
  | 'grave'
  | 'void_portal';

export type SpellElement =
  | 'water'
  | 'fire'
  | 'electric'
  | 'air'
  | 'death'
  | 'void';

interface SpellBase {
  /** How begin/release behaves. */
  cast: SpellCastMode;
  /** Which field system spawns the effect. */
  system: SpellSystemId;
  element: SpellElement;
  /** Optional world prop GLB (systems fall back to defaults). */
  propUrl?: string;
}

export interface WaterPoolSpell extends SpellBase {
  type: 'zone';
  system: 'water_pool';
  cast: 'channel';
  element: 'water';
  radius: number;
  duration: number;
  channelMaxSeconds: number;
  /** Fraction of missing mana restored on first step-in (channel scales min→max). */
  manaRestoreMin: number;
  manaRestoreMax: number;
}

export interface TornadoSpell extends SpellBase {
  type: 'zone';
  system: 'tornado';
  cast: 'channel';
  element: 'air';
  radius: number;
  duration: number;
  channelMaxSeconds: number;
  pullStrength: number;
  chipManaDrainPerSec: number;
  flingStrength: number;
}

export interface FireballSpell extends SpellBase {
  type: 'projectile';
  system: 'fireball';
  cast: 'hold_charge';
  element: 'fire';
  chargeMaxSeconds: number;
  patchRadius: number;
  patchTtl: number;
}

/**
 * Default electric raincloud strike HP (`classAbilities.json` directHp).
 * Stun void-displace uses the same amount (no insta-kill).
 */
export const RAINCLOUD_DIRECT_HP_DEFAULT = 5;

export interface RaincloudSpell extends SpellBase {
  type: 'raincloud';
  system: 'raincloud';
  cast: 'channel';
  element: 'electric';
  channelMaxSeconds: number;
  cloudLifetimeMin: number;
  cloudLifetimeMax: number;
  strikeIntervalMin: number;
  strikeIntervalMax: number;
  trackSpeed: number;
  directHp: number;
  stunDuration: number;
  strikeRadius: number;
}

export interface GraveSpell extends SpellBase {
  type: 'grave';
  system: 'grave';
  cast: 'channel';
  element: 'death';
  channelMaxSeconds: number;
  zoneRadius: number;
  zoneDuration: number;
  riseDelay: number;
}

/** Portal-pair fall-loop CC (Portal 2 vibe — wrap only, no see-through yet). */
export interface VoidPortalSpell extends SpellBase {
  type: 'void_portal';
  system: 'void_portal';
  cast: 'instant';
  element: 'void';
  /** Total CC duration (seconds). */
  duration: number;
  /** Vertical distance between upper and lower portals. */
  portalGap: number;
  portalRadius: number;
  /** How fast the shaft tracks the target in XZ. */
  trackSpeed: number;
  /** Initial downward speed when locked. */
  seedFallSpeed: number;
}

export type SpellDef =
  | WaterPoolSpell
  | TornadoSpell
  | FireballSpell
  | RaincloudSpell
  | GraveSpell
  | VoidPortalSpell;

/** Channel hold seconds for begin() — cast-mode aware. */
export function channelSeconds(spell: SpellDef): number {
  if (spell.cast === 'instant') return 0;
  if (spell.cast === 'hold_charge') {
    return (spell as FireballSpell).chargeMaxSeconds;
  }
  if (spell.cast === 'channel') {
    const ch = spell as { channelMaxSeconds?: number };
    return ch.channelMaxSeconds || 2;
  }
  return 0;
}

/**
 * Channel-scaled grave count: 1 at tap, 2 mid, 3 at full hold.
 */
export function graveCountFromFrac(frac: number): 1 | 2 | 3 {
  const f = Math.max(0, Math.min(1, frac));
  if (f >= 0.75) return 3;
  if (f >= 0.35) return 2;
  return 1;
}

/**
 * Raincloud strikes earned from hold: 1 per channel second (max 2).
 * Hold 0–1s → 1 strike; hold past 1s → 2.
 */
export function raincloudStrikesFromFrac(frac: number, maxSeconds = 2): number {
  const t = Math.max(0, Math.min(1, frac)) * maxSeconds;
  return Math.max(1, Math.min(maxSeconds, Math.ceil(t - 1e-6) || 1));
}

/**
 * Mana paid on release for channel / hold_charge.
 * Scales base → 2×base with cast fraction, then **rounds to nearest whole**.
 * Instant / auto_channel: flat base rounded.
 */
export function channelManaCost(
  baseCost: number,
  castFraction: number,
  mode: SpellCastMode
): number {
  if (mode === 'instant' || mode === 'auto_channel') {
    return Math.max(1, Math.round(baseCost));
  }
  const frac = Math.max(0, Math.min(1, castFraction));
  // Tap ≈ base, full hold ≈ 2× base
  return Math.max(1, Math.round(baseCost * (1 + frac)));
}

function num(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

/**
 * Parse raw JSON spell bag into a typed SpellDef.
 * Accepts legacy JSON (type/element only) and richer cast/system/propUrl.
 */
export function parseSpell(
  raw: Record<string, unknown>,
  classId: string
): SpellDef {
  const element = (raw.element as SpellElement) ?? (classId as SpellElement);
  const propUrl = str(raw.propUrl);
  const explicitSystem = str(raw.system) as SpellSystemId | undefined;
  const explicitCast = str(raw.cast) as SpellCastMode | undefined;

  // Prefer explicit system; else derive from type + element (legacy JSON).
  const type = str(raw.type) ?? 'zone';

  if (
    explicitSystem === 'grave' ||
    type === 'grave' ||
    element === 'death'
  ) {
    return {
      type: 'grave',
      cast: 'channel',
      system: 'grave',
      element: 'death',
      propUrl,
      channelMaxSeconds: num(raw.channelMaxSeconds, 2),
      zoneRadius: num(raw.zoneRadius, 2.8),
      zoneDuration: num(raw.zoneDuration, 4),
      riseDelay: num(raw.riseDelay, 2.5),
    };
  }

  if (
    explicitSystem === 'void_portal' ||
    type === 'void_portal' ||
    element === 'void'
  ) {
    return {
      type: 'void_portal',
      cast: 'instant',
      system: 'void_portal',
      element: 'void',
      propUrl,
      duration: num(raw.duration, 2.5),
      portalGap: num(raw.portalGap, 4.5),
      portalRadius: num(raw.portalRadius, 1.1),
      trackSpeed: num(raw.trackSpeed, 9),
      seedFallSpeed: num(raw.seedFallSpeed, 1.75),
    };
  }

  if (
    explicitSystem === 'raincloud' ||
    type === 'raincloud' ||
    element === 'electric'
  ) {
    return {
      type: 'raincloud',
      cast: 'channel',
      system: 'raincloud',
      element: 'electric',
      propUrl,
      channelMaxSeconds: num(
        raw.channelMaxSeconds ?? raw.castSeconds,
        2
      ),
      cloudLifetimeMin: num(raw.cloudLifetimeMin, 4),
      cloudLifetimeMax: num(raw.cloudLifetimeMax, 6),
      strikeIntervalMin: num(raw.strikeIntervalMin, 0.55),
      strikeIntervalMax: num(raw.strikeIntervalMax, 0.7),
      trackSpeed: num(raw.trackSpeed, 7),
      directHp: num(raw.directHp, RAINCLOUD_DIRECT_HP_DEFAULT),
      stunDuration: num(raw.stunDuration, 0.7),
      strikeRadius: num(raw.strikeRadius, 2),
    };
  }

  if (
    explicitSystem === 'fireball' ||
    type === 'projectile' ||
    element === 'fire'
  ) {
    return {
      type: 'projectile',
      cast:
        explicitCast === 'hold_charge' || !explicitCast
          ? 'hold_charge'
          : (explicitCast as 'hold_charge'),
      system: 'fireball',
      element: 'fire',
      propUrl,
      chargeMaxSeconds: num(raw.chargeMaxSeconds, 2),
      patchRadius: num(raw.patchRadius, 2),
      patchTtl: num(raw.patchTtl, 4),
    };
  }

  if (
    explicitSystem === 'tornado' ||
    (type === 'zone' && element === 'air')
  ) {
    return {
      type: 'zone',
      cast:
        explicitCast === 'channel' || !explicitCast
          ? 'channel'
          : (explicitCast as 'channel'),
      system: 'tornado',
      element: 'air',
      propUrl,
      radius: num(raw.radius, 2.5),
      duration: num(raw.duration, 6),
      channelMaxSeconds: num(raw.channelMaxSeconds, 2),
      pullStrength: num(raw.pullStrength, 1.2),
      chipManaDrainPerSec: num(raw.chipManaDrainPerSec, 0.15),
      flingStrength: num(raw.flingStrength, 6),
    };
  }

  // Default: water pool zone
  return {
    type: 'zone',
    cast:
      explicitCast === 'channel' || !explicitCast
        ? 'channel'
        : (explicitCast as 'channel'),
    system: 'water_pool',
    element: 'water',
    propUrl,
    radius: num(raw.radius, 3.5),
    duration: num(raw.duration, 8),
    channelMaxSeconds: num(raw.channelMaxSeconds, 2),
    manaRestoreMin: num(raw.manaRestoreMin, 0.2),
    manaRestoreMax: num(raw.manaRestoreMax, 0.5),
  };
}

/** Default prop URLs when JSON omits propUrl. Prefer LODs that load fast. */
export const DEFAULT_SPELL_PROPS: Record<SpellSystemId, string | null> = {
  water_pool: '/models/abilities/water_basin_ring.glb',
  tornado: '/models/abilities/tornado_totem.glb',
  fireball: null, // procedural
  raincloud: null, // procedural storm cloud (createStormCloud)
  grave: '/models/abilities/gravestone.glb',
  void_portal: null, // procedural discs
};

export function resolveSpellPropUrl(spell: SpellDef): string | null {
  if (spell.propUrl) return spell.propUrl;
  return DEFAULT_SPELL_PROPS[spell.system];
}
