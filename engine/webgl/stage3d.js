/**
 * Singleton Three.js 3D Stage Renderer.
 * Uses ONE shared WebGLRenderer on a hidden canvas, renders studio PBR presets
 * (and optional view-space normal buffer for edge-aware 3D ASCII), then blits
 * crisp frames to target 2D canvases.
 */
import * as THREE from 'three';

let sharedRenderer = null;
let sharedEnvMap = null;
let sharedCanvas = null;

function ensureRenderer() {
  if (sharedRenderer) return sharedRenderer;
  sharedCanvas = document.createElement('canvas');
  sharedCanvas.width = 1024;
  sharedCanvas.height = 1024;
  try {
    sharedRenderer = new THREE.WebGLRenderer({
      canvas: sharedCanvas,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
  } catch {
    return null;
  }
  sharedRenderer.toneMapping = THREE.ACESFilmicToneMapping;
  sharedRenderer.toneMappingExposure = 1.18;
  sharedRenderer.outputColorSpace = THREE.SRGBColorSpace;

  // Procedural studio softbox environment map (no external HDRI needed)
  const pmrem = new THREE.PMREMGenerator(sharedRenderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0b0e16);

  const panelGeo = new THREE.PlaneGeometry(8, 8);
  const keyPanel = new THREE.Mesh(panelGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
  keyPanel.position.set(5, 6, 5);
  keyPanel.lookAt(0, 0, 0);
  envScene.add(keyPanel);

  const rimPanel = new THREE.Mesh(panelGeo, new THREE.MeshBasicMaterial({ color: 0x7dd3fc, side: THREE.DoubleSide }));
  rimPanel.position.set(-6, 3, -4);
  rimPanel.lookAt(0, 0, 0);
  envScene.add(rimPanel);

  const warmPanel = new THREE.Mesh(panelGeo, new THREE.MeshBasicMaterial({ color: 0xffd2b3, side: THREE.DoubleSide }));
  warmPanel.position.set(0, -6, 4);
  warmPanel.lookAt(0, 0, 0);
  envScene.add(warmPanel);

  sharedEnvMap = pmrem.fromScene(envScene, 0.04).texture;
  pmrem.dispose();
  return sharedRenderer;
}

function makeMaterial(materialKind, accentColor) {
  const accent = new THREE.Color(accentColor || '#00E5A0');
  if (materialKind === 'glass') {
    return new THREE.MeshPhysicalMaterial({
      color: 0xeaf4ff,
      metalness: 0.05,
      roughness: 0.08,
      transmission: 0.85,
      thickness: 1.4,
      ior: 1.52,
      iridescence: 0.45,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.8,
    });
  }
  if (materialKind === 'chrome') {
    return new THREE.MeshStandardMaterial({
      color: 0xe6ebf5,
      metalness: 0.96,
      roughness: 0.14,
      envMapIntensity: 1.9,
    });
  }
  if (materialKind === 'ruby') {
    return new THREE.MeshPhysicalMaterial({
      color: 0xff0032,
      emissive: new THREE.Color(0x33000a),
      metalness: 0.12,
      roughness: 0.14,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      ior: 1.55,
      envMapIntensity: 1.6,
    });
  }
  if (materialKind === 'emerald') {
    return new THREE.MeshPhysicalMaterial({
      color: accent,
      metalness: 0.25,
      roughness: 0.18,
      clearcoat: 0.95,
      iridescence: 0.35,
      envMapIntensity: 1.6,
    });
  }
  // Default: sculpted obsidian with subtle specular edge response
  return new THREE.MeshPhysicalMaterial({
    color: 0x161922,
    metalness: 0.55,
    roughness: 0.26,
    clearcoat: 0.85,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.65,
  });
}

function buildScene(preset, materialKind, accentColor, t, seed) {
  const scene = new THREE.Scene();
  if (sharedEnvMap) scene.environment = sharedEnvMap;

  const key = new THREE.DirectionalLight(0xffffff, 2.8);
  key.position.set(4.5, 6.0, 5.5);
  scene.add(key);

  const rim = new THREE.DirectionalLight(new THREE.Color(accentColor || '#00E5A0'), 2.4);
  rim.position.set(-5.5, 2.0, -4.0);
  scene.add(rim);

  const fill = new THREE.AmbientLight(0xdbe4ff, 0.55);
  scene.add(fill);

  const group = new THREE.Group();
  const mat = makeMaterial(materialKind, accentColor);
  const accentMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(accentColor || '#00E5A0'),
    emissive: new THREE.Color(accentColor || '#00E5A0'),
    emissiveIntensity: 0.28,
    metalness: 0.35,
    roughness: 0.2,
    clearcoat: 0.9,
  });

  const phase = (Number(seed) % 360) * 0.01745 + Number(t || 0);

  if (preset === 'glass-prism') {
    const prism = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 2.1, 3, 1), mat);
    prism.rotation.set(0.45 + phase * 0.2, phase * 0.7, 0.25);
    group.add(prism);
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), accentMat);
    core.rotation.set(-phase * 0.5, phase * 0.8, 0);
    group.add(core);
  } else if (preset === 'icosa-core') {
    const outer = new THREE.Mesh(new THREE.IcosahedronGeometry(1.42, 1), mat);
    const wire = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.52, 1),
      new THREE.MeshBasicMaterial({ color: accentColor || '#00E5A0', wireframe: true, transparent: true, opacity: 0.45 })
    );
    outer.rotation.set(0.3 + phase * 0.35, phase * 0.55, 0.15);
    wire.rotation.copy(outer.rotation);
    group.add(outer, wire);
  } else if (preset === 'orbital-rings') {
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.78, 48, 48), accentMat);
    group.add(core);
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.25 + i * 0.26, 0.075, 28, 96), mat);
      ring.rotation.set(0.6 * i + phase * 0.3, 0.8 * i + phase * 0.5, 0.35 * i);
      group.add(ring);
    }
  } else if (preset === 'wave-lattice') {
    const geo = new THREE.TorusKnotGeometry(1.05, 0.26, 180, 28, 3, 5);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.set(0.4 + phase * 0.3, phase * 0.65, 0.1);
    group.add(mesh);
  } else {
    // Default hero preset: 'torus-knot'
    const geo = new THREE.TorusKnotGeometry(1.05, 0.34, 200, 36, 2, 3);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.set(0.35 + phase * 0.3, phase * 0.6, 0.18);
    group.add(mesh);
  }

  scene.add(group);
  return scene;
}

