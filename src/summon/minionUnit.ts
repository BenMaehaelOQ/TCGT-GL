/**
 * Live minion record — one shape for ritual + grave.
 * Three-aware (rig); pure brain uses MinionHandleView projection.
 */
import type * as THREE from 'three';
import type { SummonDef } from '../data/deck';
import type { CharacterRig } from '../model/CharacterRig';
import type { MinionPathState } from './minionPathChase';
import type { MinionSpawnPresence } from './minionPresence';
import type {
  MinionRoleId,
  MinionSource,
  SummonOwner,
} from './minionTypes';

export interface MinionUnit {
  id: string;
  source: MinionSource;
  owner: SummonOwner;
  role: MinionRoleId;
  /** Ritual deck card (tether cost / name). Grave may omit. */
  card: SummonDef | null;
  rig: CharacterRig;
  position: THREE.Vector3;
  facing: number;
  age: number;
  attackCd: number;
  animHold: number;
  hp: number;
  maxHp: number;
  /** Melee damage at execute (ritual: from card; grave: spawn mods). */
  attackDmg: number;
  /** Grave lifetime; ritual uses tether instead. */
  ttl: number | null;
  phoenixUsed: boolean;
  /**
   * Phoenix scheduled on this death — ash waits until corpse disposed.
   * Set by grave trySchedulePhoenix; consumed on disposeUnit.
   */
  phoenixPending?: boolean;
  /** Brain lock / stun timer. */
  shockStun: number;
  /**
   * Body crackle armed flag (>0 = dressed). Holds until unit death.
   * Stun timer is `shockStun` (brain lock only).
   * @see src/field/shock/RISEN_CRACKLE_PORT.md
   */
  shockVfxT: number;
  burning: boolean;
  burnVfxT?: number;
  burnGrace: number;
  fizzling: boolean;
  fizzleT: number;
  dying: boolean;
  deathT: number;
  pendingFighterDmg: number;
  hasScreamed: boolean;
  path: MinionPathState;
  presence?: MinionSpawnPresence | null;
  /** Floor Y after crawl (presence). */
  spawnFloorY?: number;
  /** Phoenix from-ash rise: shallow bury lift without tombstone. */
  spawnFromAsh?: boolean;
  /** Arise duration for from-ash height ease. */
  ashAriseDur?: number;
  /** Clear ash pile at this world pos when rise ends. */
  ashClearPos?: { x: number; y: number; z: number } | null;
}

/** Display name for toasts / kill feed. */
export function minionDisplayName(u: MinionUnit): string {
  if (u.card?.name) return u.card.name;
  return u.source === 'grave' ? 'Risen' : u.role;
}
