import * as THREE from 'three';

export interface AppScene {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** Frame timer (replaces deprecated THREE.Clock). Call update() once per frame. */
  timer: THREE.Timer;
  hemi: THREE.HemisphereLight;
  keyLight: THREE.DirectionalLight;
  fillLight: THREE.DirectionalLight;
  rimLight: THREE.DirectionalLight;
  dispose: () => void;
}

export function createAppScene(canvas: HTMLCanvasElement): AppScene {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false, // big fill win; shell already dense
    alpha: false,
    powerPreference: 'high-performance',
  });
  // Cap DPR hard — retina 2× is ~4× pixel fill.
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  // No shadows (FPS); fighters/shell unlit by shadow pass
  renderer.shadowMap.enabled = false;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x10182c);
  scene.fog = new THREE.Fog(0x10182c, 48, 130);

  const camera = new THREE.PerspectiveCamera(
    45,
    window.innerWidth / window.innerHeight,
    0.1,
    200
  );
  camera.position.set(0, 1.6, 4.5);
  camera.lookAt(0, 1.0, 0);

  // Cool sky / warm ground hemi — stronger fill so undead meshes aren't black
  const hemi = new THREE.HemisphereLight(0xc4d4ff, 0x2a2430, 0.9);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xfff2e0, 1.55);
  keyLight.position.set(18, 28, 12);
  keyLight.castShadow = false;
  scene.add(keyLight);

  // Single fill + key + hemi (3rd directional was free FPS on dense shell)
  const fill = new THREE.DirectionalLight(0x88aadd, 0.72);
  fill.name = 'fill';
  fill.position.set(-12, 10, -8);
  fill.castShadow = false;
  scene.add(fill);

  // Stub rim so AppScene typing stays stable (not in scene — zero light cost)
  const rim = new THREE.DirectionalLight(0xaabbff, 0);
  rim.name = 'rim';
  rim.visible = false;

  const onResize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  };
  window.addEventListener('resize', onResize);

  const timer = new THREE.Timer();
  timer.connect(document);

  return {
    renderer,
    scene,
    camera,
    timer,
    hemi,
    keyLight,
    fillLight: fill,
    rimLight: rim,
    dispose: () => {
      window.removeEventListener('resize', onResize);
      timer.dispose();
      renderer.dispose();
    },
  };
}
