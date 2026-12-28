/**
 * Multi-slot gear loadout (head / torso / pants / shoes).
 * Mods merge across equipped pieces; unlocks union; mults multiply.
 */

import type { GearUnlockId } from './gearUnlocks';
import {
  emptyGearEquip,
  GEAR_SLOTS,
  type GearEquipMap,
  type GearSlot,
} from './gearSlots';

export type { GearEquipMap, GearSlot } from './gearSlots';
export {
  emptyGearEquip,
  GEAR_SLOTS,
  GEAR_SLOT_LABEL,
  GEAR_SLOT_SHORT,
  isGearSlot,
  cloneGearEquip,
  primaryGearId,
  equipMapSummary,
} from './gearSlots';

export interface GearItem {
  id: string;
  name: string;
  bonusText: string;
  /** Body slot this relic equips into. Defaults to torso if omitted. */
  slot?: GearSlot;
  /**
   * Whether the player has collected this relic.
   * Omitted / true = owned and shown in slot pickers.
   */
  owned?: boolean;
  /**
   * Extensible numeric modifiers (e.g. ritualRadiusMult: 1.15).
   * Preferred over top-level legacy scalar fields.
   */
  mods?: Record<string, number>;
  /** One or more unlock interaction ids. */
  unlocks?: string[];
  /** @deprecated use mods.ritualRadiusMult */
  ritualRadiusMult?: number;
  /** @deprecated use mods.poolDurationMult */
  poolDurationMult?: number;
  /** @deprecated use mods.tornadoRadiusMult */
  tornadoRadiusMult?: number;
  /** @deprecated use unlocks[] */
  unlockInteraction?: string;
  /** Optional future relic mesh (not yet rendered). */
  modelUrl?: string;
}

export interface GearFile {
  version: number;
  gear: GearItem[];
}

export interface GearMods {
  ritualRadiusMult: number;
  poolDurationMult: number;
  tornadoRadiusMult: number;
  /** Full numeric mod map (includes known keys). */
  mults: Readonly<Record<string, number>>;
  unlocks: ReadonlySet<string>;
  hasUnlock(id: GearUnlockId | string): boolean;
  /** Read any mult with default 1. */
  getMult(key: string, fallback?: number): number;
}

function emptyMods(): GearMods {
  const mults: Record<string, number> = {};
  return {
    ritualRadiusMult: 1,
    poolDurationMult: 1,
    tornadoRadiusMult: 1,
    mults,
    unlocks: new Set(),
    hasUnlock: () => false,
    getMult: (_k, fallback = 1) => fallback,
  };
}

/** Normalize legacy fields + mods bag into GearMods. */
export function buildGearMods(g: GearItem | null): GearMods {
  if (!g) return emptyMods();
  const mults: Record<string, number> = { ...(g.mods ?? {}) };
  if (g.ritualRadiusMult != null) mults.ritualRadiusMult = g.ritualRadiusMult;
  if (g.poolDurationMult != null) mults.poolDurationMult = g.poolDurationMult;
  if (g.tornadoRadiusMult != null) mults.tornadoRadiusMult = g.tornadoRadiusMult;

  const unlocks = new Set<string>();
  if (g.unlocks) for (const u of g.unlocks) unlocks.add(u);
  if (g.unlockInteraction) unlocks.add(g.unlockInteraction);

  const ritualRadiusMult = mults.ritualRadiusMult ?? 1;
  const poolDurationMult = mults.poolDurationMult ?? 1;
  const tornadoRadiusMult = mults.tornadoRadiusMult ?? 1;

  return {
    ritualRadiusMult,
    poolDurationMult,
    tornadoRadiusMult,
    mults,
    unlocks,
    hasUnlock: (id) => unlocks.has(id),
    getMult: (key, fallback = 1) => mults[key] ?? fallback,
  };
}

