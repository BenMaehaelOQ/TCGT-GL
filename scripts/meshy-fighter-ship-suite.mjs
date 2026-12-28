#!/usr/bin/env node
/**
 * Playable fighter re-rig + anim suite (same pipeline as zombie A-pose ship).
 *
 *   model.glb stays fidelity mesh (never overwritten by re-rig)
 *   model_rig.glb = Meshy rig dump only
 *   originals/    = fat withSkin packs
 *   anims/        = pure strip after bind-sync
 *
 * Usage:
 *   node scripts/meshy-fighter-ship-suite.mjs --slug=dark_mage --force
 *   node scripts/meshy-fighter-ship-suite.mjs --slug=water_wizard,dark_mage --force
 *   node scripts/meshy-fighter-ship-suite.mjs --slug=water_wizard --dry-run
 *   node scripts/meshy-fighter-ship-suite.mjs --slug=dark_mage --skip-rerig  # reuse rigTaskId
 *
 * Smart rigging: Meshy API has NO separate smart-rig endpoint.
 * POST /openapi/v1/rigging accepts model_url + height_meters (+ optional texture).
 * Response may include basic_animations (walk/run) only — full suite still needs
 * POST /animations per action_id.
 */
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  copyFileSync,
} from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { spawnSync } from 'child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');

for (const envPath of [
  join(ROOT, '.env'),
  join(ROOT, 'meshy-fighters-latest-20260710/_tools/.env'),
]) {
  if (!existsSync(envPath)) continue;
  for (const line of readFileSync(envPath, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1);
    }
    if (!process.env[m[1]]) process.env[m[1]] = v;
  }
}

const API_KEY = process.env.MESHY_API_KEY;
const BASE = 'https://api.meshy.ai/openapi/v1';

/**
 * Pepe-proven playable suite (Meshy library action IDs).
 *
 * LOCO RULE (do not regress):
 *   - walk  = 1  (Walking_Woman / walking_man)
 *   - run   = 16 (RunFast) — NEVER action 2. Action 2 is Alert on most rigs.
 *   - runFast = 16 (same pack; runtime timeScale separates walk/jog/sprint)
 * pepe/mumu archive maps run ← runFast. New characters inherit this.
 */
const PLAYABLE_CLIPS = {
  idle: 0,
  walk: 1,
  run: 16, // RunFast alias — NOT action 2 (Alert)
  runFast: 16,
  casualWalk: 30,
  attack: 4,
  spellCast: 92,
  jump: 460,
  jumpOver: 467,
  fall: 503,
  diveLand: 508,
  airDodge: 507,
  fastFall: 487,
  rollDodge: 158,
  crouchWalkFwd: 524,
  crouchWalkBack: 523,
  crouchIdle: 522,
};

const HEIGHTS = {
  dark_mage: 1.75,
  water_wizard: 1.65,
  pepe: 1.55,
  mumu: 1.4,
};

const argv = process.argv.slice(2);
const dryRun = argv.includes('--dry-run');
const force = argv.includes('--force');
const skipRerig = argv.includes('--skip-rerig');
const slugArg =
  argv.find((a) => a.startsWith('--slug='))?.split('=')[1] ||
  'dark_mage,water_wizard';
const slugs = slugArg
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

if (!API_KEY && !dryRun) {
  console.error('Set MESHY_API_KEY in .env');
  process.exit(1);
}

function loadJson(p, fb = {}) {
  if (!existsSync(p)) return fb;
  return JSON.parse(readFileSync(p, 'utf8'));
}
function saveJson(p, data) {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(data, null, 2) + '\n');
}

