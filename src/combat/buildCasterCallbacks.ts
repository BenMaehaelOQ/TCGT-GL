/**
 * ARCH-003: one factory world-side → caster/foe AbilityCallbacks.
 * Damage/mana kill go through DamageService; no invert soup at call sites.
 */
import * as THREE from 'three';
import type { BodyLockRequest } from '../actor/BodyLock';
import type { AbilityCallbacks, CasterRole } from '../ability/abilityTypes';
import type { Combatant, CombatantId } from '../match/Combatant';
import type { StatusBag } from './StatusBag';
import type { DamageService } from './DamageService';
import type { StatusId } from './StatusBag';

/** World side of the casting system. */
export type CasterWorldSide = CombatantId;

export interface BodyMotionPorts {
  applyFoeBodyLock: (req: BodyLockRequest) => void;
  flingCaster: (dir: THREE.Vector3, strength: number) => void;
  knockFoe: (dirX: number, dirZ: number, speed: number) => void;
  flingFoe: (dirX: number, dirZ: number, strength: number) => void;
  placeFoeXZ: (x: number, z: number) => void;
}

export interface CasterCallbackDeps {
  /** World side of the caster (player human or rival). */
  side: CasterWorldSide;
  playerPool: Combatant;
  enemyPool: Combatant;
  statuses: StatusBag;
  damage: DamageService;
  body: BodyMotionPorts;
  casterPos: () => THREE.Vector3;
  foePos: () => THREE.Vector3;
  castAim: () => THREE.Vector3;
  casterRitualPos?: () => THREE.Vector3 | null;
  /** Flash foe mesh / hurt FX after foe HP chip. */
  onFoeDamaged?: () => void;
  /** Flash hurt + camera shake when caster takes HP. */
  onCasterDamaged?: () => void;
  toast: (msg: string) => void;
  /** Prefix for rival toasts etc. */
  toastPrefix?: string;
  /** DamageService source labels. */
  sourceTag?: string;
}

function foeSide(caster: CasterWorldSide): CombatantId {
  return caster === 'player' ? 'enemy' : 'player';
}

function poolFor(
  side: CombatantId,
  player: Combatant,
  enemy: Combatant
): Combatant {
  return side === 'player' ? player : enemy;
}

/**
 * Build AbilityCallbacks for a caster on the given world side.
 * Field systems only see caster/foe; invert happens exactly once here.
 */
export function buildCasterCallbacks(d: CasterCallbackDeps): AbilityCallbacks {
  const caster = d.side;
  const foe = foeSide(caster);
  const tag = d.sourceTag ?? (caster === 'player' ? 'ability' : 'rival_ability');
  const prefix = d.toastPrefix ?? '';

  const casterPool = () => poolFor(caster, d.playerPool, d.enemyPool);
  const foePool = () => poolFor(foe, d.playerPool, d.enemyPool);

  const mapRole = (role: CasterRole): CombatantId =>
    role === 'caster' ? caster : foe;

  return {
    onDamageFoeHp: (n) => {
      d.damage.applyHp(foe, n, { source: tag });
      d.onFoeDamaged?.();
    },
    onDrainFoeMana: (n) => {
      foePool().drainMana(n);
    },
    onDamageCasterHp: (n) => {
      d.damage.applyHp(caster, n, { source: `${tag}_self` });
      d.onCasterDamaged?.();
    },
    onGrantCasterMana: (n) => {
      casterPool().grantMana(n);
    },
    onHealCasterHp: (n) => {
      casterPool().healHp(n);
    },
    onFoeBodyLock: (req) => {
      d.body.applyFoeBodyLock(req);
    },
    onFlingCaster: (dir, strength) => {
      d.body.flingCaster(dir, strength);
    },
    onKnockFoe: (dirX, dirZ, speed) => {
      d.body.knockFoe(dirX, dirZ, speed);
    },
    onFlingFoe: (dirX, dirZ, strength) => {
      d.body.flingFoe(dirX, dirZ, strength);
    },
    onPlaceFoeXZ: (x, z) => {
      d.body.placeFoeXZ(x, z);
    },
    onExecuteFoe: () => {
      d.damage.execute(foe, { source: `${tag}_execute` });
      d.onFoeDamaged?.();
    },
    casterMana: () => casterPool().mana,
    casterMaxMana: () => casterPool().maxMana,
    trySpendCasterMana: (n) => casterPool().tryDrainMana(n),
    foeHpFraction: () => foePool().hpFraction,
    foeHasCurse: () => d.statuses.has(foe, 'curse'),
    foeBurnDps: () => d.statuses.burnDps(foe),
    onStatus: (target, id, duration, strength) => {
      d.statuses.apply(mapRole(target), id as StatusId, duration, strength);
    },
    casterRitualPos: d.casterRitualPos,
    foePos: () => d.foePos(),
    casterPos: () => d.casterPos(),
    castAim: () => d.castAim(),
    toast: (msg) => d.toast(prefix ? `${prefix}${msg}` : msg),
  };
}
