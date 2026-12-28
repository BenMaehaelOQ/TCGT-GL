/**
 * Single-line silhouette outline via screen-space edge detection.
 *
 * Fighter → low-res solid mask → blur (average high-poly jaggies) → Sobel
 * contour → composite. Thin outer line, not a surface halo.
 */
import * as THREE from 'three';

const OUTLINE_COLOR = new THREE.Color(0xfff2cc);
/** Mask / blur resolution scale (lower = smoother contour + cheaper). */
const RES_SCALE = 0.28;

const MASK_VERT = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
void main() {
  #include <skinbase_vertex>
  #include <begin_vertex>
  #include <morphtarget_vertex>
  #include <skinning_vertex>
  gl_Position = projectionMatrix * modelViewMatrix * vec4( transformed, 1.0 );
}
`;

const MASK_FRAG = /* glsl */ `
void main() {
  gl_FragColor = vec4( 1.0 );
}
`;

const BLIT_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4( position.xy, 0.0, 1.0 );
}
`;

/** Separable box blur — averages mask so high-poly silhouette stops stair-stepping. */
const BLUR_FRAG = /* glsl */ `
uniform sampler2D tMask;
uniform vec2 uDirection; // (texel.x, 0) or (0, texel.y)
varying vec2 vUv;

void main() {
  // 9-tap box along one axis
  float s = 0.0;
  s += texture2D( tMask, vUv - uDirection * 4.0 ).r;
  s += texture2D( tMask, vUv - uDirection * 3.0 ).r;
  s += texture2D( tMask, vUv - uDirection * 2.0 ).r;
  s += texture2D( tMask, vUv - uDirection ).r;
  s += texture2D( tMask, vUv ).r;
  s += texture2D( tMask, vUv + uDirection ).r;
  s += texture2D( tMask, vUv + uDirection * 2.0 ).r;
  s += texture2D( tMask, vUv + uDirection * 3.0 ).r;
  s += texture2D( tMask, vUv + uDirection * 4.0 ).r;
  float a = s / 9.0;
  gl_FragColor = vec4( a, a, a, 1.0 );
}
`;

const EDGE_FRAG = /* glsl */ `
uniform sampler2D tMask;
uniform vec2 uTexel;
uniform vec3 uColor;
uniform float uStrength;
varying vec2 vUv;

// Soft sample of the already-blurred mask
float m( vec2 uv ) {
  return texture2D( tMask, uv ).r;
}

void main() {
  // Wider Sobel on blurred mask → one smooth contour, not a million micro-edges
  vec2 px = uTexel * 1.25;
  float tl = m( vUv + px * vec2( -1.0,  1.0 ) );
  float t  = m( vUv + px * vec2(  0.0,  1.0 ) );
  float tr = m( vUv + px * vec2(  1.0,  1.0 ) );
  float l  = m( vUv + px * vec2( -1.0,  0.0 ) );
  float r  = m( vUv + px * vec2(  1.0,  0.0 ) );
  float bl = m( vUv + px * vec2( -1.0, -1.0 ) );
  float b  = m( vUv + px * vec2(  0.0, -1.0 ) );
  float br = m( vUv + px * vec2(  1.0, -1.0 ) );

  float gx = -tl - 2.0 * l - bl + tr + 2.0 * r + br;
  float gy = -tl - 2.0 * t - tr + bl + 2.0 * b + br;
  float e = length( vec2( gx, gy ) ) * uStrength;

  // Keep only a narrow band around the outer silhouette
  float a = smoothstep( 0.12, 0.35, e ) * ( 1.0 - smoothstep( 0.75, 1.35, e ) );
  if ( a < 0.04 ) discard;
  gl_FragColor = vec4( uColor, a );
}
`;

function makeRt(w: number, h: number, depth: boolean): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(w, h, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    depthBuffer: depth,
    stencilBuffer: false,
  });
}

export class RadiantOutline {
  readonly root = new THREE.Group();
  private sourceRoot: THREE.Object3D | null = null;
  private on = false;

  private maskRt: THREE.WebGLRenderTarget | null = null;
  private blurRt: THREE.WebGLRenderTarget | null = null;
  private w = 0;
  private h = 0;

  private readonly maskMat: THREE.ShaderMaterial;
  private readonly blurMat: THREE.ShaderMaterial;
  private readonly edgeMat: THREE.ShaderMaterial;
  private readonly blitScene = new THREE.Scene();
  private readonly blitCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly blitQuad: THREE.Mesh;
  private readonly hideBuf: THREE.Object3D[] = [];
  private readonly sizeBuf = new THREE.Vector2();

  constructor() {
    this.root.name = 'radiant-outline-marker';
    this.root.visible = false;

    this.maskMat = new THREE.ShaderMaterial({
      vertexShader: MASK_VERT,
      fragmentShader: MASK_FRAG,
      side: THREE.DoubleSide,
      depthTest: true,
      depthWrite: true,
    });

    this.blurMat = new THREE.ShaderMaterial({
      uniforms: {
        tMask: { value: null as THREE.Texture | null },
        uDirection: { value: new THREE.Vector2() },
      },
      vertexShader: BLIT_VERT,
      fragmentShader: BLUR_FRAG,
      depthTest: false,
      depthWrite: false,
    });

    this.edgeMat = new THREE.ShaderMaterial({
      uniforms: {
        tMask: { value: null as THREE.Texture | null },
        uTexel: { value: new THREE.Vector2(1, 1) },
        uColor: { value: OUTLINE_COLOR.clone() },
        uStrength: { value: 1.85 },
      },
      vertexShader: BLIT_VERT,
      fragmentShader: EDGE_FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });

    this.blitQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.edgeMat);
    this.blitScene.add(this.blitQuad);

