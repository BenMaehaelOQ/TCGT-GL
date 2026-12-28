/**
 * Blackbody EXTRA void damage from fire *presence* only.
 *
 * Never include status burn here — CombatLoop already ticks burn DPS.
 * Old formula `burn + max(patch, near, fuel)` + re-applying burn at
 * `max(4, fireDps)` escalated every frame until instakill.
 */
export function blackbodyExtraDps(src: {
  patchAtFoe: number;
  nearFire: number;
  fuel: number;
}): number {
  return Math.max(0, src.patchAtFoe, src.nearFire, src.fuel);
}
