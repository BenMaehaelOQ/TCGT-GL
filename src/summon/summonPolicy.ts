/**
 * Pure summon combat policy — target pick, ranges, damage.
 * SummonSystem owns instances; this owns the numbers/rules.
 * Shared by minionBrain (prefer wounded) and legacy call sites.
 */
import { FEEL } from '../data/feel';
import { xzDist } from '../util/chaseXZ';

export type SummonOwner = 'player' | 'enemy';

export interface XzY {
  x: number;
  y: number;
  z: number;
}

export interface FoeSummonRef extends XzY {
  id: string;
  /** Optional — used when preferWounded is set. */
  hp?: number;
  maxHp?: number;
}

/** Who/where a summon chases and may strike. */
export type SummonChaseTarget =
  | ({ kind: 'fighter' } & XzY)
  | ({ kind: 'summon'; id: string } & XzY);

export interface PickSummonTargetOpts {
  /**
   * Among foes in engage band, prefer lowest HP fraction (zombie finish).
   * Ties break by distance (nearest).
   */
  preferWounded?: boolean;
  /**
   * Penalize foes that already have many allies nearby (anti-clump).
   * Ally positions should exclude self.
   */
  antiClump?: boolean;
  allyPositions?: readonly XzY[];
  /** Radius for counting allies on a foe (default 2.6). */
  crowdRadius?: number;
}

function allyCrowd(
  foe: XzY,
  allies: readonly XzY[],
  radius: number
): number {
  let n = 0;
  for (const a of allies) {
    if (xzDist(a.x, a.z, foe.x, foe.z) <= radius) n += 1;
  }
  return n;
}

/**
 * Prefer opposing summon inside engage radius; else rival body.
 * Optional wounded bias + anti-clump for pack tactics.
 */
export function pickSummonTarget(
  self: XzY,
  rival: XzY,
  foeSummons: readonly FoeSummonRef[],
  engageRadius: number = FEEL.summonEngageRadius,
  opts?: PickSummonTargetOpts
): SummonChaseTarget {
  const preferWounded = opts?.preferWounded === true;
  const antiClump = opts?.antiClump === true;
  const allies = opts?.allyPositions ?? [];
  const crowdR = opts?.crowdRadius ?? 2.6;

  let best: FoeSummonRef | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const f of foeSummons) {
    const d = xzDist(self.x, self.z, f.x, f.z);
    if (d > engageRadius) continue;

    const crowd = antiClump ? allyCrowd(f, allies, crowdR) : 0;
    let score: number;
    if (preferWounded) {
      const maxHp = f.maxHp != null && f.maxHp > 0 ? f.maxHp : 1;
      const hp = f.hp != null ? f.hp : maxHp;
      const frac = Math.max(0, hp) / maxHp;
      // Lower wound + less crowded + closer
      score = frac * 10 + crowd * 2.5 + d * 0.05;
    } else {
      score = d + crowd * 3;
    }

    if (score < bestScore - 1e-9) {
      best = f;
      bestScore = score;
    }
  }
  if (best) {
    return {
      kind: 'summon',
      id: best.id,
      x: best.x,
      y: best.y,
      z: best.z,
    };
  }
  return { kind: 'fighter', x: rival.x, y: rival.y, z: rival.z };
}

export function inSummonAttackRange(
  dist: number,
  range: number = FEEL.summonAttackRange
): boolean {
  return dist <= range;
}

/** Raw damage before CombatLoop HP mult (fighters) or direct HP (summons). */
export function summonRawDamage(cardAttack: number): number {
  return Math.max(
    FEEL.summonAttackMin,
    cardAttack * FEEL.summonAttackScale
  );
}

export function foeOwner(owner: SummonOwner): SummonOwner {
  return owner === 'player' ? 'enemy' : 'player';
}
