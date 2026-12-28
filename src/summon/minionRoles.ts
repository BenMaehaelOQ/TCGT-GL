/**
 * Role params table — full-deck scale is more rows here, not more tick systems.
 * @see MINION_RUNTIME_PLAN.md PR-M1 / PR-M6
 */
import { FEEL } from '../data/feel';
import type { MinionRoleId } from './minionTypes';

export interface MinionRoleClips {
  idle: string;
  walk: string;
  attack: string;
  arise?: string;
  dead?: string;
  shock?: string;
  scream?: string;
}

export interface MinionRoleParams {
  id: MinionRoleId;
  moveSpeed: number;
  engageRadius: number;
  attackRange: number;
  attackCd: number;
  stopRadius: number;
  /** Prefer foe minions over rival fighter in engage band. */
  preferFoeUnits: boolean;
  /** Among foe units, bias toward lowest HP fraction. */
  preferWounded: boolean;
  /** Multiplies summonRawDamage / risen attackDmg at execute time. */
  dmgMult: number;
  ariseHoldUsesClip: boolean;
  /** Once-per-life engage scream when clip exists. */
  canScream: boolean;
  /** Soft anti-clump when 3+ allies pile same foe. */
  antiClump: boolean;
  clips: MinionRoleClips;
}

const GENERIC: MinionRoleParams = {
  id: 'generic',
  moveSpeed: FEEL.summonMoveSpeed,
  engageRadius: FEEL.summonEngageRadius,
  attackRange: FEEL.summonAttackRange,
  attackCd: FEEL.summonAttackCd,
  stopRadius: FEEL.summonStopRadius,
  preferFoeUnits: true,
  preferWounded: false,
  dmgMult: 1,
  ariseHoldUsesClip: false,
  canScream: false,
  antiClump: true,
  clips: {
    idle: 'Idle',
    walk: 'Walking',
    attack: 'Attack',
  },
};

const ZOMBIE: MinionRoleParams = {
  id: 'zombie',
  /** Slightly under player walk — was 2.8 crawl, never closed distance. */
  moveSpeed: 4.6,
  engageRadius: FEEL.summonEngageRadius * 1.15,
  attackRange: 2.75,
  attackCd: 1.15,
  stopRadius: 2.0,
  preferFoeUnits: true,
  preferWounded: true,
  dmgMult: 1.1,
  ariseHoldUsesClip: true,
  /** Simple once-per-life mid-band yell (short hold in execute). */
  canScream: true,
  antiClump: true,
  clips: {
    idle: 'Idle',
    walk: 'Walking',
    attack: 'Attack',
    arise: 'Arise',
    dead: 'Dead',
    shock: 'Electrocution',
    scream: 'ZombieScream',
  },
};

const SWARM: MinionRoleParams = {
  id: 'swarm',
  moveSpeed: FEEL.summonMoveSpeed * 1.15,
  engageRadius: FEEL.summonEngageRadius * 0.85,
  attackRange: FEEL.summonAttackRange * 0.9,
  attackCd: FEEL.summonAttackCd * 0.85,
  stopRadius: FEEL.summonStopRadius * 0.9,
  preferFoeUnits: true,
  preferWounded: false,
  dmgMult: 0.85,
  ariseHoldUsesClip: false,
  canScream: false,
  antiClump: true,
  clips: {
    idle: 'Idle',
    walk: 'Walking',
    attack: 'Attack',
  },
};

const BRUISER: MinionRoleParams = {
  id: 'bruiser',
  moveSpeed: FEEL.summonMoveSpeed * 0.8,
  engageRadius: FEEL.summonEngageRadius,
  attackRange: FEEL.summonAttackRange * 1.05,
  attackCd: FEEL.summonAttackCd * 1.25,
  stopRadius: FEEL.summonStopRadius * 1.05,
  preferFoeUnits: true,
  preferWounded: false,
  dmgMult: 1.25,
  ariseHoldUsesClip: false,
  canScream: false,
  antiClump: false,
  clips: {
    idle: 'Idle',
    walk: 'Walking',
    attack: 'Attack',
  },
};

export const MINION_ROLES: Readonly<Record<MinionRoleId, MinionRoleParams>> = {
  generic: GENERIC,
  zombie: ZOMBIE,
  swarm: SWARM,
  bruiser: BRUISER,
};

/**
 * Explicit slug → role. Unknown playable summons default to generic.
 * Expand this map as models ship — not card-id switches in tick.
 */
const SLUG_ROLE: Record<string, MinionRoleId> = {
  zombie: 'zombie',
  risen: 'zombie',
  undead: 'zombie',
  imp: 'swarm',
  air_elemental: 'swarm',
  acolyte: 'generic',
};

export function roleIdForSlug(slug: string): MinionRoleId {
  return SLUG_ROLE[slug] ?? 'generic';
}

export function roleParamsForSlug(slug: string): MinionRoleParams {
  return MINION_ROLES[roleIdForSlug(slug)];
}

export function roleParams(id: MinionRoleId): MinionRoleParams {
  return MINION_ROLES[id];
}

/** Register or override a slug→role mapping (content pipeline / tests). */
export function setSlugRole(slug: string, role: MinionRoleId): void {
  SLUG_ROLE[slug] = role;
}
