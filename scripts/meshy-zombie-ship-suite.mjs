#!/usr/bin/env node
/**
 * Zombie ship-suite anims (Meshy library → public/models/fighters/zombie).
 *
 * Mesh policy (CRITICAL):
 *   - model.glb is the fidelity mesh (Meshy Character_output). NEVER remesh /
 *     decimate / simplify it. NEVER overwrite it with re-rig output.
 *   - Re-rig writes only model_rig.glb (bind reference / Meshy skin dump).
 *   - Runtime always ships model.glb (see updateSummonManifest).
 *   - Install originals with: node scripts/install-character-model.mjs
 *
 * Suite (A-pose artist mesh re-rig + Meshy library):
 *   112 Frankenstein Walk → walk
 *   0   Idle              → idle
 *   4   Attack            → attack
 *   3   Arise             → arise
 *   8   Dead              → dead
 *   386 Zombie Scream     → scream
 *   172 Electrocution     → electrocution
 *   460 Jump (arms open)  → jump
 *   119 Slow Orc          → run  (undead-flavored jog; not human sprint)
 *
 * Usage:
 *   node scripts/install-character-model.mjs --slug=zombie --from=...Character_output.glb
 *   node scripts/meshy-zombie-ship-suite.mjs --dry-run
 *   node scripts/meshy-zombie-ship-suite.mjs
 *   node scripts/meshy-zombie-ship-suite.mjs --force
 *   node scripts/meshy-zombie-ship-suite.mjs --skip-rerig   # use stored rigTaskId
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

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');

// Load .env (MESHY_API_KEY)
for (const envPath of [join(ROOT, '.env'), join(ROOT, 'meshy-fighters-latest-20260710/_tools/.env')]) {
  if (!existsSync(envPath)) continue;
  for (const line of readFileSync(envPath, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (!process.env[m[1]]) process.env[m[1]] = v;
  }
}

const API_KEY = process.env.MESHY_API_KEY;
const BASE = 'https://api.meshy.ai/openapi/v1';
const SLUG = 'zombie';
const HEIGHT = 1.7;

const FIGHTER = join(ROOT, 'public/models/fighters', SLUG);
const ANIM_DIR = join(FIGHTER, 'anims');
const MODEL = join(FIGHTER, 'model.glb');
const CACHE = join(ROOT, 'scripts/.meshy-per-model', SLUG);
const STATE = join(CACHE, 'state.json');
const SUMMON_MANIFEST = join(ROOT, 'public/data/summonModels.json');

/** Ship suite — undead loco + one-shots + jump. */
const CLIPS = {
  walk: 112, // Frankenstein Walk
  idle: 0,
  attack: 4,
  arise: 3,
  dead: 8,
  scream: 386, // Zombie Scream
  electrocution: 172,
  jump: 460, // Jump_with_Arms_Open
  run: 119, // Slow Orc — zombie-flavored jog (not human RunFast)
};

const argv = process.argv.slice(2);
const dryRun = argv.includes('--dry-run');
const force = argv.includes('--force');
const skipRerig = argv.includes('--skip-rerig');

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

