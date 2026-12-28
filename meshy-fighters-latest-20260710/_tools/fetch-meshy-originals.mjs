#!/usr/bin/env node
/**
 * Redownload ORIGINAL Meshy assets into:
 *   scripts/.meshy-per-model/<slug>/originals/<clip>.glb
 *   scripts/.meshy-per-model/<slug>/originals/Character_output.glb  (--character)
 *
 * CREDIT-FREE only. Uses GET on already-completed task IDs stored in
 * originals/manifest.json (animTaskId) and rigTaskId.
 *
 *   GET /openapi/v1/animations/{animTaskId}  → result.animation_glb_url
 *   GET /openapi/v1/rigging/{rigTaskId}      → result.rigged_character_glb_url
 *
 * Never POSTs. To generate NEW clips (burns credits), use meshy-gen-per-model.mjs.
 *
 * Does NOT touch public/models — originals only.
 *
 * Usage:
 *   node scripts/fetch-meshy-originals.mjs --dry-run
 *   node scripts/fetch-meshy-originals.mjs --model=pepe
 *   node scripts/fetch-meshy-originals.mjs --model=pepe,mumu,dark_mage,water_wizard
 *   node scripts/fetch-meshy-originals.mjs --force          # redownload even if present
 *   node scripts/fetch-meshy-originals.mjs --clips=walk,run,runFast
 *   node scripts/fetch-meshy-originals.mjs --character      # also pull rig Character_output.glb
 *   node scripts/fetch-meshy-originals.mjs --list           # print stored task IDs, no network
 */
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  readdirSync,
} from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { loadProjectEnv } from './load-env.mjs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

loadProjectEnv();

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const CACHE = join(ROOT, 'scripts/.meshy-per-model');
const ENEMY = join(ROOT, 'public/data/enemyModel.json');
const SUMMON = join(ROOT, 'public/data/summonModels.json');

const API_KEY = process.env.MESHY_API_KEY;
const BASE = 'https://api.meshy.ai/openapi/v1';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

const argv = process.argv.slice(2);
const dryRun = argv.includes('--dry-run');
const force = argv.includes('--force');
const wantCharacter = argv.includes('--character');
const listOnly = argv.includes('--list');
const modelsArg = argv.find((a) => a.startsWith('--model='))?.split('=')[1];
const clipsArg = argv.find((a) => a.startsWith('--clips='))?.split('=')[1];
const onlyModels = modelsArg
  ? modelsArg.split(',').map((s) => s.trim()).filter(Boolean)
  : null;
const onlyClips = clipsArg
  ? new Set(clipsArg.split(',').map((s) => s.trim()).filter(Boolean))
  : null;

/**
 * Pepe suite — action_id catalog (Meshy library). Reference only; redownload
 * uses stored animTaskId, not these IDs. POST gen lives in meshy-gen-per-model.
 */
export const ACTION_IDS = {
  idle: 0,
  walk: 1, // Walking / Walking_withSkin
  run: 16, // RunFast alias — NEVER 2 (Alert on most rigs; pepe maps run←runFast)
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

function loadJson(p, fallback) {
  try {
    return JSON.parse(readFileSync(p, 'utf8'));
  } catch {
    return fallback;
  }
}

/** Prefer originals/manifest.json rig (matches stored anim suite). Fall back to state / game data. */
function resolveRigTaskId(slug, manifest) {
  if (manifest?.rigTaskId) return manifest.rigTaskId;
  const statePath = join(CACHE, slug, 'state.json');
  if (existsSync(statePath)) {
    const s = loadJson(statePath, {});
    if (s.rigTaskId) return s.rigTaskId;
  }
  const enemy = loadJson(ENEMY, {});
  if (enemy.models?.[slug]?.rigTaskId) return enemy.models[slug].rigTaskId;
  const summon = loadJson(SUMMON, {});
  if (summon.models?.[slug]?.rigTaskId) return summon.models[slug].rigTaskId;
  if (slug === 'mumu' && enemy.rigTaskId) return enemy.rigTaskId;
  return null;
}

function listSlugs() {
  if (onlyModels) return onlyModels;
  if (!existsSync(CACHE)) return [];
  return readdirSync(CACHE, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .filter((s) => existsSync(join(CACHE, s, 'originals', 'manifest.json')))
    .sort();
}

async function apiGet(path) {
  const res = await fetch(`${BASE}${path}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${API_KEY}`,
    },
  });
  const text = await res.text();
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    j = { raw: text };
  }
  if (!res.ok) {
    throw new Error(`GET ${path} ${res.status}: ${text.slice(0, 240)}`);
  }
  return j;
}

