/**
 * ARCH-015: center arena chart paint + floor-focus chrome.
 */
import type { DungeonMap } from '../../world/dungeonTypes';
import { generateDungeon } from '../../world/DungeonGenerator';
import { parseSeedInput } from '../../world/rng';
import { syncChartFloorStrip } from '../ChartFloorStrip';
import { paintDungeonMap } from '../MapPreview';

export interface ChartPaintState {
  chartDungeon: DungeonMap | null;
  chartFocusStory: number | null;
  mapSeed: string;
  lastSeedPainted: string;
}

export function refreshChartDungeon(
  chart: ChartPaintState,
  mapSeed: string
): void {
  chart.chartDungeon = generateDungeon(parseSeedInput(mapSeed));
  chart.chartFocusStory = null;
  chart.mapSeed = mapSeed;
}

export function paintChart(root: HTMLElement, chart: ChartPaintState): void {
  const canvas = root.querySelector(
    '[data-map-canvas]'
  ) as HTMLCanvasElement | null;
  if (!canvas || !chart.chartDungeon) return;
  const multi = (chart.chartDungeon.storyCount ?? 1) > 1;
  paintDungeonMap(canvas, chart.chartDungeon, {
    maxPx: 260,
    focusStory: multi ? chart.chartFocusStory : null,
    showStoryTint: multi,
    showConnectors: multi,
  });
  chart.lastSeedPainted = chart.mapSeed;
  syncChartFloorChrome(root, chart);
}

export function syncChartFloorChrome(
  root: HTMLElement,
  chart: ChartPaintState
): void {
  const host = root.querySelector(
    '[data-chart-floors]'
  ) as HTMLElement | null;
  const status = root.querySelector(
    '[data-chart-floor-status]'
  ) as HTMLElement | null;
  if (!host || !status) return;
  syncChartFloorStrip({
    floorsHost: host,
    statusEl: status,
    dungeon: chart.chartDungeon,
    focusStory: chart.chartFocusStory,
    onFocus: (story) => {
      chart.chartFocusStory = story;
      paintChart(root, chart);
    },
  });
}

export function syncSeedField(root: HTMLElement, mapSeed: string): void {
  const el = root.querySelector(
    '[data-map-seed]'
  ) as HTMLInputElement | null;
  if (el && el !== document.activeElement && el.value !== mapSeed) {
    el.value = mapSeed;
  }
}