/** Merge mods from several equipped pieces (mults multiply, unlocks union). */
export function mergeGearMods(items: readonly (GearItem | null)[]): GearMods {
  const present = items.filter((g): g is GearItem => g != null);
  if (present.length === 0) return emptyMods();
  if (present.length === 1) return buildGearMods(present[0]!);

  const mults: Record<string, number> = {};
  const unlocks = new Set<string>();
  for (const g of present) {
    const m = buildGearMods(g);
    for (const [k, v] of Object.entries(m.mults)) {
      mults[k] = (mults[k] ?? 1) * v;
    }
    for (const u of m.unlocks) unlocks.add(u);
  }
  return {
    ritualRadiusMult: mults.ritualRadiusMult ?? 1,
    poolDurationMult: mults.poolDurationMult ?? 1,
    tornadoRadiusMult: mults.tornadoRadiusMult ?? 1,
    mults,
    unlocks,
    hasUnlock: (id) => unlocks.has(id),
    getMult: (key, fallback = 1) => mults[key] ?? fallback,
  };
}

export function itemSlot(g: GearItem): GearSlot {
  return g.slot ?? 'torso';
}

export function isOwned(g: GearItem): boolean {
  return g.owned !== false;
}

export class GearLoadout {
  private items: GearItem[] = [];
  private equipped: GearEquipMap = emptyGearEquip();

  async load(url = '/data/gear.json'): Promise<void> {
    const res = await fetch(url);
    if (!res.ok) throw new Error('gear.json missing');
    const data = (await res.json()) as GearFile;
    this.items = data.gear ?? [];
    this.equipped = emptyGearEquip();
  }

  /** Load from in-memory list (tests). */
  loadItems(items: GearItem[]): void {
    this.items = items.slice();
    this.equipped = emptyGearEquip();
  }

  get list(): readonly GearItem[] {
    return this.items;
  }

  get equipMap(): GearEquipMap {
    return { ...this.equipped };
  }

  /** Items owned by the player for a given slot (picker list). */
  collectedForSlot(slot: GearSlot): GearItem[] {
    return this.items.filter((g) => isOwned(g) && itemSlot(g) === slot);
  }

  findById(id: string): GearItem | null {
    return this.items.find((g) => g.id === id) ?? null;
  }

  /** Piece in a body slot, or null when bare. */
  itemIn(slot: GearSlot): GearItem | null {
    const id = this.equipped[slot];
    if (!id) return null;
    return this.findById(id);
  }

  /**
   * Primary equipped piece for single-mesh visuals / legacy callers.
   * Prefers a piece with modelUrl, else first filled slot.
   */
  get active(): GearItem | null {
    let fallback: GearItem | null = null;
    for (const s of GEAR_SLOTS) {
      const g = this.itemIn(s);
      if (!g) continue;
      if (!fallback) fallback = g;
      if (g.modelUrl) return g;
    }
    return fallback;
  }

  get activeId(): string | null {
    return this.active?.id ?? null;
  }

  /** Equip into the item's own slot, or clear all when null. */
  equip(id: string | null): void {
    if (id == null || id === '' || id === 'none') {
      this.equipped = emptyGearEquip();
      return;
    }
    const g = this.findById(id);
    if (!g) return;
    this.equipped[itemSlot(g)] = id;
  }

  /** Equip / clear a single body slot. */
  equipSlot(slot: GearSlot, id: string | null): void {
    if (id == null || id === '' || id === 'none') {
      this.equipped[slot] = null;
      return;
    }
    const g = this.findById(id);
    if (!g || itemSlot(g) !== slot) {
      this.equipped[slot] = null;
      return;
    }
    this.equipped[slot] = id;
  }

  /** Apply a full equip map (char-select → match). */
  equipMapSet(map: GearEquipMap): void {
    this.equipped = emptyGearEquip();
    for (const s of GEAR_SLOTS) {
      const id = map[s];
      if (!id) continue;
      const g = this.findById(id);
      if (g && itemSlot(g) === s) this.equipped[s] = id;
    }
  }

  /** Equip by list index into that item's slot, or clear all when -1. */
  equipIndex(i: number): void {
    if (i < 0 || i >= this.items.length) {
      this.equipped = emptyGearEquip();
      return;
    }
    const g = this.items[i]!;
    this.equipped[itemSlot(g)] = g.id;
  }

  mods(): GearMods {
    return mergeGearMods(GEAR_SLOTS.map((s) => this.itemIn(s)));
  }
}
