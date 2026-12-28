/**
 * Character-select → match enter flow (extracted from GameSession).
 * Keeps enter/boot policy out of the frame loop.
 */

import type { FighterSlug } from '../model/fighterRegistry';
import { fighterLabel } from '../model/fighterRegistry';
import { isCatalogLoaded } from '../ability/AbilityCatalog';
import { warmSummonAssets } from '../summon/summonWarm';
import { parseSeedInput } from '../world/rng';
/** Char-select state — public via ui/CharSelect. */
export type { CharSelectState } from '../ui/CharSelect';
import type { CharSelectState } from '../ui/CharSelect';

export interface MatchEnterHost {
  getEntered: () => boolean;
  isTableReady: () => boolean;
  isEnteringMatch: () => boolean;
  setEnteringMatch: (v: boolean) => void;
  applyPreMatchLoadout: (s: CharSelectState) => void;
  getDungeonSeed: () => number;
  rebuildDungeon: (seed: number) => void;
  ensureEnemy: () => void;
  applyRivalFromSelect: () => void;
  loadFighter: (
    slug: FighterSlug,
    opts?: { idleOnly?: boolean }
  ) => Promise<boolean>;
  playerReady: () => boolean;
  setBootNote: (n: string) => void;
  toast: (msg: string) => void;
  dismissOverlay: () => void;
  getCurrentFighterSlug: () => FighterSlug;
  prefetchOnChange: (slug: FighterSlug) => void;
}

/** Pre-match loadout change (not in-match). */
export function onCharSelectChange(
  host: MatchEnterHost,
  s: CharSelectState
): void {
  if (
    !host.getEntered() &&
    host.isTableReady() &&
    s.model !== host.getCurrentFighterSlug()
  ) {
    host.prefetchOnChange(s.model);
  }
  if (!host.getEntered()) {
    host.applyPreMatchLoadout(s);
  }
}

/** Space/confirm enter — dual load timeout + catalog readiness. */
export function onCharSelectConfirm(
  host: MatchEnterHost,
  s: CharSelectState
): void {
  if (!host.isTableReady()) {
    host.toast('Still loading table data…');
    return;
  }
  if (!isCatalogLoaded()) {
    host.toast('Class data still loading…');
    return;
  }
  if (host.isEnteringMatch()) return;
  host.setEnteringMatch(true);

  host.applyPreMatchLoadout(s);

  const nextSeed = parseSeedInput(s.mapSeed);
  if (nextSeed !== host.getDungeonSeed()) {
    const url = new URL(location.href);
    url.searchParams.set('seed', s.mapSeed.trim() || String(nextSeed));
    history.replaceState(null, '', url.toString());
    host.rebuildDungeon(nextSeed);
  }
  host.ensureEnemy();
  host.applyRivalFromSelect();

  host.setBootNote('Entering…');
  const loadIdleWithTimeout = (): Promise<boolean> =>
    Promise.race([
      host.loadFighter(s.model, { idleOnly: true }),
      new Promise<boolean>((resolve) => {
        window.setTimeout(() => resolve(false), 8000);
      }),
    ]);

  void (async () => {
    try {
      let ok = await loadIdleWithTimeout();
      if (!ok || !host.playerReady()) {
        host.setBootNote('Retrying fighter load…');
        ok = await loadIdleWithTimeout();
      }
      if (!ok || !host.playerReady()) {
        host.toast('Fighter failed to load — try another model');
        host.setBootNote('Fighter load failed · pick another');
        return;
      }
      host.dismissOverlay();
      // Progressive boot: fighter full suite + minion warm (no magic delays)
      void host.loadFighter(s.model, { idleOnly: false }).catch((err) => {
        console.warn('full anim suite load failed', err);
      });
      void warmSummonAssets(['zombie']).catch((err) => {
        console.warn('summon asset warm failed', err);
      });
    } catch (err) {
      console.error(err);
      host.toast('Fighter load error');
      host.setBootNote(`Load error · ${String(err)}`);
    } finally {
      host.setEnteringMatch(false);
    }
  })();
}

export function enterToastLabel(
  s: CharSelectState,
  gearName: string,
  rivalGearName: string
): string {
  const cpu = s.cpuBrain ? 'CPU on' : 'dummy';
  return `${fighterLabel(s.model)} · Q ${s.qClass} · E ${s.eClass} · ${gearName} · vs ${fighterLabel(s.rivalModel)} Q ${s.rivalQClass}/E ${s.rivalEClass} · ${rivalGearName} · ${cpu}`;
}
