/**
 * Stable unit id contract for cross-host combat.
 * Deck summons: summon_<n>  |  Grave risen: risen_<n>
 */

export function makeSummonId(n: number): string {
  return `summon_${n}`;
}

export function makeRisenId(n: number): string {
  return `risen_${n}`;
}

export function isSummonUnitId(id: string): boolean {
  return id.startsWith('summon_');
}

export function isRisenUnitId(id: string): boolean {
  return id.startsWith('risen_');
}

/** Numeric id after prefix, or null if malformed. */
export function parseRisenNumericId(id: string): number | null {
  if (!isRisenUnitId(id)) return null;
  const n = Number(id.slice('risen_'.length));
  return Number.isFinite(n) ? n : null;
}

export function parseSummonNumericId(id: string): number | null {
  if (!isSummonUnitId(id)) return null;
  const n = Number(id.slice('summon_'.length));
  return Number.isFinite(n) ? n : null;
}
