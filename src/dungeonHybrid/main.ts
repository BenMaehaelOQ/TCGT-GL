/**
 * Hybrid lab — freeform multi-story arena.
 * Open /hybrid.html?seed=42
 */
import { generateHybridDungeon } from './generate';
import {
  hybridFocus,
  hybridStatusLine,
  mountHybridScene,
} from './present';

function readSeed(): number {
  const n = Number(new URLSearchParams(location.search).get('seed'));
  return Number.isFinite(n) && n > 0 ? n >>> 0 : 42;
}

function setSeedInUrl(seed: number): void {
  const u = new URL(location.href);
  u.searchParams.set('seed', String(seed));
  history.replaceState(null, '', u.toString());
}

function setStatus(text: string): void {
  const el = document.getElementById('status');
  if (el) el.textContent = text;
}

function frameCam(x: number, y: number, z: number): void {
  const cam = document.getElementById('cam');
  if (!cam) return;
  cam.setAttribute('position', `${x + 16} ${y + 18} ${z + 20}`);
}

function run(seed: number): void {
  const hybrid = generateHybridDungeon(seed);
  setSeedInUrl(seed);

  const scene = document.querySelector('a-scene');
  if (!scene) {
    console.error('no a-scene');
    return;
  }

  mountHybridScene(scene as HTMLElement, hybrid);
  const f = hybridFocus(hybrid);
  frameCam(f.x, f.y, f.z);
  setStatus(
    `${hybridStatusLine(hybrid)} · R reseed · N next · WASD fly`
  );
  console.log(hybrid.meta, hybrid);
}

let booted = false;

function boot(): void {
  if (booted) return;
  booted = true;

  const seed = readSeed();
  const scene = document.querySelector('a-scene');
  const start = () => run(seed);

  if (scene && (scene as HTMLElement & { hasLoaded?: boolean }).hasLoaded) {
    start();
  } else if (scene) {
    scene.addEventListener('loaded', start, { once: true });
  } else {
    start();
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
