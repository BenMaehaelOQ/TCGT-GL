import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { prepareClip, type HipsBind } from '../anim/clipPrep';
import type { AnimClipKey } from '../anim/types';
import { resolveClipKey } from '../anim/types';
import { RobeCloth } from '../vfx/RobeCloth';
import { groundToFloor, normalizeAndGround } from './characterBounds';
import type { FighterDef } from './fighterRegistry';
import { loadGltf } from './glbCache';

const TARGET_HEIGHT = 1.7;

/** Default crossfade lengths (seconds). */
const BLEND = {
  loco: 0.22,
  intoOneShot: 0.1,
  /** Roll / attack / air-dodge → loco. Must outlast freeze-hold on one-shots. */
  outOneShot: 0.2,
  idleSnap: 0.12,
  air: 0.1,
} as const;

const ONE_SHOT_KEYS = new Set<AnimClipKey>([
  'RollDodge',
  'Attack',
  'AirDodge',
  'DiveLand',
  'Jump',
  'JumpOver',
  'Arise',
  'Dead',
  'ZombieScream',
  'Electrocution',
]);

export interface ApplyClipOpts {
  key: AnimClipKey;
  loop?: boolean;
  /** Override auto blend; seconds. */
  blend?: number;
  timeScale?: number;
  oneShot?: boolean;
  scrubTime?: number;
  startTime?: number;
}

/** How much of the clip suite is bound on this rig. */
export type AnimSuiteLevel = 'none' | 'idle' | 'minion' | 'full';

/**
 * Minion spawn suite — enough to appear, crawl out, walk, chip.
 * dead / scream / electrocution deferred via loadRemainingAnims.
 */
export const MINION_SPAWN_ANIM_KEYS = [
  'idle',
  'Idle',
  'walk',
  'Walking',
  'arise',
  'Arise',
  'attack',
  'Attack',
] as const;

/** Clip suite bound at load time. */
export type RigSuite = 'idle' | 'minion' | 'full';

export interface CharacterRigLoadOpts {
  /**
   * Which packs to bind at load.
   * - idle: fighter boot/preview
   * - minion: board unit spawn (arise/idle/walk/attack)
   * - full: everything (default)
   */
  suite?: RigSuite;
  /** @deprecated use suite: 'idle' */
  idleOnly?: boolean;
  /** @deprecated use suite: 'minion' */
  minionSpawn?: boolean;
  /** Default true for fighters; minion suite defaults false. */
  castShadow?: boolean;
}

function resolveSuite(opts: CharacterRigLoadOpts): RigSuite {
  if (opts.suite) return opts.suite;
  if (opts.idleOnly === true) return 'idle';
  if (opts.minionSpawn === true) return 'minion';
  return 'full';
}

export class CharacterRig {
  readonly root = new THREE.Group();
  readonly slug: string;

  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<AnimClipKey, THREE.AnimationAction>();
  private clipDurations = new Map<AnimClipKey, number>();
  private activeKey: AnimClipKey | null = null;
  /** Bone-local hips rest — same space as GLB position tracks. */
  private hipsBind: HipsBind | null = null;
  /** Skeleton space used for clip track retarget (clone root). */
  private skeletonRoot: THREE.Object3D | null = null;
  private robeCloth: RobeCloth | null = null;
  private prevRootWorld = new THREE.Vector3();
  private hasPrevRoot = false;
  private windScratch = new THREE.Vector3();
  private loaded = false;
  /**
   * idle = model + Idle (boot/enter fast path).
   * minion = spawn suite (arise/idle/walk/attack).
   * full = all packs bound. Never infer this from a single hasClip.
   */
  private suite: AnimSuiteLevel = 'none';
  /** Last def used for load — needed for deferred anim bind. */
  private loadedDef: FighterDef | null = null;
  /**
   * Seconds remaining to let a crossfade settle before soloWeight exclusivity.
   * Time-based (not frames) so high refresh rates don't kill the fade early
   * and leave a zero-weight / bind-pose gap after roll → run.
   */
  private blendSettleT = 0;

  constructor(def: FighterDef) {
    this.slug = def.id;
    this.root.name = `fighter:${def.id}`;
  }

  get isLoaded(): boolean {
    return this.loaded;
  }