async function api(url, opts = {}) {
  const res = await fetch(url, {
    ...opts,
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      'Content-Type': 'application/json',
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  if (!res.ok) {
    throw new Error(
      `Meshy ${res.status}: ${typeof data === 'string' ? data : JSON.stringify(data)}`
    );
  }
  return data;
}

async function waitFor(endpoint, taskId, label, timeoutMs = 45 * 60 * 1000) {
  const start = Date.now();
  while (true) {
    const task = await api(`${endpoint}/${taskId}`);
    process.stdout.write(
      `\r  [${label}] ${task.status} ${task.progress ?? 0}%   `
    );
    if (task.status === 'SUCCEEDED') {
      console.log('');
      return task;
    }
    if (task.status === 'FAILED' || task.status === 'CANCELED') {
      console.log('');
      throw new Error(task.task_error?.message || task.status);
    }
    if (Date.now() - start > timeoutMs) throw new Error(`Timeout ${label}`);
    await new Promise((r) => setTimeout(r, 6000));
  }
}

async function download(url, dest) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download ${res.status}`);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
  console.log(
    `  wrote ${dest} (${(Buffer.byteLength(readFileSync(dest)) / 1e6).toFixed(2)} MB)`
  );
}

/**
 * Export geometry-only GLB for Meshy pose estimation.
 * Skinned fighter models often fail with "Pose estimation failed".
 */
async function ensureMeshOnlyForRig(modelPath, destPath) {
  if (existsSync(destPath) && !force) {
    console.log(`  keep mesh-only ${destPath}`);
    return destPath;
  }
  const { NodeIO } = await import('@gltf-transform/core');
  const { ALL_EXTENSIONS } = await import('@gltf-transform/extensions');
  const { prune, dedup } = await import('@gltf-transform/functions');
  const { createDecoderModule } = await import('draco3dgltf');
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      'draco3d.decoder': await createDecoderModule(),
    });
  const doc = await io.read(modelPath);
  const root = doc.getRoot();
  for (const anim of [...root.listAnimations()]) anim.dispose();
  for (const skin of [...root.listSkins()]) skin.dispose();
  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      for (const name of ['JOINTS_0', 'WEIGHTS_0', 'JOINTS_1', 'WEIGHTS_1']) {
        if (prim.getAttribute(name)) prim.setAttribute(name, null);
      }
    }
  }
  await doc.transform(prune(), dedup());
  // Write without Draco extension registration (no encoder needed)
  const ioWrite = new NodeIO();
  await ioWrite.write(destPath, doc);
  console.log(
    `  wrote mesh-only for rig (${(readFileSync(destPath).length / 1e6).toFixed(2)} MB)`
  );
  return destPath;
}

async function ensureRigTaskId(slug, fighterDir, cacheDir, height) {
  const statePath = join(cacheDir, 'state.json');
  const fighterState = join(fighterDir, 'state.json');
  const st = { ...loadJson(fighterState), ...loadJson(statePath) };
  const modelPath = join(fighterDir, 'model.glb');

  if (st.rigTaskId && !force) {
    console.log(`  Using stored rigTaskId: ${st.rigTaskId}`);
    return st.rigTaskId;
  }
  if (skipRerig && st.rigTaskId) {
    console.log(`  --skip-rerig: ${st.rigTaskId}`);
    return st.rigTaskId;
  }
  if (dryRun) {
    console.log(`  [dry] would re-rig ${modelPath}`);
    return 'DRY_RIG';
  }
  if (!existsSync(modelPath)) throw new Error(`Missing ${modelPath}`);

  // Meshy pose estimation often fails on already-skinned GLBs — send mesh-only.
  const meshOnlyPath = join(fighterDir, 'model-mesh-only-for-rig.glb');
  await ensureMeshOnlyForRig(modelPath, meshOnlyPath);
  const buf = readFileSync(meshOnlyPath);
  console.log(
    `  Re-rigging ${slug} from mesh-only (${(buf.length / 1024 / 1024).toFixed(1)} MB) @ ${height}m…`
  );
  console.log('  model_rig.glb only — never overwrite model.glb');
  const dataUri = `data:model/gltf-binary;base64,${buf.toString('base64')}`;
  const { result: rigTaskId } = await api(`${BASE}/rigging`, {
    method: 'POST',
    body: JSON.stringify({ model_url: dataUri, height_meters: height }),
  });
  console.log(`  Rig task: ${rigTaskId}`);
  const rigTask = await waitFor(`${BASE}/rigging`, rigTaskId, `${slug}:rig`);

  const rigUrl = rigTask.result?.rigged_character_glb_url;
  if (rigUrl) {
    await download(rigUrl, join(fighterDir, 'model_rig.glb'));
  }

  // Optional freebies from rig (walk/run) — do not replace full suite
  const basic = rigTask.result?.basic_animations;
  if (basic) {
    const origDir = join(cacheDir, 'originals');
    mkdirSync(origDir, { recursive: true });
    if (basic.walking_glb_url) {
      console.log('  basic_animations.walking available from rig task');
    }
    if (basic.running_glb_url) {
      console.log('  basic_animations.running available from rig task');
    }
  }

  const next = {
    slug,
    rigTaskId,
    heightMeters: height,
    riggedAt: new Date().toISOString(),
    sourceModel: modelPath,
    clips: {},
  };
  saveJson(statePath, next);
  saveJson(fighterState, next);
  return rigTaskId;
}

/**
 * Copy an already-generated pack to another clip name (pepe: run ← runFast).
 * Zero credits. Writes anims/ + both originals trees.
 */
function aliasClipFrom(slug, fighterDir, cacheDir, fromClip, toClip, actionId) {
  const srcAnim = join(fighterDir, 'anims', `${fromClip}.glb`);
  if (!existsSync(srcAnim)) {
    throw new Error(
      `alias ${toClip}←${fromClip} failed: missing ${srcAnim}`
    );
  }
  const destAnim = join(fighterDir, 'anims', `${toClip}.glb`);
  copyFileSync(srcAnim, destAnim);
  for (const origDir of [
    join(cacheDir, 'originals'),
    join(fighterDir, 'originals'),
  ]) {
    mkdirSync(origDir, { recursive: true });
    const srcOrig = join(origDir, `${fromClip}.glb`);
    const from =
      existsSync(srcOrig) ? srcOrig : srcAnim;
    copyFileSync(from, join(origDir, `${toClip}.glb`));
  }
  console.log(
    `  alias ${toClip} ← ${fromClip} (action_id=${actionId}, 0 credits)`
  );
  return {
    clip: toClip,
    skipped: false,
    taskId: null,
    credits: 0,
    actionId,
    aliasedFrom: fromClip,
  };
}

async function genClip(slug, fighterDir, cacheDir, rigTaskId, clip, actionId) {
  const dest = join(fighterDir, 'anims', `${clip}.glb`);
  if (existsSync(dest) && !force) {
    console.log(`  keep ${clip} (exists; --force to overwrite)`);
    return { clip, skipped: true, taskId: null, credits: 0 };
  }
  if (dryRun) {
    console.log(`  [dry] ${clip} action_id=${actionId}`);
    return { clip, skipped: true, taskId: null, credits: 0 };
  }

  // Pepe rule: never POST action 2 as run. Same id as runFast → alias copy.
  if (
    clip === 'run' &&
    actionId === PLAYABLE_CLIPS.runFast &&
    existsSync(join(fighterDir, 'anims', 'runFast.glb'))
  ) {
    return aliasClipFrom(
      slug,
      fighterDir,
      cacheDir,
      'runFast',
      'run',
      actionId
    );
  }

  const { result: taskId } = await api(`${BASE}/animations`, {
    method: 'POST',
    body: JSON.stringify({ rig_task_id: rigTaskId, action_id: actionId }),
  });
  const task = await waitFor(
    `${BASE}/animations`,
    taskId,
    `${slug}:${clip}`
  );
  const glbUrl = task.result?.animation_glb_url;
  if (!glbUrl) throw new Error(`No animation_glb_url for ${clip}`);
  mkdirSync(join(fighterDir, 'anims'), { recursive: true });
  await download(glbUrl, dest);

  const origDir = join(cacheDir, 'originals');
  mkdirSync(origDir, { recursive: true });
  copyFileSync(dest, join(origDir, `${clip}.glb`));
  // dual-write under fighter originals too
  const fighterOrig = join(fighterDir, 'originals');
  mkdirSync(fighterOrig, { recursive: true });
  copyFileSync(dest, join(fighterOrig, `${clip}.glb`));

  return {
    clip,
    skipped: false,
    taskId,
    credits: task.consumed_credits ?? 3,
    actionId,
  };
}

async function processSlug(slug) {
  console.log(`\n========== ${slug} ==========`);
  const fighterDir = join(ROOT, 'public/models/fighters', slug);
  const cacheDir = join(ROOT, 'scripts/.meshy-per-model', slug);
  const height = HEIGHTS[slug] ?? 1.7;
  mkdirSync(cacheDir, { recursive: true });
  mkdirSync(join(fighterDir, 'anims'), { recursive: true });

  const rigTaskId = await ensureRigTaskId(
    slug,
    fighterDir,
    cacheDir,
    height
  );
  const results = [];
  let credits = 0;

  // Generate runFast before run so run can alias without a second POST.
  const clipOrder = Object.keys(PLAYABLE_CLIPS).sort((a, b) => {
    if (a === 'runFast') return -1;
    if (b === 'runFast') return 1;
    if (a === 'run') return 1;
    if (b === 'run') return -1;
    return 0;
  });
  for (const clip of clipOrder) {
    const actionId = PLAYABLE_CLIPS[clip];
    const r = await genClip(
      slug,
      fighterDir,
      cacheDir,
      rigTaskId,
      clip,
      actionId
    );
    results.push(r);
    credits += r.credits || 0;
  }

  if (!dryRun) {
    const st = loadJson(join(cacheDir, 'state.json'));
    st.rigTaskId = rigTaskId === 'DRY_RIG' ? st.rigTaskId : rigTaskId;
    st.clips = st.clips || {};
    for (const r of results) {
      if (r.taskId) {
        st.clips[r.clip] = {
          actionId: PLAYABLE_CLIPS[r.clip],
          animTaskId: r.taskId,
        };
      } else if (r.aliasedFrom) {
        const src = st.clips[r.aliasedFrom] || {};
        st.clips[r.clip] = {
          actionId: PLAYABLE_CLIPS[r.clip],
          animTaskId: src.animTaskId ?? null,
          source: `mapped-from-${r.aliasedFrom}`,
        };
      }
    }
    st.shipSuiteAt = new Date().toISOString();
    saveJson(join(cacheDir, 'state.json'), st);
    saveJson(join(fighterDir, 'state.json'), st);

    // Bind sync (repo-root-aware script)
    console.log('\nSyncing model bind from originals/walk…');
    const sync = spawnSync(
      process.execPath,
      [
        join(
          ROOT,
          'meshy-fighters-latest-20260710/_tools/sync-model-bind-from-originals.mjs'
        ),
        `--model=${slug}`,
      ],
      { stdio: 'inherit', cwd: ROOT }
    );
    if (sync.status !== 0) {
      console.warn('  bind sync failed — check paths');
    }

    // Strip: after bind sync, pure tracks match. Use default strip (bind≈/≠).
    console.log('\nStripping anim packs…');
    const strip = spawnSync(
      process.execPath,
      [join(ROOT, 'scripts/strip-originals-to-anims.mjs'), `--model=${slug}`],
      { stdio: 'inherit', cwd: ROOT }
    );
    if (strip.status !== 0) {
      console.warn('  strip failed');
    }
  }

  const present = Object.keys(PLAYABLE_CLIPS).filter((c) =>
    existsSync(join(fighterDir, 'anims', `${c}.glb`))
  );
  console.log(`\n${slug} done. present=${present.length} credits≈${credits}`);
  return { slug, present, credits, results };
}

async function main() {
  console.log('Playable fighter ship-suite');
  console.log('slugs:', slugs.join(', '));
  console.log('clips:', Object.keys(PLAYABLE_CLIPS).join(', '));
  console.log(
    '\nNOTE: Meshy has no separate "smart rigging" API — only POST /rigging'
  );
  console.log(
    '      (model_url + height_meters). basic_animations walk/run may ride along.\n'
  );

  let totalCredits = 0;
  for (const slug of slugs) {
    const r = await processSlug(slug);
    totalCredits += r.credits;
  }
  console.log('\n==== ALL DONE ====');
  console.log('total credits this run ≈', totalCredits);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
