#!/usr/bin/env node
/**
 * strip-originals-to-anims
 *
 * Flexible pure-animation extract. Mesh/textures live on model.glb only;
 * anims/ packs drop mesh + materials + textures.
 *
 * Default layout:
 *   Source (NEVER write): scripts/.meshy-per-model/<slug>/originals/<clip>.glb
 *   Dest:                 public/models/fighters/<slug>/anims/<clip>.glb
 *   Bind reference:       public/models/fighters/<slug>/model.glb
 *
 * Clip discovery is automatic: every `*.glb` in originals/ is stripped.
 * Any mix of clips (playable loco OR zombie arise/dead/scream/…) works.
 *
 * Usage:
 *   node scripts/strip-originals-to-anims.mjs --model=zombie
 *   node scripts/strip-originals-to-anims.mjs --model=pepe,zombie --clips=walk,attack
 *   node scripts/strip-originals-to-anims.mjs --all
 *   node scripts/strip-originals-to-anims.mjs --dry-run --model=zombie
 *
 * Custom paths (one job, any folder mix):
 *   node scripts/strip-originals-to-anims.mjs \
 *     --slug=zombie \
 *     --originals=./path/to/fat-glbs \
 *     --model-glb=./path/to/model.glb \
 *     --out=./path/to/anims
 *
 * Per-clip policy:
 *   1. Copy original → work dir
 *   2. Drop mesh / textures / materials / scale / non-Hips translations
 *   3. Rotations:
 *        pure (zombie / --pure): always verbatim — no f0 / pack-rest rewrite
 *        bind≈: verbatim
 *        bind≠ idle: f0-anchor; bind≠ combat: pack-rest remap (playable pepe/WW)
 *   4. Hips T: drop on travel/dodge clips; else re-anchor at model hips
 *        pure: never drop combat hips T for high XZ — re-base only
 *   5. Loco: normalize times so t0 = 0
 *   6. stride.json for known walk/run speeds
 *   7. Cache-bust stamp + wire enemyModel.json / summonModels.json
 *
 * Pure slugs (minion meshes that share model.glb joint names):
 *   zombie — joint names match; pack rest angles often fail bindMatches and
 *   used to get combat remap that wrecked Attack. Force pure tracks.
 */
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  copyFileSync,
  unlinkSync,
  rmSync,
  statSync,
  readdirSync,
} from 'fs';
import { join, dirname, resolve, basename } from 'path';
import { fileURLToPath } from 'url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup } from '@gltf-transform/functions';
import { createDecoderModule } from 'draco3dgltf';

const __dirname = dirname(fileURLToPath(import.meta.url));
/** Repo root (this file lives in scripts/). */
const ROOT = join(__dirname, '..');
const FIGHTERS = join(ROOT, 'public/models/fighters');
const CACHE = join(ROOT, 'scripts/.meshy-per-model');
const ENEMY = join(ROOT, 'public/data/enemyModel.json');
const SUMMON = join(ROOT, 'public/data/summonModels.json');

const STAMP = 'clean1';
const BIND_MATCH_DEG = 5;
const HIPS_XZ_DROP = 40;

/** Playable default when no --model / --all / --slug. */
const DEFAULT_MODELS = ['pepe', 'mumu', 'dark_mage', 'water_wizard'];

/**
 * Minion packs that share joint names with model.glb after bind-sync from
 * originals. Pure tracks + sync-model-bind-from-originals = correct knees.
 * Do NOT pack-rest remap these (double rewrite wrecks pose).
 */
const PURE_TRACK_SLUGS = new Set(['zombie', 'risen', 'undead']);

/**
 * Optional dual-write filenames for a clip key.
 * Unknown keys always write `<key>.glb` (+ kebab if camelCase differs).
 */
const EXTRA_OUT_FILES = {
  runFast: ['run-fast.glb'],
  casualWalk: ['casual-walk.glb'],
  spellCast: ['spell-cast.glb'],
  jumpOver: ['jump-over.glb'],
  diveLand: ['dive-land.glb'],
  airDodge: ['air-dodge.glb'],
  fastFall: ['fast-fall.glb'],
  rollDodge: ['roll-dodge.glb'],
  crouchWalkFwd: ['crouch-walk-fwd.glb'],
  crouchWalkBack: ['crouch-walk-back.glb'],
  crouchIdle: ['crouch-idle.glb'],
};

