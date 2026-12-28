/**
 * Prefetch minion mesh so first spawn isn't a cold decode hitch.
 * Cache only — no SkeletonUtils clone, no mixer.
 */
import { MINION_SPAWN_ANIM_KEYS } from '../model/CharacterRig';
import { loadGltf } from '../model/glbCache';
import { getSummonFighterDef, resolveSummonSlug } from './summonManifest';

let warmPromise: Promise<void> | null = null;

/**
 * Warm model + spawn-suite anim packs only (shared MINION_SPAWN_ANIM_KEYS).
 * Call as a match-enter step — not behind a wall-clock setTimeout policy.
 */
export function warmSummonAssets(slugs: string[] = ['zombie']): Promise<void> {
  if (warmPromise) return warmPromise;
  warmPromise = (async () => {
    const urls = new Set<string>();
    for (const raw of slugs) {
      const def = getSummonFighterDef(resolveSummonSlug(raw));
      if (!def) continue;
      urls.add(def.modelUrl);
      for (const [k, u] of Object.entries(def.animFiles)) {
        if (!u) continue;
        if (
          MINION_SPAWN_ANIM_KEYS.some(
            (s) => s.toLowerCase() === k.toLowerCase()
          )
        ) {
          urls.add(u);
        }
      }
    }
    // Sequential yield between fetches so fighter full suite isn't starved
    for (const url of urls) {
      try {
        await loadGltf(url);
      } catch (err) {
        console.warn('[summonWarm] failed', url, err);
      }
      await Promise.resolve();
    }
  })();
  return warmPromise;
}

export function resetSummonWarmForTests(): void {
  warmPromise = null;
}
