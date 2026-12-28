/**
 * ARCH-016: enforced layer import rules (not README-only).
 *
 * - field / ability must not import app or ui
 * - data must not import ui (types live in data/wavesCardTypes)
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(process.cwd(), 'src');

function walkTs(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules') continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) out.push(...walkTs(p));
    else if (name.endsWith('.ts') && !name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

/** Collect from '…' / from "…" import/export sources. */
function importSources(src: string): string[] {
  const re =
    /\b(?:import|export)\s+(?:type\s+)?(?:[^'";]*?\sfrom\s*)?['"]([^'"]+)['"]/g;
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) out.push(m[1]!);
  // side-effect imports: import 'x'
  const side = /\bimport\s+['"]([^'"]+)['"]/g;
  while ((m = side.exec(src))) out.push(m[1]!);
  return out;
}

function packageOf(file: string): string {
  const rel = relative(ROOT, file).replace(/\\/g, '/');
  const top = rel.split('/')[0] ?? '';
  return top;
}

/** Resolve a relative import to a top-level package under src/, or null. */
function resolveTopPackage(fromFile: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null; // bare / absolute URL — skip
  const fromDir = join(fromFile, '..');
  // normalize without fs resolve of extension
  const parts = join(fromDir, spec).replace(/\\/g, '/').split('/');
  const srcIdx = parts.lastIndexOf('src');
  if (srcIdx < 0) return null;
  return parts[srcIdx + 1] ?? null;
}

const FORBIDDEN: Record<string, readonly string[]> = {
  field: ['app', 'ui'],
  ability: ['app', 'ui'],
  data: ['ui', 'app'],
};

describe('import boundaries (ARCH-016)', () => {
  const files = walkTs(ROOT);

  it('field / ability / data do not import forbidden packages', () => {
    const violations: string[] = [];

    for (const file of files) {
      const pkg = packageOf(file);
      const banned = FORBIDDEN[pkg];
      if (!banned) continue;

      const src = readFileSync(file, 'utf8');
      for (const spec of importSources(src)) {
        const target = resolveTopPackage(file, spec);
        if (target && banned.includes(target)) {
          violations.push(
            `${relative(process.cwd(), file)} → '${spec}' (package ${target})`
          );
        }
      }
    }

    expect(violations, violations.join('\n')).toEqual([]);
  });

  it('ability package has catalog + ClassAbilitySystem + types', () => {
    const need = [
      'ability/AbilityCatalog.ts',
      'ability/AbilityLoadout.ts',
      'ability/ClassAbilitySystem.ts',
      'ability/spellTypes.ts',
      'ability/abilityTypes.ts',
      'data/wavesCardTypes.ts',
    ];
    for (const rel of need) {
      const p = join(ROOT, rel);
      expect(statSync(p).isFile(), rel).toBe(true);
    }
  });
});
