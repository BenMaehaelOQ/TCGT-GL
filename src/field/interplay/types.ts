/** Pure snapshot types for detect — no Three meshes. */

export type ZoneKind =
  | 'water'
  | 'air'
  | 'fire'
  | 'death'
  | 'bog'
  | 'smoke'
  | 'ash';

export interface ZoneSnap {
  id: number;
  kind: ZoneKind;
  x: number;
  z: number;
  y: number;
  radius: number;
  /** Tagged after water+fire. */
  boiling?: boolean;
  solidRim?: boolean;
  waterspout?: boolean;
  /** Fire∩death: grave is smoldering (phoenix fuel). */
  smoldering?: boolean;
  derailing?: boolean;
  pull?: number;
}

export interface RisenSnap {
  id: number;
  x: number;
  z: number;
  hp: number;
  phoenixUsed: boolean;
  shockStun: number;
  burning: boolean;
}

export interface VoidSnap {
  active: boolean;
  locked: boolean;
  cx: number;
  cz: number;
  radius: number;
  ttl: number;
  pressureSeal: boolean;
  waterfall: boolean;
  electricNear: boolean;
}

export interface StrikeEvent {
  x: number;
  z: number;
  y: number;
  radius: number;
  damage: number;
  stun: number;
}

export interface FieldSnap {
  zones: ZoneSnap[];
  risen: RisenSnap[];
  voidShaft: VoidSnap | null;
  /** Multiple shafts when merging player + rival fields. */
  voidShafts?: VoidSnap[];
  /** Foe feet for catch / carry tests. */
  foeX: number;
  foeZ: number;
  foeY: number;
  foeHpFrac: number;
  foeCursed: boolean;
  foeBurnDps: number;
  /** Fire patch DPS currently on foe (from zones under feet). */
  foeFirePatchDps: number;
}

export type Reaction =
  | { kind: 'boil_pool'; waterId: number; fireId: number }
  | {
      kind: 'chain_splash';
      waterId: number;
      ox: number;
      oz: number;
      radius: number;
      /** Lightning impact (chain starts here). */
      strikeX: number;
      strikeY: number;
      strikeZ: number;
    }
  | { kind: 'waterspout'; waterId: number; airId: number }
  | { kind: 'bog'; waterId: number; deathId: number }
  | {
      kind: 'detonate_patch';
      fireId: number;
      strikeX: number;
      strikeZ: number;
    }
  | { kind: 'smoke_dome'; fireId: number; airId: number }
  /** Fire∩death miasma — ignite the grave (phoenix path arm). */
  | { kind: 'smolder_grave'; fireId: number; deathId: number }
  | { kind: 'phoenix_fail'; risenId: number; x: number; z: number }
  /** Fire near void shaft — charge blackbody (setup + locked drain). */
  | { kind: 'blackbody_charge'; fireId: number }
  | { kind: 'storm_derail'; airId: number; carry: boolean }
  /**
   * Lightning hit death field and/or risen — volume tag (not single risen id).
   * Apply tags all risen + pending stones in radius so rise-delay graves work.
   */
  | {
      kind: 'shocked_dead';
      stun: number;
      x: number;
      z: number;
      radius: number;
    }
  | { kind: 'discharge_exit'; x: number; z: number }
  | { kind: 'crow_storm'; airId: number; deathId: number }
  /** Air+Void — expand catch + soft pull (no chase). */
  | { kind: 'suction_gate'; airId: number; voidActive: true }
  /**
   * Death+Void — black hole well. Death miasma / stones consumed into singularity.
   * Execute at ≤15% while locked (no curse required).
   */
  | { kind: 'black_hole'; deathId: number; voidActive: true }
  | { kind: 'cursed_execute' };

/** Continuous / lifecycle VFX labels (not always pure reactions). */
export type InterplayVfxKind =
  | Reaction['kind']
  | 'blackbody'
  | 'waterfall_loop'
  | 'pressure_seal';
