import { hasSummonModel } from '../summon/summonManifest';
import {
  parseManaCost,
  parseStat,
  type WavesCardData,
} from './wavesCardTypes';

/** Gameplay summon def derived from full Waves card data. */
export interface SummonDef {
  id: string;
  name: string;
  slug: string;
  cost: number;
  hp: number;
  attack: number;
  defense: number;
  type: string;
  imageUrl: string;
  flavor?: string;
  /** Full cog-works card payload for WavesCard render. */
  waves: WavesCardData;
}

/**
 * Preferred play-order seed for known demo cards.
 * **Content gate:** only entries with a GLB in summonModels.json are playable.
 * Any other catalog card with `_modelSlug` + model is appended automatically
 * (drop model → appears in hand for incremental testing).
 *
 * Full catalog lives in cardData.json; art under /images/card-images/arts/.
 * Playable fighters are NOT cards.
 */
export const DEMO_ROSTER = [
  { name: 'Acolyte', slug: 'acolyte' },
  { name: 'Imp', slug: 'imp' },
  { name: 'Air Elemental', slug: 'air_elemental' },
  { name: 'Zombie', slug: 'zombie' },
] as const;

export type DemoSlug = (typeof DEMO_ROSTER)[number]['slug'];

/** Name → model slug for the preferred demo seed. */
const DEMO_NAME_TO_SLUG: Record<string, string> = Object.fromEntries(
  DEMO_ROSTER.map((r) => [r.name, r.slug])
);

let deck: SummonDef[] | null = null;
/** Full catalog index (all cardData names), not just the demo deck. */
let byName = new Map<string, WavesCardData>();

function toSummonDef(c: WavesCardData, slug: string): SummonDef {
  const name = c.name ?? slug;
  const id = `${slug}_${c.token_id ?? name}`;
  return {
    id,
    name,
    slug,
    cost: parseManaCost(c),
    hp: parseStat(c.hp?.value, 5),
    attack: parseStat(c.stats?.attack, 2),
    defense: parseStat(c.stats?.defense, 2),
    type: c.type ?? 'Creature',
    imageUrl: c.image ?? '',
    flavor: c.flavorText,
    waves: c,
  };
}

function slugForCard(card: WavesCardData, fallbackName: string): string {
  if (card._modelSlug) return card._modelSlug;
  return (
    DEMO_NAME_TO_SLUG[fallbackName] ||
    fallbackName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
  );
}

export async function loadDemoDeck(): Promise<SummonDef[]> {
  if (deck) return deck;
  const res = await fetch('/data/cardData.json');
  if (!res.ok) throw new Error('Failed to load cardData.json');
  const raw = (await res.json()) as WavesCardData[];

  byName = new Map();
  const byCardName = new Map<string, WavesCardData>();

  for (const c of raw) {
    const name = c.name;
    if (!name) continue;
    byName.set(name.toLowerCase(), c);
    // First occurrence wins if duplicates ever appear
    if (!byCardName.has(name)) byCardName.set(name, c);
  }

  const defs: SummonDef[] = [];
  const seenSlug = new Set<string>();

  // 1) Preferred roster order — skip if model not shipped yet (content gate)
  for (const row of DEMO_ROSTER) {
    const card = byCardName.get(row.name);
    if (!card) {
      throw new Error(
        `Demo deck incomplete: missing card for slug "${row.slug}" (${row.name}) in cardData.json`
      );
    }
    const slug = slugForCard(card, row.name);
    if (!hasSummonModel(slug)) continue;
    defs.push(toSummonDef(card, slug));
    seenSlug.add(slug);
  }

  // 2) Any other catalog card with a finished GLB (incremental meshy pipeline)
  for (const [name, card] of byCardName) {
    const slug = slugForCard(card, name);
    if (seenSlug.has(slug)) continue;
    if (!hasSummonModel(slug)) continue;
    defs.push(toSummonDef(card, slug));
    seenSlug.add(slug);
  }

  if (!defs.length) {
    throw new Error(
      'No playable summons — add rows to public/data/summonModels.json (and GLBs)'
    );
  }

  deck = defs;
  return deck;
}

/** Reset cache (tests). */
export function clearDemoDeckCache(): void {
  deck = null;
  byName = new Map();
}

export function getDemoDeck(): SummonDef[] {
  if (!deck) throw new Error('Demo deck not loaded');
  return deck;
}

/** True when `slug` is on the preferred demo seed list (not the full model gate). */
export function isDemoSummonSlug(slug: string): boolean {
  return DEMO_ROSTER.some((r) => r.slug === slug);
}

/** True when a GLB exists in summonModels (content gate for playable summons). */
export function isPlayableSummonSlug(slug: string): boolean {
  return hasSummonModel(slug);
}

/** Lookup any catalog card by name (after loadDemoDeck). */
export function lookupWavesCard(name: string): WavesCardData | null {
  return byName.get(name.toLowerCase()) ?? null;
}

export function cardNameToSlug(name: string): string {
  return (
    DEMO_NAME_TO_SLUG[name] ||
    name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
  );
}