const argv = process.argv.slice(2);

function flag(name) {
  return argv.includes(name);
}
function opt(name) {
  const hit = argv.find((a) => a.startsWith(`${name}=`));
  return hit ? hit.slice(name.length + 1) : null;
}
function listOpt(name) {
  const v = opt(name);
  if (!v) return null;
  return v
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

const dryRun = flag('--dry-run');
const noWire = flag('--no-wire');
const allModels = flag('--all');
/** Force pure tracks for every job (no rot remap / idle plant). */
const forcePure = flag('--pure');
const clipsFilter = listOpt('--clips'); // null = all discovered
const customSlug = opt('--slug');
const customOriginals = opt('--originals');
const customModelGlb = opt('--model-glb');
const customOut = opt('--out');

function discoverSlugsWithOriginals() {
  if (!existsSync(CACHE)) return [];
  return readdirSync(CACHE, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .filter((slug) => existsSync(join(CACHE, slug, 'originals')))
    .sort();
}

function resolveJobs() {
  // Custom single-job path mode
  if (customOriginals || customModelGlb || customOut) {
    const slug = customSlug || opt('--model') || 'custom';
    if (slug.includes(',')) {
      throw new Error('Custom path mode: use a single --slug= (not multi --model)');
    }
    return [
      {
        slug,
        origDir: resolve(customOriginals || join(CACHE, slug, 'originals')),
        modelGlb: resolve(
          customModelGlb || join(FIGHTERS, slug, 'model.glb')
        ),
        destDir: resolve(customOut || join(FIGHTERS, slug, 'anims')),
      },
    ];
  }

  let slugs;
  if (allModels) {
    slugs = discoverSlugsWithOriginals();
    if (!slugs.length) {
      throw new Error(`No originals under ${CACHE}`);
    }
  } else {
    const fromModel = listOpt('--model');
    slugs = fromModel?.length
      ? fromModel
      : customSlug
        ? [customSlug]
        : DEFAULT_MODELS;
  }

  return slugs.map((slug) => ({
    slug,
    origDir: join(CACHE, slug, 'originals'),
    modelGlb: join(FIGHTERS, slug, 'model.glb'),
    destDir: join(FIGHTERS, slug, 'anims'),
  }));
}

/** List clip keys from originals/*.glb (basename without extension). */
function discoverClipKeys(origDir) {
  if (!existsSync(origDir)) return [];
  return readdirSync(origDir)
    .filter((f) => f.toLowerCase().endsWith('.glb'))
    .map((f) => basename(f, '.glb'))
    .filter((k) => k && !k.startsWith('.'))
    .sort();
}

/** Dest filenames for a clip key (camelCase + optional kebab aliases). */
function outFilesForKey(key) {
  const files = [`${key}.glb`];
  const kebab = key.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
  if (kebab !== key.toLowerCase()) files.push(`${kebab}.glb`);
  for (const extra of EXTRA_OUT_FILES[key] ?? []) {
    if (!files.includes(extra)) files.push(extra);
  }
  return files;
}

/** Joints planted to model rest on bind≠ idle only (head free for look-around). */
const PLANT_IDLE =
  /^(Hips|LeftUpLeg|RightUpLeg|LeftLeg|RightLeg|LeftFoot|RightFoot|LeftToeBase|RightToeBase|Spine|Spine01|Spine02|Spine1|Spine2)$/i;

/** Drop all hips T (controller owns travel). DiveLand excluded — needs Y arc. */
const DROP_HIPS_T_CLIPS = /^(rollDodge|airDodge|fastFall|jumpOver)$/i;
/** Keep relative hips Y only (zero relative XZ) — dive arc without skating. */
const HIPS_Y_ONLY_CLIPS = /^(diveLand)$/i;

const STRIDE_SPEEDS = {
  walk: 2.6,
  casualWalk: 2.2,
  run: 7.5,
  runFast: 10.9,
};

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    'draco3d.decoder': await createDecoderModule(),
  });

// ── quat helpers ────────────────────────────────────────────────────────────

