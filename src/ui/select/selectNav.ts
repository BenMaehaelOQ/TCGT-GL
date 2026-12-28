/**
 * ARCH-015: WASD / arrow loadout navigation + confirm keys.
 */
import type { GearItem } from '../../combat/GearLoadout';
import { GEAR_SLOTS, type GearSlot } from '../../combat/GearLoadout';
import { allClasses, type MageClass } from '../../ability/AbilityCatalog';
import {
  FIGHTER_ORDER,
  type FighterSlug,
} from '../../model/fighterRegistry';
import { NAV_FIELDS, type CharSelectState, type NavField } from './types';

export type NavSide = 'you' | 'rival';

/** Mutable field focus owned by the shell. */
export interface NavFocus {
  youField: NavField;
  rivalField: NavField;
  /** Which body slot is highlighted when gear field is focused. */
  youGearSlot: GearSlot;
  rivalGearSlot: GearSlot;
}

/** State mutators the shell implements (setters already emit/sync). */
export interface SelectNavActions {
  setModel(slug: FighterSlug): void;
  setQ(cls: MageClass): void;
  setE(cls: MageClass): void;
  setGearSlot(slot: GearSlot, id: string | null): void;
  setRivalModel(slug: FighterSlug): void;
  setRivalQ(cls: MageClass): void;
  setRivalE(cls: MageClass): void;
  setRivalGearSlot(slot: GearSlot, id: string | null): void;
  openRelicPicker(owner: 'you' | 'rival', slot: GearSlot): void;
  closeRelicPicker(): void;
  confirm(): void;
  /** Sync focus rings only (no onChange). */
  syncUi(): void;
}

export function moveField(
  focus: NavFocus,
  side: NavSide,
  delta: number
): void {
  const cur = side === 'you' ? focus.youField : focus.rivalField;
  const i = NAV_FIELDS.indexOf(cur);
  const next =
    NAV_FIELDS[(i + delta + NAV_FIELDS.length) % NAV_FIELDS.length]!;
  if (side === 'you') focus.youField = next;
  else focus.rivalField = next;
}

export function cycleOption(
  side: NavSide,
  field: NavField,
  delta: number,
  state: CharSelectState,
  _gearItems: readonly GearItem[],
  focus: NavFocus,
  actions: SelectNavActions
): void {
  const classes = allClasses();

  if (field === 'fighter') {
    const cur = side === 'you' ? state.model : state.rivalModel;
    const i = FIGHTER_ORDER.indexOf(cur);
    const next =
      FIGHTER_ORDER[
        (Math.max(0, i) + delta + FIGHTER_ORDER.length) % FIGHTER_ORDER.length
      ]!;
    if (side === 'you') actions.setModel(next);
    else actions.setRivalModel(next);
    return;
  }

  if (field === 'q' || field === 'e') {
    const cur =
      side === 'you'
        ? field === 'q'
          ? state.qClass
          : state.eClass
        : field === 'q'
          ? state.rivalQClass
          : state.rivalEClass;
    const i = classes.indexOf(cur);
    const next =
      classes[(Math.max(0, i) + delta + classes.length) % classes.length]!;
    if (side === 'you') {
      if (field === 'q') actions.setQ(next);
      else actions.setE(next);
    } else if (field === 'q') actions.setRivalQ(next);
    else actions.setRivalE(next);
    return;
  }

  // Gear field: A/D cycles body slots; equip via picker / Enter
  const slotKey = side === 'you' ? 'youGearSlot' : 'rivalGearSlot';
  const curSlot = focus[slotKey];
  const si = GEAR_SLOTS.indexOf(curSlot);
  const nextSlot =
    GEAR_SLOTS[(si + delta + GEAR_SLOTS.length) % GEAR_SLOTS.length]!;
  focus[slotKey] = nextSlot;
  actions.syncUi();
}

/**
 * Handle a keyboard code while select is listening.
 * Returns true if the event should be prevented / stopped.
 */
export function handleSelectKey(
  code: string,
  opts: {
    listening: boolean;
    ready: boolean;
    root: HTMLElement;
    focus: NavFocus;
    state: CharSelectState;
    gearItems: readonly GearItem[];
    pickerOpen: boolean;
    actions: SelectNavActions;
  }
): boolean {
  if (!opts.listening) return false;

  if (code === 'Escape' && opts.pickerOpen) {
    opts.actions.closeRelicPicker();
    return true;
  }

  const ae = document.activeElement;
  const seedFocused =
    ae instanceof HTMLInputElement &&
    opts.root.contains(ae) &&
    (ae.hasAttribute('data-map-seed') ||
      ae.classList.contains('cs-chart-seed-input'));

  if (seedFocused && code === 'Escape') {
    ae.blur();
    return true;
  }

  const isYouNav =
    code === 'KeyW' ||
    code === 'KeyS' ||
    code === 'KeyA' ||
    code === 'KeyD';
  const isRivalNav =
    code === 'ArrowUp' ||
    code === 'ArrowDown' ||
    code === 'ArrowLeft' ||
    code === 'ArrowRight';

  if (seedFocused && (isYouNav || isRivalNav)) {
    ae.blur();
  } else if (seedFocused) {
    return false;
  }

  if (
    ae instanceof HTMLElement &&
    opts.root.contains(ae) &&
    ae.matches('button, [href], select, textarea')
  ) {
    ae.blur();
  }

  if (code === 'KeyW') {
    moveField(opts.focus, 'you', -1);
    opts.actions.syncUi();
    return true;
  }
  if (code === 'KeyS') {
    moveField(opts.focus, 'you', +1);
    opts.actions.syncUi();
    return true;
  }
  if (code === 'KeyA') {
    cycleOption(
      'you',
      opts.focus.youField,
      -1,
      opts.state,
      opts.gearItems,
      opts.focus,
      opts.actions
    );
    return true;
  }
  if (code === 'KeyD') {
    cycleOption(
      'you',
      opts.focus.youField,
      +1,
      opts.state,
      opts.gearItems,
      opts.focus,
      opts.actions
    );
    return true;
  }
  if (code === 'ArrowUp') {
    moveField(opts.focus, 'rival', -1);
    opts.actions.syncUi();
    return true;
  }
  if (code === 'ArrowDown') {
    moveField(opts.focus, 'rival', +1);
    opts.actions.syncUi();
    return true;
  }
  if (code === 'ArrowLeft') {
    cycleOption(
      'rival',
      opts.focus.rivalField,
      -1,
      opts.state,
      opts.gearItems,
      opts.focus,
      opts.actions
    );
    return true;
  }
  if (code === 'ArrowRight') {
    cycleOption(
      'rival',
      opts.focus.rivalField,
      +1,
      opts.state,
      opts.gearItems,
      opts.focus,
      opts.actions
    );
    return true;
  }

  // Enter opens relic picker when gear row focused (Space still confirms enter)
  if (code === 'Enter' || code === 'NumpadEnter') {
    if (opts.focus.youField === 'gear' && !opts.pickerOpen) {
      opts.actions.openRelicPicker('you', opts.focus.youGearSlot);
      return true;
    }
    if (opts.focus.rivalField === 'gear' && !opts.pickerOpen) {
      opts.actions.openRelicPicker('rival', opts.focus.rivalGearSlot);
      return true;
    }
    if (opts.ready) {
      opts.actions.confirm();
      return true;
    }
  }

  if (code === 'Space' && opts.ready) {
    opts.actions.confirm();
    return true;
  }
  return false;
}
