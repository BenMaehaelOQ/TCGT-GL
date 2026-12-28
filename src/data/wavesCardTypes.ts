/**
 * ARCH-016: card data types + pure parsers — no UI / DOM.
 * WavesCard (ui) re-exports these for render; deck imports only from here.
 */

export interface StatOrb {
  value: string;
  color: string;
  textColor?: string;
}

export interface WavesCardData {
  name: string;
  subtitle?: string;
  moveName?: string;
  level?: string | number;
  image?: string;
  type?: string;
  stats?: { attack?: string | number; defense?: string | number } | null;
  flavorText?: string;
  artist?: string;
  rarity?: string;
  hp?: StatOrb;
  manaCost?: StatOrb | StatOrb[];
  crit?: StatOrb;
  // Theme is free-form CSS bag consumed by WavesCard render.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  theme?: Record<string, any>;
  token_id?: number;
  /** Summon model slug for game systems */
  _modelSlug?: string;
}

export function parseManaCost(card: WavesCardData): number {
  const m = card.manaCost;
  if (!m) return 2;
  const one = Array.isArray(m) ? m[0] : m;
  const n = parseInt(one?.value ?? '2', 10);
  return Number.isFinite(n) ? n : 2;
}

export function parseStat(
  v: string | number | undefined,
  fallback: number
): number {
  const n = typeof v === 'number' ? v : parseInt(String(v ?? ''), 10);
  return Number.isFinite(n) ? n : fallback;
}