function qNorm(q) {
  const n = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
}
function qMul(a, b) {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return qNorm([
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ]);
}
function qInv(q) {
  return [-q[0], -q[1], -q[2], q[3]];
}
function qAlign(q, ref) {
  const d = q[0] * ref[0] + q[1] * ref[1] + q[2] * ref[2] + q[3] * ref[3];
  return d < 0 ? [-q[0], -q[1], -q[2], -q[3]] : q;
}
function quatAngle(a, b) {
  const d = Math.min(
    1,
    Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3])
  );
  return (2 * Math.acos(d) * 180) / Math.PI;
}

// ── clip helpers ────────────────────────────────────────────────────────────

function isLoco(key) {
  return /^(walk|run|runFast|casualWalk|crouchWalk)/i.test(key);
}
function isIdleLike(key) {
  return key === 'idle' || key === 'crouchIdle';
}

function clipDuration(anim) {
  let d = 0;
  for (const ch of anim.listChannels()) {
    const t = ch.getSampler()?.getInput()?.getArray();
    if (t?.length) d = Math.max(d, t[t.length - 1]);
  }
  return d;
}

function hipsXZTravel(anim) {
  for (const ch of anim.listChannels()) {
    if (ch.getTargetPath() !== 'translation') continue;
    if (!/hips/i.test(ch.getTargetNode()?.getName() || '')) continue;
    const arr = ch.getSampler()?.getOutput()?.getArray();
    if (!arr || arr.length < 6) return 0;
    let max = 0;
    for (let i = 0; i < arr.length; i += 3) {
      max = Math.max(max, Math.hypot(arr[i] - arr[0], arr[i + 2] - arr[2]));
    }
    return max;
  }
  return 0;
}

function hipsYRange(anim) {
  for (const ch of anim.listChannels()) {
    if (ch.getTargetPath() !== 'translation') continue;
    if (!/hips/i.test(ch.getTargetNode()?.getName() || '')) continue;
    const arr = ch.getSampler()?.getOutput()?.getArray();
    if (!arr?.length) return 0;
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 1; i < arr.length; i += 3) {
      lo = Math.min(lo, arr[i]);
      hi = Math.max(hi, arr[i]);
    }
    return Number.isFinite(lo) ? hi - lo : 0;
  }
  return 0;
}

/** Shift all time accessors so first key is t=0 (shared-accessor safe via Set). */
function normalizeLoopTiming(anim) {
  const seen = new Set();
  let tMin = Infinity;
  let tMax = -Infinity;
  for (const ch of anim.listChannels()) {
    const times = ch.getSampler()?.getInput()?.getArray();
    if (!times?.length) continue;
    tMin = Math.min(tMin, times[0]);
    tMax = Math.max(tMax, times[times.length - 1]);
  }
  if (!Number.isFinite(tMin) || tMin <= 1e-6) return;
  for (const ch of anim.listChannels()) {
    const inAcc = ch.getSampler()?.getInput();
    if (!inAcc || seen.has(inAcc)) continue;
    seen.add(inAcc);
    const times = inAcc.getArray();
    if (!times?.length) continue;
    const next = new Float32Array(times.length);
    for (let i = 0; i < times.length; i++) next[i] = Math.max(0, times[i] - tMin);
    next[0] = 0;
    inAcc.setArray(next);
  }
  const dur = Math.max(0, tMax - tMin);
  if (dur > 0) {
    try {
      anim.setDuration(dur);
    } catch {
      /* optional on some docs */
    }
  }
}

/**
 * Plant a channel to constant model-rest rotation.
 * ALWAYS creates private 2-key accessors — never mutates shared time accessors.
 */
function plantRotation(doc, sampler, q, duration) {
  const tEnd = Math.max(duration, 1e-3);
  sampler.setInput(
    doc.createAccessor().setType('SCALAR').setArray(new Float32Array([0, tEnd]))
  );
  sampler.setOutput(
    doc
      .createAccessor()
      .setType('VEC4')
      .setArray(
        new Float32Array([q[0], q[1], q[2], q[3], q[0], q[1], q[2], q[3]])
      )
  );
}

// ── bind / rest ─────────────────────────────────────────────────────────────

async function loadModelRest(modelPath) {
  if (!existsSync(modelPath)) return null;
  const doc = await io.read(modelPath);
  const skin = doc.getRoot().listSkins()[0];
  if (!skin) return null;
  const restR = new Map();
  let hipsT = [0, 100, 0];
  for (const j of skin.listJoints()) {
    restR.set(j.getName(), qNorm([...j.getRotation()]));
    if (/^hips$/i.test(j.getName())) hipsT = [...j.getTranslation()];
  }
  return { restR, hipsT };
}

