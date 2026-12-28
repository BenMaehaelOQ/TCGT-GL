#!/usr/bin/env node
/**
 * Generate map palette ground/wall albedos + equirect skyboxes via fal.ai.
 *
 * Prompts are a **pack × surface matrix** — not "mood + surface name".
 * Each cell is written for that biome only.
 *
 * Usage:
 *   node scripts/generate-map-palettes-fal.mjs              # dry-run (print matrix)
 *   node scripts/generate-map-palettes-fal.mjs --write      # tiles + sky
 *   node scripts/generate-map-palettes-fal.mjs --write --tiles
 *   node scripts/generate-map-palettes-fal.mjs --write --sky
 *   node scripts/generate-map-palettes-fal.mjs --write --pack=coral_shoal
 *
 * Env: FAL_KEY | FAL_API_KEY | FAI_API_KEY (loads .env)
 */

import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const OUT = join(ROOT, 'public', 'images', 'map-palettes');

/** Shared technical constraints — never the creative content. */
const TECH =
  'seamless tileable game albedo texture, top-down orthographic, flat even lighting, no perspective, no 3d objects, no characters, no UI, no text, no watermark, square composition';

/**
 * Pack × surface prompt matrix.
 * Surfaces: grass, dirt, sand, water, wall, hall (path stone), room (chamber floor)
 * Skip a surface with `null` if that pack shouldn't have it (we still write a
 * biome-true substitute so runtime URLs always resolve).
 */
const PACKS = [
  {
    id: 'abyss_tide',
    label: 'Abyss Tide — deep undercroft / flooded basalt',
    sky: `equirectangular 360 degree sky panorama for a game skybox, deep midnight ocean storm ceiling, broken moonlight through heavy clouds, cold blue-black mist, upper hemisphere only, no ground plane, no characters, no text, no watermark`,
    surfaces: {
      grass:
        `${TECH}, wet black-green kelp and abyssal moss mat, slick dark algae patches, cold ocean undercroft floor, desaturated teal-black greens`,
      dirt:
        `${TECH}, slick basalt silt packed path, dark wet mud with faint water sheen, abyssal undercroft walkway, near-black brown-blue`,
      sand:
        `${TECH}, dark volcanic grit and wet black sand, fine crushed basalt grains, cold undercroft, charcoal grey-blue`,
      water:
        `${TECH}, deep navy still pool surface, faint moonlight caustics, cold abyss water, almost black with blue rim light`,
      wall:
        `${TECH}, wet basalt block masonry, dark blue-grey stone bricks, cold ocean undercroft walls, subtle foam salt stains`,
      hall:
        `${TECH}, worn basalt flagstone corridor path, dark wet stone, cold undercroft hallway floor`,
      room:
        `${TECH}, large abyssal chamber basalt slabs, wet dark stone with thin moss seams, cold undercroft room floor`,
    },
  },
  {
    id: 'brass_foundry',
    label: 'Brass Foundry — industrial steampunk interior',
    sky: `equirectangular 360 degree sky panorama for a game skybox, smoky industrial foundry sky, ember ash haze, brass-brown dusk pollution clouds, warm soot atmosphere, no ground plane, no characters, no text, no watermark`,
    surfaces: {
      grass:
        `${TECH}, sparse soot-stained moss and industrial scrub, not lawn, foundry floor edges, olive-brown dead moss with cinder flecks`,
      dirt:
        `${TECH}, packed cinder and coal-dust path, industrial foundry floor dirt, warm brown-black soot, scuff marks`,
      sand:
        `${TECH}, brass filings and ash grit floor, warm metallic dust, foundry waste sand, copper-brown greys`,
      water:
        `${TECH}, oily industrial runoff puddle surface, rainbow oil sheen on dark water, foundry drain water, brown-black with iridescence`,
      wall:
        `${TECH}, sooty brick and riveted brass plate cladding, steampunk industrial wall, warm copper and black brick`,
      hall:
        `${TECH}, iron grate and worn stone foundry corridor, warm industrial path, brass-stained concrete`,
      room:
        `${TECH}, large foundry chamber floor, scorched stone with brass inlay seams, warm industrial workshop floor`,
    },
  },
  {
    id: 'coral_shoal',
    label: 'Coral Shoal — tropical reef shallows',
    sky: `equirectangular 360 degree sky panorama for a game skybox, tropical dawn high atmosphere, soft teal-to-pink gradient, light cirrus clouds, warm coastal light, no ground plane, no characters, no text, no watermark`,
    surfaces: {
      grass:
        `${TECH}, bright seagrass and beach scrub turf, tropical coastal green, sunlit shallow-water meadow, lime and teal greens`,
      dirt:
        `${TECH}, wet packed beach path, damp sand-dirt mix with shell flecks, tropical shore walkway, warm tan-brown`,
      sand:
        `${TECH}, pale tropical beach sand, fine bright grains, soft shadows, coral shoal shore, cream and warm white`,
      water:
        `${TECH}, clear turquoise shallow reef water, bright caustics, tropical lagoon surface, cyan-teal`,
      wall:
        `${TECH}, sun-bleached coral stone and sand-brick wall, tropical coastal masonry, cream coral pinks`,
      hall:
        `${TECH}, boardwalk-adjacent packed sand and pale stone path, tropical resort path, light tan`,
      room:
        `${TECH}, open coral plaza floor, mixed pale sand and bleached stone, bright tropical chamber floor`,
    },
  },
  {
    id: 'obsidian_rift',
    label: 'Obsidian Rift — volcanic void',
    sky: `equirectangular 360 degree sky panorama for a game skybox, ash-choked volcanic night sky, dull magma glow under black clouds, violet void haze, no ground plane, no characters, no text, no watermark`,
    surfaces: {
      grass:
        `${TECH}, dead black scrub and charred brush mat, volcanic dead flora, not green lawn, charcoal purple-brown brittle stalks`,
      dirt:
        `${TECH}, scorched volcanic dirt path, cracked black earth, ash dust, rift walkway, near-black with ember flecks`,
      sand:
        `${TECH}, black volcanic ash sand, fine dark grains, obsidian dust, rift floor, charcoal grey`,
      water:
        `${TECH}, still black-glass volcanic pool, dark mirror water, faint violet reflection, abyss rift water`,
      wall:
        `${TECH}, fractured obsidian and basalt wall, glassy black stone, volcanic rift masonry, purple-black`,
      hall:
        `${TECH}, cracked obsidian corridor path, volcanic glass flagstones, dark rift hallway`,
      room:
        `${TECH}, volcanic chamber floor of fused black rock, ash seams, dark purple-grey room floor`,
    },
  },
];

