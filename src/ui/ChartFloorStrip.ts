/**
 * Shared floor focus chrome for char-select chart (All / F1…Fn + status).
 * Keeps CharSelect shell free of chip rebuild logic.
 */
import type { DungeonMap } from '../world/dungeonTypes';
import {
  chartStatusLine,
  countConnectors,
  labelForStory,
} from './mapStory';

export interface ChartFloorStripOpts {
  floorsHost: HTMLElement;
  statusEl: HTMLElement;
  dungeon: DungeonMap | null;
  focusStory: number | null;
  chipClass?: string;
  onFocus: (story: number | null) => void;
}

export function syncChartFloorStrip(opts: ChartFloorStripOpts): void {
  const {
    floorsHost,
    statusEl,
    dungeon,
    focusStory,
    chipClass = 'cs-floor-chip',
    onFocus,
  } = opts;

  if (!dungeon || (dungeon.storyCount ?? 1) <= 1) {
    floorsHost.classList.add('is-hidden');
    statusEl.classList.add('is-hidden');
    floorsHost.innerHTML = '';
    return;
  }

  floorsHost.classList.remove('is-hidden');
  statusEl.classList.remove('is-hidden');

  const buttons: { label: string; story: number | null }[] = [
    { label: 'All', story: null },
  ];
  for (let s = 0; s < dungeon.storyCount; s++) {
    buttons.push({ label: labelForStory(s), story: s });
  }

  if (floorsHost.childElementCount !== buttons.length) {
    floorsHost.innerHTML = '';
    for (const b of buttons) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = chipClass;
      btn.textContent = b.label;
      btn.dataset.story = b.story == null ? 'all' : String(b.story);
      btn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        onFocus(b.story);
      });
      floorsHost.appendChild(btn);
    }
  }

  floorsHost.querySelectorAll(`.${chipClass}`).forEach((el) => {
    const btn = el as HTMLElement;
    const key = btn.dataset.story;
    const active = key === 'all' ? focusStory == null : focusStory === Number(key);
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });

  const { stairs, drops } = countConnectors(dungeon.connectors ?? []);
  statusEl.textContent = chartStatusLine({
    storyCount: dungeon.storyCount,
    stairCount: stairs,
    dropCount: drops,
    focusStory,
  });
}
