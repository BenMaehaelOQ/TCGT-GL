/**
 * Registered gear unlock ids. Ecology / fusion checks use these constants
 * instead of raw string literals.
 */
export const GEAR_UNLOCK = {
  ARCANE_IGNITION: 'arcane_ignition',
} as const;

export type GearUnlockId =
  | (typeof GEAR_UNLOCK)[keyof typeof GEAR_UNLOCK]
  | (string & {});

/** Known unlocks (for validation / docs). Unknown strings still pass through. */
export const KNOWN_GEAR_UNLOCKS: ReadonlySet<string> = new Set(
  Object.values(GEAR_UNLOCK)
);