  /**
   * ARCH-006: limb-crunch / visual squash on the **mesh child**, not combat root.
   * Keeps gear/attach siblings on `root` from squashing with the body.
   */
  setVisualScale(x: number, y: number, z: number): void {
    const target = this.skeletonRoot ?? this.root;
    target.scale.set(x, y, z);
  }

  /** Explicit suite level — do not guess from hasClip('Walking'). */
  get suiteLevel(): AnimSuiteLevel {
    return this.suite;
  }

  get activeClip(): AnimClipKey | null {
    return this.activeKey;
  }

  get boundClips(): AnimClipKey[] {
    return [...this.actions.keys()];
  }

  hasClip(key: AnimClipKey): boolean {
    return this.actions.has(key);
  }

  clipDuration(key: AnimClipKey): number {
    return this.clipDurations.get(key) ?? 0;
  }

  /**
   * Load mesh + clip suite. Prefer `suite: 'idle' | 'minion' | 'full'`.
   * Rare packs: ensureClip. Fighter bulk upgrade: loadRemainingAnims.
   */
  async load(
    def: FighterDef,
    opts: CharacterRigLoadOpts = {}
  ): Promise<void> {
    const suite = resolveSuite(opts);
    // Minions default shadows off (shadow-map cost scales with pack size)
    const wantShadow = opts.castShadow ?? suite !== 'minion';

    const gltf = await loadGltf(def.modelUrl);
    const prototype = gltf.scene;
    const clone = SkeletonUtils.clone(prototype) as THREE.Object3D;

    clone.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = wantShadow;
        mesh.receiveShadow = true;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (m && 'side' in m) (m as THREE.Material).side = THREE.FrontSide;
        }
      }
    });

    normalizeAndGround(clone, TARGET_HEIGHT);

    this.root.clear();
    this.root.add(clone);
    this.skeletonRoot = clone;

    this.mixer = new THREE.AnimationMixer(clone);
    this.actions.clear();
    this.clipDurations.clear();
    this.activeKey = null;
    this.hipsBind = null;
    this.blendSettleT = 0;
    this.suite = 'none';
    this.loadedDef = def;

    this.hipsBind = captureHipsBindLocal(clone);

    const onlyKeys: string[] | null =
      suite === 'idle'
        ? ['idle', 'Idle']
        : suite === 'minion'
          ? [...MINION_SPAWN_ANIM_KEYS]
          : null;

    // Embedded clips on model.glb — filter by suite
    for (const clip of gltf.animations) {
      const key = resolveClipKey(clip.name) ?? guessEmbeddedKey(clip.name);
      if (!key || this.actions.has(key)) continue;
      if (
        onlyKeys &&
        !onlyKeys.some((k) => k.toLowerCase() === key.toLowerCase())
      ) {
        continue;
      }
      this.registerClip(key, clip);
    }

    await this.bindAnimFiles(def, { only: onlyKeys });

    if (import.meta.env.DEV && suite === 'full') {
      for (const need of ['Idle', 'Walking', 'Running', 'Jump', 'Fall'] as AnimClipKey[]) {
        if (!this.actions.has(need)) {
          console.warn(`[${def.id}] missing clip ${need}`);
        }
      }
    }

    if (this.actions.has('Idle')) {
      this.applyClip({ key: 'Idle', loop: true, blend: 0, timeScale: 1 });
      this.mixer.update(0);
    } else if (this.actions.has('Walking')) {
      this.applyClip({ key: 'Walking', loop: true, blend: 0, timeScale: 0.85 });
      this.mixer.update(0);
    }
    groundToFloor(clone);

    // Cloak: reweight off legs + optional hips-local hem (WW / dark_mage).
    if (suite === 'full' && RobeCloth.supports(def.id)) {
      this.attachCloak(clone, def.id);
    }

    this.suite = suite;
    this.loaded = true;
    this.hasPrevRoot = false;
  }

  /**
   * Upgrade idle → full fighter suite without replacing the mesh.
   * Minions prefer ensureClip for rare packs instead of bulk upgrade.
   */
  async loadRemainingAnims(def?: FighterDef): Promise<void> {
    const d = def ?? this.loadedDef;
    if (!this.loaded || !this.mixer || !this.skeletonRoot || !d) {
      throw new Error('loadRemainingAnims requires a loaded rig');
    }
    if (this.suite === 'full') return;

    await this.bindAnimFiles(d, { only: null, skipExisting: true });

    if (!this.robeCloth && RobeCloth.supports(d.id) && this.skeletonRoot) {
      this.attachCloak(this.skeletonRoot, d.id);
    }

    if (import.meta.env.DEV && this.suite === 'idle') {
      for (const need of ['Walking', 'Running', 'RunFast'] as AnimClipKey[]) {
        if (!this.actions.has(need)) {
          console.warn(`[${d.id}] still missing loco clip ${need} after upgrade`);
        }
      }
    }

    this.suite = 'full';
  }

  /**
   * Bind a single rare clip on demand (Dead / Scream / Electrocution).
   * No-op if already present. Does not force suite to full.
   */
  async ensureClip(key: AnimClipKey, def?: FighterDef): Promise<boolean> {
    if (this.hasClip(key)) return true;
    const d = def ?? this.loadedDef;
    if (!this.loaded || !this.mixer || !d) return false;
    const entries = Object.entries(d.animFiles).filter(([mk]) => {
      const rk = resolveClipKey(mk);
      return rk === key || mk.toLowerCase() === key.toLowerCase();
    });
    if (
      !entries.length &&
      !d.animFiles[key] &&
      !d.animFiles[key.toLowerCase()]
    ) {
      return false;
    }
    await this.bindAnimFiles(d, {
      only: entries.length
        ? entries.map(([mk]) => mk)
        : [key, key.toLowerCase()],
      skipExisting: true,
    });
    return this.hasClip(key);
  }

  private attachCloak(root: THREE.Object3D, id: string): void {
    if (!RobeCloth.supports(id)) return;
    this.robeCloth?.dispose();
    this.robeCloth = new RobeCloth();
    if (!this.robeCloth.attach(root, id)) {
      this.robeCloth.dispose();
      this.robeCloth = null;
    }
  }

  /** Bind external anim GLBs from def.animFiles. */
  private async bindAnimFiles(
    def: FighterDef,
    opts: { only: string[] | null; skipExisting?: boolean }
  ): Promise<void> {
    const only = opts.only;
    const skipExisting = opts.skipExisting === true;
    const entries = Object.entries(def.animFiles).filter(([manifestKey]) => {
      if (only) {
        return only.some(
          (k) => k.toLowerCase() === manifestKey.toLowerCase()
        );
      }
      return true;
    });

    // walk + casualWalk both map → Walking; prefer walk. Parallel loads used
    // to race and let casualWalk overwrite the real walk pack.
    const hasWalkPack = entries.some(([k]) => k === 'walk');
    const bindEntries = entries.filter(
      ([k]) => !(k === 'casualWalk' && hasWalkPack)
    );

    await Promise.all(
      bindEntries.map(async ([manifestKey, url]) => {
        if (!url) return;
        const key = resolveClipKey(manifestKey);
        if (!key) return;
        if (skipExisting && this.actions.has(key)) return;
        // First bind wins for a runtime key (avoids race overwrites)
        if (this.actions.has(key)) return;
        try {
          const pack = await loadGltf(url);
          const clip =
            pack.animations.find((a) =>
              /jump/i.test(a.name) && key === 'Jump'
                ? true
                : resolveClipKey(a.name) === key
            ) ?? pack.animations[0];
          if (!clip) return;
          const dur = effectiveClipDuration(clip);
          if (dur < 0.08) return;
          if (clip.duration < dur) clip.duration = dur;
          this.registerClip(key, clip, true);
        } catch (err) {
          console.warn(`[${def.id}] anim load failed`, manifestKey, url, err);
        }
      })
    );
  }

  play(key: AnimClipKey, opts?: { loop?: boolean; fade?: number }): boolean {
    return this.applyClip({
      key,
      loop: opts?.loop ?? true,
      blend: opts?.fade ?? BLEND.loco,
      timeScale: 1,
    });
  }

  /**
   * Exclusive clip driver with proper crossfades.
   * Same-key never resets (one-shots hold last frame without pausing the action).
   */
  applyClip(opts: ApplyClipOpts): boolean {
    if (!this.mixer) return false;
    const next = this.actions.get(opts.key);
    if (!next) return false;

    const loop = opts.loop ?? true;
    const timeScale = opts.timeScale ?? 1;
    const sameKey = this.activeKey === opts.key;
    const oneShot = opts.oneShot === true || loop === false;
    const fromOneShot = this.activeKey != null && ONE_SHOT_KEYS.has(this.activeKey);
    // Leaving a one-shot: always take at least outOneShot so roll→run never
    // drops into a zero-weight hole (looks like a null / bind pose).
    let fade = opts.blend ?? pickBlend(this.activeKey, opts.key, oneShot);
    if (fromOneShot && !oneShot) {
      fade = Math.max(fade, BLEND.outOneShot);
    }

    // --- Maintain ---
    if (sameKey) {
      next.enabled = true;
      next.paused = false;

      if (opts.scrubTime !== undefined) {
        next.time = opts.scrubTime;
        next.setEffectiveTimeScale(0);
        next.setEffectiveWeight(1);
        return true;
      }

      if (oneShot) {
        const dur = next.getClip().duration;
        if (next.time >= dur - 1e-4 || !next.isRunning()) {
          // Hold last frame without pausing — paused+fadeOut was leaving a
          // weight hole when crossfading into loco after roll.
          next.time = Math.max(0, dur - 1e-3);
          next.setEffectiveTimeScale(0);
          next.setEffectiveWeight(1);
          if (!next.isRunning()) next.play();
        } else {
          next.setEffectiveTimeScale(timeScale);
          if (this.blendSettleT <= 0 && next.getEffectiveWeight() < 0.85) {
            next.setEffectiveWeight(1);
          }
        }
      } else {
        next.setEffectiveTimeScale(timeScale);
        if (!next.isRunning()) next.play();
        if (this.blendSettleT <= 0) {
          this.soloWeight(next);
        }
      }
      return true;
    }

    // --- Activate ---
    const prevKey = this.activeKey;
    const prev = prevKey ? this.actions.get(prevKey) : null;

    next.reset();
    next.paused = false;
    next.setLoop(loop && !oneShot ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    next.clampWhenFinished = oneShot;
    next.enabled = true;
    next.setEffectiveTimeScale(timeScale);

    if (opts.startTime !== undefined) next.time = opts.startTime;
    if (opts.scrubTime !== undefined) {
      next.time = opts.scrubTime;
      next.setEffectiveTimeScale(0);
    }

    const useFade = fade > 0.001 && prev && prev !== next;

    if (useFade) {
      // Keep outgoing alive and unpaused so fadeOut actually interpolates.
      prev!.paused = false;
      prev!.enabled = true;
      if (prev!.getEffectiveWeight() < 0.5) prev!.setEffectiveWeight(1);

      // Air one-shots need a solid seed weight — zero-weight jump looks like
      // "no jump anim" for a frame or more on slower loaders / high dt.
      const airShot =
        opts.key === 'Jump' ||
        opts.key === 'Fall' ||
        opts.key === 'AirDodge' ||
        opts.key === 'DiveLand';
      next.setEffectiveWeight(fromOneShot || airShot ? 0.55 : 0.15);
      next.play();
      prev!.crossFadeTo(next, fade, false);
      this.blendSettleT = fade + 0.04;
    } else {
      if (prev && prev !== next) {
        prev.stop();
        prev.paused = false;
        prev.setEffectiveWeight(0);
      }
      next.setEffectiveWeight(1);
      next.play();
      this.blendSettleT = 0;
    }

    this.activeKey = opts.key;
    return true;
  }

  private clothFrame = 0;

  update(dt: number): void {
    if (this.blendSettleT > 0) {
      this.blendSettleT = Math.max(0, this.blendSettleT - dt);
    }
    this.mixer?.update(dt);

    // After settle, force exclusive on active
    if (this.blendSettleT <= 0 && this.activeKey && this.mixer) {
      const active = this.actions.get(this.activeKey);
      if (active) this.soloWeight(active);
    }

    // Hem cloth every other frame (2 fighters × cloth was free FPS)
    if (this.robeCloth) {
      this.clothFrame++;
      if ((this.clothFrame & 1) === 0) {
        this.root.getWorldPosition(this.windScratch);
        if (this.hasPrevRoot && dt > 1e-5) {
          // 2-frame step: scale wind by ~2× so feel stays similar
          this.windScratch
            .sub(this.prevRootWorld)
            .multiplyScalar(1 / Math.max(dt * 2, 1e-5));
          this.robeCloth.setWindVelocity(this.windScratch);
        }
        this.root.getWorldPosition(this.prevRootWorld);
        this.hasPrevRoot = true;
        this.robeCloth.update(dt * 2);
      }
    }
  }

  /** Drive non-active weights toward 0 without pops. */
  private soloWeight(active: THREE.AnimationAction): void {
    // Never strip weight while a fade is still settling
    if (this.blendSettleT > 0) return;

    for (const [, action] of this.actions) {
      if (action === active) {
        if (action.getEffectiveWeight() < 0.98) {
          action.setEffectiveWeight(
            Math.min(1, action.getEffectiveWeight() + 0.35)
          );
        }
        action.paused = false;
        continue;
      }
      const w = action.getEffectiveWeight();
      if (w > 0.001) {
        action.setEffectiveWeight(Math.max(0, w * 0.55));
        if (action.getEffectiveWeight() < 0.02) {
          action.stop();
          action.setEffectiveWeight(0);
        }
      }
    }
  }

  dispose(): void {
    this.mixer?.stopAllAction();
    this.actions.clear();
    this.clipDurations.clear();
    this.robeCloth?.dispose();
    this.robeCloth = null;
    this.hasPrevRoot = false;
    this.skeletonRoot = null;
    this.root.clear();
    this.loaded = false;
    this.loadedDef = null;
    this.activeKey = null;
  }

  private registerClip(
    key: AnimClipKey,
    clip: THREE.AnimationClip,
    replace = false
  ): void {
    if (!this.mixer) return;
    if (this.actions.has(key) && !replace) return;

    // Prefer packs that ship Hips.position (pepe mage casts). Never let a
    // quat-only Double_Combo overwrite a hip-bearing spell clip.
    const incomingHips = clipHasHipsPosition(clip);
    if (replace && this.actions.has(key) && !incomingHips) {
      const existing = this.actions.get(key)!.getClip();
      if (clipHasHipsPosition(existing)) return;
    }

    if (replace && this.actions.has(key)) {
      const old = this.actions.get(key)!;
      old.stop();
      this.actions.delete(key);
    }

    // Zombie: pure strip ships verbatim tracks — no runtime undead quat science.
    // Playable fighters still use REST_PIN / SPELL_REANCHOR inside prepareClip.
    const prepared = prepareClip(clip, key, this.hipsBind);
    // Bind external pack tracks onto this skeleton's bone names
    if (this.skeletonRoot) {
      retargetClipTracksToSkeleton(prepared, this.skeletonRoot);
    }
    retargetHipsTrackNames(prepared, this.hipsBind);
    if (prepared.tracks.length === 0) {
      console.warn(`[${this.slug}] clip ${key} has 0 tracks after prep — skip`);
      return;
    }
    const action = this.mixer.clipAction(prepared);
    action.setEffectiveWeight(0);
    action.enabled = true;
    this.actions.set(key, action);
    this.clipDurations.set(key, prepared.duration || effectiveClipDuration(prepared));
  }
}

