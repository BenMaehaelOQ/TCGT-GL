/**
 * Water pool rim wall — solid annulus players jump over/into,
 * blocks low projectiles (fireballs, bolts).
 * Pure math; no scene graph.
 */

export const POOL_WALL_INNER_FRAC = 0.85;
/** World height of the rim wall (jumpable with normal jump). */
export const POOL_WALL_HEIGHT = 0.95;
/** Projectiles above this clearance clear the rim. */
export const POOL_WALL_PROJECTILE_CLEAR = 1.05;

export interface PoolWall {
  x: number;
  z: number;
  /** Floor Y under the pool. */
  y: number;
  radius: number;
  innerFrac?: number;
  wallHeight?: number;
}

function circleCrossings(
  ax: number,
  az: number,
  dax: number,
  daz: number,
  radius: number
): number[] {
  const a = dax * dax + daz * daz;
  const b = 2 * (ax * dax + az * daz);
  const c = ax * ax + az * az - radius * radius;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return [];
  if (a < 1e-10) {
    const d = Math.hypot(ax, az);
    return Math.abs(d - radius) < 1e-4 ? [0, 1] : [];
  }
  const sq = Math.sqrt(disc);
  return [(-b - sq) / (2 * a), (-b + sq) / (2 * a)].filter(
    (t) => t >= -1e-6 && t <= 1 + 1e-6
  );
}

function distAt(
  ax: number,
  az: number,
  dax: number,
  daz: number,
  t: number
): number {
  return Math.hypot(ax + dax * t, az + daz * t);
}

/**
 * Horizontal segment intersects the pool rim band (annulus),
 * ignoring height — caller gates projectile height separately.
 */
export function segmentIntersectsPoolWall(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  wall: PoolWall
): boolean {
  const innerFrac = wall.innerFrac ?? POOL_WALL_INNER_FRAC;
  const innerR = wall.radius * innerFrac;
  const outerR = wall.radius;

  const ax = fromX - wall.x;
  const az = fromZ - wall.z;
  const bx = toX - wall.x;
  const bz = toZ - wall.z;
  const dax = bx - ax;
  const daz = bz - az;

  const distA = Math.hypot(ax, az);
  const distB = Math.hypot(bx, bz);
  if (distA >= innerR && distA <= outerR) return true;
  if (distB >= innerR && distB <= outerR) return true;

  const samples = new Set<number>([0, 1, 0.25, 0.5, 0.75]);
  for (const t of circleCrossings(ax, az, dax, daz, innerR)) samples.add(t);
  for (const t of circleCrossings(ax, az, dax, daz, outerR)) samples.add(t);

  for (const t of samples) {
    const d = distAt(ax, az, dax, daz, t);
    if (d >= innerR && d <= outerR) return true;
  }
  return false;
}

/** True if a projectile point is low enough to hit the rim. */
export function projectileHitsPoolWallHeight(
  projectileY: number,
  wall: PoolWall
): boolean {
  const h = wall.wallHeight ?? POOL_WALL_HEIGHT;
  const clear = wall.y + Math.max(h, POOL_WALL_PROJECTILE_CLEAR);
  return projectileY <= clear;
}

/**
 * Segment + height gate for fireballs / bolts.
 */
export function projectileBlockedByPoolWall(
  from: { x: number; y: number; z: number },
  to: { x: number; y: number; z: number },
  wall: PoolWall
): boolean {
  const midY = (from.y + to.y) * 0.5;
  if (
    !projectileHitsPoolWallHeight(from.y, wall) &&
    !projectileHitsPoolWallHeight(to.y, wall) &&
    !projectileHitsPoolWallHeight(midY, wall)
  ) {
    return false;
  }
  return segmentIntersectsPoolWall(from.x, from.z, to.x, to.z, wall);
}

export function projectileBlockedByAnyPoolWall(
  from: { x: number; y: number; z: number },
  to: { x: number; y: number; z: number },
  walls: readonly PoolWall[]
): boolean {
  return firstBlockingPoolWall(from, to, walls) != null;
}

/** First wall that blocks this segment, or null. */
export function firstBlockingPoolWall(
  from: { x: number; y: number; z: number },
  to: { x: number; y: number; z: number },
  walls: readonly PoolWall[]
): PoolWall | null {
  for (const w of walls) {
    if (projectileBlockedByPoolWall(from, to, w)) return w;
  }
  return null;
}

/**
 * Project a point onto the outer rim of a pool (XZ), keep Y.
 * Used so fire patches spawn on the wall face, not inside the bowl.
 */
export function projectOntoOuterRim(
  x: number,
  y: number,
  z: number,
  wall: PoolWall
): { x: number; y: number; z: number } {
  const dx = x - wall.x;
  const dz = z - wall.z;
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-6) {
    return { x: wall.x + wall.radius, y, z: wall.z };
  }
  const s = wall.radius / dist;
  return { x: wall.x + dx * s, y, z: wall.z + dz * s };
}

/**
 * If actor feet are in the rim band and not above the wall, push to nearest
 * side of the annulus (out or in). Airborne above wall height passes free.
 */
export function resolveActorAgainstPoolWalls(
  x: number,
  y: number,
  z: number,
  walls: readonly PoolWall[],
  bodyRadius = 0.35
): { x: number; z: number; blocked: boolean } {
  let cx = x;
  let cz = z;
  let blocked = false;

  for (const wall of walls) {
    const h = wall.wallHeight ?? POOL_WALL_HEIGHT;
    // Clear the wall in air
    if (y >= wall.y + h - 0.05) continue;

    const innerFrac = wall.innerFrac ?? POOL_WALL_INNER_FRAC;
    const innerR = Math.max(0, wall.radius * innerFrac - bodyRadius * 0.15);
    const outerR = wall.radius + bodyRadius;

    const dx = cx - wall.x;
    const dz = cz - wall.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1e-6) continue;

    // Inside slow bowl — free
    if (dist < innerR) continue;
    // Outside pool — free
    if (dist > outerR) continue;

    // In the solid rim band — push to nearer edge
    blocked = true;
    const mid = (innerR + outerR) * 0.5;
    const targetR = dist < mid ? innerR * 0.98 : outerR * 1.02;
    const s = targetR / dist;
    cx = wall.x + dx * s;
    cz = wall.z + dz * s;
  }

  return { x: cx, z: cz, blocked };
}
