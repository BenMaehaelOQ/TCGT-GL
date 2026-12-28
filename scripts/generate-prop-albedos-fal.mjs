#!/usr/bin/env node
/**
 * FAL albedos for arena Meshy props — pack × prop-family matrix.
 *
 * Auth (this project): FAI_API_KEY in .env (also accepts FAL_KEY | FAL_API_KEY).
 *
 *   node scripts/generate-prop-albedos-fal.mjs
 *   node scripts/generate-prop-albedos-fal.mjs --write
 *   node scripts/generate-prop-albedos-fal.mjs --write --pack=coral_shoal
 *
 * Out: public/images/prop-albedos/{packId}/{prop}.png
 */
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const OUT = join(ROOT, 'public', 'images', 'prop-albedos');

function loadDotEnv() {
  const p = join(ROOT, '.env');
  if (!existsSync(p)) return;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i < 1) continue;
    const k = t.slice(0, i).trim();
    let v = t.slice(i + 1).trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    )
      v = v.slice(1, -1);
    if (process.env[k] == null || process.env[k] === '') process.env[k] = v;
  }
}

/** Canonical key for this repo is FAI_API_KEY. */
function falKey() {
  return (
    process.env.FAI_API_KEY ||
    process.env.FAL_KEY ||
    process.env.FAL_API_KEY ||
    ''
  );
}

const TECH =
  'seamless tileable game albedo texture, orthographic material close-up, flat even lighting, mid luminance readable, no perspective, no characters, no UI, no text, no watermark, square';

const PROPS = [
  {
    id: 'tree_bark',
    prompt: (pack) =>
      `${TECH}, ${pack.bark}, tree bark surface only, vertical grain`,
  },
  {
    id: 'tree_canopy',
    prompt: (pack) =>
      `${TECH}, ${pack.canopy}, dense foliage canopy top-down, leaf mat`,
  },
  {
    id: 'rock',
    prompt: (pack) =>
      `${TECH}, ${pack.rock}, natural rock surface, game environment prop`,
  },
  {
    id: 'ruin_stone',
    prompt: (pack) =>
      `${TECH}, ${pack.stone}, weathered ruin masonry stone block`,
  },
  {
    id: 'shrine_stone',
    prompt: (pack) =>
      `${TECH}, ${pack.stone}, carved shrine stone, subtle ritual wear`,
  },
  {
    id: 'crate_wood',
    prompt: (pack) =>
      `${TECH}, ${pack.wood}, wooden crate plank boards, game prop wood`,
  },
];

const PACKS = [
  {
    id: 'abyss_tide',
    label: 'cold abyssal undercroft',
    bark: 'wet dark basalt-stained wood-like kelp-bark, teal-black damp',
    canopy: 'dark abyssal kelp-moss canopy, desaturated teal greens',
    rock: 'slick wet basalt rock, cold blue-grey',
    stone: 'wet basalt ashlar, salt foam stains, cold blue-grey',
    wood: 'waterlogged dark crate wood, salt-bleached edges',
  },
  {
    id: 'brass_foundry',
    label: 'industrial steampunk foundry',
    bark: 'soot-stained sparse industrial scrub bark, warm brown-black',
    canopy: 'sparse soot moss canopy, olive-brown dead scrub',
    rock: 'scorched slag rock with brass flecks, warm grey-brown',
    stone: 'sooty brick and brass-stained stone',
    wood: 'scorched crate wood, soot and brass dust',
  },
  {
    id: 'coral_shoal',
    label: 'bright coastal coral shoal',
    bark: 'salt-bleached driftwood bark, peach-tan',
    canopy: 'bright coastal scrub canopy, teal-green sparse leaves',
    rock: 'coral limestone rock, shell flecks, bright sand tones',
    stone: 'salt-bleached coastal stone, warm coral tints',
    wood: 'sun-bleached crate wood, coastal light wood',
  },
  {
    id: 'obsidian_rift',
    label: 'volcanic ash obsidian rift',
    bark: 'charred blackened bark, purple-ash dust',
    canopy: 'dead ash scrub canopy, desaturated purple-brown brittle',
    rock: 'obsidian and scoria rock, charcoal purple mid luminance',
    stone: 'obsidian block masonry, volcanic ash grey-purple',
    wood: 'burnt crate wood, charcoal with warm scorch',
  },
];

const argv = process.argv.slice(2);
const write = argv.includes('--write');
const packFilter = argv.find((a) => a.startsWith('--pack='))?.split('=')[1];
const model =
  argv.find((a) => a.startsWith('--model='))?.split('=')[1] ||
  'fal-ai/flux/dev';

async function gen(fal, prompt, outPath) {
  const result = await fal.subscribe(model, {
    input: {
      prompt,
      image_size: 'square_hd',
      num_images: 1,
      enable_safety_checker: true,
    },
  });
  const url =
    result?.data?.images?.[0]?.url ||
    result?.images?.[0]?.url ||
    result?.data?.image?.url;
  if (!url) throw new Error('no image url');
  const res = await fetch(url);
  if (!res.ok) throw new Error(`fetch ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  writeFileSync(outPath, buf);
  console.log(`  wrote ${outPath} (${buf.length} B)`);
}

async function main() {
  loadDotEnv();
  let packs = PACKS;
  if (packFilter) {
    packs = PACKS.filter((p) => p.id === packFilter);
    if (!packs.length) {
      console.error(`Unknown pack: ${packFilter}`);
      process.exit(1);
    }
  }

  console.log('prop albedos · fal (pack × prop)');
  console.log(`  model: ${model}`);
  console.log(`  mode:  ${write ? 'write' : 'dry-run'}`);
  console.log(`  key:   FAI_API_KEY first (then FAL_*)`);

  for (const pack of packs) {
    console.log(`\n## ${pack.id}`);
    for (const prop of PROPS) {
      console.log(`  ${prop.id}: ${prop.prompt(pack).slice(0, 90)}…`);
    }
  }

  if (!write) {
    console.log(
      '\nDry-run. Pass --write with FAI_API_KEY in .env to generate.'
    );
    process.exit(0);
  }

  const key = falKey();
  if (!key) {
    console.error('No fal key — set FAI_API_KEY in .env');
    process.exit(1);
  }

  const { fal } = await import('@fal-ai/client');
  fal.config({ credentials: key });

  for (const pack of packs) {
    const dir = join(OUT, pack.id);
    mkdirSync(dir, { recursive: true });
    console.log(`\nGenerating ${pack.id}…`);
    for (const prop of PROPS) {
      const outPath = join(dir, `${prop.id}.png`);
      if (existsSync(outPath) && !argv.includes('--force')) {
        console.log(`  skip ${prop.id} (exists)`);
        continue;
      }
      try {
        await gen(fal, prop.prompt(pack), outPath);
      } catch (e) {
        console.error(`  FAIL ${prop.id}:`, e.message || e);
      }
    }
  }
  console.log('\ndone');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
