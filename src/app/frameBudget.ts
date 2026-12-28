/**
 * DEV frame budget — `?perf=1` or localStorage cs_perf=1.
 * frame / sim / draw + last-frame sim phase split.
 */

const phaseMs: Record<string, number> = {};

export function frameBudgetEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (new URLSearchParams(window.location.search).get('perf') === '1') {
      return true;
    }
    return window.localStorage?.getItem('cs_perf') === '1';
  } catch {
    return false;
  }
}

/** Record one sim phase for the current frame (overwrites). */
export function markSimPhase(name: string, ms: number): void {
  phaseMs[name] = ms;
}

export function clearSimPhases(): void {
  for (const k of Object.keys(phaseMs)) delete phaseMs[k];
}

function phasesLine(): string {
  const entries = Object.entries(phaseMs).sort((a, b) => b[1] - a[1]);
  if (!entries.length) return '';
  return (
    '\n' +
    entries
      .slice(0, 8)
      .map(([k, v]) => `  ${k} ${v.toFixed(1)}`)
      .join('\n')
  );
}

export function createFrameBudgetOverlay(host: HTMLElement): {
  begin: () => void;
  afterSim: () => void;
  end: () => void;
  dispose: () => void;
} {
  const el = document.createElement('div');
  el.id = 'cs-perf';
  el.style.cssText = [
    'position:fixed',
    'left:8px',
    'bottom:8px',
    'z-index:99999',
    'font:11px/1.3 ui-monospace,monospace',
    'color:#c8f5c0',
    'background:rgba(0,0,0,0.78)',
    'padding:6px 8px',
    'border-radius:4px',
    'pointer-events:none',
    'white-space:pre',
    'max-height:50vh',
    'overflow:hidden',
  ].join(';');
  host.appendChild(el);

  let t0 = 0;
  let tSim = 0;
  let frames = 0;
  let fps = 0;
  let lastFpsT = performance.now();

  return {
    begin() {
      clearSimPhases();
      t0 = performance.now();
    },
    afterSim() {
      tSim = performance.now();
    },
    end() {
      const t1 = performance.now();
      const frameMs = t1 - t0;
      const simMs = tSim - t0;
      const renderMs = t1 - tSim;
      frames++;
      if (t1 - lastFpsT >= 500) {
        fps = (frames * 1000) / (t1 - lastFpsT);
        frames = 0;
        lastFpsT = t1;
      }
      const bad = frameMs > 18;
      el.style.color = bad ? '#ffb0a0' : '#c8f5c0';
      el.textContent =
        `${fps.toFixed(0)} fps\n` +
        `frame ${frameMs.toFixed(1)}ms\n` +
        `sim   ${simMs.toFixed(1)}ms\n` +
        `draw  ${renderMs.toFixed(1)}ms` +
        phasesLine();
    },
    dispose() {
      el.remove();
    },
  };
}
