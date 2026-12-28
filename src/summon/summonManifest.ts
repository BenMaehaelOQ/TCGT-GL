import type { AnimClipKey } from '../anim/types';
import type { FighterDef } from '../model/fighterRegistry';
import { DEMO_ROSTER } from '../data/deck';

interface SummonModelsFile {
  version: number;
  models: Record<
    string,
    {
      glb: string;
      animFiles?: Record<string, string>;
    }
  >;
  /**
   * Optional field aliases → real model slug.
   * (e.g. death "risen" / "undead" → zombie)
   */
  aliases?: Record<string, string>;
}

/**
 * Built-in aliases when JSON omits them.
 * Steam fusion stays a mesh wisp (no GLB). Death grave → zombie model.
 */
const DEFAULT_ALIASES: Record<string, string> = {
  risen: 'zombie',
  undead: 'zombie',
};

const PHASE_A: AnimClipKey[] = ['Idle', 'Walking', 'Running', 'RunFast'];

let manifest: SummonModelsFile | null = null;

export async function loadSummonModelsManifest(): Promise<void> {
  const res = await fetch('/data/summonModels.json');
  if (!res.ok) throw new Error('Failed to load summonModels.json');
  manifest = (await res.json()) as SummonModelsFile;
}

/** Test / offline inject. */
export function setSummonManifestForTests(
  data: SummonModelsFile | null
): void {
  manifest = data;
}

/** Resolve field-ability alias → concrete model slug. */
export function resolveSummonSlug(slug: string): string {
  if (!slug) return slug;
  const fromFile = manifest?.aliases?.[slug];
  if (fromFile) return fromFile;
  return DEFAULT_ALIASES[slug] ?? slug;
}

export function hasSummonModel(slug: string): boolean {
  const resolved = resolveSummonSlug(slug);
  return !!manifest?.models[resolved];
}

/** Build a FighterDef for a summon slug from manifest (no Three import). */
export function summonFighterDef(
  slug: string,
  glb: string,
  animFiles: Record<string, string>
): FighterDef {
  return {
    id: slug,
    label: slug.replace(/_/g, ' '),
    modelUrl: glb,
    animFiles,
    phaseAKeys: PHASE_A,
  };
}

export function getSummonFighterDef(slug: string): FighterDef | null {
  const resolved = resolveSummonSlug(slug);
  const entry = manifest?.models[resolved];
  if (!entry) return null;
  // Keep id as resolved slug so anim/rig names stay stable
  return summonFighterDef(resolved, entry.glb, entry.animFiles ?? {});
}

/**
 * Demo roster must have a mesh entry for every card slug.
 * Returns missing slugs (empty = ok).
 */
export function missingDemoModels(): string[] {
  if (!manifest) return DEMO_ROSTER.map((r) => r.slug);
  return DEMO_ROSTER.map((r) => r.slug).filter((s) => !manifest!.models[s]);
}

export function listSummonModelSlugs(): string[] {
  return manifest ? Object.keys(manifest.models) : [];
}
