/**
 * Class ability JSON catalog — load once, typed spells, fail-open defs for HUD.
 */

import { parseSpell, type SpellDef } from './spellTypes';

export type MageClass =
  | 'water'
  | 'fire'
  | 'electric'
  | 'air'
  | 'death'
  | 'void';

export interface ClassDef {
  id: MageClass;
  name: string;
  ability: string;
  cost: number;
  cooldown: number;
  hotkey: string;
  color: number;
  /** Typed spell payload (parsed at load). */
  spell: SpellDef;
}

export interface ClassAbilitiesFile {
  version: number;
  classes: Record<MageClass, ClassDef>;
}

let data: ClassAbilitiesFile | null = null;

const ALL: MageClass[] = [
  'water',
  'fire',
  'electric',
  'air',
  'death',
  'void',
];

function fallbackSpell(id: MageClass): SpellDef {
  const type =
    id === 'fire'
      ? 'projectile'
      : id === 'electric'
        ? 'raincloud'
        : id === 'death'
          ? 'grave'
          : id === 'void'
            ? 'void_portal'
            : 'zone';
  return parseSpell({ element: id, type }, id);
}

/** Minimal defs when class JSON failed to load (UI + gated casts). */
function fallbackClassDef(id: MageClass): ClassDef {
  return {
    id,
    name: id,
    ability: id,
    cost: 999,
    cooldown: 99,
    hotkey: '',
    color: 0x888888,
    spell: fallbackSpell(id),
  };
}

function parseClassDef(id: MageClass, raw: Record<string, unknown>): ClassDef {
  const spellRaw =
    raw.spell && typeof raw.spell === 'object'
      ? (raw.spell as Record<string, unknown>)
      : {};
  return {
    id,
    name: typeof raw.name === 'string' ? raw.name : id,
    ability: typeof raw.ability === 'string' ? raw.ability : id,
    cost: typeof raw.cost === 'number' ? raw.cost : 999,
    cooldown: typeof raw.cooldown === 'number' ? raw.cooldown : 99,
    hotkey: typeof raw.hotkey === 'string' ? raw.hotkey : '',
    color: typeof raw.color === 'number' ? raw.color : 0x888888,
    spell: parseSpell(spellRaw, id),
  };
}

export async function loadClassAbilities(): Promise<ClassAbilitiesFile> {
  const res = await fetch('/data/classAbilities.json');
  if (!res.ok) throw new Error('classAbilities.json missing');
  const json = (await res.json()) as {
    version: number;
    classes: Record<string, Record<string, unknown>>;
  };
  const classes = {} as Record<MageClass, ClassDef>;
  for (const id of ALL) {
    const raw = json.classes?.[id];
    classes[id] = raw
      ? parseClassDef(id, raw)
      : fallbackClassDef(id);
  }
  data = { version: json.version ?? 1, classes };
  return data;
}

/** Test / offline inject with pre-parsed or raw-like defs. */
export function setClassCatalogForTests(
  file: ClassAbilitiesFile | null
): void {
  data = file;
}

export function hasClassData(): boolean {
  return data != null;
}

/**
 * Class def for combat/UI. Never throws — degraded boot gets high-cost stubs
 * so casts fail closed instead of frame-spamming errors.
 */
export function getClassDef(id: MageClass): ClassDef {
  const def = data?.classes[id];
  if (def) return def;
  return fallbackClassDef(id);
}

export function allClasses(): MageClass[] {
  return [...ALL];
}

/** True when live catalog is loaded (not just fallbacks). */
export function isCatalogLoaded(): boolean {
  return data != null;
}