function loadPackRest(doc) {
  const restR = new Map();
  const skin = doc.getRoot().listSkins()[0];
  if (!skin) return restR;
  for (const j of skin.listJoints()) {
    restR.set(j.getName(), qNorm([...j.getRotation()]));
  }
  return restR;
}

/** True when pack joint rest ≈ model rest (within maxDeg on all compared joints). */
function bindMatches(packRest, modelRest, maxDeg = BIND_MATCH_DEG) {
  if (!modelRest || packRest.size === 0) return true;
  let n = 0;
  for (const [name, qP] of packRest) {
    const qM = modelRest.get(name);
    if (!qM) continue;
    n++;
    if (quatAngle(qP, qM) > maxDeg) return false;
  }
  return n >= 8;
}

// ── extract ─────────────────────────────────────────────────────────────────

/**
 * Size-only extract with conditional remap.
 * @param {{ pure?: boolean }} opts pure = verbatim rotations, no idle plant,
 *   re-base hips T only (no combat remap when pack rest ≠ model rest).
 * Returns a gltf-transform doc ready to write + stats for logging.
 */
async function extractOne(workPath, key, modelRest, opts = {}) {
  const pure = opts.pure === true;
  const doc = await io.read(workPath);
  const root = doc.getRoot();
  const anim = root.listAnimations()[0];
  if (!anim) throw new Error('no animation');

  const animName = anim.getName() || key;
  const dur = clipDuration(anim);
  const srcHipsY = hipsYRange(anim);

  // Pack rest BEFORE edits (skin joints carry pack bind)
  const packRest = loadPackRest(doc);
  const modelRestR = modelRest?.restR ?? null;
  const modelHipsT = modelRest?.hipsT ?? null;
  // Pure: never remap even when pack rest angles diverge from model.
  const needRemap =
    !pure && Boolean(modelRestR && !bindMatches(packRest, modelRestR));
  const idleRemap = needRemap && isIdleLike(key);
  const combatRemap = needRemap && !isIdleLike(key);

  const xzTravel = hipsXZTravel(anim);
  // Pure combat/minion: keep hips T (re-based); only drop explicit travel/dodge.
  // Playable: still drop high-XZ travel so controller owns locomotion.
  const dropHipsT = pure
    ? DROP_HIPS_T_CLIPS.test(key)
    : (xzTravel > HIPS_XZ_DROP && !HIPS_Y_ONLY_CLIPS.test(key)) ||
      DROP_HIPS_T_CLIPS.test(key);
  const hipsYOnly = HIPS_Y_ONLY_CLIPS.test(key);

  let keptRot = 0;
  let remapped = 0;
  let keptHipsT = 0;
  let dropped = 0;
  let remapMode = 'none';

  for (const ch of [...anim.listChannels()]) {
    const name = ch.getTargetNode()?.getName() || '';
    const path = ch.getTargetPath();
    const outAcc = ch.getSampler()?.getOutput();
    const arr = outAcc?.getArray();

    if (path === 'scale') {
      anim.removeChannel(ch);
      dropped++;
      continue;
    }

    if (path === 'rotation') {
      if (!arr || arr.length < 4) {
        anim.removeChannel(ch);
        dropped++;
        continue;
      }

      if (idleRemap && modelRestR) {
        // f0-anchor: standing pose = model rest (char-select / idle)
        // NEVER use this on combat — destroys attack windup / roll arcs
        remapMode = 'f0';
        const qF0 = qNorm([arr[0], arr[1], arr[2], arr[3]]);
        const qModel = modelRestR.get(name) ?? qF0;
        const corr = qMul(qModel, qInv(qF0));
        if (quatAngle(corr, [0, 0, 0, 1]) >= 0.25) {
          const next = new Float32Array(arr.length);
          for (let i = 0; i < arr.length; i += 4) {
            let qSrc = qNorm([arr[i], arr[i + 1], arr[i + 2], arr[i + 3]]);
            qSrc = qAlign(qSrc, qF0);
            const qOut = qAlign(qMul(corr, qSrc), qModel);
            next[i] = qOut[0];
            next[i + 1] = qOut[1];
            next[i + 2] = qOut[2];
            next[i + 3] = qOut[3];
          }
          outAcc.setArray(next);
          remapped++;
        }
      } else if (combatRemap && modelRestR) {
        // pack-rest remap: preserves relative attack/roll/run motion
        remapMode = 'packRest';
        const qPack =
          packRest.get(name) ?? qNorm([arr[0], arr[1], arr[2], arr[3]]);
        const qModel = modelRestR.get(name) ?? qPack;
        const corr = qMul(qModel, qInv(qPack));
        if (quatAngle(corr, [0, 0, 0, 1]) >= 0.25) {
          const next = new Float32Array(arr.length);
          for (let i = 0; i < arr.length; i += 4) {
            let qSrc = qNorm([arr[i], arr[i + 1], arr[i + 2], arr[i + 3]]);
            qSrc = qAlign(qSrc, qPack);
            const qOut = qAlign(qMul(corr, qSrc), qModel);
            next[i] = qOut[0];
            next[i + 1] = qOut[1];
            next[i + 2] = qOut[2];
            next[i + 3] = qOut[3];
          }
          outAcc.setArray(next);
          remapped++;
        }
      }
      // else: bind≈ → keep rotations verbatim
      keptRot++;
      continue;
    }

    if (path === 'translation') {
      if (!/hips/i.test(name)) {
        anim.removeChannel(ch); // constant foreign bone lengths
        dropped++;
        continue;
      }
      if (!arr || arr.length < 3 || dropHipsT) {
        anim.removeChannel(ch);
        dropped++;
        continue;
      }
      // Relative bob / dive arc @ model bind (no Y clamp)
      if (modelHipsT) {
        const [hx, hy, hz] = modelHipsT;
        const x0 = arr[0];
        const y0 = arr[1];
        const z0 = arr[2];
        const next = new Float32Array(arr.length);
        for (let i = 0; i < arr.length; i += 3) {
          // Dive: keep Y arc only — XZ root motion would skate sideways
          if (hipsYOnly) {
            next[i] = hx;
            next[i + 1] = hy + (arr[i + 1] - y0);
            next[i + 2] = hz;
          } else {
            next[i] = hx + (arr[i] - x0);
            next[i + 1] = hy + (arr[i + 1] - y0);
            next[i + 2] = hz + (arr[i + 2] - z0);
          }
        }
        outAcc.setArray(next);
      }
      keptHipsT++;
      continue;
    }

    anim.removeChannel(ch);
    dropped++;
  }

  // bind≠ idle only: plant lower body (mumu/WW/DM are bind≈ → never plant)
  let planted = 0;
  if (idleRemap && modelRestR) {
    for (const ch of anim.listChannels()) {
      if (ch.getTargetPath() !== 'rotation') continue;
      const name = ch.getTargetNode()?.getName() || '';
      if (!PLANT_IDLE.test(name) || !modelRestR.has(name)) continue;
      plantRotation(doc, ch.getSampler(), modelRestR.get(name), dur);
      planted++;
    }
  }

  if (isLoco(key)) normalizeLoopTiming(anim);

  // Strip geometry payload (lives on model.glb)
  for (const mesh of [...root.listMeshes()]) {
    for (const n of root.listNodes()) {
      if (n.getMesh() === mesh) n.setMesh(null);
    }
    mesh.dispose();
  }
  for (const t of [...root.listTextures()]) t.dispose();
  for (const m of [...root.listMaterials()]) m.dispose();
  await doc.transform(prune(), dedup());

  const outHipsY = hipsYRange(anim);
  if (!dropHipsT && srcHipsY > 1 && Math.abs(outHipsY - srcHipsY) > 0.5) {
    throw new Error(
      `hips Y lost: src=${srcHipsY.toFixed(1)} out=${outHipsY.toFixed(1)}`
    );
  }
  if (keptRot < 1) throw new Error('no rotation channels');

  // Key-count integrity (shared-accessor footgun detector)
  for (const ch of anim.listChannels()) {
    const s = ch.getSampler();
    const times = s.getInput().getArray();
    const vals = s.getOutput().getArray();
    const stride = ch.getTargetPath() === 'rotation' ? 4 : 3;
    if (times.length !== vals.length / stride) {
      throw new Error(
        `key mismatch ${ch.getTargetNode()?.getName()}:${ch.getTargetPath()}`
      );
    }
  }

  return {
    doc,
    animName,
    dur,
    keptRot,
    remapped,
    planted,
    needRemap,
    pure,
    remapMode: pure ? 'pure' : remapMode,
    keptHipsT,
    dropped,
    dropHipsT,
    srcHipsY,
    outHipsY,
    refSpeed: STRIDE_SPEEDS[key] ?? 0,
    meshLeft: root.listMeshes().length,
    texLeft: root.listTextures().length,
  };
}

