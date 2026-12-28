/**
 * A-Frame multi-level dungeon lab entry.
 * Open /dungeon.html?seed=42&levels=3
 */
import { generateDungeon } from './generate';
import {
  dungeonFocus,
  dungeonStatusLine,
  mountDungeonScene,
} from './scene';

function readSeed(): number {
  const q = new URLSearchParams(location.search);
  const n = Number(q.get('seed'));
  return Number.isFinite(n) && n > 0 ? (n >>> 0) : 42;
}

function readLevels(): 2 | 3 {
  const q = new URLSearchParams(location.search);
  const n = Number(q.get('levels'));
  return n === 2 ? 2 : 3;
}

function setSeedInUrl(seed: number): void {
  const u = new URL(location.href);
  u.searchParams.set('seed', String(seed));
  history.replaceState(null, '', u.toString());
}

function frameCamera(d: ReturnType<typeof generateDungeon>): void {
  const focus = dungeonFocus(d);
  const cam = document.getElementById('cam');
  if (!cam) return;
  const y = focus.y + 18;
  cam.setAttribute(
    'position',
    `${focus.x + 14} ${y} ${focus.z + 18}`
  );
  cam.setAttribute(
    'look-controls',
    'enabled: true; magicWindowTrackingEnabled: false'
  );
  // Point toward focus
  const el = cam as HTMLElement & {
    object3D?: { lookAt: (x: number, y: number, z: number) => void };
  };
  // A-Frame will place camera; orbit-ish default via wasd
  el.setAttribute(
    'wasd-controls',
    'acceleration: 40; fly: true'
  );
}

function run(seed: number): void {
  const levels = readLevels();
  const scene = document.querySelector('a-scene');
  if (!scene) {
    console.error('no a-scene');
    return;
  }

  const d = generateDungeon({ seed, levels, multiLevel: true });
  mountDungeonScene(scene as HTMLElement, d);
  frameCamera(d);

  const status = document.getElementById('status');
  if (status) status.textContent = dungeonStatusLine(d);

  setSeedInUrl(seed);
  console.log(d.meta, d);
}

function boot(): void {
  const seed = readSeed();
  const scene = document.querySelector('a-scene');
  if (!scene) {
    console.error('no a-scene');
    return;
  }

  const start = () => run(seed);
  if ((scene as HTMLElement & { hasLoaded?: boolean }).hasLoaded) {
    start();
  } else {
    scene.addEventListener('loaded', start, { once: true });
  }

  window.addEventListener('keydown', (e) => {
    if (e.key === 'r' || e.key === 'R') {
      run((Math.random() * 1e9) >>> 0);
    }
    if (e.key === 'n' || e.key === 'N') {
      run((readSeed() + 1) >>> 0);
    }
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
