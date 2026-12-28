/**
 * Hy5 collision contract vs visual shell.
 *
 * plant   → floors + **wall crowns** (wide parapet tops in floor group)
 * lateral → rim upright slabs (void-side thickness)
 *
 * Crowns are not on the wall body: thin slab tops missed plant ~50%. Floor
 * group + wider strip fixes jump landings without wall-top land gates.
 * Interior mask still clips wall mass that enters walkable space.
 */

export type CollisionRole = 'floor' | 'wall';

export const COLLISION_MATCHES_VISUAL = false as const;
/** Floors + crowns vs visual floors only. */
export const COLLISION_FLOORS_MATCH_VISUAL = false as const;
export const COLLISION_WALLS_MATCH_VISUAL = false as const;
