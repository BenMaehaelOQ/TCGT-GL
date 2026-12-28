#!/usr/bin/env node
/**
 * Generate combat status icons via fal.ai (stub / dry-run safe).
 *
 * Replaces placeholder SVGs under public/images/combat-icons/ with
 * fal-generated plates when FAL_KEY is set. Without a key, prints the
 * planned prompts and exits 0 — safe for CI / local without secrets.
 *
 * Usage:
 *   node scripts/generate-combat-icons-fal.mjs           # dry-run
 *   node scripts/generate-combat-icons-fal.mjs --write   # call fal if FAL_KEY set
 *   # loads .env automatically when present
 *   node scripts/generate-combat-icons-fal.mjs --write
 *
 * Env (first match wins):
 *   FAL_KEY | FAL_API_KEY | FAI_API_KEY   fal.ai API key (required for --write)
 *
 * Notes:
 *   - Catalog source of truth: src/ui/combatIconCatalog.ts
 *   - Keep ids/filenames in sync with COMBAT_ICON_CATALOG urls
 *   - fal model default: fal-ai/flux/dev (swap via --model=)
 *   - Output: public/images/combat-icons/<id>.png (SVG placeholders remain fallback)
 */

import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const OUT_DIR = join(ROOT, 'public', 'images', 'combat-icons');

/** Load KEY=VAL from .env without printing secrets. */
function loadDotEnv() {
  const p = join(ROOT, '.env');
  if (!existsSync(p)) return;
  const text = readFileSync(p, 'utf8');
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i < 1) continue;
    const k = t.slice(0, i).trim();
    let v = t.slice(i + 1).trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1);
    }
    if (process.env[k] == null || process.env[k] === '') process.env[k] = v;
  }
}

function falCredentials() {
  return (
    process.env.FAL_KEY ||
    process.env.FAL_API_KEY ||
    process.env.FAI_API_KEY ||
    ''
  );
}

/** Keep in lockstep with src/ui/combatIconCatalog.ts ids. */
const ICONS = [
  {
    id: 'haste',
    label: 'Haste',
    prompt:
      'game UI status icon, golden lightning bolt speed buff, brass rim circle, dark steampunk plate, flat vector, transparent feel, no text',
  },
  {
    id: 'slow',
    label: 'Slow',
    prompt:
      'game UI status icon, blue double chevron left slow debuff, brass rim circle, dark plate, flat vector, no text',
  },
  {
    id: 'burn',
    label: 'Burn',
    prompt:
      'game UI status icon, orange flame burn DoT, brass rim circle, dark plate, flat vector, no text',
  },
  {
    id: 'curse',
    label: 'Curse',
    prompt:
      'game UI status icon, purple cursed star mark, brass rim circle, dark occult plate, flat vector, no text',
  },
  {
    id: 'lift',
    label: 'Lift',
    prompt:
      'game UI status icon, cyan upward arrow lift, brass rim circle, dark plate, flat vector, no text',
  },
  {
    id: 'lift2x',
    label: 'Lift ×2',
    prompt:
      'game UI status icon, double teal upward arrows lift boost, brass rim circle, dark plate, flat vector, no text',
  },
  {
    id: 'ward',
    label: 'Ward',
    prompt:
      'game UI status icon, brass shield ward absorb, gold cross, dark plate, flat vector, no text',
  },
  {
    id: 'stun',
    label: 'Stun',
    prompt:
      'game UI status icon, golden stun star burst, brass rim circle, dark plate, flat vector, no text',
  },
  {
    id: 'sprint',
    label: 'Sprint',
    prompt:
      'game UI status icon, green motion lines sprint, brass rim circle, dark plate, flat vector, no text',
  },
  {
    id: 'air',
    label: 'Air',
    prompt:
      'game UI status icon, pale blue spiral air/tornado, brass rim circle, dark plate, flat vector, no text',
  },
];

const argv = process.argv.slice(2);
const write = argv.includes('--write');
const model =
  argv.find((a) => a.startsWith('--model='))?.split('=')[1] ||
  'fal-ai/flux/dev';

function banner() {
  console.log('combat icons · fal generator');
  console.log(`  out:   ${OUT_DIR}`);
  console.log(`  model: ${model}`);
  console.log(`  mode:  ${write ? 'write' : 'dry-run'}`);
  console.log(`  count: ${ICONS.length}`);
}

async function generateOne(icon, fal) {
  const result = await fal.subscribe(model, {
    input: {
      prompt: icon.prompt,
      image_size: 'square_hd',
      num_images: 1,
      enable_safety_checker: true,
    },
  });
  const url =
    result?.data?.images?.[0]?.url ||
    result?.images?.[0]?.url ||
    result?.data?.image?.url;
  if (!url) {
    throw new Error(`No image url in fal response for ${icon.id}`);
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`fetch ${url} → ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const out = join(OUT_DIR, `${icon.id}.png`);
  writeFileSync(out, buf);
  console.log(`  wrote ${out} (${buf.length} bytes)`);
}

async function main() {
  loadDotEnv();
  banner();
  mkdirSync(OUT_DIR, { recursive: true });

  for (const icon of ICONS) {
    console.log(`- ${icon.id}: ${icon.prompt.slice(0, 72)}…`);
  }

  if (!write) {
    console.log(
      '\nDry-run only. Pass --write and set FAL_KEY / FAI_API_KEY to generate PNGs.'
    );
    console.log('Placeholder SVGs already live under public/images/combat-icons/.');
    process.exit(0);
  }

  const key = falCredentials();
  if (!key) {
    console.error(
      'No fal key (FAL_KEY | FAL_API_KEY | FAI_API_KEY) — refusing --write.'
    );
    process.exit(1);
  }
  console.log('credentials: present (from env / .env)');

  // Dynamic import so dry-run never needs @fal-ai/client installed.
  let fal;
  try {
    const mod = await import('@fal-ai/client');
    fal = mod.fal;
    fal.config({ credentials: key });
  } catch (err) {
    console.error(
      'Missing @fal-ai/client. Install with: npm i -D @fal-ai/client'
    );
    console.error(String(err?.message || err));
    process.exit(1);
  }

  for (const icon of ICONS) {
    process.stdout.write(`generating ${icon.id}… `);
    try {
      await generateOne(icon, fal);
    } catch (err) {
      console.error(`FAIL ${icon.id}:`, err?.message || err);
    }
  }

  console.log('done. PNGs written; catalog should reference *.png (see combatIconCatalog.ts).');
  if (existsSync(join(OUT_DIR, 'haste.svg'))) {
    console.log('(SVGs remain on disk as offline fallbacks.)');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