async function waitFor(endpoint, taskId, label, timeoutMs = 30 * 60 * 1000) {
  const start = Date.now();
  while (true) {
    const task = await api(`${endpoint}/${taskId}`);
    process.stdout.write(`\r  [${label}] ${task.status} ${task.progress ?? 0}%   `);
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
  console.log(`  wrote ${dest} (${(Buffer.byteLength(readFileSync(dest)) / 1e6).toFixed(2)} MB)`);
}

async function ensureRigTaskId() {
  const st = loadJson(STATE);
  const man = loadJson(SUMMON_MANIFEST);
  const stored =
    (!skipRerig && force ? null : null) ||
    (skipRerig || !force ? st.rigTaskId || man.models?.[SLUG]?.rigTaskId : null);

  if (stored && !force) {
    console.log(`  Using stored rigTaskId: ${stored}`);
    return stored;
  }

  if (dryRun) {
    console.log(`  [dry] would re-rig from ${MODEL}`);
    return 'DRY_RIG';
  }

  if (!existsSync(MODEL)) throw new Error(`Missing ${MODEL}`);
  const buf = readFileSync(MODEL);
  console.log(
    `  Re-rigging zombie from model.glb (${(buf.length / 1024 / 1024).toFixed(1)} MB) @ ${HEIGHT}m…`
  );
  console.log(
    '  NOTE: re-rig must NOT replace model.glb. Output → model_rig.glb only.'
  );
  console.log(
    '  NOTE: do not remesh / reduce polycount before rigging (fidelity).'
  );
  const dataUri = `data:model/gltf-binary;base64,${buf.toString('base64')}`;
  // No remesh / target_polycount — send mesh as-is.
  const { result: rigTaskId } = await api(`${BASE}/rigging`, {
    method: 'POST',
    body: JSON.stringify({ model_url: dataUri, height_meters: HEIGHT }),
  });
  console.log(`  Rig task: ${rigTaskId}`);
  const rigTask = await waitFor(`${BASE}/rigging`, rigTaskId, 'zombie:rig');

  // NEVER overwrite model.glb with Meshy re-rig (often auto-lowpoly).
  const rigUrl = rigTask.result?.rigged_character_glb_url;
  if (rigUrl) {
    await download(rigUrl, join(FIGHTER, 'model_rig.glb'));
    console.log(
      '  model_rig.glb saved for bind reference only — runtime uses model.glb'
    );
  }

  saveJson(STATE, {
    slug: SLUG,
    rigTaskId,
    heightMeters: HEIGHT,
    riggedAt: new Date().toISOString(),
    clips: {},
  });
  return rigTaskId;
}

async function genClip(rigTaskId, clip, actionId) {
  const dest = join(ANIM_DIR, `${clip}.glb`);
  if (existsSync(dest) && !force) {
    console.log(`  keep ${clip} (exists; --force to overwrite)`);
    return { clip, skipped: true, taskId: null, credits: 0 };
  }
  if (dryRun) {
    console.log(`  [dry] ${clip} action_id=${actionId} → ${dest}`);
    return { clip, skipped: true, taskId: null, credits: 0 };
  }

  const { result: taskId } = await api(`${BASE}/animations`, {
    method: 'POST',
    body: JSON.stringify({ rig_task_id: rigTaskId, action_id: actionId }),
  });
  const task = await waitFor(`${BASE}/animations`, taskId, `zombie:${clip}`);
  const glbUrl = task.result?.animation_glb_url;
  if (!glbUrl) throw new Error(`No animation_glb_url for ${clip}`);
  await download(glbUrl, dest);

  // Also stash under originals for strip pipeline later
  const origDir = join(CACHE, 'originals');
  mkdirSync(origDir, { recursive: true });
  copyFileSync(dest, join(origDir, `${clip}.glb`));

  return {
    clip,
    skipped: false,
    taskId,
    credits: task.consumed_credits ?? 3,
    actionId,
  };
}

function updateSummonManifest(rigTaskId, generated) {
  const man = loadJson(SUMMON_MANIFEST, { version: 1, models: {} });
  if (!man.models) man.models = {};
  const prev = man.models[SLUG] || {};
  const animFiles = { ...(prev.animFiles || {}) };
  for (const clip of generated) {
    animFiles[clip] = `/models/fighters/${SLUG}/anims/${clip}.glb`;
  }
  // Prefer undead jog over human sprint aliases
  delete animFiles.runFast;

  man.models[SLUG] = {
    ...prev,
    // ALWAYS fidelity mesh. Re-rig (model_rig.glb) is anim-bind only / never ship.
    glb: `/models/fighters/${SLUG}/model.glb`,
    animFiles,
    rigTaskId,
    fittedAnimsAt: new Date().toISOString(),
    shipSuite: {
      walk: 112,
      idle: 0,
      attack: 4,
      arise: 3,
      dead: 8,
      scream: 386,
      electrocution: 172,
      jump: 460,
      run: 119,
    },
  };
  // Keep risen/undead aliases
  if (!man.aliases) man.aliases = {};
  man.aliases.risen = 'zombie';
  man.aliases.undead = 'zombie';
  saveJson(SUMMON_MANIFEST, man);
  console.log(`  Updated ${SUMMON_MANIFEST}`);
}

async function main() {
  console.log('Zombie ship-suite anim gen');
  console.log('clips:', CLIPS);
  mkdirSync(ANIM_DIR, { recursive: true });
  mkdirSync(CACHE, { recursive: true });

  const rigTaskId = await ensureRigTaskId();
  const results = [];
  let credits = 0;

  for (const [clip, actionId] of Object.entries(CLIPS)) {
    const r = await genClip(rigTaskId, clip, actionId);
    results.push(r);
    credits += r.credits || 0;
  }

  const present = Object.keys(CLIPS).filter((c) =>
    existsSync(join(ANIM_DIR, `${c}.glb`))
  );

  if (!dryRun) {
    const st = loadJson(STATE);
    st.rigTaskId = rigTaskId === 'DRY_RIG' ? st.rigTaskId : rigTaskId;
    st.clips = st.clips || {};
    for (const r of results) {
      if (r.taskId) st.clips[r.clip] = { actionId: CLIPS[r.clip], animTaskId: r.taskId };
    }
    st.shipSuiteAt = new Date().toISOString();
    saveJson(STATE, st);
    updateSummonManifest(st.rigTaskId || rigTaskId, present);

    // Sync model.glb joint rest + IBM from fat original walk so pure tracks land
    console.log('\nSyncing model bind from originals/walk…');
    const { spawnSync } = await import('child_process');
    const sync = spawnSync(
      process.execPath,
      [
        join(
          ROOT,
          'meshy-fighters-latest-20260710/_tools/sync-model-bind-from-originals.mjs'
        ),
        '--model=zombie',
      ],
      { stdio: 'inherit', cwd: ROOT }
    );
    if (sync.status !== 0) {
      console.warn(
        '  bind sync failed — knees may drift. Run sync-model-bind-from-originals --model=zombie'
      );
    }

    // Pure strip (mesh stays on model.glb; no rot remap)
    console.log('\nStripping anim packs (pure tracks)…');
    const strip = spawnSync(
      process.execPath,
      [
        join(ROOT, 'scripts/strip-originals-to-anims.mjs'),
        '--model=zombie',
        '--pure',
      ],
      { stdio: 'inherit', cwd: ROOT }
    );
    if (strip.status !== 0) {
      console.warn(
        '  strip failed — public anims may still be fat. Run: npm run anims:strip -- --model=zombie --pure'
      );
    }
  }

  console.log('\nDone.');
  console.log('  present:', present.join(', ') || '(none)');
  console.log('  credits this run:', credits);
  console.log('  results:', results.map((r) => `${r.clip}${r.skipped ? '(skip)' : ''}`).join(', '));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
