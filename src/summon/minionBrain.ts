/**
 * Pure minion brain — sit → intent. Zero Three, zero host types.
 * Table-tested; hosts only execute intents.
 * @see MINION_RUNTIME_PLAN.md
 */
import { xzDist } from '../util/chaseXZ';
import type { MinionRoleParams } from './minionRoles';
import {
  inSummonAttackRange,
  pickSummonTarget,
  type FoeSummonRef,
  type SummonChaseTarget,
  type XzY,
} from './summonPolicy';
import type {
  MinionAttackTarget,
  MinionHandleView,
  MinionIntent,
  MinionUnitRef,
} from './minionTypes';

export interface MinionSit {
  self: MinionHandleView;
  fighterFoe: XzY;
  foeUnits: readonly MinionUnitRef[];
  /** Same-owner allies (exclude self) for anti-clump. */
  allyUnits?: readonly MinionUnitRef[];
  role: MinionRoleParams;
}

/**
 * Priority (zombie / default):
 * dying → hold
 * fizzle → hold
 * spawn / anim hold → hold
 * shock stun → hold
 * scream once on first engage (role.canScream)
 * attack if in range + cd ready
 * chase preferred target
 * idle
 */
export function decideMinion(sit: MinionSit): MinionIntent {
  const { self, role } = sit;

  if (self.flags.dying) return { type: 'hold' };
  if (self.flags.fizzling) return { type: 'hold' };
  if (self.flags.spawning || self.animHold > 0) return { type: 'hold' };
  if (self.flags.shocked) return { type: 'hold' };

  const chase = pickTarget(sit);
  const dist = xzDist(self.x, self.z, chase.x, chase.z);

  // Once-per-life pack yell at mid range — skip if already in melee (hit first)
  if (
    role.canScream &&
    role.clips.scream &&
    !self.flags.hasScreamed &&
    dist <= role.engageRadius * 0.75 &&
    dist > role.attackRange * 1.35
  ) {
    return { type: 'scream' };
  }

  if (self.attackCd <= 0 && inSummonAttackRange(dist, role.attackRange)) {
    return { type: 'attack', target: chaseToAttack(chase) };
  }

  if (dist > role.stopRadius) {
    return {
      type: 'chase',
      x: chase.x,
      z: chase.z,
      targetId: chase.kind === 'summon' ? chase.id : undefined,
    };
  }

  return { type: 'idle' };
}

function pickTarget(sit: MinionSit): SummonChaseTarget {
  const { self, fighterFoe, foeUnits, role } = sit;
  if (!role.preferFoeUnits) {
    return {
      kind: 'fighter',
      x: fighterFoe.x,
      y: fighterFoe.y,
      z: fighterFoe.z,
    };
  }

  const foes: FoeSummonRef[] = foeUnits.map((u) => ({
    id: u.id,
    x: u.x,
    y: u.y,
    z: u.z,
    hp: u.hp,
    maxHp: u.maxHp,
  }));

  const allies = (sit.allyUnits ?? [])
    .filter((a) => a.id !== self.id)
    .map((a) => ({ x: a.x, y: a.y, z: a.z }));

  return pickSummonTarget(
    { x: self.x, y: self.y, z: self.z },
    { x: fighterFoe.x, y: fighterFoe.y, z: fighterFoe.z },
    foes,
    role.engageRadius,
    {
      preferWounded: role.preferWounded,
      antiClump: role.antiClump,
      allyPositions: allies,
    }
  );
}

function chaseToAttack(chase: SummonChaseTarget): MinionAttackTarget {
  if (chase.kind === 'summon') {
    return {
      kind: 'unit',
      id: chase.id,
      x: chase.x,
      y: chase.y,
      z: chase.z,
    };
  }
  return { kind: 'fighter', x: chase.x, y: chase.y, z: chase.z };
}
