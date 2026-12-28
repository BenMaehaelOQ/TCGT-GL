/**
 * ARCH-018: field entity ownership (not CombatantId — caster identity for lists).
 */
export type FieldOwner = 'player' | 'rival';

/** Shared zone id allocator — both casters draw from one counter (no collide). */
let nextFieldEntityId = 1;

export function allocFieldId(): number {
  return nextFieldEntityId++;
}

/** Tests only. */
export function resetFieldIdCounter(n = 1): void {
  nextFieldEntityId = n;
}
