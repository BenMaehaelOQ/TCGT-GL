#!/usr/bin/env node
/**
 * sync-model-bind-from-originals
 *
 * Copy joint local TRS + inverse-bind matrices from a Meshy original pack
 * onto public model.glb so pure-coordinate anims land correctly.
 *
 * Why: originals look right because mesh+skin+anim share one bind.
 * public model.glb often has a different joint rest (especially pepe /
 * dark_mage / water_wizard). Playing raw pack quats on the wrong bind
 * collapses legs / spins the torso — which is NOT an original problem.
 *
 * Keeps model mesh + textures. Only rewrites skin joints + IBM.
 * NEVER remesh / simplify / re-encode geometry.
 * Prefers originals/walk.glb bind (loco), falls back to idle.
 *
 *   node scripts/sync-model-bind-from-originals.mjs
 *   node scripts/sync-model-bind-from-originals.mjs --model=pepe
 */
import {
  existsSync,
  copyFileSync,
  unlinkSync,
  mkdirSync,
} from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { createDecoderModule } from 'draco3dgltf';

const __dirname = dirname(fileURLToPath(import.meta.url));
// Tool lives under meshy-fighters-latest-…/_tools/ — repo root is two levels up.
// Prefer Card-Summoner layout (public/models/fighters) when present.
const TOOL_PARENT = join(__dirname, '..');
const REPO_ROOT = existsSync(join(TOOL_PARENT, '..', 'public', 'models', 'fighters'))
  ? join(TOOL_PARENT, '..')
  : TOOL_PARENT;
const ROOT = REPO_ROOT;
const FIGHTERS = join(ROOT, 'public/models/fighters');
const CACHE = join(ROOT, 'scripts/.meshy-per-model');

const argv = process.argv.slice(2);
const modelsArg = argv.find((a) => a.startsWith('--model='))?.split('=')[1];
const onlyModels = modelsArg
  ? modelsArg.split(',').map((s) => s.trim()).filter(Boolean)
  : ['pepe', 'mumu', 'dark_mage', 'water_wizard', 'zombie'];

// Decoder only — never re-encode with Draco (avoids accidental mesh recompress).
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    'draco3d.decoder': await createDecoderModule(),
  });

function qNorm(q) {
  const n = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
}
function quatAngle(a, b) {
  const d = Math.min(
    1,
    Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3])
  );
  return (2 * Math.acos(d) * 180) / Math.PI;
}

function pickBindSource(slug) {
  const orig = join(CACHE, slug, 'originals');
  for (const name of ['walk.glb', 'idle.glb', 'run.glb']) {
    const p = join(orig, name);
    if (existsSync(p)) return p;
  }
  return null;
}

async function syncSlug(slug) {
  const modelPath = join(FIGHTERS, slug, 'model.glb');
  const srcPath = pickBindSource(slug);
  if (!existsSync(modelPath)) {
    console.warn(`skip ${slug}: no model.glb`);
    return false;
  }
  if (!srcPath) {
    console.warn(`skip ${slug}: no originals`);
    return false;
  }

  const model = await io.read(modelPath);
  const src = await io.read(srcPath);
  const mSkin = model.getRoot().listSkins()[0];
  const sSkin = src.getRoot().listSkins()[0];
  if (!mSkin || !sSkin) {
    console.warn(`skip ${slug}: missing skin`);
    return false;
  }

  const sJoints = new Map(sSkin.listJoints().map((j) => [j.getName(), j]));
  let nT = 0;
  let nR = 0;
  let maxR = 0;
  let worst = '';

  for (const j of mSkin.listJoints()) {
    const srcJ = sJoints.get(j.getName());
    if (!srcJ) continue;
    const beforeR = qNorm([...j.getRotation()]);
    const afterR = qNorm([...srcJ.getRotation()]);
    const d = quatAngle(beforeR, afterR);
    if (d > maxR) {
      maxR = d;
      worst = j.getName();
    }
    j.setTranslation([...srcJ.getTranslation()]);
    j.setRotation([...srcJ.getRotation()]);
    j.setScale([...srcJ.getScale()]);
    nT++;
    if (d > 0.5) nR++;
  }

  // IBM: copy when joint order+names match; else leave model IBM
  const mIBM = mSkin.getInverseBindMatrices();
  const sIBM = sSkin.getInverseBindMatrices();
  const mj = mSkin.listJoints();
  const sj = sSkin.listJoints();
  let ibm = 'skip';
  if (
    mIBM &&
    sIBM &&
    mj.length === sj.length &&
    mj.every((j, i) => j.getName() === sj[i].getName())
  ) {
    mIBM.setArray(new Float32Array(sIBM.getArray()));
    ibm = 'copied';
  }

  // Backup once per run
  const bakDir = join(CACHE, slug, 'model-bind-backup');
  mkdirSync(bakDir, { recursive: true });
  const bak = join(bakDir, 'model.glb');
  if (!existsSync(bak)) copyFileSync(modelPath, bak);

  // Write without Draco encoder (models may carry KHR_draco after decode;
  // registering ALL_EXTENSIONS on write demands an encoder we don't ship).
  const ioWrite = new NodeIO();
  const tmp = modelPath + '.tmp.glb';
  await ioWrite.write(tmp, model);
  copyFileSync(tmp, modelPath);
  unlinkSync(tmp);

  console.log(
    `  ✓ ${slug.padEnd(14)} joints×${nT} rotΔ>${0.5}°×${nR}` +
      ` worst=${worst || '-'} ${maxR.toFixed(1)}° ibm=${ibm}` +
      `  from ${srcPath.split('/').pop()}`
  );
  return true;
}

async function main() {
  console.log('Sync model.glb bind ← originals (so raw anim coords work)');
  for (const slug of onlyModels) {
    console.log(`\n▶ ${slug}`);
    await syncSlug(slug);
  }
  console.log('\nDone. Re-run npm run anims:strip after this.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