    // Pre-size RTs from window so first smoke entry isn't an alloc hitch
    this.prewarmFromWindow();
  }

  attach(parent: THREE.Object3D): void {
    this.sourceRoot = parent;
    parent.add(this.root);
  }

  setActive(on: boolean): void {
    this.on = on;
  }

  get active(): boolean {
    return this.on;
  }

  rebuild(): void {}

  tick(_dt: number): void {}

  /**
   * After main scene render: mask → blur (smooth poly jaggies) → edge line.
   */
  paintOverlay(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera
  ): void {
    if (!this.on || !this.sourceRoot) return;

    renderer.getDrawingBufferSize(this.sizeBuf);
    const tw = Math.max(2, Math.floor(this.sizeBuf.x * RES_SCALE));
    const th = Math.max(2, Math.floor(this.sizeBuf.y * RES_SCALE));
    this.ensureRt(tw, th);

    const maskRt = this.maskRt!;
    const blurRt = this.blurRt!;
    const prevRt = renderer.getRenderTarget();
    const prevAuto = renderer.autoClear;
    const prevOverride = scene.overrideMaterial;
    const prevClear = new THREE.Color();
    renderer.getClearColor(prevClear);
    const prevAlpha = renderer.getClearAlpha();

    // Only toggle top-level scene branches (not every object)
    this.hideSceneExceptPlayer(scene);

    // One material override for the whole mask pass (no per-mesh swap hitch)
    scene.overrideMaterial = this.maskMat;
    renderer.setRenderTarget(maskRt);
    renderer.autoClear = true;
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, camera);
    scene.overrideMaterial = prevOverride;

    this.restoreHidden();

    // Horizontal blur: mask → blurRt
    this.blitQuad.material = this.blurMat;
    this.blurMat.uniforms.tMask!.value = maskRt.texture;
    this.blurMat.uniforms.uDirection!.value.set(1 / tw, 0);
    renderer.setRenderTarget(blurRt);
    renderer.clear();
    renderer.render(this.blitScene, this.blitCam);

    // Vertical blur: blurRt → maskRt (reuse)
    this.blurMat.uniforms.tMask!.value = blurRt.texture;
    this.blurMat.uniforms.uDirection!.value.set(0, 1 / th);
    renderer.setRenderTarget(maskRt);
    renderer.clear();
    renderer.render(this.blitScene, this.blitCam);

    // Edge detect blurred mask → backbuffer
    this.blitQuad.material = this.edgeMat;
    this.edgeMat.uniforms.tMask!.value = maskRt.texture;
    this.edgeMat.uniforms.uTexel!.value.set(1 / tw, 1 / th);
    renderer.setRenderTarget(prevRt);
    renderer.autoClear = false;
    renderer.render(this.blitScene, this.blitCam);

    renderer.autoClear = prevAuto;
    renderer.setClearColor(prevClear, prevAlpha);
  }

  dispose(): void {
    this.root.removeFromParent();
    this.maskRt?.dispose();
    this.blurRt?.dispose();
    this.maskRt = null;
    this.blurRt = null;
    this.maskMat.dispose();
    this.blurMat.dispose();
    this.edgeMat.dispose();
    this.blitQuad.geometry.dispose();
  }

  private prewarmFromWindow(): void {
    if (typeof window === 'undefined') return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const tw = Math.max(2, Math.floor(window.innerWidth * dpr * RES_SCALE));
    const th = Math.max(2, Math.floor(window.innerHeight * dpr * RES_SCALE));
    this.ensureRt(tw, th);
  }

  private ensureRt(w: number, h: number): void {
    if (this.maskRt && this.blurRt && this.w === w && this.h === h) return;
    this.maskRt?.dispose();
    this.blurRt?.dispose();
    this.maskRt = makeRt(w, h, true);
    this.blurRt = makeRt(w, h, false);
    this.w = w;
    this.h = h;
  }

  /** Hide top-level scene branches that aren't ancestors of the player. */
  private hideSceneExceptPlayer(scene: THREE.Scene): void {
    if (!this.sourceRoot) return;
    this.hideBuf.length = 0;

    const keepRoots = new Set<THREE.Object3D>();
    let p: THREE.Object3D | null = this.sourceRoot;
    while (p) {
      keepRoots.add(p);
      p = p.parent;
    }

    for (const child of scene.children) {
      if (keepRoots.has(child)) continue;
      // child is an ancestor of player if player walks up to it
      let under = false;
      let q: THREE.Object3D | null = this.sourceRoot;
      while (q) {
        if (q === child) {
          under = true;
          break;
        }
        q = q.parent;
      }
      if (under) continue;
      if (!child.visible) continue;
      child.visible = false;
      this.hideBuf.push(child);
    }
  }

  private restoreHidden(): void {
    for (const o of this.hideBuf) o.visible = true;
    this.hideBuf.length = 0;
  }
}
