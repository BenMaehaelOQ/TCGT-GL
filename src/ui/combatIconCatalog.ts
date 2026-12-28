/**
 * Combat status / buff / debuff / lift icon catalog (v1).
 *
 * Glyphs are always available; `url` points at placeholder SVGs under
 * `public/images/combat-icons/` until fal (or hand art) replaces them.
 * See `scripts/generate-combat-icons-fal.mjs`.
 */

export type CombatIconId =
  | 'haste'
  | 'slow'
  | 'burn'
  | 'curse'
  | 'lift'
  | 'lift2x'
  | 'ward'
  | 'stun'
  | 'sprint'
  | 'air';

export interface CombatIconEntry {
  id: CombatIconId;
  label: string;
  /** Emoji or short text when image missing / still loading. */
  glyph: string;
  /** Public path to SVG/PNG under `/images/combat-icons/`. */
  url?: string;
}

const ICON_DIR = '/images/combat-icons';

function entry(
  id: CombatIconId,
  label: string,
  glyph: string,
  /** Prefer fal PNG; SVG remains on disk as fallback path if needed. */
  file?: string
): CombatIconEntry {
  return {
    id,
    label,
    glyph,
    url: file ? `${ICON_DIR}/${file}` : undefined,
  };
}

/**
 * v1 catalog — keyed by stable id.
 * Prefer fal-generated PNGs; SVGs remain under the same dir as offline fallbacks.
 */
export const COMBAT_ICON_CATALOG: Readonly<
  Record<CombatIconId, CombatIconEntry>
> = {
  haste: entry('haste', 'Haste', '⚡', 'haste.png'),
  slow: entry('slow', 'Slow', '≪', 'slow.png'),
  burn: entry('burn', 'Burn', '🔥', 'burn.png'),
  curse: entry('curse', 'Curse', '☠', 'curse.png'),
  lift: entry('lift', 'Lift', '↑', 'lift.png'),
  lift2x: entry('lift2x', 'Lift ×2', '⇈', 'lift2x.png'),
  ward: entry('ward', 'Ward', '⛨', 'ward.png'),
  stun: entry('stun', 'Stun', '✺', 'stun.png'),
  sprint: entry('sprint', 'Sprint', '💨', 'sprint.png'),
  air: entry('air', 'Air', '🌪', 'air.png'),
} as const;

export const COMBAT_ICON_IDS: readonly CombatIconId[] = Object.keys(
  COMBAT_ICON_CATALOG
) as CombatIconId[];

export function isCombatIconId(id: string): id is CombatIconId {
  return Object.prototype.hasOwnProperty.call(COMBAT_ICON_CATALOG, id);
}

/** Lookup; returns undefined for unknown ids. */
export function getCombatIcon(id: string): CombatIconEntry | undefined {
  if (!isCombatIconId(id)) return undefined;
  return COMBAT_ICON_CATALOG[id];
}

/** Glyph fallback (empty string if unknown). */
export function combatIconGlyph(id: string): string {
  return getCombatIcon(id)?.glyph ?? '';
}

/** Image url if cataloged; undefined if unknown or glyph-only. */
export function combatIconUrl(id: string): string | undefined {
  return getCombatIcon(id)?.url;
}

/** All entries as a stable ordered list (catalog key order). */
export function listCombatIcons(): CombatIconEntry[] {
  return COMBAT_ICON_IDS.map((id) => COMBAT_ICON_CATALOG[id]);
}