// ── IO ──────────────────────────────────────────────────────────────────────

function assertNotOriginals(dest, origDir) {
  const d = resolve(dest);
  const o = resolve(origDir);
  if (d === o || d.startsWith(o + '/') || d.startsWith(o + '\\')) {
    throw new Error(`REFUSED write inside originals/: ${dest}`);
  }
}

/**
 * @param {{ slug: string, origDir: string, modelGlb: string, destDir: string }} job
 */
async function extractJob(job) {
  const { slug, origDir, modelGlb, destDir } = job;
  const workDir = join(CACHE, slug, 'strip-work');

  if (!existsSync(origDir)) {
    console.warn(`skip ${slug} (no originals at ${origDir})`);
    return { ok: 0, fail: 0, skipped: true };
  }

  let keys = discoverClipKeys(origDir);
  if (clipsFilter?.length) {
    const want = new Set(clipsFilter);
    keys = keys.filter((k) => want.has(k));
    const missing = clipsFilter.filter((k) => !keys.includes(k));
    for (const m of missing) console.warn(`  ! clip not in originals: ${m}`);
  }
  if (!keys.length) {
    console.warn(`skip ${slug} (no matching clips in ${origDir})`);
    return { ok: 0, fail: 0, skipped: true };
  }

  if (!dryRun) {
    if (existsSync(workDir)) rmSync(workDir, { recursive: true, force: true });
    mkdirSync(workDir, { recursive: true });
    mkdirSync(destDir, { recursive: true });
  }

  const modelRest = await loadModelRest(modelGlb);
  if (!modelRest && !dryRun) {
    console.warn(
      `  warn: no skin on model.glb (${modelGlb}) — bind remap disabled`
    );
  }

  const stride = {};
  let ok = 0;
  let fail = 0;
  console.log(`\n▶ ${slug}`);
  console.log(`  originals: ${origDir}`);
  console.log(`  model:     ${modelGlb}`);
  console.log(`  out:       ${destDir}`);
  console.log(`  clips:     ${keys.join(', ')}`);

  for (const key of keys) {
    const src = join(origDir, `${key}.glb`);
    if (!existsSync(src)) {
      console.log(`  — ${key}`);
      continue;
    }
    const srcKb = (statSync(src).size / 1024).toFixed(0);
    if (dryRun) {
      console.log(`  [dry] ${key.padEnd(16)} ${srcKb}KB → pure anim`);
      ok++;
      continue;
    }

    const work = join(workDir, `${key}.glb`);
    copyFileSync(src, work);

    try {
      const pure =
        forcePure || PURE_TRACK_SLUGS.has(slug.toLowerCase());
      const r = await extractOne(work, key, modelRest, { pure });
      if (r.meshLeft || r.texLeft) {
        throw new Error(`residual mesh=${r.meshLeft} tex=${r.texLeft}`);
      }
      const files = outFilesForKey(key);
      for (const file of files) {
        const dest = join(destDir, file);
        assertNotOriginals(dest, origDir);
        const tmp = dest + '.tmp.glb';
        await io.write(tmp, r.doc);
        copyFileSync(tmp, dest);
        unlinkSync(tmp);
      }
      const outKb = (
        statSync(join(destDir, files[0])).size / 1024
      ).toFixed(1);
      if (r.refSpeed > 0) {
        stride[key] = {
          duration: +r.dur.toFixed(3),
          refSpeed: +r.refSpeed.toFixed(3),
          animName: r.animName,
        };
      }
      const y = r.srcHipsY > 0.5 ? ` hipsY=${r.outHipsY.toFixed(0)}` : '';
      const mapNote = r.pure
        ? ' pure'
        : r.needRemap
          ? ` bind≠ ${r.remapMode}×${r.remapped}${r.planted ? ` plant×${r.planted}` : ''}`
          : ' bind≈';
      const hipsNote = r.dropHipsT
        ? ' -hipsT'
        : r.keptHipsT
          ? ' hipsT'
          : '';
      console.log(
        `  ✓ ${key.padEnd(14)} ${srcKb}KB→${outKb}KB` +
          ` rot×${String(r.keptRot).padStart(2)}` +
          hipsNote +
          ` drop×${r.dropped}${mapNote}${y}`
      );
      ok++;
    } catch (e) {
      console.error(`  ✗ ${key}: ${e.message}`);
      fail++;
    }
  }

  // run ← runFast fallback when walk-suite has no run pack
  if (!dryRun) {
    const runP = join(destDir, 'run.glb');
    const rfP = join(destDir, 'runFast.glb');
    if (!existsSync(runP) && existsSync(rfP)) {
      copyFileSync(rfP, runP);
      console.log('  ✓ run ← runFast');
    }
    if (Object.keys(stride).length) {
      writeFileSync(
        join(destDir, 'stride.json'),
        JSON.stringify(stride, null, 2)
      );
    }
    if (existsSync(workDir)) rmSync(workDir, { recursive: true, force: true });
  }
  return { ok, fail, skipped: false };
}