const SURFACE_ORDER = [
  'grass',
  'dirt',
  'sand',
  'water',
  'wall',
  'hall',
  'room',
];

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

function falKey() {
  return (
    process.env.FAL_KEY ||
    process.env.FAL_API_KEY ||
    process.env.FAI_API_KEY ||
    ''
  );
}

const argv = process.argv.slice(2);
const write = argv.includes('--write');
const onlySky = argv.includes('--sky') && !argv.includes('--tiles');
const onlyTiles = argv.includes('--tiles') && !argv.includes('--sky');
const doTiles = !onlySky;
const doSky = !onlyTiles;
const packFilter = argv
  .find((a) => a.startsWith('--pack='))
  ?.split('=')[1];
const model =
  argv.find((a) => a.startsWith('--model='))?.split('=')[1] ||
  'fal-ai/flux/dev';

async function gen(fal, prompt, outPath, size = 'square_hd') {
  const result = await fal.subscribe(model, {
    input: {
      prompt,
      image_size: size,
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

function printMatrix(packs) {
  for (const pack of packs) {
    console.log(`\n## ${pack.id} — ${pack.label}`);
    for (const name of SURFACE_ORDER) {
      const p = pack.surfaces[name];
      if (!p) {
        console.log(`  ${name}: (skip)`);
        continue;
      }
      console.log(`  ${name}: ${p.slice(0, 100)}…`);
    }
    console.log(`  sky: ${pack.sky.slice(0, 100)}…`);
  }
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

  console.log('map palettes · fal (pack × surface matrix)');
  console.log(`  model: ${model}`);
  console.log(`  mode:  ${write ? 'write' : 'dry-run'}`);
  console.log(`  tiles: ${doTiles} sky: ${doSky}`);
  printMatrix(packs);

  if (!write) {
    console.log('\nDry-run only. Pass --write with FAI_API_KEY in .env to generate.');
    process.exit(0);
  }

  const key = falKey();
  if (!key) {
    console.error('No fal key (FAL_KEY | FAI_API_KEY)');
    process.exit(1);
  }
  console.log('\ncredentials: present');

  const { fal } = await import('@fal-ai/client');
  fal.config({ credentials: key });

  for (const pack of packs) {
    const dir = join(OUT, pack.id);
    mkdirSync(dir, { recursive: true });
    console.log(`\n→ ${pack.id}`);
    if (doTiles) {
      for (const name of SURFACE_ORDER) {
        const prompt = pack.surfaces[name];
        if (!prompt) continue;
        process.stdout.write(`  ${name}… `);
        try {
          await gen(fal, prompt, join(dir, `${name}.png`));
        } catch (e) {
          console.error('FAIL', e?.message || e);
        }
      }
    }
    if (doSky) {
      process.stdout.write(`  sky_equirect… `);
      try {
        await gen(
          fal,
          pack.sky,
          join(dir, 'sky_equirect.png'),
          'landscape_16_9'
        );
      } catch {
        try {
          await gen(fal, pack.sky, join(dir, 'sky_equirect.png'), 'square_hd');
        } catch (e2) {
          console.error('FAIL', e2?.message || e2);
        }
      }
    }
  }
  console.log('\ndone. Hard-refresh the game to pick up new albedos.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
