/**
 * Brain stagger (D3) — far units re-decide every N frames; near always decide.
 * Hosts keep lastIntent and re-execute chase/hold when skipped.
 */

/** FNV-ish stable hash for unit id → phase offset. */
export function hashUnitId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export interface StaggerOpts {
  /** Distance to primary foe (fighter). Beyond this → stagger eligible. */
  farDist: number;
  /** Re-decide every this many frames when far (default 3). */
  period: number;
  frame: number;
  distToFighter: number;
  unitId: string;
}

/**
 * True when this unit should run full decideMinion this frame.
 * Close units always decide; far units on staggered phase.
 */
export function shouldDecideBrain(opts: StaggerOpts): boolean {
  if (opts.distToFighter <= opts.farDist) return true;
  const period = Math.max(1, opts.period | 0);
  const phase = hashUnitId(opts.unitId) % period;
  return opts.frame % period === phase;
}