export function render3DToCanvas(targetCanvas, opts = {}) {
  const {
    preset = 'torus-knot',
    material = 'obsidian',
    accent = '#00E5A0',
    t = 0,
    seed = 42,
    bg = 'transparent',
  } = opts;
  const renderer = ensureRenderer();
  if (!renderer) return false;

  const w = Math.max(1, targetCanvas.width | 0);
  const h = Math.max(1, targetCanvas.height | 0);
  renderer.setSize(w, h, false);
  const scene = buildScene(preset, material, accent, t, seed);
  if (bg && bg !== 'transparent') {
    scene.background = new THREE.Color(bg);
  }
  const camera = new THREE.PerspectiveCamera(34, w / h, 0.1, 100);
  camera.position.set(0, 0, 5.4);
  camera.lookAt(0, 0, 0);

  renderer.render(scene, camera);
  const gl = renderer.getContext();
  if (gl) gl.finish();

  const ctx = targetCanvas.getContext('2d');
  if (!ctx) return false;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(sharedCanvas, 0, 0, w, h);
  return true;
}

/**
 * Renders both shaded beauty buffer and camera-space normal buffer for 3D ASCII.
 * Returns { width, height, beauty: Uint8Array, normals: Uint8Array } in top-down row order.
 */
export function render3DSampleBuffers(opts = {}) {
  const {
    preset = 'torus-knot',
    material = 'obsidian',
    accent = '#00E5A0',
    t = 0,
    seed = 42,
    width = 320,
    height = 180,
  } = opts;
  const renderer = ensureRenderer();
  if (!renderer) return null;

  const w = Math.max(16, width | 0);
  const h = Math.max(16, height | 0);
  const scene = buildScene(preset, material, accent, t, seed);
  const camera = new THREE.PerspectiveCamera(34, w / h, 0.1, 100);
  camera.position.set(0, 0, 5.4);
  camera.lookAt(0, 0, 0);

  const rtOpts = {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
  };
  const rtBeauty = new THREE.WebGLRenderTarget(w, h, rtOpts);
  const rtNormal = new THREE.WebGLRenderTarget(w, h, rtOpts);

  renderer.setClearColor(0x000000, 0);
  renderer.setRenderTarget(rtBeauty);
  renderer.clear();
  renderer.render(scene, camera);

  const beautyRaw = new Uint8Array(w * h * 4);
  renderer.readRenderTargetPixels(rtBeauty, 0, 0, w, h, beautyRaw);

  scene.overrideMaterial = new THREE.MeshNormalMaterial();
  renderer.setRenderTarget(rtNormal);
  renderer.clear();
  renderer.render(scene, camera);

  const normalRaw = new Uint8Array(w * h * 4);
  renderer.readRenderTargetPixels(rtNormal, 0, 0, w, h, normalRaw);

  renderer.setRenderTarget(null);
  rtBeauty.dispose();
  rtNormal.dispose();

  // Flip WebGL bottom-up rows to standard top-down coordinates
  const beauty = new Uint8Array(w * h * 4);
  const normals = new Uint8Array(w * h * 4);
  const rowBytes = w * 4;
  for (let y = 0; y < h; y++) {
    const srcOff = (h - 1 - y) * rowBytes;
    const dstOff = y * rowBytes;
    beauty.set(beautyRaw.subarray(srcOff, srcOff + rowBytes), dstOff);
    normals.set(normalRaw.subarray(srcOff, srcOff + rowBytes), dstOff);
  }
  return { width: w, height: h, beauty, normals };
}
