#!/usr/bin/env node
/**
 * Install a Meshy Character_output (or any GLB) as public model.glb.
 *
 * Policy (fidelity):
 *   - NEVER decimate, remesh, or simplify triangles
 *   - Keep textures as-is (no recompress)
 *   - Drop embedded animation clips (clips live in anims/*.glb)
 *
 * Usage:
 *   node scripts/install-character-model.mjs --slug=zombie \
 *     --from=/path/to/Character_output.glb
 *   node scripts/install-character-model.mjs --slug=zombie \
 *     --from=/home/clawdyboombots/Downloads/Meshy_AI_Moonlit_Gravedigger_F_biped.zip
 */
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  copyFileSync,
  readdirSync,
  statSync,
} from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { execSync } from 'child_process';
import { tmpdir } from 'os';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');

const argv = process.argv.slice(2);
const slug =
  argv.find((a) => a.startsWith('--slug='))?.split('=')[1] || 'zombie';
const from = argv.find((a) => a.startsWith('--from='))?.split('=')[1];
const minTris = Number(
  argv.find((a) => a.startsWith('--min-tris='))?.split('=')[1] || 3000
);

if (!from) {
  console.error('Need --from=/path/to/Character_output.glb or .zip');
  process.exit(1);
}

function parseGlb(buf) {
  if (buf.toString('utf8', 0, 4) !== 'glTF') throw new Error('Not a GLB');
  const jsonLen = buf.readUInt32LE(12);
  const jsonType = buf.toString('utf8', 16, 20);
  if (jsonType !== 'JSON') throw new Error('Missing JSON chunk');
  const jsonStart = 20;
  const jsonEnd = jsonStart + jsonLen;
  const js = JSON.parse(buf.toString('utf8', jsonStart, jsonEnd));
  let binPayload = Buffer.alloc(0);
  if (jsonEnd + 8 <= buf.length) {
    const binLen = buf.readUInt32LE(jsonEnd);
    const binType = buf.toString('utf8', jsonEnd + 4, jsonEnd + 8);
    if (binType.startsWith('BIN')) {
      binPayload = buf.subarray(jsonEnd + 8, jsonEnd + 8 + binLen);
    }
  }
  return { js, binPayload };
}

function writeGlb(js, binPayload) {
  let jsonBytes = Buffer.from(JSON.stringify(js), 'utf8');
  while (jsonBytes.length % 4) {
    jsonBytes = Buffer.concat([jsonBytes, Buffer.from(' ')]);
  }
  let bin = binPayload;
  while (bin.length % 4) {
    bin = Buffer.concat([bin, Buffer.from([0])]);
  }
  const jsonChunk = Buffer.alloc(8 + jsonBytes.length);
  jsonChunk.writeUInt32LE(jsonBytes.length, 0);
  jsonChunk.write('JSON', 4, 4, 'utf8');
  jsonBytes.copy(jsonChunk, 8);

  const binChunk = Buffer.alloc(8 + bin.length);
  binChunk.writeUInt32LE(bin.length, 0);
  binChunk.write('BIN\0', 4, 4, 'utf8');
  bin.copy(binChunk, 8);

  const total = 12 + jsonChunk.length + binChunk.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(total, 8);
  return Buffer.concat([header, jsonChunk, binChunk]);
}

function meshStats(js) {
  const accessors = js.accessors || [];
  let verts = 0;
  let tris = 0;
  for (const m of js.meshes || []) {
    for (const prim of m.primitives || []) {
      const pos = prim.attributes?.POSITION;
      if (pos != null) verts += accessors[pos]?.count || 0;
      if (prim.indices != null && (prim.mode ?? 4) === 4) {
        tris += Math.floor((accessors[prim.indices]?.count || 0) / 3);
      }
    }
  }
  return {
    verts,
    tris,
    anims: (js.animations || []).length,
    images: (js.images || []).length,
  };
}

function resolveSource(fromPath) {
  if (fromPath.endsWith('.zip')) {
    const dir = join(tmpdir(), `meshy-install-${slug}-${Date.now()}`);
    mkdirSync(dir, { recursive: true });
    execSync(`unzip -o -q ${JSON.stringify(fromPath)} -d ${JSON.stringify(dir)}`);
    const stack = [dir];
    const found = [];
    while (stack.length) {
      const d = stack.pop();
      for (const name of readdirSync(d)) {
        const p = join(d, name);
        if (statSync(p).isDirectory()) stack.push(p);
        else if (name.endsWith('.glb')) found.push(p);
      }
    }
    const char = found.find((p) => /Character_output/i.test(p));
    if (char) {
      console.log(`  from zip → ${char}`);
      return char;
    }
    if (found.length) return found[0];
    throw new Error(`No .glb in zip ${fromPath}`);
  }
  if (!existsSync(fromPath)) throw new Error(`Missing ${fromPath}`);
  return fromPath;
}

const srcPath = resolveSource(from);
const destDir = join(ROOT, 'public/models/fighters', slug);
const dest = join(destDir, 'model.glb');
mkdirSync(destDir, { recursive: true });

const buf = readFileSync(srcPath);
const { js, binPayload } = parseGlb(buf);
const before = meshStats(js);
console.log(
  `source: verts=${before.verts} tris=${before.tris} anims=${before.anims} images=${before.images}`
);

if (before.tris > 0 && before.tris < minTris) {
  console.error(
    `REFUSED: source has only ${before.tris} tris (min ${minTris}). ` +
      `Looks remeshed/low-poly — refuse to install as model.glb.`
  );
  process.exit(2);
}

// Policy: strip embedded clips only. Never touch mesh / textures / materials.
js.animations = [];
const out = writeGlb(js, binPayload);

if (existsSync(dest)) {
  const bak = dest + '.prev.bak';
  copyFileSync(dest, bak);
  console.log(`  backup → ${bak}`);
}
writeFileSync(dest, out);
const after = meshStats(js);
console.log(
  `wrote ${dest}\n  verts=${after.verts} tris=${after.tris} anims=${after.anims} images=${after.images}` +
    ` size=${(out.length / 1e6).toFixed(2)}MB`
);
console.log('  (no triangle simplify; texture bytes unchanged)');