function pickBlend(
  from: AnimClipKey | null,
  to: AnimClipKey,
  toOneShot: boolean
): number {
  if (!from) return 0;
  if (toOneShot) return BLEND.intoOneShot;
  if (from === 'RollDodge' || from === 'Attack' || from === 'AirDodge') {
    return BLEND.outOneShot;
  }
  if (
    to === 'Jump' ||
    to === 'Fall' ||
    to === 'DiveLand' ||
    to === 'AirDodge' ||
    from === 'Jump' ||
    from === 'Fall'
  ) {
    return BLEND.air;
  }
  if (to === 'Idle' || from === 'Idle') return BLEND.idleSnap;
  return BLEND.loco;
}

function findBone(root: THREE.Object3D, name: string): THREE.Bone | null {
  let found: THREE.Bone | null = null;
  root.traverse((obj) => {
    if (found) return;
    if ((obj as THREE.Bone).isBone && obj.name.includes(name)) {
      found = obj as THREE.Bone;
    }
  });
  return found;
}

/** Bone-local rest — matches authored GLB track units (not root-world). */
function captureHipsBindLocal(space: THREE.Object3D): HipsBind | null {
  const hips = findBone(space, 'Hips');
  if (!hips) return null;
  return {
    local: hips.position.clone(),
    trackName: `${hips.name}.position`,
    quat: hips.quaternion.clone(),
    quatTrackName: `${hips.name}.quaternion`,
  };
}

