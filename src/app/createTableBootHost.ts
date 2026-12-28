import type { TableBootHost } from '../boot/TableBoot';
import type { SummonDef } from '../data/deck';
import type { MageClass } from '../ability/ClassAbilitySystem';
import type { FighterSlug } from '../model/fighterRegistry';
import type { MatchSystems } from './createMatchSystems';
import { syncGearToAbilities } from './createMatchSystems';
import type { MatchUiBundle } from './MatchUiBundle';

export interface TableBootHostDeps {
  ui: MatchUiBundle;
  sys: MatchSystems;
  ensureEnemy: () => void;
  placeEnemy: () => void;
  /** Atomic: demoDeck + hand pool + enemy deck. */
  applyDemoDeck: (deck: SummonDef[]) => void;
  loadFighter: (
    slug: FighterSlug,
    opts?: { idleOnly?: boolean }
  ) => Promise<boolean>;
}

/**
 * Build TableBoot host callbacks out of session deps.
 * Keeps GameSession free of boot wiring noise.
 */
export function createTableBootHost(d: TableBootHostDeps): TableBootHost {
  return {
    setStatus: (m) => d.ui.feedback.setStatus(m),
    setBootNote: (n) => d.ui.charSelect.setBootNote(n),
    setReady: (r) => d.ui.charSelect.setReady(r),
    getLoadout: () => {
      const s = d.ui.charSelect.getState();
      return {
        qClass: s.qClass,
        eClass: s.eClass,
        gear: s.gear,
        rivalGear: s.rivalGear,
        model: s.model,
      };
    },
    applyLoadout: (q: MageClass, e: MageClass) => {
      d.sys.abilities.setLoadout(0, q);
      d.sys.abilities.setLoadout(1, e);
    },
    ensureEnemy: () => {
      d.ensureEnemy();
      d.placeEnemy();
    },
    loadGear: async () => {
      await d.sys.gear.load();
      return d.sys.gear.list;
    },
    applyGearCatalog: (items) => {
      d.sys.rivalGear.loadItems([...items]);
      d.ui.charSelect.setGearItems(items);
      const s = d.ui.charSelect.getState();
      d.sys.gear.equipMapSet(s.gear);
      d.sys.rivalGear.equipMapSet(s.rivalGear);
      syncGearToAbilities(d.sys);
    },
    clearGearCatalog: () => {
      d.sys.rivalGear.loadItems([]);
      d.ui.charSelect.setGearItems([]);
      d.sys.gear.equip(null);
      d.sys.rivalGear.equip(null);
      syncGearToAbilities(d.sys);
    },
    setHandPool: (deck) => d.applyDemoDeck(deck),
    prefetchFighter: (modelSlug) => {
      void d
        .loadFighter(modelSlug as FighterSlug, { idleOnly: true })
        .catch((err) => console.error('Background fighter load failed', err));
    },
  };
}
