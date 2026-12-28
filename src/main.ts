/**
 * Bootstrap only — match lifecycle lives in GameSession.
 * See MAIN_SHAVE_PLAN.md.
 */
import {
  createFrameBudgetOverlay,
  frameBudgetEnabled,
} from './app/frameBudget';
import { createAppScene } from './app/scene';
import { GameSession } from './app/GameSession';
import { ThirdPersonCamera } from './camera/ThirdPersonCamera';
import { InputMap } from './input/InputMap';
import { initMeshCollision } from './world/meshCollision';

const statusEl = document.getElementById('status')!;
const overlayEl = document.getElementById('enter-overlay');
const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const hudHost = document.getElementById('hud')!;
const appRoot = document.getElementById('app')!;

async function boot(): Promise<void> {
  // Rapier WASM — must finish before arena Trimesh world is built.
  statusEl.textContent = 'Loading physics…';
  await initMeshCollision();

  const app = createAppScene(canvas);
  const input = new InputMap();
  const detachInput = input.attach(window);

  const chase = new ThirdPersonCamera(app.camera, {
    distance: 9.3,
    height: 1.55,
  });
  const detachLook = chase.attachLook(canvas);

  const session = new GameSession({
    app,
    canvas,
    input,
    chase,
    overlayEl,
    statusEl,
    hudHost,
    appRoot,
  });

  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      detachInput();
      detachLook();
      perf?.dispose();
      app.dispose();
    });
  }

  if (import.meta.env.DEV) {
    (window as unknown as { __cs: Record<string, unknown> }).__cs = {
      input,
      get player() {
        return session.player;
      },
      get dungeon() {
        return session.dungeon.map;
      },
      get match() {
        return session.matchState;
      },
      get playerPool() {
        return session.pools.player;
      },
      get enemyPool() {
        return session.pools.enemy;
      },
      softReset: () => session.softReset(),
      rebuildDungeon: (s?: number) => session.rebuildDungeon(s),
      tryMelee: () => session.tryMelee(),
    };
  }

  const perf = frameBudgetEnabled()
    ? createFrameBudgetOverlay(document.body)
    : null;

  function tick(now: number): void {
    requestAnimationFrame(tick);
    app.timer.update(now);
    const dt = Math.min(app.timer.getDelta(), 0.05);
    perf?.begin();
    session.frame(dt);
    perf?.afterSim();
    app.renderer.render(app.scene, app.camera);
    // Single-line silhouette on top of smoke FOW (depth-cleared player pass)
    const pl = session.player;
    if (pl?.smokeOutlineActive) {
      pl.paintSmokeOutlineOverlay(app.renderer, app.scene, app.camera);
    }
    perf?.end();
  }

  requestAnimationFrame(tick);
}

void boot().catch((err) => {
  console.error(err);
  statusEl.textContent = `Boot failed: ${err instanceof Error ? err.message : String(err)}`;
});
