/**
 * Fireball damage curve + gear arcane+fire unlock label.
 * Pair ecology lives in interplay/* (INTERPLAY_SPEC) — not here.
 */

export type FieldElement =
  | 'water'
  | 'fire'
  | 'electric'
  | 'air'
  | 'death'
  | 'arcane';

/**
 * Fireball HP damage from hold fraction (0–1).
 * Curve: 5 base → ~12.5 mid → 20 full charge.
 */
export function fireballDamage(frac: number): number {
  const f = Math.max(0, Math.min(1, frac));
  if (f >= 1) return 20;
  if (f > 0.5) return 5 + (f - 0.5) * 20; // 5 → 15 approaching full
  return 5 + f * 10; // 5 → 10
}

/** Gear-only: arcane ritual + fire patch → Rune Ember label. */
export function arcaneFireLabel(): string {
  return 'Rune Ember!';
}

/** True when a world position sits inside zones of a given kind. */
export function isInsideElementZones(
  pos: { x: number; z: number },
  zones: ReadonlyArray<{
    kind: string;
    pos: { x: number; z: number };
    radius: number;
  }>,
  kind: FieldElement
): boolean {
  for (const z of zones) {
    if (z.kind !== kind) continue;
    const dx = pos.x - z.pos.x;
    const dz = pos.z - z.pos.z;
    if (Math.hypot(dx, dz) <= z.radius) return true;
  }
  return false;
}
