#!/usr/bin/env node
/**
 * Deprecated location. Canonical script:
 *   node scripts/strip-originals-to-anims.mjs --model=zombie
 *
 * Forwards all args to repo-root scripts/ so old docs still work.
 */
import { spawnSync } from 'child_process';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const target = join(here, '..', '..', 'scripts', 'strip-originals-to-anims.mjs');
const r = spawnSync(process.execPath, [target, ...process.argv.slice(2)], {
  stdio: 'inherit',
});
process.exit(r.status ?? 1);