/**
 * Wire every present anim file into manifests (any clip mix per model).
 * Also stamp ?v= cache-bust on anim URLs.
 */
function wireManifests(stamp) {
  for (const manPath of [ENEMY, SUMMON]) {
    if (!existsSync(manPath)) continue;
    const man = JSON.parse(readFileSync(manPath, 'utf8'));
    const models = man.models || {};
    for (const [id, entry] of Object.entries(models)) {
      if (!entry || typeof entry !== 'object') continue;
      const animDir = join(FIGHTERS, id, 'anims');
      if (!existsSync(animDir)) continue;

      const onDisk = readdirSync(animDir).filter((f) =>
        f.toLowerCase().endsWith('.glb')
      );
      if (!onDisk.length) continue;

      entry.animFiles = entry.animFiles || {};
      // Prefer camelCase filename as canonical key; skip pure kebab dups if camel exists
      const keysWritten = new Set();
      for (const file of onDisk) {
        const base = basename(file, '.glb');
        const isKebab = base.includes('-');
        if (isKebab) {
          // only wire kebab if no camel sibling
          const camelGuess = base.replace(/-([a-z])/g, (_, c) =>
            c.toUpperCase()
          );
          if (existsSync(join(animDir, `${camelGuess}.glb`))) continue;
        }
        const key = base;
        if (keysWritten.has(key)) continue;
        keysWritten.add(key);
        const url = `/models/fighters/${id}/anims/${file}?v=${stamp}`;
        entry.animFiles[key] = url;
        if (key === 'spellCast') entry.animFiles.spell = url;
        if (key === 'diveLand') entry.animFiles.dive = url;
        if (key === 'rollDodge') entry.animFiles.roll = url;
      }
    }
    writeFileSync(manPath, JSON.stringify(man, null, 2) + '\n');
    console.log('wired', manPath);
  }

  for (const f of [ENEMY, SUMMON]) {
    if (!existsSync(f)) continue;
    let s = readFileSync(f, 'utf8');
    s = s.replace(/(\/anims\/[^"?]+\.glb)(?:\?[^"]*)?/g, `$1?v=${stamp}`);
    writeFileSync(f, s);
  }
  console.log('cache-bust', stamp);
}

// ── main ────────────────────────────────────────────────────────────────────

async function main() {
  const jobs = resolveJobs();
  console.log('strip-originals-to-anims  stamp=' + STAMP);
  console.log(
    `jobs: ${jobs.map((j) => j.slug).join(', ')}${dryRun ? ' [dry-run]' : ''}` +
      (clipsFilter ? `  clips=${clipsFilter.join(',')}` : '  clips=auto')
  );

  let failTotal = 0;
  let okTotal = 0;
  for (const job of jobs) {
    const r = await extractJob(job);
    failTotal += r.fail;
    okTotal += r.ok;
  }

  if (!dryRun && !noWire) wireManifests(STAMP);

  console.log(
    `\nDone. ok=${okTotal} fail=${failTotal}. Originals untouched.` +
      (dryRun ? '' : ` Load ?v=${STAMP}`)
  );
  if (failTotal) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
