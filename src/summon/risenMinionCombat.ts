/**
 * Risen host execute helpers — chase/attack.
 * Path via minionPathChase (shared with deck). Grave owns lifecycle only.
 */
import type { RisenPill } from '../ability/abilityTypes';
import type { DungeonMap } from '../world/dungeonTypes';
import {
  attackAnimHoldSeconds,
  faceToward,
  unitTargetId,
} from './minionExecute';
import {
  emptyMinionPathState,
  stepMinionPathChase,
  type MinionPathState,
} from './minionPathChase';
import type { MinionAttackTarget } from './minionTypes';

function ensurePath(r: RisenPill): MinionPathState {
  if (!r.path) r.path = emptyMinionPathState();
  return r.path as MinionPathState;
}

export function executeRisenChase(
  r: RisenPill,
  tx: number,
  tz: number,
  moveSpeed: number,
  stopRadius: number,
  dt: number,
  floorY: (x: number, z: number) => number | null,
  opts?: {
    dungeon?: DungeonMap | null;
    slide?: (
      x: number,
      z: number,
      dx: number,
      dz: number
    ) => { x: number; z: number };
  }
): void {
  if (r.animHold > 0) {
    const floor = floorY(r.pos.x, r.pos.z) ?? r.pos.y;
    r.pos.y = floor;
    r.mesh.position.set(r.pos.x, floor, r.pos.z);
    return;
  }

  const path = ensurePath(r);
  const stepped = stepMinionPathChase({
    x: r.pos.x,
    z: r.pos.z,
    y: r.pos.y,
    goalX: tx,
    goalZ: tz,
    moveSpeed,
    stopRadius,
    dt,
    dungeon: opts?.dungeon ?? null,
    path,
  });

  if (stepped.arrived) {
    const floor = floorY(r.pos.x, r.pos.z) ?? r.pos.y;
    r.pos.y = floor;
    r.mesh.position.set(r.pos.x, floor, r.pos.z);
    r.mesh.rotation.y = stepped.facing;
    r.setLoco?.(false);
    return;
  }

  const dx = stepped.x - r.pos.x;
  const dz = stepped.z - r.pos.z;
  if (opts?.slide) {
    const slid = opts.slide(r.pos.x, r.pos.z, dx, dz);
    r.pos.x = slid.x;
    r.pos.z = slid.z;
  } else {
    r.pos.x = stepped.x;
    r.pos.z = stepped.z;
  }
  const floor = floorY(r.pos.x, r.pos.z) ?? r.pos.y;
  r.pos.y = floor;
  r.mesh.position.set(r.pos.x, floor, r.pos.z);
  r.mesh.rotation.y = stepped.facing;
  r.setLoco?.(stepped.moving);
}

export interface RisenAttackPorts {
  tryDamageUnit: (id: string, damage: number) => boolean;
  damageFoeFighter: (damage: number) => void;
  onShockMelee?: () => void;
}

export function executeRisenAttack(
  r: RisenPill,
  target: MinionAttackTarget | { kind: string; id?: string; x: number; y: number; z: number },
  attackCd: number,
  ports: RisenAttackPorts
): void {
  r.attackCd = attackCd;
  r.mesh.rotation.y = faceToward(r.pos.x, r.pos.z, target.x, target.z);

  if (r.hasClip?.('Attack') && r.playClip) {
    r.playClip('Attack', { oneShot: true, blend: 0.08 });
    const hold = r.clipDuration?.('Attack') ?? 0;
    r.animHold = Math.max(r.animHold, attackAnimHoldSeconds(hold));
  }

  if (target.kind === 'unit' && 'id' in target && target.id) {
    const unitId = unitTargetId({
      kind: 'unit',
      id: target.id,
      x: target.x,
      y: target.y,
      z: target.z,
    });
    if (unitId) {
      ports.tryDamageUnit(unitId, r.attackDmg);
      return;
    }
  }

  ports.damageFoeFighter(r.attackDmg);
  if (r.shockStun > 0) ports.onShockMelee?.();
}
