/**
 * Relic equip slots — body mannequin used by char-select armory.
 */

export const GEAR_SLOTS = ['head', 'torso', 'pants', 'shoes'] as const;
export type GearSlot = (typeof GEAR_SLOTS)[number];

/** One equipped relic id per body slot (null = bare). */
export type GearEquipMap = Record<GearSlot, string | null>;

export const GEAR_SLOT_LABEL: Record<GearSlot, string> = {
  head: 'Headgear',
  torso: 'Torsowear',
  pants: 'Pants',
  shoes: 'Shoes',
};

/** Short label for dense UI. */
export const GEAR_SLOT_SHORT: Record<GearSlot, string> = {
  head: 'Head',
  torso: 'Torso',
  pants: 'Pants',
  shoes: 'Shoes',
};

export function emptyGearEquip(): GearEquipMap {
  return { head: null, torso: null, pants: null, shoes: null };
}

export function isGearSlot(v: string): v is GearSlot {
  return (GEAR_SLOTS as readonly string[]).includes(v);
}

export function cloneGearEquip(m: GearEquipMap): GearEquipMap {
  return {
    head: m.head,
    torso: m.torso,
    pants: m.pants,
    shoes: m.shoes,
  };
}

/** First non-null equipped id (for legacy single-id call sites). */
export function primaryGearId(m: GearEquipMap): string | null {
  for (const s of GEAR_SLOTS) {
    if (m[s]) return m[s];
  }
  return null;
}

export function equipMapSummary(
  m: GearEquipMap,
  nameOf: (id: string) => string | undefined
): string {
  const names: string[] = [];
  for (const s of GEAR_SLOTS) {
    const id = m[s];
    if (!id) continue;
    names.push(nameOf(id) ?? id);
  }
  return names.length ? names.join(' · ') : 'no gear';
}
