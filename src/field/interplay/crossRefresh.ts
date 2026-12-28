/**
 * Cross duration refresh — rising-edge only.
 *
 * On fuse START (first detect / first tag), floor parent+product TTL so the
 * combo isn't clipped by a 0.5s residual. While the fuse stays active, do
 * NOT re-floor every frame — that made death+air(+fire) immortal.
 */
import type { ActiveZone } from '../../ability/abilityTypes';
import { INTERPLAY } from './balance';

/** Floor remaining TTL on a zone (no-op if missing). */
export function refreshZoneTtl(
  z: ActiveZone | null | undefined,
  minSec: number = INTERPLAY.crossRefreshSec
): void {
  if (!z) return;
  z.ttl = Math.max(z.ttl, minSec);
}

/** Refresh several zones to the same floor. */
export function refreshZonesTtl(
  zones: Array<ActiveZone | null | undefined>,
  minSec: number = INTERPLAY.crossRefreshSec
): void {
  for (const z of zones) refreshZoneTtl(z, minSec);
}

/**
 * Player body reference (~1.7m tall after normalizeAndGround).
 * Cross volumes should read vs this, not abstract units.
 */
export const PLAYER_HEIGHT_M = 1.7;

/** Approximate body half-width for "can I stand in this". */
export const PLAYER_RADIUS_M = 0.4;
