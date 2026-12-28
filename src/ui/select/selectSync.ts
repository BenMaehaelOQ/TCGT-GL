/**
 * ARCH-015: incremental char-select DOM patches (no full-shell rebuild).
 */
import type { GearItem } from '../../combat/GearLoadout';
import {
  GEAR_SLOTS,
  GEAR_SLOT_LABEL,
  equipMapSummary,
  type GearSlot,
} from '../../combat/GearLoadout';
import type { MageClass } from '../../ability/AbilityCatalog';
import { fighterLabel, type FighterSlug } from '../../model/fighterRegistry';
import { FighterPreview } from '../FighterPreview';
import { paintChart, syncSeedField, type ChartPaintState } from './selectChart';
import { safeDef, setText } from './selectHelpers';
import type { CharSelectState, NavField } from './types';

export interface SyncFocus {
  youField: NavField;
  rivalField: NavField;
  youGearSlot: GearSlot;
  rivalGearSlot: GearSlot;
}

export interface PickerState {
  owner: 'you' | 'rival' | null;
  slot: GearSlot | null;
}

export interface PreviewCache {
  lastYouModel: FighterSlug | null;
  lastRivalModel: FighterSlug | null;
  youPreview: FighterPreview;
  rivalPreview: FighterPreview;
}

export function patchEnterSeal(
  root: HTMLElement,
  ready: boolean,
  bootNote: string
): void {
  const btn = root.querySelector('#cs-enter') as HTMLButtonElement | null;
  if (btn) {
    btn.disabled = !ready;
    const main = btn.querySelector('.cs-enter-main');
    const sub = btn.querySelector('.cs-enter-sub');
    if (main) {
      main.textContent = ready
        ? 'Step into the circle'
        : 'Gathering the table…';
    }
    if (sub) {
      sub.textContent = ready ? 'Space or Enter' : 'Data loading';
    }
  }
  const prog = root.querySelector('#boot-progress');
  if (prog) prog.textContent = bootNote;
}

function nameOf(
  gearItems: readonly GearItem[],
  id: string | null
): string | undefined {
  if (!id) return undefined;
  return gearItems.find((g) => g.id === id)?.name;
}

/**
 * Patch selection / focus / labels without wiping the shell.
 */
