/**
 * Minion runtime contract — pure types only.
 * Shared by deck summons and grave risen. No Three, no hosts.
 * @see MINION_RUNTIME_PLAN.md
 */
import type { SummonOwner } from './summonPolicy';

export type { SummonOwner };

/** Behavior archetype — data rows, not class hierarchies. */
export type MinionRoleId = 'generic' | 'zombie' | 'swarm' | 'bruiser';

/** How the unit entered the board. */
export type MinionSource = 'ritual' | 'grave';

/** Who a minion may strike. */
export type MinionAttackTarget =
  | ({ kind: 'fighter' } & { x: number; y: number; z: number })
  | ({ kind: 'unit'; id: string } & { x: number; y: number; z: number });

/**
 * Pure brain output. Hosts map intent → move / clip / damage.
 * Later roles may extend (scream, special) without host if-chains.
 */
export type MinionIntent =
  | { type: 'hold' }
  | { type: 'idle' }
  | { type: 'chase'; x: number; z: number; targetId?: string }
  | { type: 'attack'; target: MinionAttackTarget }
  | { type: 'scream' }
  | { type: 'die' };

/** Lightweight foe unit for FrameSit / target pick. */
export interface MinionUnitRef {
  id: string;
  x: number;
  y: number;
  z: number;
  /** Optional for wounded preference. */
  hp?: number;
  maxHp?: number;
}

/**
 * Read-only handle projection. Hosts map ActiveSummon / RisenPill → this.
 * Presentation flags stay shallow — tags (shock) are not deep AI.
 */
export interface MinionHandleView {
  id: string;
  owner: SummonOwner;
  x: number;
  y: number;
  z: number;
  facing: number;
  hp: number;
  maxHp: number;
  attackCd: number;
  animHold: number;
  role: MinionRoleId;
  flags: {
    spawning: boolean;
    dying: boolean;
    shocked: boolean;
    burning: boolean;
    fizzling: boolean;
    /** Already played engage scream this life. */
    hasScreamed: boolean;
  };
}