function retargetHipsTrackNames(
  clip: THREE.AnimationClip,
  hips: HipsBind | null
): void {
  if (!hips) return;
  for (let i = 0; i < clip.tracks.length; i++) {
    const t = clip.tracks[i]!;
    if (t.name.includes('Hips') && t.name.endsWith('.position')) {
      if (t.name !== hips.trackName) {
        clip.tracks[i] = t.clone();
        clip.tracks[i]!.name = hips.trackName;
      }
    }
    if (
      hips.quatTrackName &&
      t.name.includes('Hips') &&
      t.name.endsWith('.quaternion') &&
      t.name !== hips.quatTrackName
    ) {
      clip.tracks[i] = t.clone();
      clip.tracks[i]!.name = hips.quatTrackName;
    }
  }
}

/**
 * Map external pack track names onto this skeleton's bone names.
 * Handles mixamorig*, path prefixes, and case mismatches so WW/mumu packs
 * bind even when the anim GLB's node tree doesn't match 1:1.
 */
function retargetClipTracksToSkeleton(
  clip: THREE.AnimationClip,
  root: THREE.Object3D
): void {
  const byLower = new Map<string, string>();
  root.traverse((obj) => {
    if ((obj as THREE.Bone).isBone || obj.type === 'Bone') {
      byLower.set(obj.name.toLowerCase(), obj.name);
    }
  });
  // Also index plain Object3D joints some packs use
  root.traverse((obj) => {
    if (obj.name && !byLower.has(obj.name.toLowerCase())) {
      byLower.set(obj.name.toLowerCase(), obj.name);
    }
  });

  for (let i = 0; i < clip.tracks.length; i++) {
    const t = clip.tracks[i]!;
    const m = t.name.match(/^(.*)\.(position|quaternion|scale)$/);
    if (!m) continue;
    const bonePath = m[1]!;
    const prop = m[2]!;
    const short = bonePath
      .split(/[/|.]/)
      .pop()!
      .replace(/^mixamorig/i, '');
    const actual =
      byLower.get(short.toLowerCase()) ?? byLower.get(bonePath.toLowerCase());
    if (!actual) continue;
    const nextName = `${actual}.${prop}`;
    if (nextName !== t.name) {
      const nt = t.clone();
      nt.name = nextName;
      clip.tracks[i] = nt;
    }
  }
}

function effectiveClipDuration(clip: THREE.AnimationClip): number {
  if (clip.duration > 0.08) return clip.duration;
  let maxT = 0;
  for (const t of clip.tracks) {
    const times = t.times;
    if (times.length) maxT = Math.max(maxT, times[times.length - 1]!);
  }
  return maxT;
}

function clipHasHipsPosition(clip: THREE.AnimationClip): boolean {
  return clip.tracks.some(
    (t) => t.name.includes('Hips') && t.name.endsWith('.position')
  );
}

function guessEmbeddedKey(name: string): AnimClipKey | null {
  const n = name.toLowerCase();
  if (n.includes('idle')) return 'Idle';
  if (n.includes('jump')) return 'Jump';
  if (n.includes('fall')) return 'Fall';
  if (n.includes('airdodge') || n.includes('air_dodge') || n.includes('air-dodge'))
    return 'AirDodge';
  if (n.includes('roll')) return 'RollDodge';
  if (n.includes('walk')) return 'Walking';
  if (n.includes('runfast') || n.includes('run_fast') || n.includes('run fast'))
    return 'RunFast';
  if (n.includes('run')) return 'Running';
  if (n.includes('attack')) return 'Attack';
  return null;
}
