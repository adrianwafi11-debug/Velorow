// The 3D world: sky, terrain, road or river, trees, landmarks, lighting and camera
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { Water } from 'three/addons/objects/Water.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { THEMES } from './data.js';
import { clamp, lerp, smooth, fbm, ridge, noise2, hash2, rng, hashStr } from './util.js';
import { STEP } from './path.js';
import { realMethods } from './real.js';
import { partGeometry } from './assets.js';

const QUALITY = {
  low: { seg: 120, size: 1800, trees: 1200, shadow: 0, pr: 0.75, water: 'simple', bloom: false },
  medium: { seg: 170, size: 2000, trees: 3000, shadow: 1024, pr: 1, water: 'mirror', bloom: false },
  high: { seg: 220, size: 2200, trees: 5500, shadow: 2048, pr: 1.25, water: 'mirror', bloom: true },
  ultra: { seg: 256, size: 2400, trees: 9000, shadow: 4096, pr: 1.75, water: 'mirror', bloom: true },
};
const uTime = { value: 0 };

// ---------- procedural textures ----------
function canvasTex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}
function noiseFill(g, w, h, base, vari, scale = 1) {
  const img = g.getImageData(0, 0, w, h), d = img.data, b = new THREE.Color(base);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const n = (noise2(x * 0.08 * scale, y * 0.08 * scale) * 0.5 + noise2(x * 0.4, y * 0.4) * 0.3 + (Math.random() - 0.5) * 0.6) * vari;
    const i = (y * w + x) * 4; d[i] = clamp(b.r * 255 * (1 + n), 0, 255); d[i + 1] = clamp(b.g * 255 * (1 + n), 0, 255); d[i + 2] = clamp(b.b * 255 * (1 + n), 0, 255); d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
}
function roadTexture(kind) {
  return canvasTex(512, 1024, (g, w, h) => {
    if (kind === 'rainbow') {
      const cols = ['#ff3b3b', '#ff9a2e', '#ffe14a', '#4cd964', '#2fb8ff', '#5b5bff', '#b25bff'];
      cols.forEach((c, i) => { g.fillStyle = c; g.fillRect(i * w / 7, 0, w / 7 + 1, h); });
      g.globalAlpha = 0.25; for (let y = 0; y < h; y += 64) { g.fillStyle = '#fff'; g.fillRect(0, y, w, 6); } g.globalAlpha = 1; return;
    }
    if (kind === 'dirt') { noiseFill(g, w, h, 0x5a4a38, 0.35, 0.6); return; }
    if (kind && kind.startsWith('cobble')) {
      g.fillStyle = kind === 'cobbleLight' ? '#7d766c' : '#4b463f'; g.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 26) for (let x = (y / 26 % 2) * 18; x < w; x += 36) {
        const v = 70 + Math.random() * 60 + (kind === 'cobbleLight' ? 40 : 0); g.fillStyle = `rgb(${v},${v * 0.95},${v * 0.88})`;
        g.beginPath(); g.roundRect(x + 2, y + 2, 32 + Math.random() * 3, 22, 7); g.fill();
      }
      return;
    }
    noiseFill(g, w, h, 0x3d3e40, 0.28, 1.4);
    // aggregate speckle
    for (let i = 0; i < 9000; i++) { const v = 60 + Math.random() * 90; g.fillStyle = `rgba(${v},${v},${v},0.5)`; g.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5); }
    // tyre polish
    g.fillStyle = 'rgba(20,20,22,0.18)'; g.fillRect(w * 0.22, 0, w * 0.1, h); g.fillRect(w * 0.68, 0, w * 0.1, h);
    g.fillStyle = '#e8e6df'; g.fillRect(10, 0, 9, h); g.fillRect(w - 19, 0, 9, h);
    for (let y = 0; y < h; y += 256) g.fillRect(w / 2 - 5, y, 10, 140);
  });
}
function grainTexture() { const t = canvasTex(256, 256, (g, w, h) => noiseFill(g, w, h, 0x808080, 0.5, 2)); t.colorSpace = THREE.NoColorSpace; return t; }
function waterNormals() {
  // tileable sum of sine waves with analytic normals
  const N = 256, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'), img = g.createImageData(N, N);
  const r = rng(99), W = [];
  for (let k = 0; k < 28; k++) { const fx = Math.round((r() - 0.5) * (4 + k)), fy = Math.round((r() - 0.5) * (4 + k)); if (!fx && !fy) continue; W.push({ fx, fy, a: 1 / (1 + Math.hypot(fx, fy)) ** 1.2, p: r() * 6.28 }); }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let nx = 0, ny = 0;
    for (const w of W) { const ph = 2 * Math.PI * (w.fx * x + w.fy * y) / N + w.p, cs = Math.cos(ph) * w.a; nx += cs * w.fx; ny += cs * w.fy; }
    const i = (y * N + x) * 4; img.data[i] = clamp(128 - nx * 9, 0, 255); img.data[i + 1] = clamp(128 - ny * 9, 0, 255); img.data[i + 2] = 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
function glowTexture(color = '#ffffff') {
  return canvasTex(64, 64, (g, w) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, color); r.addColorStop(0.3, color); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); }, false);
}
function windowTexture(base, neon) {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#' + new THREE.Color(base).getHexString(); g.fillRect(0, 0, w, h);
    noiseFill(g, w, h, base, 0.08, 0.5);
    for (let y = 12; y < h - 10; y += 30) for (let x = 10; x < w - 10; x += 26) {
      const lit = neon ? Math.random() < 0.45 : false;
      g.fillStyle = neon ? (lit ? ['#ffd6a0', '#9ff3ff', '#ff9ef0'][Math.random() * 3 | 0] : '#0b0d14') : (Math.random() < 0.15 ? '#3a4048' : '#55606b');
      g.fillRect(x, y, 15, 20);
      if (!neon) { g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(x, y, 15, 3); }
    }
  });
}
function textTexture(text, bg = '#111', fg = '#fff', w = 512, h = 128) {
  return canvasTex(w, h, (g) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg; g.font = `700 ${h * 0.6}px Barlow Condensed, Arial Narrow, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 4); }, false);
}

// ---------- geometry helpers ----------
function colored(geo, color) {
  const g = geo.index ? geo.toNonIndexed() : geo; const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const v = 0.85 + Math.random() * 0.3; a[i * 3] = c.r * v; a[i * 3 + 1] = c.g * v; a[i * 3 + 2] = c.b * v; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
}
function jitter(geo, amt, f = 1.3) { const p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), n = noise2(x * f + z * 0.7, y * f) * amt; p.setXYZ(i, x * (1 + n), y * (1 + n * 0.5), z * (1 + n)); } geo.computeVertexNormals(); return geo; }
const T = (g, x, y, z, rx = 0, ry = 0, rz = 0, s = [1, 1, 1]) => { g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(...s))); return g; };

function treeGeometry(type) {
  const parts = [], bark = 0x4a3526;
  const trunk = (h, r0, r1, col = bark) => parts.push(colored(T(new THREE.CylinderGeometry(r1, r0, h, 7), 0, h / 2, 0), col));
  const blob = (x, y, z, r, col, d = 1) => parts.push(colored(T(jitter(new THREE.IcosahedronGeometry(r, d), 0.25, 0.6), x, y, z), col));
  switch (type) {
    case 'pine': trunk(5, 0.35, 0.18); for (let i = 0; i < 5; i++) parts.push(colored(T(jitter(new THREE.ConeGeometry(3.2 - i * 0.55, 4.2, 9, 2), 0.12, 0.9), 0, 3.5 + i * 2.4, 0), i % 2 ? 0x1f3d22 : 0x24452a)); break;
    case 'cypress': trunk(2, 0.25, 0.2); parts.push(colored(T(jitter(new THREE.SphereGeometry(1.4, 10, 12), 0.15, 0.8), 0, 7, 0, 0, 0, 0, [1, 4.2, 1]), 0x24391f)); break;
    case 'palm': { let x = 0; for (let i = 0; i < 6; i++) { parts.push(colored(T(new THREE.CylinderGeometry(0.22, 0.27, 2.2, 7), x, 1.1 + i * 2.05, 0, 0, 0, -0.08 * i), 0x7a6248)); x += 0.15 * i; }
      for (let k = 0; k < 9; k++) { const a = k / 9 * Math.PI * 2; parts.push(colored(T(new THREE.ConeGeometry(0.6, 5, 4, 1), x + Math.cos(a) * 2, 12.2, Math.sin(a) * 2, 0, -a, Math.PI / 2 + 0.5, [1, 1, 0.2]), 0x3d6b2a)); } break; }
    case 'dead': trunk(7, 0.4, 0.12, 0x5a5048); for (let k = 0; k < 6; k++) { const a = k * 2.1, h = 3 + k * 0.7; parts.push(colored(T(new THREE.CylinderGeometry(0.04, 0.12, 3.2, 5), Math.cos(a) * 1.1, h + 0.8, Math.sin(a) * 1.1, Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9), 0x5a5048)); } break;
    case 'cactus': parts.push(colored(T(new THREE.CapsuleGeometry(0.4, 6, 4, 8), 0, 3.4, 0), 0x4b6b35)); parts.push(colored(T(new THREE.CapsuleGeometry(0.28, 2, 4, 8), 1, 4, 0), 0x4b6b35)); parts.push(colored(T(new THREE.CapsuleGeometry(0.28, 1.6, 4, 8), -0.9, 3.4, 0), 0x4b6b35)); parts.push(colored(T(new THREE.CylinderGeometry(0.28, 0.28, 0.9, 6), 0.6, 3, 0, 0, 0, Math.PI / 2), 0x4b6b35)); parts.push(colored(T(new THREE.CylinderGeometry(0.28, 0.28, 0.6, 6), -0.5, 2.6, 0, 0, 0, Math.PI / 2), 0x4b6b35)); break;
    case 'willow': trunk(4.5, 0.5, 0.3); for (let k = 0; k < 7; k++) { const a = k / 7 * 6.28; parts.push(colored(T(jitter(new THREE.SphereGeometry(1.8, 8, 8), 0.2), Math.cos(a) * 2.2, 5.2, Math.sin(a) * 2.2, 0, 0, 0, [0.8, 1.9, 0.8]), 0x6e8a3a)); } blob(0, 7.5, 0, 2.6, 0x6a8a38); break;
    case 'olive': trunk(2.4, 0.35, 0.25, 0x5a4c3e); blob(0.5, 3.4, 0, 1.6, 0x6f7a4a); blob(-0.8, 3.1, 0.6, 1.4, 0x66704a); blob(0, 4, -0.6, 1.3, 0x77825a); break;
    case 'jungle': trunk(9, 0.6, 0.35, 0x5a4a38); blob(0, 10, 0, 3.6, 0x2d5a1e); blob(2.2, 9, 1, 2.6, 0x356a22); blob(-2, 9.4, -1, 2.8, 0x2a521c); break;
    case 'oak': trunk(5, 0.7, 0.45); blob(0, 8, 0, 4.2, 0x3e5e26); blob(3, 7, 1, 3.2, 0x466a2a); blob(-3, 7.2, -1, 3.4, 0x3a5a24); blob(0.5, 10, -1, 3, 0x4a6e2e); break;
    case 'plane': trunk(7, 0.45, 0.3, 0x8a8270); blob(0, 10, 0, 3.6, 0x4f7330); blob(2.2, 9, 1, 2.6, 0x557a35); blob(-2, 9.3, -0.6, 2.8, 0x4a6c2c); break;
    case 'autumn': trunk(6, 0.5, 0.3); blob(0, 9, 0, 3.6, 0xffffff); blob(2.4, 8, 1, 2.6, 0xffffff); blob(-2.2, 8.2, -1, 2.8, 0xffffff); break;
    default: trunk(5, 0.5, 0.3); blob(0, 7.5, 0, 3.4, 0x3f6328); blob(2, 6.6, 1, 2.5, 0x48702c); blob(-2, 6.8, -0.8, 2.6, 0x3b5e26); blob(0.4, 9, 0.4, 2.4, 0x4b742f);
  }
  return mergeGeometries(parts.map(p => { if (!p.attributes.uv) p.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(p.attributes.position.count * 2), 2)); return p; }));
}

function swayMaterial(opts) {
  const m = new THREE.MeshStandardMaterial(opts);
  m.onBeforeCompile = s => {
    s.uniforms.uTime = uTime;
    s.vertexShader = 'uniform float uTime;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
      float ph = instanceMatrix[3].x * 0.05 + instanceMatrix[3].z * 0.07;
      float sw = max(0.0, position.y - 2.0) * 0.012;
      transformed.x += sin(uTime * 1.3 + ph) * sw; transformed.z += cos(uTime * 1.1 + ph) * sw * 0.7;
      #endif`);
  };
  return m;
}

