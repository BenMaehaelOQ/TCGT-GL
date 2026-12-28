/**
 * Structured combat outcomes from rival AI.
 *
 * Melee HP uses shared MELEE.hpChip (player parity) via MeleeSystem.
 * Class ability damage/mana go through ClassAbilitySystem + callbacks — not events.
 */

export type CombatEvent =
  | { type: 'enemy_melee' }
  | { type: 'enemy_cleave'; range: number; halfCone: number; damage: number }
  | { type: 'enemy_cast'; label: string };
