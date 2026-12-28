import type { AnimClipKey } from '../anim/types';
import { PHASE_A_CLIPS, resolveClipKey } from '../anim/types';

/**
 * Playable fighter id — catalog-driven string.
 * Known defaults: pepe, mumu, dark_mage, water_wizard.
 * New fighters: add folder + fighters.json row (no TS union edit required).
 */
export type FighterSlug = string;

/** Any model id (playable or summon). */
export type ModelId = string;

export interface FighterDef {
  id: ModelId;
  label: string;
  modelUrl: string;
  /** manifest key → public URL (poison keys omitted). */
  animFiles: Partial<Record<string, string>>;
  /** Expected runtime keys this pack should provide. */
  phaseAKeys: AnimClipKey[];
}

export interface FighterCatalogEntry {
  id: string;
  label?: string;
  modelUrl?: string;
  /** Optional per-fighter anim overrides (manifest key → url). */
  animFiles?: Record<string, string>;
  /** Omit anim keys that this rig lacks. */
  omitAnims?: string[];
}

export interface FighterCatalogFile {
  version: number;
  playable: FighterCatalogEntry[];
}

/** Canonical camelCase clips to attempt for each playable. */
const CORE_ANIMS = [
  'idle',
  'walk',
  'run',
  'runFast',
  'casualWalk',
  'attack',
  'spellCast',
  'jump',
  'jumpOver',
  'fall',
  'diveLand',
  'airDodge',
  'rollDodge',
  'crouchIdle',
  'crouchWalkFwd',
  'crouchWalkBack',
] as const;

const DEFAULT_PLAYABLES: FighterCatalogEntry[] = [
  { id: 'pepe', label: 'pepe' },
  { id: 'mumu', label: 'mumu' },
  { id: 'dark_mage', label: 'dark mage' },
  { id: 'water_wizard', label: 'water wizard' },
];

function animUrl(slug: string, file: string): string {
  return `/models/fighters/${slug}/anims/${file}.glb`;
}

function buildAnimFiles(
  slug: string,
  entry?: FighterCatalogEntry
): Partial<Record<string, string>> {
  const omit = new Set(entry?.omitAnims ?? []);
  const out: Partial<Record<string, string>> = {};
  for (const key of CORE_ANIMS) {
    if (omit.has(key)) continue;
    if (!resolveClipKey(key)) continue;
    out[key] = animUrl(slug, key);
  }
  if (!omit.has('spellCast')) out.spellCast = animUrl(slug, 'spellCast');
  if (!omit.has('spellCastAlt')) {
    out.spellCastAlt = animUrl(slug, 'spellCastAlt');
  }
  if (entry?.animFiles) {
    for (const [k, url] of Object.entries(entry.animFiles)) {
      out[k] = url;
    }
  }
  return out;
}

function buildDef(entry: FighterCatalogEntry): FighterDef {
  return {
    id: entry.id,
    label: entry.label ?? entry.id.replace(/_/g, ' '),
    modelUrl: entry.modelUrl ?? `/models/fighters/${entry.id}/model.glb`,
    animFiles: buildAnimFiles(entry.id, entry),
    phaseAKeys: PHASE_A_CLIPS,
  };
}

function applyCatalog(entries: FighterCatalogEntry[]): void {
  const next: Record<string, FighterDef> = {};
  const order: FighterSlug[] = [];
  for (const e of entries) {
    if (!e.id) continue;
    next[e.id] = buildDef(e);
    order.push(e.id);
  }
  if (!order.length) return;
  for (const k of Object.keys(FIGHTERS)) {
    delete FIGHTERS[k];
  }
  Object.assign(FIGHTERS, next);
  FIGHTER_ORDER.length = 0;
  FIGHTER_ORDER.push(...order);
}

/** Mutable catalog — defaults until loadFighterCatalog(). */
export const FIGHTERS: Record<string, FighterDef> = {};
export const FIGHTER_ORDER: FighterSlug[] = [];

applyCatalog(DEFAULT_PLAYABLES);

/**
 * Load playable roster from /data/fighters.json.
 * Fail-open: keeps defaults if fetch fails.
 */
export async function loadFighterCatalog(
  url = '/data/fighters.json'
): Promise<void> {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`fighters.json ${res.status}`);
    const data = (await res.json()) as FighterCatalogFile;
    if (data.playable?.length) applyCatalog(data.playable);
  } catch (err) {
    console.warn('fighter catalog load failed — using defaults', err);
  }
}

export function getFighterDef(slug: string): FighterDef | null {
  return FIGHTERS[slug] ?? null;
}

/** Label for HUD; falls back to raw slug if unknown. */
export function fighterLabel(slug: string): string {
  return FIGHTERS[slug]?.label ?? slug.replace(/_/g, ' ');
}

export function fighterByIndex(i: number): FighterDef {
  const n = FIGHTER_ORDER.length || 1;
  const slug = FIGHTER_ORDER[((i % n) + n) % n]!;
  return FIGHTERS[slug] ?? buildDef({ id: slug });
}

export function isPlayableSlug(id: string): boolean {
  return id in FIGHTERS;
}
