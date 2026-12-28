/**
 * Truncated FG-style **action** tokens for CombatLog — pure helpers, no UI.
 * Outcomes (damage/mana numbers) are head popouts, not tokens.
 */
import type { FieldOwner } from '../field/fieldOwner';
import type { Reaction } from '../field/interplay/types';
import type { CombatLogSide } from './CombatLog';

const CROSS_TOKEN: Record<string, string> = {
  boil_pool: 'X·BOIL',
  waterspout: 'X·WS',
  bog: 'X·BOG',
  smoke_dome: 'X·SMK',
  chain_splash: 'X·CHN',
  smolder_grave: 'X·SMD',
  crow_storm: 'X·CRW',
  blackbody_charge: 'X·BB',
  suction_gate: 'X·SUC',
  detonate_patch: 'X·DET',
};

const CROSS_COLOR: Record<string, string> = {
  boil_pool: '#ff8844',
  waterspout: '#5ec8c0',
  bog: '#6a8a4a',
  smoke_dome: '#a89888',
  chain_splash: '#88ccff',
  smolder_grave: '#cc6633',
  crow_storm: '#8877aa',
  blackbody_charge: '#ff4400',
  suction_gate: '#6633aa',
  detonate_patch: '#ff5522',
};

export function crossToken(r: Reaction): { token: string; color: string } {
  const k = r.kind;
  return {
    token: CROSS_TOKEN[k] ?? `X·${k.slice(0, 4).toUpperCase()}`,
    color: CROSS_COLOR[k] ?? '#5ec8c0',
  };
}

/** Map field owner → combat log side. */
export function fieldOwnerToLogSide(owner: FieldOwner | undefined): CombatLogSide {
  return owner === 'rival' ? 'enemy' : 'player';
}

/** First zone id on a reaction (for owner attribution). */
export function reactionZoneId(r: Reaction): number | null {
  const rec = r as Record<string, unknown>;
  for (const k of [
    'waterId',
    'fireId',
    'airId',
    'deathId',
    'voidId',
  ] as const) {
    const v = rec[k];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  return null;
}

/** Spell loadout abbrev: Q·FB / E·WT style. */
export function spellToken(slot: 0 | 1, abilityOrAbility: string): string {
  const key = slot === 0 ? 'Q' : 'E';
  const raw = (abilityOrAbility || '??').replace(/[^a-zA-Z0-9]/g, '');
  const ab = raw.slice(0, 3).toUpperCase() || 'SP';
  return `${key}·${ab}`.slice(0, 8);
}

export function cardToken(slot: number, nameOrSlug: string): string {
  const s = (nameOrSlug || 'CRD')
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(0, 3)
    .toUpperCase();
  return `${slot + 1}·${s}`.slice(0, 8);
}

export function classColorHex(color: number): string {
  return `#${(color >>> 0).toString(16).padStart(6, '0')}`;
}
