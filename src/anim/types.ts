/** Runtime animation clip vocabulary. */
export type AnimClipKey =
  | 'Idle'
  | 'Walking'
  | 'Running'
  | 'RunFast'
  | 'CrouchIdle'
  | 'CrouchWalkForward'
  | 'CrouchWalkBackward'
  | 'Jump'
  | 'Fall'
  | 'DiveLand'
  | 'AirDodge'
  | 'RollDodge'
  | 'JumpOver'
  | 'Attack'
  | 'SpellCast3'
  | 'SpellCast6'
  | 'SpellCast8'
  | 'RitualCast'
  /** Undead / field one-shots (zombie ship suite). */
  | 'Arise'
  | 'Dead'
  | 'ZombieScream'
  | 'Electrocution';

/** File / manifest keys that must never be bound at runtime. */
export const POISON_CLIP_KEYS = new Set(['fastFall', 'fast-fall', 'fling']);

/** Manifest key → canonical runtime key. */
export const MANIFEST_TO_CLIP: Record<string, AnimClipKey> = {
  idle: 'Idle',
  walk: 'Walking',
  run: 'Running',
  runFast: 'RunFast',
  casualWalk: 'Walking',
  attack: 'Attack',
  spell: 'SpellCast6',
  spellCast: 'SpellCast6',
  spellCastAlt: 'SpellCast3',
  spellCast3: 'SpellCast3',
  spellCast6: 'SpellCast6',
  spellCast8: 'SpellCast8',
  jump: 'Jump',
  jumpOver: 'JumpOver',
  fall: 'Fall',
  dive: 'DiveLand',
  diveLand: 'DiveLand',
  airDodge: 'AirDodge',
  roll: 'RollDodge',
  rollDodge: 'RollDodge',
  crouchIdle: 'CrouchIdle',
  crouchWalkFwd: 'CrouchWalkForward',
  crouchWalkForward: 'CrouchWalkForward',
  crouchWalkBack: 'CrouchWalkBackward',
  crouchWalkBackward: 'CrouchWalkBackward',
  // Zombie ship suite (Meshy 112/0/4/3/8/386/172)
  arise: 'Arise',
  dead: 'Dead',
  scream: 'ZombieScream',
  zombieScream: 'ZombieScream',
  electrocution: 'Electrocution',
};

/** Prefer camelCase packs; kebab is accepted as alias. */
export function normalizeManifestKey(raw: string): string {
  const noExt = raw.replace(/\.glb$/i, '');
  // kebab-case → camelCase
  return noExt.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}

export function resolveClipKey(manifestKey: string): AnimClipKey | null {
  const norm = normalizeManifestKey(manifestKey);
  if (POISON_CLIP_KEYS.has(norm) || POISON_CLIP_KEYS.has(manifestKey)) return null;
  return MANIFEST_TO_CLIP[norm] ?? null;
}

/** Phase A demo playback set. */
export const PHASE_A_CLIPS: AnimClipKey[] = [
  'Idle',
  'Walking',
  'Running',
  'RunFast',
];