async function download(url, dest) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download ${res.status} ${url.slice(0, 100)}`);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
}

async function readAnimName(path) {
  try {
    const doc = await io.read(path);
    const anim = doc.getRoot().listAnimations()[0];
    return anim?.getName() || null;
  } catch {
    return null;
  }
}

async function redownloadAnim(animTaskId, dest) {
  const task = await apiGet(`/animations/${animTaskId}`);
  if (task.status !== 'SUCCEEDED') {
    throw new Error(
      `task ${animTaskId} status=${task.status}` +
        (task.task_error?.message ? ` (${task.task_error.message})` : '')
    );
  }
  const glbUrl = task.result?.animation_glb_url;
  if (!glbUrl) throw new Error(`No animation_glb_url on ${animTaskId}`);
  await download(glbUrl, dest);
  return {
    animName: await readAnimName(dest),
    finishedAt: task.finished_at,
    expiresAt: task.expires_at,
    consumedCreditsHistorical: task.consumed_credits ?? 0,
  };
}

async function redownloadCharacter(rigTaskId, dest) {
  const task = await apiGet(`/rigging/${rigTaskId}`);
  if (task.status !== 'SUCCEEDED') {
    throw new Error(
      `rig ${rigTaskId} status=${task.status}` +
        (task.task_error?.message ? ` (${task.task_error.message})` : '')
    );
  }
  const glbUrl = task.result?.rigged_character_glb_url;
  if (!glbUrl) throw new Error(`No rigged_character_glb_url on ${rigTaskId}`);
  await download(glbUrl, dest);
  return {
    finishedAt: task.finished_at,
    expiresAt: task.expires_at,
    consumedCreditsHistorical: task.consumed_credits ?? 0,
  };
}

function printList(slugs) {
  for (const slug of slugs) {
    const manifestPath = join(CACHE, slug, 'originals', 'manifest.json');
    const manifest = loadJson(manifestPath, {});
    const rigTaskId = resolveRigTaskId(slug, manifest);
    console.log(`\n▶ ${slug}`);
    console.log(`  rigTaskId: ${rigTaskId || '(none)'}`);
    const clips = manifest.clips || {};
    const withId = [];
    const without = [];
    for (const [clip, meta] of Object.entries(clips)) {
      if (onlyClips && !onlyClips.has(clip)) continue;
      if (meta?.animTaskId) {
        withId.push(`  ${clip.padEnd(16)} ${meta.animTaskId}  action=${meta.actionId ?? '?'}`);
      } else {
        without.push(`  ${clip.padEnd(16)} (no animTaskId — local only / need meshy-gen-per-model)`);
      }
    }
    if (withId.length) {
      console.log('  redownloadable:');
      for (const line of withId) console.log(line);
    }
    if (without.length) {
      console.log('  missing task id:');
      for (const line of without) console.log(line);
    }
    if (!withId.length && !without.length) {
      console.log('  (empty manifest clips)');
    }
  }
}

async function main() {
  const slugs = listSlugs();
  if (!slugs.length) {
    console.error(
      'No models with originals/manifest.json under scripts/.meshy-per-model/'
    );
    process.exit(1);
  }

  if (listOnly) {
    printList(slugs);
    return;
  }

  if (!API_KEY && !dryRun) {
    console.error('MESHY_API_KEY missing');
    process.exit(1);
  }

  console.log('Mode: GET redownload only (0 credits). Never POSTs.');
  console.log('Models:', slugs.join(', '));
  if (onlyClips) console.log('Clips filter:', [...onlyClips].join(', '));
  if (wantCharacter) console.log('Also: Character_output.glb from rigTaskId');
  if (force) console.log('Force: redownload even when file exists');

  const report = {};
  let downloaded = 0;
  let kept = 0;
  let skipped = 0;
  let failed = 0;

  for (const slug of slugs) {
    const destDir = join(CACHE, slug, 'originals');
    mkdirSync(destDir, { recursive: true });
    const manifestPath = join(destDir, 'manifest.json');
    const manifest = loadJson(manifestPath, {
      slug,
      rigTaskId: null,
      clips: {},
      updatedAt: null,
    });
    const rigTaskId = resolveRigTaskId(slug, manifest);
    if (rigTaskId) manifest.rigTaskId = rigTaskId;

    console.log(`\n▶ ${slug}  rig=${rigTaskId || '(none)'}`);
    report[slug] = {
      rigTaskId,
      redownloaded: [],
      kept: [],
      skippedNoId: [],
      failed: [],
      character: null,
    };

    if (wantCharacter) {
      const charDest = join(destDir, 'Character_output.glb');
      if (existsSync(charDest) && !force) {
        console.log('  Character_output.glb: keep existing');
        report[slug].character = 'kept';
        kept++;
      } else if (!rigTaskId) {
        console.warn('  Character_output.glb: skip — no rigTaskId');
        report[slug].character = 'skipped-no-rig';
        skipped++;
      } else if (dryRun) {
        console.log(`  [dry] GET /rigging/${rigTaskId} → ${charDest}`);
        report[slug].character = 'dry';
      } else {
        try {
          const meta = await redownloadCharacter(rigTaskId, charDest);
          console.log(
            `  ✓ Character_output.glb  (historical ${meta.consumedCreditsHistorical} cr, free GET)`
          );
          report[slug].character = 'redownloaded';
          downloaded++;
          await new Promise((r) => setTimeout(r, 300));
        } catch (e) {
          console.error(`  ✗ Character_output.glb: ${e.message}`);
          report[slug].character = { error: e.message };
          failed++;
        }
      }
    }

    const clips = manifest.clips || {};
    const clipNames = Object.keys(clips).length
      ? Object.keys(clips)
      : Object.keys(ACTION_IDS);

    for (const clip of clipNames) {
      if (onlyClips && !onlyClips.has(clip)) continue;
      const meta = clips[clip] || {};
      const dest = join(destDir, meta.glb || `${clip}.glb`);
      const animTaskId = meta.animTaskId;

      if (!animTaskId) {
        if (existsSync(dest)) {
          console.log(
            `  ${clip}: keep local (no animTaskId — cannot redownload; gen via meshy-gen-per-model)`
          );
          report[slug].skippedNoId.push(clip);
          skipped++;
        } else {
          console.warn(
            `  ${clip}: missing file + no animTaskId — run meshy-gen-per-model (costs credits)`
          );
          report[slug].skippedNoId.push(clip);
          skipped++;
        }
        continue;
      }

      if (existsSync(dest) && !force) {
        const name = (await readAnimName(dest)) || meta.animName || '?';
        console.log(`  ${clip}: keep existing (${name})`);
        report[slug].kept.push(clip);
        kept++;
        continue;
      }

      if (dryRun) {
        console.log(`  [dry] GET /animations/${animTaskId} → ${dest}`);
        continue;
      }

      try {
        const result = await redownloadAnim(animTaskId, dest);
        const entry = manifest.clips[clip] || {};
        entry.animTaskId = animTaskId;
        entry.animName = result.animName || entry.animName || null;
        entry.finishedAt = result.finishedAt ?? entry.finishedAt;
        entry.expiresAt = result.expiresAt;
        entry.glb = meta.glb || `${clip}.glb`;
        entry.redownloadedAt = new Date().toISOString();
        entry.source = 'redownload-get';
        if (entry.actionId == null && ACTION_IDS[clip] != null) {
          entry.actionId = ACTION_IDS[clip];
        }
        // Historical credits already spent at create time — not billed again
        if (entry.credits == null) {
          entry.credits = result.consumedCreditsHistorical;
        }
        manifest.clips[clip] = entry;

        console.log(
          `  ✓ ${clip}  ${result.animName || '?'}  task=${animTaskId}  (0 new credits)`
        );
        report[slug].redownloaded.push(clip);
        downloaded++;
        await new Promise((r) => setTimeout(r, 300));
      } catch (e) {
        console.error(`  ✗ ${clip}: ${e.message}`);
        report[slug].failed.push({ clip, animTaskId, error: e.message });
        failed++;
      }
    }

    manifest.updatedAt = new Date().toISOString();
    if (!dryRun) {
      writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
      console.log(`  wrote ${manifestPath}`);
    }
  }

  console.log(
    `\nDone. redownloaded=${downloaded} kept=${kept} skippedNoId=${skipped} failed=${failed}`
  );
  console.log('Credits this run: 0 (GET only)');
  writeFileSync(
    join(CACHE, 'fetch-originals-report.json'),
    JSON.stringify(
      {
        at: new Date().toISOString(),
        mode: 'redownload-get',
        creditsThisRun: 0,
        downloaded,
        kept,
        skipped,
        failed,
        report,
      },
      null,
      2
    )
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