export class World {
  constructor(canvas) {
    this.canvas = canvas;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 0.55; r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.1, 14000);
    this.camera.position.set(0, 5, 10);
    this.sun = new THREE.DirectionalLight(0xffffff, 3); this.sun.castShadow = true; this.scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xbfd4ff, 0x4a3f30, 0.9); this.scene.add(this.hemi);
    this.amb = new THREE.AmbientLight(0xffffff, 0); this.scene.add(this.amb);
    this.sky = new Sky(); this.sky.scale.setScalar(12000); this.scene.add(this.sky);
    this.pmrem = new THREE.PMREMGenerator(r);
    this.grain = grainTexture(); this.grain.repeat.set(1, 1);
    this.dynamic = new THREE.Group(); this.scene.add(this.dynamic);
    this.course = new THREE.Group(); this.scene.add(this.course);
    this.actors = [];
    this.camMode = 'chase'; this.camPos = new THREE.Vector3(); this.camLook = new THREE.Vector3(); this.camInit = false;
    this.quality = 'high'; this.q = QUALITY.high;
    this.anim = []; this.uTime = uTime;
    this.resize();
    addEventListener('resize', () => this.resize());
  }
  setQuality(name) {
    this.quality = name; this.q = QUALITY[name] || QUALITY.high;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.q.pr) * (this.prScale ?? 1));
    this.renderer.shadowMap.enabled = this.q.shadow > 0; this.sun.castShadow = this.q.shadow > 0;
    if (this.q.shadow) { this.sun.shadow.mapSize.set(this.q.shadow, this.q.shadow); if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; } }
    this.resize();
    if (this.path) this.load(this.path, true);
  }
  // dynamic resolution: render fewer pixels when frames slow down, more when there is headroom
  // (only steps down when frames are really struggling, and back up only after a long smooth spell,
  // so it settles instead of flipping back and forth; the frame is redrawn straight away after a change
  // because resizing the canvas wipes it, which used to show as a white flash)
  tuneRes(fps) {
    const old = this.prScale ?? 1, now = performance.now();
    let k = old;
    if (fps < 34 && k > 0.5) { k = Math.max(0.5, k - 0.1); this._resDown = now; }
    else if (fps > 57 && k < 1 && now - (this._resDown || 0) > 30000 && now - (this._resUp || 0) > 10000) { k = Math.min(1, k + 0.05); this._resUp = now; }
    if (Math.abs(k - old) < 1e-6) return;
    this.prScale = k; this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.q.pr) * k); this.resize(); this.render();
  }
  resize() {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    if (this.composer) { this.composer.setSize(w, h); }
  }

  // ---------- course loading ----------
  load(path, keepActors = false) {
    this.clearReal(); this.path = path; const c = path.c, th = this.th = THEMES[c.theme];
    this.isRow = c.type === 'row'; this.waterY = this.isRow ? (path.real?.water ?? 0) : 0; this.camH = undefined;
    // clear old course
    this.course.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    this.course.clear(); this.anim = [];
    if (this.terrain) { this.scene.remove(this.terrain); this.terrain.geometry.dispose(); this.terrain = null; }
    if (this.water) { this.scene.remove(this.water); this.water = null; }
    if (this.road) { this.scene.remove(this.road); this.road.geometry.dispose(); this.road = null; }
    if (this.roadGroup) { this.scene.remove(this.roadGroup); this.roadGroup = null; }
    for (const k of ['trees', 'spect', 'bldg', 'rocks']) if (this[k]) { for (const m of this[k]) this.scene.remove(m); this[k] = null; }
    // sky & light
    const [el, az] = th.sun, night = !!th.night;
    const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - el), THREE.MathUtils.degToRad(az));
    this.sunDir = sunDir;
    const u = this.sky.material.uniforms;
    u.turbidity.value = th.turb ?? 3; u.rayleigh.value = night ? 0.4 : th.sky ? 3 : 1.4; u.mieCoefficient.value = 0.005; u.mieDirectionalG.value = 0.85; u.sunPosition.value.copy(sunDir);
    this.renderer.toneMappingExposure = night ? 1.25 : el < 12 ? 0.45 : 0.55;
    this.scene.fog = new THREE.FogExp2(th.fog, th.fogD);
    if (night) {
      this.sun.color.set(th.moon ? 0xa9bcff : 0x8a7cff); this.sun.intensity = 2.4; this.amb.intensity = 0;
      this.hemi.color.set(th.tint || 0x5a6a9a); this.hemi.groundColor.set(0x2a2436); this.hemi.intensity = 2.0;
    } else {
      const warm = clamp(1 - el / 40, 0, 1);
      this.sun.color.setRGB(1, 1 - warm * 0.25, 1 - warm * 0.5); this.sun.intensity = 2.2 + clamp(el / 30, 0, 1) * 1.6;
      this.hemi.color.set(0xbfd4ff); this.hemi.groundColor.set(th.grass ? th.grass[0] : 0x6a5a4a); this.hemi.intensity = path.real ? 2.2 : 0.8; this.amb.intensity = path.real ? 1.3 : 0; if (path.real) this.renderer.toneMappingExposure = 0.62;
    }
    // environment for PBR reflections
    const envScene = new THREE.Scene(); const s2 = new Sky(); s2.scale.setScalar(1000);     for (const k in u) s2.material.uniforms[k].value = u[k].value?.clone ? u[k].value.clone() : u[k].value; envScene.add(s2);
    if (this.envRT) this.envRT.dispose(); this.envRT = this.pmrem.fromScene(envScene, 0.02); this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = night ? 0.25 : 0.6;
    // night extras
    if (night) this.addStars(th);
    if (th.aurora) this.addAurora();
    if (path.real) {
      this.grid = null; this.center = null; this.job = null;
      if (this.isRow || th.sea) this.addWater(th);
      this.loadReal(path);
      this.composer = null; if (!keepActors) this.camInit = false; return;
    }
    // ground materials
    this.terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, map: this.grain });
    this.terrainMat.onBeforeCompile = s => {
      s.vertexShader = 'attribute float glow; varying float vGlow; varying vec3 vWp;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow; vWp = (modelMatrix * vec4(position,1.)).xyz;');
      s.fragmentShader = 'varying float vGlow; varying vec3 vWp;\n' + s.fragmentShader
        .replace('#include <map_fragment>', 'vec4 g1 = texture2D(map, vWp.xz * 0.08); vec4 g2 = texture2D(map, vWp.xz * 0.011); diffuseColor.rgb *= (0.55 + g1.r * 0.6) * (0.7 + g2.r * 0.6);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0,0.32,0.05) * vGlow * 4.0;');
    };
    // water
    if (this.isRow || th.sea) this.addWater(th);
    this.roadTex = th.road ? roadTexture(th.road) : null;
    this.uphill = null;
    if (c.hairpins && !this.isRow) {
      const [a, b] = c.hairpinRange || [0.1, 0.95], d0 = path.L * a, d1 = path.L * b, p0 = path.point(d0), p1 = path.point(d1);
      const dx = p1.x - p0.x, dz = p1.z - p0.z, len = Math.hypot(dx, dz) || 1;
      this.uphill = null; // IDW blending of the switchback legs gives a natural slope
    }
    this.cobbleTex = roadTexture('cobble');
    // static course objects along the whole route
    this.buildStatic();
    this.center = null; this.job = null;
    this.rebuild(0, true);
    if (this.q.bloom && (night || th.lava)) {
      const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
      this.composer = new EffectComposer(this.renderer); this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(w, h), 0.7, 0.6, 0.75)); this.composer.addPass(new OutputPass()); this.composer.setSize(w, h);
    } else this.composer = null;
    if (!keepActors) this.camInit = false;
  }

  addWater(th) {
    const geo = new THREE.PlaneGeometry(9000, 9000);
    if (this.q.water === 'mirror') {
      this.water = new Water(geo, { textureWidth: 512, textureHeight: 512, waterNormals: this.waterN ||= waterNormals(), sunDirection: this.sunDir.clone(), sunColor: th.night ? 0x6070a0 : 0xffffff, waterColor: th.water || 0x1e4a5a, distortionScale: 3, fog: true, alpha: 1 });
      this.water.material.uniforms.size.value = 2.2;
    } else {
      const n = this.waterN ||= waterNormals();
      this.water = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: th.water || 0x1e4a5a, roughness: 0.08, metalness: 0.1, normalMap: n, normalScale: new THREE.Vector2(0.6, 0.6) }));
      n.repeat.set(400, 400);
    }
    this.water.rotation.x = -Math.PI / 2; this.water.position.y = this.isRow ? this.waterY : 0; this.scene.add(this.water);
  }
  addStars(th) {
    const n = 2500, p = new Float32Array(n * 3), r = rng(7);
    for (let i = 0; i < n; i++) { const v = new THREE.Vector3(r() - 0.5, r() * 0.9 + 0.05, r() - 0.5).normalize().multiplyScalar(6000); p.set([v.x, v.y, v.z], i * 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.85 }));
    this.course.add(stars); this.anim.push(() => stars.position.copy(this.camera.position));
    if (th.moon) {
      const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture('#fffbe8'), fog: false, depthWrite: false })); moon.scale.setScalar(380);
      this.course.add(moon); const dir = new THREE.Vector3(-0.5, 0.35, -0.6).normalize().multiplyScalar(5000); this.anim.push(() => moon.position.copy(this.camera.position).add(dir));
      this.sun.position.copy(dir);
    }
  }
  addAurora() {
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false,
      uniforms: { t: uTime },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `uniform float t; varying vec2 vUv;
        float h(float x){ return fract(sin(x*91.3)*4375.5); }
        void main(){ float x = vUv.x*12.0; float w = sin(x*0.7+t*0.2)*0.5+sin(x*1.9-t*0.35)*0.25;
          float band = smoothstep(0.0,0.35,vUv.y)*smoothstep(1.0,0.4,vUv.y);
          float rays = 0.6+0.4*sin(vUv.x*180.0+t*0.8+w*6.0);
          vec3 col = mix(vec3(0.1,1.0,0.5), vec3(0.6,0.2,1.0), vUv.y);
          gl_FragColor = vec4(col, band*rays*(0.35+0.25*w)); }`,
    });
    const g = new THREE.CylinderGeometry(4500, 4500, 1600, 64, 1, true, -1.2, 2.4);
    const a = new THREE.Mesh(g, mat); a.position.y = 1500; this.course.add(a);
    this.anim.push(() => { a.position.x = this.camera.position.x; a.position.z = this.camera.position.z; });
  }

  // ---------- terrain ----------
  coarseWindow(iC) {
    const p = this.path, out = [];
    for (let i = Math.max(0, iC - 600); i < Math.min(p.n, iC + 600); i += 25) out.push(i);
    return out;
  }
  heightAt(x, z, coarse) {
    const p = this.path, th = this.th, c = p.c, amp = th.amp || 10;
    let sw = 0, sy = 0, cmin = 1e9, cside = 0, ci = 0;
    for (const i of coarse) { const dx = p.xs[i] - x, dz = p.zs[i] - z, q = dx * dx + dz * dz, w = 1 / (q + 900); sw += w; sy += w * p.ys[i]; if (q < cmin) { cmin = q; ci = i; cside = (x - p.xs[i]) * Math.sin(p.hd[i]) - (z - p.zs[i]) * Math.cos(p.hd[i]); } }
    const base = sw ? sy / sw : 0; cmin = Math.sqrt(cmin);
    const nr = p.roadField(x, z);
    const dist = nr ? Math.min(nr.dist, cmin) : cmin, roadY = nr ? lerp(nr.y, base, smooth(55, 100, nr.dist)) : base, side = nr && nr.dist < cmin + 1 ? nr.side : cside;
    const n1 = fbm(x * 0.0011, z * 0.0011, 5), n2 = fbm(x * 0.006 + 7, z * 0.006, 3);
    let h, glow = 0;
    if (this.isRow) {
      const W = c.river || (c.lanes ? 95 : 60);
      const bankT = smooth(W, W + 25, dist);
      const land = 1.4 + Math.abs(n2) * 2 + amp * Math.max(0, n1 * 0.6 + 0.35) * smooth(W + 20, W + 700, dist) + (th.mountains ? amp * 1.4 * smooth(W + 300, W + 2200, dist) * (0.5 + ridge(x * 0.0008, z * 0.0008)) : 0);
      h = lerp(-3.5, land, bankT);
      if (th.icebergs && dist > W + 40) h = Math.max(h, 30 + amp * 0.5 * ridge(x * 0.002, z * 0.002));
    } else if (th.sky) {
      h = -400;
    } else {
      const RW = (th.roadW || 6) / 2;
      const s = smooth(RW + 2.5, RW + 85, dist);
      let nat = roadY + n2 * amp * 0.06 + n1 * amp * smooth(40, 700, dist);
      const U = this.uphill, ni = nr ? nr.i : -1;
      if (U && ni >= 0) { const dd = p.dAt(ni), inZ = smooth(U.d0 - 400, U.d0, dd) * (1 - smooth(U.d1, U.d1 + 400, dd)); if (inZ > 0) { const wall = roadY + ((x - p.xs[ni]) * U.x + (z - p.zs[ni]) * U.z) * U.k + n1 * amp * 0.15 * smooth(30, 400, dist); nat = lerp(nat, wall, inZ); } }
      if (!U && (th.mountains || amp > 150)) { const f = clamp(noise2(p.dAt(nr ? nr.i : ci) * 0.0004, 3.7) * 3, -1, 1); nat += Math.sign(side) * f * 0.3 * Math.min(dist, 500) * smooth(RW, 60, dist); }
      if (th.mountains) nat += amp * 1.6 * smooth(150, 2000, dist) * (0.4 + ridge(x * 0.0006, z * 0.0006));
      if (th.canyon) { const wall = smooth(RW + 25, RW + 110, dist); nat = base + wall * amp * (0.8 + n1 * 0.4); nat = lerp(nat, Math.round(nat / 22) * 22, 0.6 * wall); }
      if (th.sea) { const sea = th.sea.side * side > 0 ? smooth(30, 380, dist) : 0; nat -= sea * (base + 80 + amp * 0.3); }
      h = lerp(roadY - 0.35, nat, s);
      if (th.lava && dist > RW + 30) { const l = ridge(x * 0.004, z * 0.004, 3); if (l > 0.82) { glow = smooth(0.82, 0.9, l); h -= glow * 3; } }
    }
    return { h, dist, glow, roadY };
  }
  *terrainJob(cx, cz, iC) {
    const { seg, size } = this.q, N = seg + 1, th = this.th;
    const coarse = this.coarseWindow(iC);
    const pos = new Float32Array(N * N * 3), col = new Float32Array(N * N * 3), glow = new Float32Array(N * N), dist = new Float32Array(N * N);
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const x = (i / seg - 0.5) * size, z = (j / seg - 0.5) * size, k = j * N + i;
        const r = this.heightAt(cx + x, cz + z, coarse);
        pos[k * 3] = x; pos[k * 3 + 1] = r.h; pos[k * 3 + 2] = z; glow[k] = r.glow; dist[k] = r.dist;
      }
      yield;
    }
    // colours
    const grass = (th.grass || [0x557a35]).map(c => new THREE.Color(c)), rock = new THREE.Color(th.rock || 0x777777), snow = new THREE.Color(0xf4f7fb), sand = new THREE.Color(this.isRow ? 0x7a6a4a : 0xc9b48a), dirt = new THREE.Color(0x6a5a44), lava = new THREE.Color(0xff5a10);
    const tmp = new THREE.Color(), cell = size / seg;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i, y = pos[k * 3 + 1], x = pos[k * 3] + cx, z = pos[k * 3 + 2] + cz;
      const yx = pos[(j * N + Math.min(i + 1, seg)) * 3 + 1] - y, yz = pos[(Math.min(j + 1, seg) * N + i) * 3 + 1] - y;
      const slope = Math.sqrt(yx * yx + yz * yz) / cell;
      const n = fbm(x * 0.004, z * 0.004, 3) * 0.5 + 0.5;
      tmp.copy(grass[0]).lerp(grass[1 % grass.length], n); if (grass[2]) tmp.lerp(grass[2], smooth(0.6, 0.9, fbm(x * 0.0015 + 3, z * 0.0015, 2) * 0.5 + 0.5));
      tmp.lerp(rock, smooth(0.45, 0.9, slope));
      if (th.bareAbove) tmp.lerp(rock, smooth(th.bareAbove - 80, th.bareAbove + 80, y + n * 60));
      if (th.snow !== undefined) tmp.lerp(snow, smooth(th.snow - 100, th.snow + 60, y + n * 150) * (1 - smooth(0.7, 1.1, slope) * 0.6));
      if (this.isRow || th.sea) tmp.lerp(sand, 1 - smooth(0.4, 2.2, y));
      if (!this.isRow && dist[k] < (th.roadW || 6) / 2 + 4) tmp.lerp(dirt, 0.6);
      if (glow[k]) tmp.lerp(lava, glow[k]);
      col[k * 3] = tmp.r; col[k * 3 + 1] = tmp.g; col[k * 3 + 2] = tmp.b;
    }
    const g = new THREE.PlaneGeometry(size, size, seg, seg); g.rotateX(-Math.PI / 2);
    // PlaneGeometry after rotation orders vertices row-major from -z to +z? it goes from +y (=-z after rotate) downward; rebuild explicitly
    const gp = g.attributes.position;
    for (let k = 0; k < gp.count; k++) { const x = gp.getX(k), z = gp.getZ(k); const i = Math.round((x / size + 0.5) * seg), j = Math.round((z / size + 0.5) * seg), q = j * N + i; gp.setY(k, pos[q * 3 + 1]); }
    const cAttr = new Float32Array(gp.count * 3), gAttr = new Float32Array(gp.count);
    for (let k = 0; k < gp.count; k++) { const i = Math.round((gp.getX(k) / size + 0.5) * seg), j = Math.round((gp.getZ(k) / size + 0.5) * seg), q = j * N + i; cAttr[k * 3] = col[q * 3]; cAttr[k * 3 + 1] = col[q * 3 + 1]; cAttr[k * 3 + 2] = col[q * 3 + 2]; gAttr[k] = glow[q]; }
    g.setAttribute('color', new THREE.BufferAttribute(cAttr, 3)); g.setAttribute('glow', new THREE.BufferAttribute(gAttr, 1));
    g.computeVertexNormals(); g.computeBoundingSphere();
    yield;
    this.finishRebuild({ g, cx, cz, iC, heights: pos, N, size, seg, dist });
  }
  rebuild(d, sync = false) {
    const p = this.path, pt = p.point(d), iC = p.iAt(d);
    const cx = Math.round(pt.x / 50) * 50, cz = Math.round(pt.z / 50) * 50; this.focusX = pt.x; this.focusZ = pt.z;
    this.pending = { cx, cz };
    const job = this.terrainJob(cx, cz, iC);
    if (sync) { for (const _ of job); } else this.job = job;
  }
  sampleH(x, z) {
    const t = this.grid; if (!t) return 0;
    const fx = ((x - t.cx) / t.size + 0.5) * t.seg, fz = ((z - t.cz) / t.size + 0.5) * t.seg;
    const i = clamp(Math.floor(fx), 0, t.seg - 1), j = clamp(Math.floor(fz), 0, t.seg - 1), u = clamp(fx - i, 0, 1), v = clamp(fz - j, 0, 1), N = t.N, H = t.heights;
    const a = H[(j * N + i) * 3 + 1], b = H[(j * N + i + 1) * 3 + 1], c = H[((j + 1) * N + i) * 3 + 1], e = H[((j + 1) * N + i + 1) * 3 + 1];
    return lerp(lerp(a, b, u), lerp(c, e, u), v);
  }
  distAt(x, z) { const t = this.grid; const i = clamp(Math.round(((x - t.cx) / t.size + 0.5) * t.seg), 0, t.seg), j = clamp(Math.round(((z - t.cz) / t.size + 0.5) * t.seg), 0, t.seg); return t.dist[j * t.N + i]; }
  finishRebuild(r) {
    this.grid = r;
    if (!this.th.sky) {
      const mesh = new THREE.Mesh(r.g, this.terrainMat); mesh.position.set(r.cx, 0, r.cz); mesh.receiveShadow = true;
      if (this.terrain) { this.scene.remove(this.terrain); this.terrain.geometry.dispose(); }
      this.terrain = mesh; this.scene.add(mesh);
    }
    this.center = { x: r.cx, z: r.cz };
    if (!this.isRow) for (const o of this.course.children) if (o.userData.ground && !o.isInstancedMesh && Math.abs(o.position.x - r.cx) < r.size / 2 && Math.abs(o.position.z - r.cz) < r.size / 2) o.position.y = this.sampleH(o.position.x, o.position.z) - 0.3;
    this.buildRoad(r.iC);
    this.scatter(r);
  }

  buildRoad(iC) {
    if (this.roadGroup) { this.scene.remove(this.roadGroup); this.roadGroup = null; }
    if (this.road) { this.scene.remove(this.road); this.road.geometry.dispose(); this.road = null; }
    if (this.isRow) return;
    const p = this.path, th = this.th, RW = (th.roadW || 6) / 2, i0 = Math.max(0, iC - 320), i1 = Math.min(p.n - 1, iC + 420);
    const cnt = i1 - i0 + 1, pos = new Float32Array(cnt * 4 * 3), uv = new Float32Array(cnt * 4 * 2), idx = [];
    const cob = p.c.cobbles || [];
    const cobAt = d => { for (let k = 0; k < cob.length; k += 2) if (d / 1000 >= cob[k] && d / 1000 <= cob[k + 1]) return true; return false; };
    const geoA = [], geoB = [];
    for (let i = i0; i <= i1; i++) {
      const h = p.hd[i], sx = Math.sin(h), sz = -Math.cos(h), y = p.ys[i] + 0.04, k = i - i0, d = p.dAt(i);
      const pts = [[-RW - 0.9, -0.12], [-RW, 0], [RW, 0], [RW + 0.9, -0.12]];
      pts.forEach(([o, dy], m) => { pos.set([p.xs[i] + sx * o, y + dy + (m === 1 || m === 2 ? 0 : 0), p.zs[i] + sz * o], (k * 4 + m) * 3); uv.set([[-0.1, 0, 1, 1.1][m], d / 14], (k * 4 + m) * 2); });
      if (i < i1) { const a = k * 4, b = a + 4; const tri = [a + 1, b + 1, a + 2, a + 2, b + 1, b + 2]; (cobAt(d) && th.road !== 'cobbleLight' ? geoB : geoA).push(...tri); idx.push(a, b, a + 1, a + 1, b, b + 1, a + 2, b + 2, a + 3, a + 3, b + 2, b + 3); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex([...geoA, ...geoB, ...idx]); g.addGroup(0, geoA.length, 0); g.addGroup(geoA.length, geoB.length, 1); g.addGroup(geoA.length + geoB.length, idx.length, 2);
    g.computeVertexNormals();
    const mats = [
      new THREE.MeshStandardMaterial({ map: this.roadTex, roughness: th.road === 'rainbow' ? 0.4 : 0.88, metalness: 0, emissive: th.road === 'rainbow' ? 0xffffff : 0, emissiveMap: th.road === 'rainbow' ? this.roadTex : null, emissiveIntensity: 0.25 }),
      new THREE.MeshStandardMaterial({ map: this.cobbleTex, roughness: 0.8 }),
      new THREE.MeshStandardMaterial({ color: th.sky ? 0xffffff : 0x6b6152, roughness: 1, map: this.grain }),
    ];
    this.road = new THREE.Mesh(g, mats); this.road.receiveShadow = true; this.scene.add(this.road);
    if (th.sky) { // underside of the floating road
      const under = this.road.clone(); under.material = new THREE.MeshStandardMaterial({ color: 0xf0e8ff, roughness: 0.6, side: THREE.DoubleSide }); under.position.y = -0.6; this.scene.remove(this.road); const grp = new THREE.Group(); grp.add(this.road, under); this.scene.add(grp); this.roadGroup = grp; }
  }

  // ---------- scattering trees, spectators, buildings ----------
  scatter(r) {
    for (const k of ['trees', 'spect', 'bldg', 'rocks']) if (this[k]) { for (const m of this[k]) { this.scene.remove(m); m.dispose?.(); } this[k] = null; }
    const th = this.th, p = this.path, cap = this.q.trees, RW = (th.roadW || 6) / 2, W = p.c.river || (p.c.lanes ? 95 : 60);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color();
    this.trees = [];
    const types = th.trees || [];
    for (const [type, dens] of types) {
      const geo = (this.treeGeos ||= {})[type] ||= (partGeometry('tree_' + type) || treeGeometry(type));
      const im = new THREE.InstancedMesh(geo, this.treeMat ||= swayMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }), cap);
      im.castShadow = this.q.shadow > 0; im.receiveShadow = true;
      let n = 0; const cell = 12 + (1 - dens) * 8, half = r.size / 2 - 10, seed = hashStr(type), cand = [];
      const fx = this.focusX ?? r.cx, fz = this.focusZ ?? r.cz;
      for (let gx = -half; gx < half; gx += cell) for (let gz = -half; gz < half; gz += cell) {
        const wx = Math.floor((r.cx + gx) / cell), wz = Math.floor((r.cz + gz) / cell);
        const h1 = hash2(wx + seed, wz), h2 = hash2(wz, wx + seed * 3);
        const x = wx * cell + h1 * cell, z = wz * cell + h2 * cell;
        const forest = fbm(x * 0.0025 + seed, z * 0.0025, 3) * 0.5 + 0.5;
        if (h1 > dens * (0.25 + 1.5 * smooth(0.3, 0.75, forest))) continue;
        cand.push([(x - fx) ** 2 + (z - fz) ** 2, x, z, h1, h2, wx, wz]);
      }
      cand.sort((a, b) => a[0] - b[0]);
      for (const [, x, z, h1, h2, wx, wz] of cand) {
        if (n >= cap) break;
        const dd = this.distAt(x, z);
        if (this.isRow ? dd < W + 6 : dd < RW + 5) continue;
        const y = this.sampleH(x, z);
        if (y < 0.6 && (this.isRow || th.sea)) continue;
        if (th.snow !== undefined && th.snow > 0 && y > th.snow - 150) continue;
        if (th.bareAbove && y > th.bareAbove + 40) continue;
        const sc = 0.7 + hash2(wx * 7, wz * 3) * 0.7;
        q.setFromEuler(new THREE.Euler(0, h2 * 6.28, 0)); m4.compose(v.set(x, y - 0.3, z), q, s.set(sc, sc * (0.85 + h1 * 0.3), sc)); im.setMatrixAt(n, m4);
        if (type === 'autumn') col.set([0xd2551e, 0xe8a628, 0xb8321e, 0xc9802a, 0x8a9a3a][Math.floor(h2 * 5)]); else col.setHSL(0, 0, 0.85 + h1 * 0.3);
        im.setColorAt(n, col); n++;
      }
      im.count = n; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
      this.scene.add(im); this.trees.push(im);
    }
    // rocks / boulders
    this.rocks = [];
    if (!th.sky && !['paris', 'venice', 'neon'].includes(this.path.c.theme)) {
      const rg = this.rockGeo ||= (partGeometry('rock_0') || colored(jitter(new THREE.DodecahedronGeometry(1, 1), 0.35, 0.9), 0xffffff));
      const rm = new THREE.InstancedMesh(rg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, color: th.rock || 0x777777 }), 600);
      let n = 0;
      for (let k = 0; k < 4000 && n < 600; k++) {
        const x = r.cx + (hash2(k, 11) - 0.5) * r.size * 0.9, z = r.cz + (hash2(k, 23) - 0.5) * r.size * 0.9;
        const dd = this.distAt(x, z); if (this.isRow ? dd < W + 3 : dd < RW + 3) continue;
        const y = this.sampleH(x, z); if (y < -1) continue;
        const sc = 0.3 + hash2(k, 5) ** 3 * 3; m4.compose(v.set(x, y, z), q.setFromEuler(new THREE.Euler(hash2(k, 1) * 3, hash2(k, 2) * 3, 0)), s.set(sc * 1.3, sc * 0.7, sc)); rm.setMatrixAt(n++, m4);
      }
      rm.count = n; rm.castShadow = true; rm.receiveShadow = true; this.scene.add(rm); this.rocks.push(rm);
    }
    this.spect = [];
    const wantSpect = th.spectators || p.c.spectators;
    if (wantSpect && !this.isRow) this.addSpectators(r.iC);
    this.bldg = [];
    if (th.buildings) this.addBuildings(r.iC);
  }
  addSpectators(iC) {
    const p = this.path, th = this.th, RW = (th.roadW || 6) / 2, cap = 2200;
    const body = this.specBody ||= partGeometry('fan_wave_body') || mergeGeometries([colored(T(new THREE.CapsuleGeometry(0.2, 0.55, 3, 8), 0, 1.15, 0, 0, 0, 0, [1, 1, 0.7]), 0xffffff), colored(T(new THREE.CapsuleGeometry(0.06, 0.55, 2, 6), 0.05, 1.75, 0.28, -0.4), 0xffffff), colored(T(new THREE.CapsuleGeometry(0.06, 0.55, 2, 6), 0.05, 1.75, -0.28, 0.4), 0xffffff)]);
    const rest = this.specRest ||= partGeometry('fan_wave_rest') || mergeGeometries([colored(T(new THREE.SphereGeometry(0.12, 10, 8), 0, 1.68, 0), 0xd9a882), colored(T(new THREE.CylinderGeometry(0.09, 0.08, 0.85, 6), 0, 0.43, 0.1), 0x2a2f3a), colored(T(new THREE.CylinderGeometry(0.09, 0.08, 0.85, 6), 0, 0.43, -0.1), 0x2a2f3a)]);
    const mb = new THREE.InstancedMesh(body, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), cap), mr = new THREE.InstancedMesh(rest, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }), cap);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), col = new THREE.Color();
    const shirts = [0xffd100, 0xffffff, 0xd52b1e, 0x0055a4, 0xff7f00, 0x111111, 0x2ea043, 0xf0a0c0, 0x00a0e0];
    let n = 0; const L = p.L;
    for (let i = Math.max(0, iC - 200); i < Math.min(p.n, iC + 380) && n < cap; i++) {
      const d = p.dAt(i); if (d < 0 || d > L + 100) continue;
      const g = p.grade(d), dens = th.spectators ? 0.6 : (g > 0.045 ? 0.25 + Math.min(0.6, (d / L) * 0.8) : 0.03);
      for (const side of [-1, 1]) {
        if (hash2(i, side + 5) > dens) continue;
        const crowd = 1 + Math.floor(hash2(i, side * 9) * 3);
        for (let k = 0; k < crowd && n < cap; k++) {
          const off = (RW + 1.3 + k * 0.7 + hash2(i + k, 3) * 0.8) * side, along = (hash2(i, k) - 0.5) * 3;
          const h = p.hd[i], x = p.xs[i] + Math.sin(h) * off + Math.cos(h) * along, z = p.zs[i] - Math.cos(h) * off + Math.sin(h) * along;
          const y = this.sampleH(x, z) - 0.05;
          q.setFromEuler(new THREE.Euler(0, -h + (side > 0 ? -Math.PI / 2 : Math.PI / 2) + (hash2(i, k + 7) - 0.5), 0));
          const sc = 0.88 + hash2(k, i) * 0.22; m4.compose(v.set(x, y, z), q, one.set(sc, sc, sc)); mb.setMatrixAt(n, m4); mr.setMatrixAt(n, m4);
          mb.setColorAt(n, col.set(shirts[Math.floor(hash2(i * 3, k) * shirts.length)])); n++;
        }
      }
    }
    mb.count = mr.count = n; mb.castShadow = mr.castShadow = this.q.shadow > 0; mb.instanceMatrix.needsUpdate = mr.instanceMatrix.needsUpdate = true;
    this.scene.add(mb, mr); this.spect.push(mb, mr);
  }
  addBuildings(iC) {
    const p = this.path, th = this.th, B = th.buildings, RW = this.isRow ? (p.c.river || 60) : (th.roadW || 6) / 2;
    const geo = new THREE.BoxGeometry(1, 1, 1); geo.translate(0, 0.5, 0);
    const mats = B.color.map(c => { const t = windowTexture(c, B.neon); return new THREE.MeshStandardMaterial({ map: t, roughness: 0.75, emissive: B.neon ? 0xffffff : 0, emissiveMap: B.neon ? t : null, emissiveIntensity: B.neon ? 1.4 : 0 }); });
    const roof = new THREE.MeshStandardMaterial({ color: B.neon ? 0x0d0d12 : 0x5a5450, roughness: 0.9 });
    const ims = mats.map(m => new THREE.InstancedMesh(geo, [m, m, roof, roof, m, m], 500));
    const cnt = ims.map(() => 0), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
    for (let i = Math.max(0, iC - 300); i < Math.min(p.n, iC + 400); i += 6) {
      for (const side of [-1, 1]) {
        const hsh = hash2(i, side + 40); if (hsh < 0.12) continue;
        const wid = 16 + hsh * 14, dep = 16 + hash2(i, 3) * 14, hi = B.h[0] + (B.h[1] - B.h[0]) * hash2(i, side * 13) ** (B.neon ? 2 : 1);
        const off = (RW + (B.set ?? 6) + dep / 2 + (B.waterfront ? 0 : B.gap ? hash2(i, 9) * B.gap : 0)) * side;
        const h = p.hd[i], x = p.xs[i] + Math.sin(h) * off, z = p.zs[i] - Math.cos(h) * off;
        const y = this.isRow ? 0.2 : this.sampleH(x, z) - 1;
        const k = Math.floor(hash2(i, side * 77) * ims.length); if (cnt[k] >= 500) continue;
        q.setFromEuler(new THREE.Euler(0, -h, 0)); m4.compose(v.set(x, y, z), q, s.set(wid, hi, dep)); ims[k].setMatrixAt(cnt[k]++, m4);
      }
    }
    ims.forEach((m, k) => { m.count = cnt[k]; m.castShadow = this.q.shadow > 0; m.receiveShadow = true; this.scene.add(m); this.bldg.push(m); });
    if (B.neon) { // neon strips
      const sg = new THREE.BoxGeometry(1, 1, 1); const nm = new THREE.InstancedMesh(sg, new THREE.MeshBasicMaterial({ color: 0xffffff }), 400); let n = 0;
      for (let i = Math.max(0, iC - 300); i < Math.min(p.n, iC + 400) && n < 400; i += 9) for (const side of [-1, 1]) {
        const off = (RW + 4) * side, h = p.hd[i], x = p.xs[i] + Math.sin(h) * off, z = p.zs[i] - Math.cos(h) * off, hi = 6 + hash2(i, side) * 30;
        m4.compose(v.set(x, hi, z), q.setFromEuler(new THREE.Euler(0, -h, 0)), s.set(14, 0.5, 0.5)); nm.setMatrixAt(n, m4); nm.setColorAt(n, new THREE.Color(hash2(i, side * 2) > 0.5 ? 0xff2bd6 : 0x22e6ff).multiplyScalar(2.5)); n++;
      }
      nm.count = n; this.scene.add(nm); this.bldg.push(nm);
    }
  }

  // ---------- static, course-long objects ----------
  buildStatic() {
    const p = this.path, c = p.c, th = this.th, G = this.course, L = p.L;
    const M = (col, r = 0.7, m = 0, e = {}) => new THREE.MeshStandardMaterial({ color: col, roughness: r, metalness: m, ...e });
    const at = (d, off = 0, yOff = 0) => { const pt = p.point(d, off); return { ...pt, y: (this.isRow ? 0 : pt.y) + yOff }; };
    const place = (obj, d, off = 0, yOff = 0, rot = 0) => { const pt = at(d, off, yOff); obj.position.set(pt.x, pt.y, pt.z); obj.rotation.y = -pt.h + rot; G.add(obj); return obj; };
    const RW = this.isRow ? (c.river || (c.lanes ? 95 : 60)) : (th.roadW || 6) / 2;
    // start / finish gantries
    for (const [d, label, colr] of [[0, 'START', '#1c1f24'], [L, 'FINISH', '#ff5a36']]) {
      const g = new THREE.Group(), span = this.isRow ? (c.lanes ? 50 : RW * 0.9) : RW + 1.5, hgt = this.isRow ? 7 : 6;
      for (const s of [-1, 1]) { const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, hgt + 4, 10), M(0x3a3d42, 0.4, 0.7)); post.position.set(0, hgt / 2 - 2, span * s); post.castShadow = true; g.add(post); }
      const ban = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.6, span * 2), [M(0x222222), M(0x222222), M(0x222222), M(0x222222), new THREE.MeshStandardMaterial({ map: textTexture(label, colr), roughness: 0.6 }), new THREE.MeshStandardMaterial({ map: textTexture(label, colr), roughness: 0.6 })]);
      ban.material[0] = ban.material[1] = new THREE.MeshStandardMaterial({ map: textTexture(label, colr, '#fff', 1024, 128), roughness: 0.6 });
      ban.position.y = hgt; ban.castShadow = true; g.add(ban);
      place(g, d);
    }
    // distance markers
    const every = this.isRow ? 500 : 1000;
    for (let d = every; d < L; d += every) {
      const left = L - d, label = this.isRow ? `${Math.round(left)} m` : `${(left / 1000).toFixed(0)} km`;
      const board = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.9, 1.8), new THREE.MeshStandardMaterial({ map: textTexture(label, '#f4f4f0', '#111', 256, 128), roughness: 0.6 }));
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2, 6), M(0x888888, 0.4, 0.8)); pole.position.y = -1; board.add(pole);
      place(board, d, -(this.isRow ? (c.lanes ? 52 : RW - 3) : RW + 1.6), this.isRow ? 1.8 : 2.0);
      if (this.isRow) board.position.y = 1.6;
    }
    // hairpin number signs (Alpe style)
    if (c.hairpins && !this.isRow) {
      const [a, b] = c.hairpinRange || [0.1, 0.95];
      for (let k = 0; k < c.hairpins; k++) {
        const d = L * (a + (b - a) * (k + 0.5) / c.hairpins) - 40;
        const sign = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.8, 0.8), new THREE.MeshStandardMaterial({ map: textTexture(`${c.hairpins - k}`, '#1b5fbf', '#fff', 128, 128), roughness: 0.5 }));
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.6, 6), M(0x999999, 0.4, 0.8)); pole.position.y = -1; sign.add(pole);
        place(sign, d, RW + 1.2, 2.1);
      }
    }
    // lane buoys
    if (c.lanes) {
      const bg = new THREE.SphereGeometry(0.13, 8, 6); const cap = Math.ceil(L / 12.5) * 7 + 10;
      const bm = new THREE.InstancedMesh(bg, M(0xffffff, 0.4), cap); const m4 = new THREE.Matrix4(), col = new THREE.Color(); let n = 0;
      for (let d = 0; d <= L; d += 12.5) for (let ln = -3; ln <= 3; ln++) {
        const pt = at(d, ln * 13.5); m4.makeTranslation(pt.x, 0.05, pt.z); bm.setMatrixAt(n, m4);
        bm.setColorAt(n, col.set(d < 100 || d > L - 250 ? 0xd62828 : 0xffd100)); n++;
      }
      bm.count = n; G.add(bm);
    }
    // bridges
    for (const km of c.bridges || []) {
      const d = km * 1000, g = new THREE.Group(), span = RW * 2 + 40, stone = th.night ? M(0x2a2a35, 0.8) : M(c.theme === 'venice' ? 0xe6dccb : c.theme === 'london' ? 0x5c6b55 : 0x9a8e7e, 0.85);
      const deck = new THREE.Mesh(new THREE.BoxGeometry(12, 1.4, span), stone); deck.position.y = 9; deck.castShadow = deck.receiveShadow = true; g.add(deck);
      const arches = c.theme === 'venice' ? 1 : 3;
      for (let a = 0; a < arches; a++) {
        const z = (a - (arches - 1) / 2) * (span / arches), rad = span / arches / 2 - 2;
        const arch = new THREE.Mesh(new THREE.TorusGeometry(rad, 1.1, 8, 24, Math.PI), stone); arch.rotation.y = Math.PI / 2; arch.position.set(0, 9 - rad, z); arch.scale.y = (9.5) / rad; g.add(arch);
        if (a > 0) { const pier = new THREE.Mesh(new THREE.BoxGeometry(10, 12, 4), stone); pier.position.set(0, 3, z - span / arches / 2); g.add(pier); }
      }
      if (c.theme === 'london') for (const s of [-1, 1]) { const tower = new THREE.Mesh(new THREE.BoxGeometry(3, 16, 3), M(0x5c6b55, 0.6, 0.3)); tower.position.set(0, 16, s * 20); g.add(tower); }
      if (c.theme === 'venice') { const roofB = new THREE.Mesh(new THREE.BoxGeometry(10, 5, 30), M(0xf0e6d4)); roofB.position.y = 12; g.add(roofB); }
      if (th.night) { const lamp = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.3, span), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x22e6ff).multiplyScalar(2) })); lamp.position.y = 8.2; g.add(lamp); }
      place(g, d);
    }
    // theme landmarks
    const lm = th.landmarks || [];
    if (lm.includes('arc')) { const g = new THREE.Group(), s = M(0xe3d6bd, 0.85); for (const z of [-15, 15]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(22, 36, 14), s); leg.position.set(0, 18, z); g.add(leg); } const top = new THREE.Mesh(new THREE.BoxGeometry(22, 14, 44), s); top.position.y = 43; g.add(top); g.traverse(o => o.isMesh && (o.castShadow = true)); place(g, L + 380); }
    if (lm.includes('eiffel')) { const g = new THREE.Group(), s = M(0x6b4a35, 0.7, 0.4); for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4, leg = new THREE.Mesh(new THREE.BoxGeometry(5, 120, 5), s); leg.position.set(Math.cos(a) * 30, 60, Math.sin(a) * 30); leg.rotation.set(Math.sin(a) * 0.22, 0, -Math.cos(a) * 0.22); g.add(leg); } const mid = new THREE.Mesh(new THREE.CylinderGeometry(4, 16, 160, 4), s); mid.position.y = 190; mid.rotation.y = Math.PI / 4; g.add(mid); const spire = new THREE.Mesh(new THREE.ConeGeometry(4, 50, 4), s); spire.position.y = 295; g.add(spire); const deck = new THREE.Mesh(new THREE.BoxGeometry(50, 4, 50), s); deck.position.y = 58; g.add(deck); place(g, L * 0.4, 1500); }
    if (th.temple) { const g = new THREE.Group(); const isl = new THREE.Mesh(new THREE.SphereGeometry(30, 20, 10), M(0x4f7a30, 1)); isl.scale.y = 0.12; g.add(isl); for (let k = 0; k < 8; k++) { const col = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.5, 6, 12), M(0xf3efe6, 0.6)); col.position.set(Math.cos(k / 8 * 6.28) * 4, 4, Math.sin(k / 8 * 6.28) * 4); g.add(col); } const dome = new THREE.Mesh(new THREE.SphereGeometry(5, 20, 10, 0, 6.29, 0, 1.4), M(0xece6da, 0.6)); dome.position.y = 7; g.add(dome); place(g, -160, 0); }
    if (th.grandstand) { const g = new THREE.Group(); for (let k = 0; k < 8; k++) { const step = new THREE.Mesh(new THREE.BoxGeometry(60, 0.8, 2), M(k % 2 ? 0x1f4d8a : 0xe8e8e8, 0.7)); step.position.set(0, 0.8 + k * 0.8, k * 2); g.add(step); } const roofS = new THREE.Mesh(new THREE.BoxGeometry(62, 0.5, 18), M(0xffffff, 0.4)); roofS.position.set(0, 11, 8); g.add(roofS); g.traverse(o => o.isMesh && (o.castShadow = true)); place(g, L - 120, -(RW + 18)); }
    if (th.island) { const g = new THREE.Group(); const hill = new THREE.Mesh(new THREE.SphereGeometry(45, 24, 12), M(0x3f6a2a, 1)); hill.scale.y = 0.35; g.add(hill); const nave = new THREE.Mesh(new THREE.BoxGeometry(18, 9, 10), M(0xf2ede3, 0.7)); nave.position.y = 18; g.add(nave); const roofC = new THREE.Mesh(new THREE.ConeGeometry(9, 5, 4), M(0x8a3a2a, 0.8)); roofC.position.y = 25; roofC.rotation.y = Math.PI / 4; roofC.scale.z = 0.6; g.add(roofC); const tw = new THREE.Mesh(new THREE.BoxGeometry(5, 26, 5), M(0xf2ede3, 0.7)); tw.position.set(-9, 26, 0); g.add(tw); const sp = new THREE.Mesh(new THREE.ConeGeometry(3.6, 12, 4), M(0x8a3a2a, 0.8)); sp.position.set(-9, 45, 0); sp.rotation.y = Math.PI / 4; g.add(sp); g.traverse(o => o.isMesh && (o.castShadow = true, o.receiveShadow = true)); place(g, 1100, 260); const castle = new THREE.Group(); const cliff = new THREE.Mesh(jitter(new THREE.CylinderGeometry(40, 55, 110, 10, 4), 0.15), M(0x8a8478, 0.95)); cliff.position.y = 55; castle.add(cliff); const keep = new THREE.Mesh(new THREE.BoxGeometry(30, 18, 20), M(0xe8e0d0, 0.7)); keep.position.y = 119; castle.add(keep); const rr = new THREE.Mesh(new THREE.BoxGeometry(31, 3, 21), M(0x7a3a2a, 0.8)); rr.position.y = 129; castle.add(rr); place(castle, 1700, -330); }
    if (th.campanile) { const g = new THREE.Group(); const t = new THREE.Mesh(new THREE.BoxGeometry(12, 75, 12), M(0xa84a32, 0.85)); t.position.y = 37; g.add(t); const bell = new THREE.Mesh(new THREE.BoxGeometry(13, 10, 13), M(0xefe6d6, 0.7)); bell.position.y = 80; g.add(bell); const sp = new THREE.Mesh(new THREE.ConeGeometry(8.5, 20, 4), M(0x5f8f6a, 0.6, 0.3)); sp.position.y = 95; sp.rotation.y = Math.PI / 4; g.add(sp); place(g, L + 300, 80); }
    if (th.summitTower) { const g = new THREE.Group(); const t = new THREE.Mesh(new THREE.CylinderGeometry(4, 5, 30, 16), M(0xf2f2f2, 0.5)); t.position.y = 15; g.add(t); for (let k = 0; k < 4; k++) { const band = new THREE.Mesh(new THREE.CylinderGeometry(4.1, 4.1, 2.5, 16), M(0xd32f2f, 0.5)); band.position.y = 22 + k * 5; g.add(band); } const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 1.2, 25, 8), M(0xd32f2f, 0.5)); mast.position.y = 43; g.add(mast); place(g, L + 60, 30, 0); g.position.y = this.path.elev(L) - 1; }
    if (th.volcano) { const g = new THREE.Group(); const cone = new THREE.Mesh(jitter(new THREE.CylinderGeometry(260, 1400, 1700, 48, 8, true), 0.06, 0.5), M(0x1f1a18, 0.95)); cone.position.y = 850; g.add(cone); const crater = new THREE.Mesh(new THREE.CircleGeometry(250, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff5a10).multiplyScalar(3) })); crater.rotation.x = -Math.PI / 2; crater.position.y = 1690; g.add(crater); place(g, L + 2500, 0); g.position.y = this.path.elev(L) - 300; this.addSmoke(g.position.clone().add(new THREE.Vector3(0, 1700 + this.path.elev(L) - 300 - g.position.y + 300, 0))); }
    if (th.mesas) for (let k = 0; k < 10; k++) { const m = new THREE.Mesh(jitter(new THREE.CylinderGeometry(120 + k * 20, 160 + k * 25, 200 + (k % 3) * 80, 12, 3), 0.1, 0.4), M(0xa5512e, 0.95)); place(m, (k / 10) * L, (k % 2 ? 1 : -1) * (900 + (k * 137) % 800)); m.position.y = this.path.elev((k / 10) * L) + 60; }
    if (th.temples) for (let k = 0; k < 5; k++) { const g = new THREE.Group(), st = M(0x8a8462, 0.95); for (let l = 0; l < 6; l++) { const b = new THREE.Mesh(new THREE.BoxGeometry(40 - l * 6, 5, 40 - l * 6), st); b.position.y = 2.5 + l * 5; g.add(b); } const top = new THREE.Mesh(new THREE.BoxGeometry(8, 7, 8), M(0x6f6a50, 0.9)); top.position.y = 33; g.add(top); g.traverse(o => o.isMesh && (o.castShadow = true)); place(g, (k + 0.6) / 5.5 * L, (k % 2 ? 1 : -1) * ((c.river || 60) + 50)); g.position.y = 0.5; }
    if (th.wrecks) for (let k = 0; k < 6; k++) { const g = new THREE.Group(), wood = M(0x3a2c22, 0.95); const hull = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 10, 0, 6.29, Math.PI / 2, Math.PI / 2), wood); hull.scale.set(18, 7, 5); hull.position.y = 3; g.add(hull); const d2 = new THREE.Mesh(new THREE.BoxGeometry(30, 0.5, 9), wood); d2.position.y = 3; g.add(d2); for (let m = -1; m <= 1; m++) { const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.5, 26 - Math.abs(m) * 6, 8), wood); mast.position.set(m * 9, 15, 0); mast.rotation.z = m * 0.1; g.add(mast); const sail = new THREE.Mesh(new THREE.PlaneGeometry(9, 8, 4, 4), new THREE.MeshStandardMaterial({ color: 0xbfb8a6, side: THREE.DoubleSide, transparent: true, opacity: 0.75, roughness: 1 })); jitter(sail.geometry, 0.3, 0.4); sail.position.set(m * 9, 18, 0.5); sail.rotation.y = Math.PI / 2 + 0.3; g.add(sail); } const lantern = new THREE.PointLight(0xffa040, 30, 60, 2); lantern.position.set(12, 8, 0); g.add(lantern); g.rotation.z = 0.15; place(g, (k + 0.5) / 6 * L, (k % 2 ? 1 : -1) * (40 + (k * 53) % 120), 0, k); }
    if (th.icebergs) { const ig = colored(jitter(new THREE.IcosahedronGeometry(1, 2), 0.35, 0.7), 0xe8f6ff); const im = new THREE.InstancedMesh(ig, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.25, transmission: 0.15, thickness: 5, color: 0xcfefff }), 120); const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(); let n = 0; for (let k = 0; k < 120; k++) { const d = (k / 120) * (L + 600) - 200, off = (k % 2 ? 1 : -1) * (40 + hash2(k, 1) * 300), pt = at(d, off), sc = 4 + hash2(k, 2) ** 2 * 30; m4.compose(v.set(pt.x, -sc * 0.3, pt.z), q.setFromEuler(new THREE.Euler(0, k, 0)), s.set(sc * 1.4, sc, sc)); im.setMatrixAt(n++, m4); } im.count = n; G.add(im); }
    if (th.chalets || th.houses || th.villas) { for (let k = 0; k < 40; k++) { const d = hash2(k, 1) * L, side = k % 2 ? 1 : -1, off = side * (RW + 12 + hash2(k, 2) * 30); const g = new THREE.Group(); const wall = new THREE.Mesh(new THREE.BoxGeometry(10, 6, 8), M(th.chalets ? 0xe8dcc8 : th.villas ? [0xe8b48a, 0xf0dcb0, 0xd98c6a][k % 3] : 0x9a4a32, 0.85)); wall.position.y = 3; g.add(wall); const roofH = new THREE.Mesh(new THREE.ConeGeometry(7.5, 4, 4), M(th.chalets ? 0x5a3a28 : 0x7a3020, 0.85)); roofH.position.y = 8; roofH.rotation.y = Math.PI / 4; roofH.scale.set(1.2, 1, 0.9); g.add(roofH); g.traverse(o => o.isMesh && (o.castShadow = true)); if (this.isRow) { place(g, d, side * ((c.river || 60) + 25 + hash2(k, 4) * 60)); } else place(g, d, off); g.userData.ground = true; } }
    if (th.waterfalls) { for (let k = 0; k < 5; k++) { const d = L * (0.3 + k * 0.13), off = (k % 2 ? 1 : -1) * (RW + 45); const geo = new THREE.PlaneGeometry(14, 120); const t = canvasTex(64, 256, (g, w, h) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = 200 + Math.random() * 55; g.fillStyle = `rgba(${v},${v},${v + 10},${0.5 + Math.random() * 0.5})`; g.fillRect(x, y, 1, 1); } }); t.repeat.set(1, 3); const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.2, side: THREE.DoubleSide, emissive: 0x334455 })); const pt = at(d, off); m.position.set(pt.x, pt.y + 50, pt.z); m.rotation.y = -pt.h; G.add(m); this.anim.push(dt => { t.offset.y += dt * 1.6; }); } }
    if (th.snowWalls) { const sw = new THREE.InstancedMesh(colored(jitter(new THREE.BoxGeometry(1, 1, 1, 2, 2, 2), 0.15), 0xffffff), M(0xf6f9fc, 0.6), 2000); const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(); let n = 0; for (let d = 0; d < L && n < 2000; d += 6) { const pt = at(d); if (pt.y < th.snowWalls) continue; for (const side of [-1, 1]) { const o = at(d, side * (RW + 1.6)); m4.compose(v.set(o.x, pt.y + 0.8, o.z), q.setFromEuler(new THREE.Euler(0, -pt.h, 0)), s.set(7, 1.6 + hash2(d, side) * 2.5, 2)); sw.setMatrixAt(n++, m4); } } sw.count = n; sw.castShadow = true; G.add(sw); }
    if (th.graves || th.pumpkins) { const gg = colored(T(new THREE.BoxGeometry(0.7, 1.1, 0.18), 0, 0.5, 0), 0x6a6a66), pg = colored(jitter(new THREE.SphereGeometry(0.45, 12, 8), 0.12, 3), 0xff7a10); const gm = new THREE.InstancedMesh(gg, M(0xffffff, 0.95), 400), pm = new THREE.InstancedMesh(pg, new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xff6a00, emissiveIntensity: 1.6 }), 200); const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(); let a = 0, b = 0; for (let k = 0; k < 600; k++) { const d = hash2(k, 7) * L, side = k % 2 ? 1 : -1, pt = at(d, side * (RW + 3 + hash2(k, 8) * 25)); const y = this.path.elev(d) + (Math.abs(pt.y - this.path.elev(d)) < 30 ? 0 : 0); if (k % 3 && a < 400) { m4.compose(v.set(pt.x, y - 0.1 + (hash2(k, 3) - 0.5) * 0.3, pt.z), q.setFromEuler(new THREE.Euler((hash2(k, 9) - 0.5) * 0.3, -pt.h, (hash2(k, 4) - 0.5) * 0.3)), s.set(1, 0.8 + hash2(k, 1) * 0.6, 1)); gm.setMatrixAt(a++, m4); } else if (b < 200) { m4.compose(v.set(pt.x, y + 0.2, pt.z), q.identity(), s.set(1, 0.75, 1)); pm.setMatrixAt(b++, m4); } } gm.count = a; pm.count = b; gm.userData.ground = pm.userData.ground = true; G.add(gm, pm); this.groundInst = [gm, pm]; }
    if (th.ghosts || th.lanterns) { const tex = glowTexture(th.ghosts ? 'rgba(200,220,255,1)' : 'rgba(255,170,80,1)'); for (let k = 0; k < 40; k++) { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.8 })); const d = hash2(k, 2) * L, off = (k % 2 ? 1 : -1) * (th.ghosts ? 4 + hash2(k, 3) * 20 : 30 + hash2(k, 3) * 150); const base = at(d, off); sp.scale.setScalar(th.ghosts ? 1.6 : 2.4); G.add(sp); const ph = k * 1.7; this.anim.push((dt, t) => { sp.position.set(base.x + Math.sin(t * 0.4 + ph) * 3, (this.isRow ? 3 : this.path.elev(d)) + 2.5 + Math.sin(t * 1.3 + ph) * 0.8, base.z + Math.cos(t * 0.3 + ph) * 3); sp.material.opacity = 0.5 + 0.4 * Math.sin(t * 2 + ph); }); } }
    if (th.clouds) { const cg = new THREE.IcosahedronGeometry(1, 3); const cm = new THREE.InstancedMesh(cg, new THREE.MeshStandardMaterial({ color: 0xfff4f8, roughness: 1, emissive: 0xffd6e6, emissiveIntensity: 0.25 }), 900); const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(); let n = 0; for (let k = 0; k < 300; k++) { const d = (k / 300) * (L + 1200) - 400, side = hash2(k, 1) > 0.5 ? 1 : -1, off = side * (20 + hash2(k, 2) * 500), pt = at(d, off), y = this.path.elev(d) - 30 - hash2(k, 3) * 120; for (let j = 0; j < 3 && n < 900; j++) { const sc = 18 + hash2(k, j) * 30; m4.compose(v.set(pt.x + j * sc * 0.8, y + j * 4, pt.z + (hash2(k, j + 5) - 0.5) * sc), q.identity(), s.set(sc * 1.4, sc * 0.6, sc)); cm.setMatrixAt(n++, m4); } } cm.count = n; G.add(cm); }
    if (th.islands) for (let k = 0; k < 14; k++) { const g = new THREE.Group(); const rockI = new THREE.Mesh(jitter(new THREE.ConeGeometry(30, 60, 10, 3), 0.15), M(0x8a7a8a, 0.95)); rockI.rotation.x = Math.PI; rockI.position.y = -30; g.add(rockI); const top = new THREE.Mesh(new THREE.CylinderGeometry(30, 30, 3, 10), M(0x7acb6a, 0.9)); g.add(top); for (let t = 0; t < 4; t++) { const tr = new THREE.Mesh(this.treeGeos?.broadleaf || (this.treeGeos = this.treeGeos || {}, this.treeGeos.broadleaf = treeGeometry('broadleaf')), new THREE.MeshStandardMaterial({ vertexColors: true })); tr.position.set((t - 1.5) * 9, 1, (t % 2 - 0.5) * 12); g.add(tr); } const d = (k + 0.5) / 14 * L, pt = at(d, (k % 2 ? 1 : -1) * (120 + (k * 97) % 400)); g.position.set(pt.x, this.path.elev(d) + (k % 3 - 1) * 60, pt.z); G.add(g); const ph = k; this.anim.push((dt, t) => { g.position.y += Math.sin(t * 0.3 + ph) * 0.02; }); }
    if (th.gates) { for (let d = 300; d < L; d += 600) { const g = new THREE.Mesh(new THREE.TorusGeometry(RW + 3, 0.5, 10, 48, Math.PI), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: new THREE.Color().setHSL((d / 3000) % 1, 1, 0.55), emissiveIntensity: 1.5 })); g.rotation.y = 0; place(g, d, 0, 0, Math.PI / 2); } }
    if (th.ash || th.ghosts) this.addParticles(th.ash ? 0xff9a60 : 0xbba0ff, th.ash ? 0.35 : 0.2);
    if (th.mountains && !this.isRow) this.addFarMountains();
    if (th.mountains && this.isRow) this.addFarMountains(0);
  }
  addFarMountains(baseY) {
    const p = this.path, th = this.th, G = this.course;
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, fog: true });
    for (let k = 0; k < 18; k++) {
      const geo = new THREE.ConeGeometry(1, 1, 24, 10); const pos = geo.attributes.position, col = [];
      for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), y = pos.getY(i) + 0.5, z = pos.getZ(i); const n = ridge(x * 2 + k, z * 2, 4); pos.setXYZ(i, x * (1 + n * 0.4), y * (0.75 + n * 0.5), z * (1 + n * 0.4)); const sn = y > 0.55 + n * 0.15; col.push(...(sn ? [0.93, 0.95, 0.98] : [0.32, 0.34, 0.36])); }
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, mat); const d = (k / 18) * p.L, side = k % 2 ? 1 : -1, pt = p.point(d, side * (2600 + (k * 431) % 1800));
      const hgt = 1500 + (k * 271) % 1500; m.scale.set(1800 + (k * 337) % 1200, hgt, 1800); m.position.set(pt.x, (baseY ?? p.elev(d)) - 300, pt.z); G.add(m);
    }
  }
  addParticles(color, size) {
    const n = 1500, pos = new Float32Array(n * 3); for (let i = 0; i < n; i++) pos.set([(Math.random() - 0.5) * 200, Math.random() * 60, (Math.random() - 0.5) * 200], i * 3);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ color, size, transparent: true, opacity: 0.8, depthWrite: false })); this.course.add(pts);
    this.anim.push((dt, t) => { pts.position.set(this.camera.position.x, this.camera.position.y - 20, this.camera.position.z); pts.rotation.y = t * 0.02; for (let i = 1; i < n * 3; i += 3) { pos[i] -= dt * 1.2; if (pos[i] < 0) pos[i] = 60; } g.attributes.position.needsUpdate = true; });
  }
  addSmoke(at) {
    const tex = glowTexture('rgba(90,80,75,1)'); const sp = [];
    for (let k = 0; k < 30; k++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.6, fog: true })); s.scale.setScalar(300); this.course.add(s); sp.push(s); }
    this.anim.push((dt, t) => sp.forEach((s, k) => { const u = (t * 0.03 + k / 30) % 1; s.position.set(at.x + Math.sin(k) * 80 + u * 300, at.y + u * 1200, at.z + Math.cos(k) * 80); s.scale.setScalar(300 + u * 900); s.material.opacity = 0.55 * (1 - u); }));
  }

  // ---------- actors ----------
  setActors(list) {
    for (const a of this.actors) this.dynamic.remove(a.avatar.group);
    this.actors = list; for (const a of list) this.dynamic.add(a.avatar.group);
  }

  update(dt, focus) {
    uTime.value += dt; const t = uTime.value;
    if (this.job) { const t0 = performance.now(); while (performance.now() - t0 < 7) { if (this.job.next().done) { this.job = null; break; } } }
    const p = this.path; if (!p) return;
    // recentre terrain
    const fp = p.point(focus.d);
    if (this.R) this.updateReal(focus);
    else if (this.center && !this.job && Math.hypot(fp.x - this.center.x, fp.z - this.center.z) > this.q.size * 0.18) this.rebuild(focus.d + 120);
    // actors
    for (const a of this.actors) {
      const pt = p.point(a.d, a.off);
      // sit the wheels on the road surface, which is slightly crowned (higher in the middle)
      let y = this.isRow ? this.waterY : pt.y + 0.02 + (this.R ? 0.06 * Math.max(0, 1 - Math.abs(a.off || 0) / this.R.RW) : 0);
      if (this.R && !this.isRow) { // ease onto an overlapping road surface instead of popping up
        const lift = this.roadTop(pt.x, pt.z, y, a.d) - y; a._lift = a._lift === undefined ? lift : a._lift + (lift - a._lift) * (1 - Math.exp(-dt * 12)); y += a._lift;
      }
      a.avatar.group.position.set(pt.x, y, pt.z);
      a.avatar.group.rotation.order = 'YZX';
      // ease the rider's heading towards the road's, so bends are ridden in one smooth arc
      if (a._yaw === undefined || Math.abs(a._d - a.d) > 30) a._yaw = pt.h; a._d = a.d;
      let dy = pt.h - a._yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); a._yaw += dy * (1 - Math.exp(-dt * 8));
      a.avatar.group.rotation.y = -a._yaw; a.avatar.group.rotation.z = this.isRow ? 0 : Math.atan(p.grade(a.d)) * 0.9;
      a.avatar.update(dt, a.cad, a.power, a.v, this.isRow ? p.wave(a.d) : p.grade(a.d));
    }
    for (const f of this.anim) f(dt, t);
    // water
    if (this.water) {
      const w = this.isRow ? p.wave(focus.d) : 0.3;
      this.water.position.x = Math.round(this.camera.position.x / 100) * 100; this.water.position.z = Math.round(this.camera.position.z / 100) * 100;
      const u = this.water.material.uniforms;
      if (u) { u.time.value += dt * (0.35 + w * 1.4); u.distortionScale.value = lerp(u.distortionScale.value, 0.7 + w * 5.5, 0.02); u.size.value = 1.6 - w * 0.9; }
      else if (this.water.material.normalMap) this.water.material.normalMap.offset.x += dt * 0.01 * (1 + w * 3);
    }
    // camera
    this.updateCamera(dt, focus);
    // sun follows focus for crisp shadows
    // shadows follow you, snapped to whole shadow-map texels so they don't crawl and shimmer as you move
    const ldir = (!this.th.night || !this.th.moon) ? (this.sunDir.y > 0 ? this.sunDir.clone() : new THREE.Vector3(0.3, 0.6, 0.2)).normalize() : new THREE.Vector3(-60, 50, -70).normalize();
    const lr = new THREE.Vector3().crossVectors(ldir, Math.abs(ldir.y) > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize(), lu = new THREE.Vector3().crossVectors(lr, ldir);
    const texel = 80 / Math.max(256, this.sun.shadow.mapSize.x), tgt = this.camLook.clone();
    const a = tgt.dot(lr), b = tgt.dot(lu);
    tgt.addScaledVector(lr, Math.round(a / texel) * texel - a).addScaledVector(lu, Math.round(b / texel) * texel - b);
    this.sun.position.copy(tgt).addScaledVector(ldir, (!this.th.night || !this.th.moon) ? 120 : 108);
    this.sun.target.position.copy(tgt);
    const sc = this.sun.shadow.camera; sc.left = sc.bottom = -40; sc.right = sc.top = 40; sc.near = 1; sc.far = 400; sc.updateProjectionMatrix(); this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.03;
  }
  updateCamera(dt, focus) {
    const p = this.path, pt = p.point(focus.d, focus.off || 0), y = this.isRow ? this.waterY : pt.y;
    // follow a smoothed heading so the camera never jerks sideways on bends
    if (this.camH === undefined || !this.camInit) this.camH = pt.h;
    let dh = pt.h - this.camH; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    this.camH += dh * (1 - Math.exp(-dt * 2.2)); const h = this.camH;
    const fwd = new THREE.Vector3(Math.cos(h), 0, Math.sin(h)), left = new THREE.Vector3(Math.sin(h), 0, -Math.cos(h));
    const base = new THREE.Vector3(pt.x, y, pt.z);
    let pos, look; const m = this.camMode, t = uTime.value;
    if (m === 'chase') { pos = base.clone().addScaledVector(fwd, this.isRow ? -9 : -5.2).add(new THREE.Vector3(0, this.isRow ? 3.2 : 2.1, 0)).addScaledVector(left, this.isRow ? 2.5 : 0.6); look = base.clone().addScaledVector(fwd, this.isRow ? 6 : 8).add(new THREE.Vector3(0, 1, 0)); }
    else if (m === 'side') {
      const dSide = this.isRow ? 9 : 5; let sgn = -1;
      const gh = (x, z) => this.R ? this.realGroundAt(x, z) : this.sampleH(x, z);
      if (!this.isRow && (this.grid || this.R)) { const a = base.clone().addScaledVector(left, -dSide), b = base.clone().addScaledVector(left, dSide); if (gh(a.x, a.z) > gh(b.x, b.z) + 0.3) sgn = 1; }
      pos = base.clone().addScaledVector(left, sgn * dSide).add(new THREE.Vector3(0, 1.4, 0)).addScaledVector(fwd, 0.5); look = base.clone().add(new THREE.Vector3(0, 0.9, 0));
      if (!this.isRow && (this.grid || this.R)) pos.y = Math.max(pos.y, gh(pos.x, pos.z) + 1.6);
    }
    else if (m === 'front') { pos = base.clone().addScaledVector(fwd, this.isRow ? 7 : 5).add(new THREE.Vector3(0, 1.6, 0)).addScaledVector(left, 1.5); look = base.clone().add(new THREE.Vector3(0, 1, 0)); }
    else if (m === 'pov') { pos = base.clone().addScaledVector(fwd, this.isRow ? -0.4 : 0.35).add(new THREE.Vector3(0, this.isRow ? 1.15 : 1.55, 0)); look = pos.clone().addScaledVector(fwd, this.isRow ? -20 : 20).add(new THREE.Vector3(0, -1.5, 0)); if (this.isRow) { look = pos.clone().addScaledVector(fwd, 20); } }
    else if (m === 'heli') { pos = base.clone().addScaledVector(fwd, -30).addScaledVector(left, 25).add(new THREE.Vector3(0, 22, 0)); look = base.clone().addScaledVector(fwd, 10); }
    else { // orbit (menus / garage)
      const r = focus.orbitR || 7, a = t * 0.15 + (focus.orbitA || 0);
      pos = base.clone().add(new THREE.Vector3(Math.cos(a) * r, focus.orbitY ?? 2.2, Math.sin(a) * r)); look = base.clone().add(new THREE.Vector3(0, focus.lookY ?? 1, 0));
    }
    // keep camera above ground
    if (!this.isRow && (this.grid || this.R)) pos.y = Math.max(pos.y, (this.R ? this.realGroundAt(pos.x, pos.z) : this.sampleH(pos.x, pos.z)) + 0.8);
    if (this.isRow) pos.y = Math.max(pos.y, this.waterY + 0.6);
    if (!this.camInit || m === 'pov') { this.camPos.copy(pos); this.camLook.copy(look); this.camInit = true; }
    const k = 1 - Math.exp(-dt * (m === 'orbit' ? 3 : m === 'pov' ? 12 : 4));
    this.camPos.lerp(pos, k); this.camLook.lerp(look, k);
    // near plane as far out as the view allows: depth precision in the distance depends on it, and too
    // little makes far-off road, verges and hillsides flicker through each other as you move
    const near = m === 'pov' ? 0.15 : 0.6;
    if (this.camera.near !== near) { this.camera.near = near; this.camera.updateProjectionMatrix(); }
    this.camera.position.copy(this.camPos); this.camera.lookAt(this.camLook);
  }
  lowTreeGeo(type) { const t = { spruce: 'pine', birch: 'broadleaf' }[type] || type; return (this._ltg ||= {})[t] ||= treeGeometry(t); }
  render() { if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera); }
}

Object.assign(World.prototype, realMethods);
