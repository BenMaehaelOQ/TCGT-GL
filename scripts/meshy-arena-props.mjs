#!/usr/bin/env node
/**
 * Generate / download arena props via Meshy Text-to-3D (lowpoly).
 *
 * Community marketplace GLBs are NOT exposed on the public OpenAPI (only the
 * website). This script uses the same credit balance + lowpoly mode so props
 * ship at game-scale polycount without a separate remesh pass.
 *
 *   node scripts/meshy-arena-props.mjs              # poll existing / create missing
 *   node scripts/meshy-arena-props.mjs --force      # recreate all
 *   node scripts/meshy-arena-props.mjs --status     # list tasks only
 *
 * Env: MESHY_API_KEY from .env
 * Out: public/models/structures/*.glb + public/models/flora/*.glb
 */
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
for (const p of [join(ROOT, '.env')]) {
  if (!existsSync(p)) continue;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

const KEY = process.env.MESHY_API_KEY;
const BASE = 'https://api.meshy.ai/openapi/v2';
const CACHE = join(ROOT, 'scripts/.meshy-arena-props.json');
const force = process.argv.includes('--force');
const statusOnly = process.argv.includes('--status');

/** id → { out, prompt, kind: structure|flora } */
const PROPS = {
  tree_pine: {
    out: 'public/models/flora/tree_pine.glb',
    kind: 'flora',
    prompt:
      'low poly game environment pine tree, simple trunk, sparse canopy, stylized, clean silhouette, no base platform, no pot',
  },
  tree_oak: {
    out: 'public/models/flora/tree_oak.glb',
    kind: 'flora',
    prompt:
      'low poly game oak tree, chunky trunk, rounded canopy, stylized environment prop, no pot, flat ground contact',
  },
  rock_cluster: {
    out: 'public/models/structures/rock_cluster.glb',
    kind: 'structure',
    prompt:
      'low poly mossy rock cluster, three stacked stones, game environment prop, flat base',
  },
  ruin_pillar: {
    out: 'public/models/structures/ruin_pillar.glb',
    kind: 'structure',
    prompt:
      'low poly broken stone pillar ruin, weathered grey stone, dungeon prop, flat base',
  },
  shrine_small: {
    out: 'public/models/structures/shrine_small.glb',
    kind: 'structure',
    prompt:
      'low poly small stone shrine altar, fantasy dungeon prop, flat base, simple geometry',
  },
  crate_stack: {
    out: 'public/models/structures/crate_stack.glb',
    kind: 'structure',
    prompt:
      'low poly wooden crate stack two crates, game prop, flat base, clean boxes',
  },
};

if (!KEY) {
  console.error('Set MESHY_API_KEY in .env');
  process.exit(1);
}

async function api(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: {
      Authorization: `Bearer ${KEY}`,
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
    throw new Error(`Meshy ${res.status} ${path}: ${text.slice(0, 300)}`);
  }
  return data;
}

function loadCache() {
  if (!existsSync(CACHE)) return {};
  return JSON.parse(readFileSync(CACHE, 'utf8'));
}

function saveCache(c) {
  writeFileSync(CACHE, JSON.stringify(c, null, 2));
}

async function createPreview(prompt) {
  const body = {
    mode: 'preview',
    prompt,
    model_type: 'lowpoly',
    target_formats: ['glb'],
    auto_size: true,
    origin_at: 'bottom',
  };
  const r = await api('/text-to-3d', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return r.result;
}

async function getTask(id) {
  return api(`/text-to-3d/${id}`);
}

async function download(url, dest) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download ${res.status} ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, buf);
  return buf.length;
}

async function main() {
  const cache = loadCache();
  if (statusOnly) {
    for (const [id, meta] of Object.entries(cache)) {
      const t = await getTask(meta.taskId);
      console.log(id, t.status, t.progress, meta.out);
    }
    return;
  }

  for (const [id, def] of Object.entries(PROPS)) {
    const abs = join(ROOT, def.out);
    if (!force && existsSync(abs) && existsSync(abs) && (cache[id]?.done)) {
      console.log(`skip ${id} (exists)`);
      continue;
    }
    let taskId = !force && cache[id]?.taskId;
    if (!taskId) {
      console.log(`create ${id}…`);
      taskId = await createPreview(def.prompt);
      cache[id] = { taskId, out: def.out, kind: def.kind };
      saveCache(cache);
    }
    // poll
    for (let i = 0; i < 90; i++) {
      const t = await getTask(taskId);
      process.stdout.write(
        `\r${id} ${t.status} ${t.progress ?? 0}%   `
      );
      if (t.status === 'SUCCEEDED') {
        const glb = t.model_urls?.glb;
        if (!glb) throw new Error(`${id}: no glb url`);
        const n = await download(glb, abs);
        cache[id] = { ...cache[id], done: true, bytes: n };
        saveCache(cache);
        console.log(`\n  → ${def.out} (${n} bytes)`);
        break;
      }
      if (t.status === 'FAILED' || t.status === 'CANCELED') {
        console.error(`\n${id} failed`, t.task_error);
        break;
      }
      await new Promise((r) => setTimeout(r, 4000));
    }
  }
  console.log('done. wire catalog if new files landed.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
