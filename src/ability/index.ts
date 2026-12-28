/**
 * Ability package — catalog, loadout, runtime, types, ClassAbilitySystem.
 * Canonical import path: `src/ability/*` (field façades deleted v0.11.42).
 */
export {
  loadClassAbilities,
  hasClassData,
  getClassDef,
  allClasses,
  isCatalogLoaded,
  setClassCatalogForTests,
  type MageClass,
  type ClassDef,
  type ClassAbilitiesFile,
} from './AbilityCatalog';
export {
  AbilityLoadout,
  type ChannelOpts,
  type ChannelState,
} from './AbilityLoadout';
export { AbilityRuntime } from './AbilityRuntime';
export type {
  AbilitySlot,
  CasterRole,
  AbilityCallbacks,
  AbilityGearMods,
  ActiveZoneKind,
  ActiveZone,
  Fireball,
  Raincloud,
  GraveStone,
  RisenPill,
  SteamWisp,
} from './abilityTypes';
export {
  makeDisc,
  makePoolRimWall,
  makeHelix,
  makeVortexCone,
  promoteTornadoUserData,
  findHelixSpin,
  disposeObject,
} from './abilityVisuals';
export type {
  SpellCastMode,
  SpellSystemId,
  SpellElement,
  SpellDef,
  WaterPoolSpell,
  TornadoSpell,
  FireballSpell,
  RaincloudSpell,
  GraveSpell,
  VoidPortalSpell,
} from './spellTypes';
export {
  channelSeconds,
  graveCountFromFrac,
  raincloudStrikesFromFrac,
  channelManaCost,
  parseSpell,
  DEFAULT_SPELL_PROPS,
  resolveSpellPropUrl,
} from './spellTypes';
export { ClassAbilitySystem } from './ClassAbilitySystem';