export function syncSelectUi(opts: {
  root: HTMLElement;
  state: CharSelectState;
  focus: SyncFocus;
  gearItems: readonly GearItem[];
  ready: boolean;
  bootNote: string;
  chart: ChartPaintState;
  previews: PreviewCache;
  picker: PickerState;
}): void {
  const { root, state, focus, gearItems, chart, previews, picker } = opts;

  // Nav focus rings (fields)
  root.querySelectorAll('[data-nav-side][data-nav-field]').forEach((el) => {
    const side = (el as HTMLElement).dataset.navSide as 'you' | 'rival';
    const field = (el as HTMLElement).dataset.navField as NavField;
    const on =
      side === 'you' ? focus.youField === field : focus.rivalField === field;
    el.classList.toggle('cs-field-nav-focus', on);
  });

  // Equip slot highlight when gear field focused
  root.querySelectorAll('[data-equip-owner][data-equip-slot]').forEach((el) => {
    const owner = (el as HTMLElement).dataset.equipOwner as 'you' | 'rival';
    const slot = (el as HTMLElement).dataset.equipSlot as GearSlot;
    const fieldOn =
      owner === 'you' ? focus.youField === 'gear' : focus.rivalField === 'gear';
    const slotOn =
      owner === 'you'
        ? focus.youGearSlot === slot
        : focus.rivalGearSlot === slot;
    el.classList.toggle('is-slot-focus', fieldOn && slotOn);
    const map = owner === 'you' ? state.gear : state.rivalGear;
    el.classList.toggle('is-equipped', map[slot] != null);
  });

  // Slot name labels
  for (const owner of ['you', 'rival'] as const) {
    const map = owner === 'you' ? state.gear : state.rivalGear;
    for (const slot of GEAR_SLOTS) {
      const el = root.querySelector(
        `[data-equip-name="${owner}-${slot}"]`
      ) as HTMLElement | null;
      if (!el) continue;
      const id = map[slot];
      el.textContent = id ? (nameOf(gearItems, id) ?? id) : 'Empty';
    }
  }

  // Fighter tabs
  root.querySelectorAll('[data-model]').forEach((el) => {
    const slug = (el as HTMLElement).dataset.model;
    el.classList.toggle('selected', slug === state.model);
  });
  root.querySelectorAll('[data-rival-model]').forEach((el) => {
    const slug = (el as HTMLElement).dataset.rivalModel;
    el.classList.toggle('selected', slug === state.rivalModel);
  });

  // Class chips
  root.querySelectorAll('[data-slot][data-class]').forEach((el) => {
    const slot = (el as HTMLElement).dataset.slot;
    const cls = (el as HTMLElement).dataset.class as MageClass;
    const cur =
      slot === 'q'
        ? state.qClass
        : slot === 'e'
          ? state.eClass
          : slot === 'rivalQ'
            ? state.rivalQClass
            : state.rivalEClass;
    el.classList.toggle('selected', cls === cur);
  });

  // Labels
  const qDef = safeDef(state.qClass);
  const eDef = safeDef(state.eClass);
  const rQ = safeDef(state.rivalQClass);
  const rE = safeDef(state.rivalEClass);
  const lookup = (id: string) => nameOf(gearItems, id);

  setText(root, '[data-you-pick]', fighterLabel(state.model));
  setText(root, '[data-rival-pick]', fighterLabel(state.rivalModel));
  setText(root, '[data-you-q-val]', qDef.ability);
  setText(root, '[data-you-e-val]', eDef.ability);
  setText(root, '[data-rival-q-val]', rQ.ability);
  setText(root, '[data-rival-e-val]', rE.ability);
  setText(
    root,
    '[data-you-gear-val]',
    equipMapSummary(state.gear, lookup)
  );
  setText(
    root,
    '[data-rival-gear-val]',
    equipMapSummary(state.rivalGear, lookup)
  );

  const ownedCount = gearItems.filter((g) => g.owned !== false).length;
  setText(
    root,
    '[data-you-gear-note]',
    ownedCount === 0
      ? 'Optional · no relics loaded'
      : 'Tap a slot · equip collected relics'
  );
  setText(
    root,
    '[data-rival-gear-note]',
    ownedCount === 0
      ? 'Optional · no relics loaded'
      : 'Tap a slot · equip collected relics'
  );

  // Picker open/close + title
  for (const owner of ['you', 'rival'] as const) {
    const panel = root.querySelector(
      `[data-relic-picker="${owner}"]`
    ) as HTMLElement | null;
    if (!panel) continue;
    const open = picker.owner === owner && picker.slot != null;
    panel.classList.toggle('is-hidden', !open);
    if (open && picker.slot) {
      const title = root.querySelector(
        `[data-relic-picker-title="${owner}"]`
      );
      if (title) {
        title.textContent = GEAR_SLOT_LABEL[picker.slot];
      }
    }
  }

  patchEnterSeal(root, opts.ready, opts.bootNote);
  syncSeedField(root, state.mapSeed);

  // Previews only when fighter changes (not every class/gear tick)
  if (state.model !== previews.lastYouModel) {
    previews.lastYouModel = state.model;
    void previews.youPreview.show(state.model);
  }
  if (state.rivalModel !== previews.lastRivalModel) {
    previews.lastRivalModel = state.rivalModel;
    void previews.rivalPreview.show(state.rivalModel);
  }

  // Chart only when seed changes (silent path paints itself)
  if (state.mapSeed !== chart.lastSeedPainted) {
    chart.lastSeedPainted = state.mapSeed;
    paintChart(root, chart);
  }
}

export function mountPreviews(
  root: HTMLElement,
  youPreview: FighterPreview,
  rivalPreview: FighterPreview
): void {
  const youHost = root.querySelector(
    '[data-preview-host="you"]'
  ) as HTMLElement | null;
  const rivalHost = root.querySelector(
    '[data-preview-host="rival"]'
  ) as HTMLElement | null;
  if (youHost) {
    youPreview.mount(
      youHost,
      youHost.querySelector('.cs-preview-status') as HTMLElement | null
    );
  }
  if (rivalHost) {
    rivalPreview.mount(
      rivalHost,
      rivalHost.querySelector('.cs-preview-status') as HTMLElement | null
    );
  }
}
