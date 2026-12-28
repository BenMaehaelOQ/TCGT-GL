import type { AbilitySlot } from '../ability/abilityTypes';

/**
 * Typed gameplay intents — router maps KeyboardEvent → intent → host.
 * Model pick is char-select only (no mid-match load_fighter).
 */
export type GameIntent =
  | { type: 'pause_toggle' }
  | { type: 'escape_pointer' }
  | { type: 'cast_begin'; slot: AbilitySlot }
  | { type: 'cast_release'; slot: AbilitySlot }
  | { type: 'ward_begin' }
  | { type: 'ward_release' }
  | { type: 'ritual'; slot: number }
  | { type: 'melee' }
  | { type: 'soft_reset' }
  | { type: 'force_new_match' }
  | { type: 'rebuild_dungeon_random' }
  | { type: 'test_drain_player' }
  | { type: 'test_drain_enemy' };
