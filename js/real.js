// Real courses: terrain from real height data, draped with aerial photos, road carved in so hills never cover it,
// plus Blender-made trees, buildings from OpenStreetMap footprints, crowds, barriers and signs.
import * as THREE from 'three';
import { ASSETS, part, partGeometry } from './assets.js';
import { clamp, lerp, smooth, hash2, noise2 } from './util.js';
import { STEP, bridgeHeights } from './path.js';

// ---------- data loading ----------
export async function loadCourseData(id, onProgress) {
  const base = `./courses/${id}/`;
  const data = await (await fetch(base + 'course.json')).json(); onProgress?.(0.3);
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = base + 'height.png'; });
  const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
  const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
  const px = g.getImageData(0, 0, img.width, img.height).data, n = img.width * img.height, H = new Float32Array(n);
  for (let i = 0; i < n; i++) H[i] = px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768;
  onProgress?.(0.6);
  const ov = await new Promise(res => new THREE.TextureLoader().load(base + 'ov.jpg', t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; res(t); }, undefined, () => res(null)));
  // overview pixels for colouring roadside verges
  let ovPx = null;
  if (ov?.image) { const c2 = document.createElement('canvas'); c2.width = 512; c2.height = 512; const g2 = c2.getContext('2d', { willReadFrequently: true }); g2.drawImage(ov.image, 0, 0, 512, 512); ovPx = g2.getImageData(0, 0, 512, 512).data; }
  onProgress?.(1);
  const G = data.grid;
  const heightAt = (x, z) => {
    const fx = clamp((x - G.x0) / G.step, 0, G.nx - 1.001), fz = clamp((z - G.z0) / G.step, 0, G.nz - 1.001), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const a = H[j * G.nx + i], b = H[j * G.nx + i + 1], c = H[(j + 1) * G.nx + i], d = H[(j + 1) * G.nx + i + 1];
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  };
  return { data, base, H, heightAt, ov, ovPx, chunks: new Set(data.chunks.map(([a, b]) => `${a}_${b}`)) };
}

// Where the height data is known to be wrong along the road (course.roadFix in data.js), bend the
// terrain around that stretch so the valley, the road and the town sit at their real heights.
export function fixTerrain(rc, c, roadProfile) {
  const r = rc.data.route, base = rc.heightAt, raw = bridgeHeights(rc.data, r.map(q => base(q[0], q[1])), base);
  const fixed = roadProfile(c, raw, 0, 0), plain = roadProfile({ ...c, roadFix: null }, raw, 0, 0);
  const end = Math.max(...c.roadFix.map(f => f[1])) * 1000 / STEP + 30, pts = [];
  for (let i = 0; i < Math.min(r.length, end); i += 2) { const d = fixed[i] - plain[i]; if (Math.abs(d) > 0.5) pts.push([r[i][0], r[i][1], d]); }
  if (!pts.length) return base;
  const SP = 20, M = 900; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const [x, z] of pts) { x0 = Math.min(x0, x - M); x1 = Math.max(x1, x + M); z0 = Math.min(z0, z - M); z1 = Math.max(z1, z + M); }
  const nx = Math.ceil((x1 - x0) / SP) + 1, nz = Math.ceil((z1 - z0) / SP) + 1, F = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + i * SP, z = z0 + j * SP; let sw = 0, sd = 0, dm = 1e9;
    for (const [px, pz, d] of pts) { const q = (px - x) ** 2 + (pz - z) ** 2, w = Math.exp(-q / (2 * 160 * 160)) + 1e-12; sw += w; sd += w * d; dm = Math.min(dm, q); }
    F[j * nx + i] = sd / sw * Math.exp(-dm / (380 * 380));
  }
  return (x, z) => {
    const h = base(x, z), fx = (x - x0) / SP, fz = (z - z0) / SP;
    if (fx < 0 || fz < 0 || fx >= nx - 1 || fz >= nz - 1) return h;
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    return h + (F[j * nx + i] * (1 - u) + F[j * nx + i + 1] * u) * (1 - v) + (F[(j + 1) * nx + i] * (1 - u) + F[(j + 1) * nx + i + 1] * u) * v;
  };
}

// nearest-first order without a full sort (sorting 70 000 points at once stalls a frame)
function ringSort(c, ring) {
  const b = [];
  for (const e of c) { const k = Math.floor(Math.sqrt(e[0]) / ring); (b[k] ||= []).push(e); }
  const out = []; for (const r of b) if (r) for (const e of r) out.push(e); return out;
}
const LOOK = 150, TILE = 1000, NEAR = 1700, FAR = 4200, VERGE = 14, CLOSE = 450, SEGS = [250, 125, 40];

export const realMethods = {
  clearReal() {
    if (!this.R) return;
    for (const t of this.R.tiles.values()) { this.scene.remove(t.mesh); t.mesh.geometry.dispose(); }
    for (const o of this.R.dyn) { this.scene.remove(o); o.geometry?.dispose?.(); }
    for (const o of this.R.verges || []) { this.scene.remove(o); o.geometry.dispose(); }
    for (const o of this.R.scat || []) { this.scene.remove(o); if (o.isInstancedMesh) o.dispose(); else o.geometry?.dispose?.(); }
    this.R = null;
  },
  loadReal(path) {
    const rc = path.rc, th = this.th, c = path.c;
    this.R = { rc, tiles: new Map(), tex: new Map(), px: new Map(), dyn: [], focus: null, job: null, RW: (th.roadW || 6) / 2, row: c.type === 'row' };
    // index OpenStreetMap water areas (rivers, lakes, sea) for carving and keeping things off the water
    const WI = new Map(); this.R.waterIdx = WI;
    for (let w of rc.data.osm.water || []) {
      if (Array.isArray(w)) w = { o: w, i: [] };
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of w.o) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
      if ((x1 - x0) * (z1 - z0) > 4e8) continue;
      for (let i = Math.floor(x0 / 100); i <= Math.floor(x1 / 100); i++) for (let j = Math.floor(z0 / 100); j <= Math.floor(z1 / 100); j++) { const k = `${i}_${j}`; (WI.get(k) || WI.set(k, []).get(k)).push(w); }
    }
    // ground material: aerial photo + Blender-baked detail for close-up texture
    const det = ASSETS.tex.detail, detN = ASSETS.tex.detailN;
    // ground material: aerial photo for colour, plus Blender-baked grass / forest floor / rock / gravel
    // textures chosen from what the photo shows, giving close-up detail and bumpy normals
    const T = ASSETS.tex;
    this.R.mkMat = (map, far, origin = [0, 0]) => {
      const m = new THREE.MeshStandardMaterial({ map, color: 0xd8d8d8, roughness: 1, metalness: 0, envMapIntensity: 0 });
      if (far || !T.g_grass) return m;
      m.onBeforeCompile = s => {
        Object.assign(s.uniforms, { gOrigin: { value: new THREE.Vector2(...origin) }, gAvg: { value: ['grass', 'forest', 'rock', 'gravel'].map(k => ASSETS.avg?.['g_' + k] || new THREE.Vector3(0.2, 0.2, 0.2)) }, gG: { value: T.g_grass }, gGN: { value: T.g_grassN }, gF: { value: T.g_forest }, gFN: { value: T.g_forestN }, gR: { value: T.g_rock }, gRN: { value: T.g_rockN }, gD: { value: T.g_gravel }, gDN: { value: T.g_gravelN } });
        s.vertexShader = 'uniform vec2 gOrigin; varying vec3 vWp2; varying vec3 vWN; varying vec2 vGP;\n' + s.vertexShader
          .replace('#include <defaultnormal_vertex>', '#include <defaultnormal_vertex>\nvWN = normalize(mat3(modelMatrix) * objectNormal);')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp2 = (modelMatrix * vec4(position,1.)).xyz; vGP = vWp2.xz - gOrigin;');
        s.fragmentShader = `uniform sampler2D gG, gGN, gF, gFN, gR, gRN, gD, gDN; uniform vec3 gAvg[4]; varying vec3 vWp2; varying vec3 vWN; varying vec2 vGP; vec4 gW; float gFade;
          vec3 ratio(sampler2D t, vec2 uv, vec3 a) { return texture2D(t, uv).rgb / max(a, vec3(0.02)); }
          vec3 nrm(sampler2D t, vec2 uv) { return texture2D(t, uv).xyz * 2.0 - 1.0; }
          ` + s.fragmentShader
          .replace('#include <map_fragment>', `#include <map_fragment>
            {
              vec3 ph = diffuseColor.rgb; float lum = dot(ph, vec3(0.3, 0.59, 0.11)), gr = ph.g - max(ph.r, ph.b);
              float slope = 1.0 - smoothstep(0.62, 0.86, normalize(vWN).y);
              float wG = smoothstep(-0.004, 0.02, gr) * smoothstep(0.035, 0.09, lum);
              float wF = smoothstep(-0.01, 0.015, gr) * (1.0 - smoothstep(0.03, 0.08, lum));
              float wR = max((1.0 - smoothstep(-0.012, 0.006, gr)) * smoothstep(0.06, 0.2, lum), slope);
              float wD = 0.12 + (1.0 - smoothstep(-0.01, 0.01, gr)) * (1.0 - smoothstep(0.06, 0.2, lum));
              gW = vec4(wG, wF, wR, wD); gW /= max(dot(gW, vec4(1.0)), 0.001);
              float dd = length(vWp2 - cameraPosition); gFade = 1.0 - smoothstep(40.0, 420.0, dd);
              vec2 p = vGP;
              vec3 det = ratio(gG, p / 2.5, gAvg[0]) * gW.x + ratio(gF, p / 4.0, gAvg[1]) * gW.y + ratio(gR, p / 5.0, gAvg[2]) * gW.z + ratio(gD, p / 2.0, gAvg[3]) * gW.w;
              det *= 0.8 + 0.2 * ratio(gR, p / 40.0, gAvg[2]).g;
              // up close, the textures' own colours take over from the (blurry, shadowed) aerial photo
              vec3 tex = texture2D(gG, p / 2.5).rgb * gW.x + texture2D(gF, p / 4.0).rgb * gW.y + texture2D(gR, p / 5.0).rgb * gW.z + texture2D(gD, p / 2.0).rgb * gW.w;
              float own = gFade * (0.7 * gW.y + 0.5 * gW.x + 0.45 * gW.z + 0.35 * gW.w);
              vec3 photoDet = ph * mix(vec3(1.0), clamp(det, 0.2, 2.2), gFade * 0.85);
              diffuseColor.rgb = mix(photoDet, tex * (0.8 + 0.4 * clamp(lum / 0.1, 0.0, 1.5)) * det.g * 0.0 + tex * (0.75 + 0.5 * smoothstep(0.02, 0.15, lum)), own);
            }`)
          .replace('#include <normal_fragment_maps>', `{
              vec2 p = vGP;
              vec3 n = nrm(gGN, p / 2.5) * gW.x + nrm(gFN, p / 4.0) * gW.y + nrm(gRN, p / 5.0) * gW.z + nrm(gDN, p / 2.0) * gW.w;
              vec3 N = normalize(vWN), Tg = normalize(vec3(1.0, 0.0, 0.0) - N * N.x), Bg = normalize(cross(Tg, N)) * -1.0;
              vec3 wn = normalize(N * max(n.z, 0.2) + (Tg * n.x + Bg * n.y) * (0.9 * gFade + 0.15));
              normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
            }`);
      };
      m.customProgramCacheKey = () => 'velorow-ground2';
      return m;
    };
    this.R.ovMat = this.R.mkMat(rc.ov, true);
    // distant mountains beyond the height data, hidden by fog
    if (th.mountains) this.addFarMountainsReal();
    this.buildRealStatic();
    this.updateReal({ d: 0 }, true);
  },
  addFarMountainsReal() {
    const G = this.R.rc.data.grid, cx = G.x0 + G.nx * G.step / 2, cz = G.z0 + G.nz * G.step / 2, r0 = Math.hypot(G.nx, G.nz) * G.step * 0.5 + 5500;
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
    for (let k = 0; k < 26; k++) {
      const geo = new THREE.ConeGeometry(1, 1, 28, 10), pos = geo.attributes.position, col = [];
      for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), y = pos.getY(i) + 0.5, z = pos.getZ(i); const n = noise2(x * 3 + k, z * 3) * 0.5 + 0.5; pos.setXYZ(i, x * (1 + n * 0.3), y * (0.8 + n * 0.4), z * (1 + n * 0.3)); const sn = y > 0.5 + n * 0.2; col.push(...(sn ? [0.92, 0.94, 0.97] : [0.28, 0.3, 0.32])); }
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, mat), a = k / 26 * Math.PI * 2, r = r0 + (k * 397) % 2500;
      m.scale.set(3200 + (k * 331) % 1800, 2200 + (k * 271) % 1600, 3200); m.position.set(cx + Math.cos(a) * r, 300, cz + Math.sin(a) * r);
      this.course.add(m);
    }
  },
  inPoly(x, z, pts) { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, zi] = pts[i], [xj, zj] = pts[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; },
  inWater(x, z, margin = 0) {
    const R = this.R;
    if (R.row) { const nr = this.path.nearest(x, z); if (nr && nr.dist < 9 + margin) return true; }
    const chk = (px, pz) => { const L = R.waterIdx.get(`${Math.floor(px / 100)}_${Math.floor(pz / 100)}`); if (!L) return false; for (const w of L) if (this.inPoly(px, pz, w.o) && !w.i.some(h => this.inPoly(px, pz, h))) return true; return false; };
    if (chk(x, z)) return true;
    if (margin > 0) for (let a = 0; a < 6; a++) if (chk(x + Math.cos(a * 1.047) * margin, z + Math.sin(a * 1.047) * margin)) return true;
    return false;
  },
  // occupancy grid: every placed tree, person and boulder claims a circle, so nothing overlaps
  occClear() { this.R.occ = new Map(); },
  occFree(x, z, r, f = 1) {
    const O = this.R.occ, C = 6, rr = Math.ceil((r + 5) / C), ci = Math.floor(x / C), cj = Math.floor(z / C);
    for (let a = -rr; a <= rr; a++) for (let b = -rr; b <= rr; b++) { const L = O.get((ci + a) * 100003 + (cj + b)); if (!L) continue; for (const [ox, oz, or] of L) if ((ox - x) ** 2 + (oz - z) ** 2 < ((r + or) * f) ** 2) return false; }
    return true;
  },
  occAdd(x, z, r) { const O = this.R.occ, k = Math.floor(x / 6) * 100003 + Math.floor(z / 6); (O.get(k) || O.set(k, []).get(k)).push([x, z, r]); },
  // ground height including the roadside verges, so nothing ends up buried in a bank
  surfaceAt(x, z) {
    const g = this.realGroundAt(x, z), R = this.R; if (R.row) return g;
    const p = this.path, nr = p.nearest(x, z); if (!nr) return g;
    const RW = R.RW; if (nr.dist < RW + 0.25) return Math.max(g, p.ys[nr.i]);
    const o = nr.dist - (RW + 0.25); if (o > VERGE) return g;
    const h = p.hd[nr.i], sd = Math.sign(nr.side) || 1, ox = p.xs[nr.i] + Math.sin(h) * sd * (RW + 0.25 + VERGE), oz = p.zs[nr.i] - Math.cos(h) * sd * (RW + 0.25 + VERGE);
    return Math.max(g, lerp(p.ys[nr.i] - 0.08, this.realGroundAt(ox, oz), o / VERGE));
  },
  // ---------- terrain tiles ----------
  tileHeight(x, z, bumps = 0) {
    const p = this.path, rc = this.R.rc, RW = this.R.RW;
    let h = rc.heightAt(x, z);
    const nr = p.nearest(x, z);
    if (bumps) {
      const [r, g, b] = this.ovColor(x, z), lum = (r + g + b) / 765, green = g - Math.max(r, b);
      const amp = green > 4 ? (lum < 0.3 ? 0.55 : 0.3) : lum > 0.38 ? 1.1 : 0.6;
      const fade = this.R.row ? (nr ? smooth(20, 60, nr.dist) : 1) : nr ? smooth(RW + VERGE, RW + VERGE + 12, nr.dist) : 1;
      h += (noise2(x * 0.055, z * 0.055) * 0.65 + noise2(x * 0.19 + 7, z * 0.19) * 0.25 + noise2(x * 0.6, z * 0.6 + 3) * 0.1) * amp * fade * bumps;
    }
    if (this.R.row || this.th.sea) {
      const wy = this.R.row ? this.waterY : 0;
      if (this.inWater(x, z)) return Math.min(h, wy - 2.5);
      if (this.R.row) { if (h < wy + 0.4) h = wy + 0.4 + (h - wy) * 0.1; return h; }
    }
    // carve the ground under and beside the road; where two stretches of road are close (hairpins,
    // a road passing over itself, laps) the ground follows the lower one, so it never covers a road
    if (nr && nr.dist < RW + VERGE + 2) {
      let best = Infinity;
      for (const q of p.nearParts(x, z, RW + VERGE + 2)) {
        const ry = p.ys[q.i] - 0.6, t = smooth(RW + 1, RW + VERGE + 2, q.dist);
        best = Math.min(best, h > ry ? Math.min(lerp(ry, h, t), ry + Math.max(0, q.dist - RW - VERGE) * 3) : lerp(ry, h, t));
      }
      h = best;
    }
    return h;
  },
  *tileJob(key, ci, cj, lod) {
    const R = this.R, rc = R.rc, segs = SEGS[lod], N = segs + 1, x0 = ci * TILE, z0 = cj * TILE, near = lod <= 1;
    const g = new THREE.PlaneGeometry(TILE, TILE, segs, segs); g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position, uv = g.attributes.uv, ov = rc.data.ov;
    for (let k = 0; k < pos.count; k++) {
      const x = pos.getX(k) + x0 + TILE / 2, z = pos.getZ(k) + z0 + TILE / 2;
      // every level of detail uses the same height function, so when a tile is rebuilt finer as you
      // approach, the ground only gains detail: it never shifts, rises or sinks
      pos.setY(k, this.tileHeight(x, z, lod < 2 ? smooth(0, 30, Math.min(x - x0, x0 + TILE - x, z - z0, z0 + TILE - z)) : 0));
      if (near && rc.chunks.has(key)) uv.setXY(k, (x - x0) / TILE, 1 - (z - z0) / TILE);
      else uv.setXY(k, (x - ov.x0) / (ov.x1 - ov.x0), 1 - (z - ov.z0) / (ov.z1 - ov.z0));
      if (k % 500 === 0) yield;
    }
    g.computeVertexNormals(); g.computeBoundingSphere();
    let mat = R.ovMat;
    if (near && rc.chunks.has(key)) mat = (R.nearMats ||= new Map()).get(key) || R.nearMats.set(key, R.mkMat(this.chunkTex(key), false, [ci * TILE, cj * TILE])).get(key);
    const mesh = new THREE.Mesh(g, mat); mesh.position.set(x0 + TILE / 2, 0, z0 + TILE / 2); mesh.receiveShadow = true;
    const old = R.tiles.get(key); if (old) { this.scene.remove(old.mesh); old.mesh.geometry.dispose(); }
    R.tiles.set(key, { mesh, lod, segs }); this.scene.add(mesh);
  },
  chunkTex(key) {
    const R = this.R; if (R.tex.has(key)) return R.tex.get(key);
    const t = new THREE.TextureLoader().load(`${R.rc.base}t_${key}.jpg`, tx => { R.px.delete(key); });
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; R.tex.set(key, t); return t;
  },
  chunkPixels(key) { // pixel data of a hi-res photo (for tree placement / verge colours)
    const R = this.R; if (R.px.has(key)) return R.px.get(key);
    const t = R.tex.get(key); if (!t?.image?.width) return null;
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(t.image, 0, 0, 256, 256);
    const d = g.getImageData(0, 0, 256, 256).data; R.px.set(key, d); return d;
  },
  // overview-photo colour: always available, so ground bumps come out the same every time a tile is built
  ovColor(x, z) {
    const ov = this.R.rc.data.ov, p = this.R.rc.ovPx; if (!p) return [90, 110, 70];
    const fu = clamp((x - ov.x0) / (ov.x1 - ov.x0) * 512 - 0.5, 0, 510.999), fv = clamp((z - ov.z0) / (ov.z1 - ov.z0) * 512 - 0.5, 0, 510.999), u = Math.floor(fu), v = Math.floor(fv), a = fu - u, b = fv - v, out = [0, 0, 0];
    for (let c = 0; c < 3; c++) { const q = (vv, uu) => p[(vv * 512 + uu) * 4 + c]; out[c] = (q(v, u) * (1 - a) + q(v, u + 1) * a) * (1 - b) + (q(v + 1, u) * (1 - a) + q(v + 1, u + 1) * a) * b; }
    return out;
  },
  photoColor(x, z) {
    const key = `${Math.floor(x / TILE)}_${Math.floor(z / TILE)}`, d = this.R.rc.chunks.has(key) ? this.chunkPixels(key) : null;
    if (d) { const u = clamp(Math.floor((x / TILE - Math.floor(x / TILE)) * 256), 0, 255), v = clamp(Math.floor((z / TILE - Math.floor(z / TILE)) * 256), 0, 255), i = (v * 256 + u) * 4; return [d[i], d[i + 1], d[i + 2]]; }
    const ov = this.R.rc.data.ov, p = this.R.rc.ovPx; if (!p) return [90, 110, 70];
    const u = clamp(Math.floor((x - ov.x0) / (ov.x1 - ov.x0) * 512), 0, 511), v = clamp(Math.floor((z - ov.z0) / (ov.z1 - ov.z0) * 512), 0, 511), i = (v * 512 + u) * 4;
    return [p[i], p[i + 1], p[i + 2]];
  },
  updateReal(focus, sync = false) {
    const R = this.R; if (!R) return;
    const pt = this.path.point(Math.min(focus.d + LOOK, this.path.L + 300)), G = R.rc.data.grid;
    if (R.focus && Math.hypot(pt.x - R.focus.x, pt.z - R.focus.z) < 150 && !sync) { this.stepRealJob(); return; }
    if (R.job && !sync) { this.stepRealJob(); return; }
    R.focus = { x: pt.x, z: pt.z, d: focus.d };
    const want = new Map();
    const ci0 = Math.floor((pt.x - FAR) / TILE), ci1 = Math.floor((pt.x + FAR) / TILE), cj0 = Math.floor((pt.z - FAR) / TILE), cj1 = Math.floor((pt.z + FAR) / TILE);
    for (let ci = ci0; ci <= ci1; ci++) for (let cj = cj0; cj <= cj1; cj++) {
      const x = (ci + 0.5) * TILE, z = (cj + 0.5) * TILE;
      if (x < G.x0 - TILE / 2 || z < G.z0 - TILE / 2 || x > G.x0 + G.nx * G.step + TILE / 2 || z > G.z0 + G.nz * G.step + TILE / 2) continue;
      const dist = Math.max(0, Math.hypot(x - pt.x, z - pt.z) - TILE * 0.7);
      if (dist > FAR) continue;
      want.set(`${ci}_${cj}`, { ci, cj, lod: dist < CLOSE ? 0 : dist < NEAR ? 1 : 2, dist });
    }
    for (const [k, t] of R.tiles) if (!want.has(k)) { this.scene.remove(t.mesh); t.mesh.geometry.dispose(); R.tiles.delete(k); }
    const todo = [...want.entries()].filter(([k, w]) => R.tiles.get(k)?.lod !== w.lod).sort((a, b) => a[1].dist - b[1].dist);
    const self = this;
    R.job = (function* () {
      for (const [k, w] of todo) if (w.lod === 0) yield* self.tileJob(k, w.ci, w.cj, w.lod);
      yield* self.buildRealRoad(); yield;
      yield* self.scatterReal(); yield;
      for (const [k, w] of todo) if (w.lod > 0) yield* self.tileJob(k, w.ci, w.cj, w.lod);
    })();
    if (sync) { for (const _ of R.job); R.job = null; }
  },
  stepRealJob() {
    const R = this.R; if (!R.job) return;
    const t0 = performance.now();
    while (performance.now() - t0 < (this.q.trees > 3000 ? 7 : 5)) { if (R.job.next().done) { R.job = null; break; } }
  },
  // ---------- road, verges, kerbs ----------
  roadTexture() {
    if (this.R.roadTex) return this.R.roadTex;
    const src = ASSETS.tex.asphalt?.image, c = document.createElement('canvas'); c.width = 512; c.height = 1024; const g = c.getContext('2d');
    if (src) { g.drawImage(src, 0, 0, 512, 512); g.drawImage(src, 0, 512, 512, 512); } else { g.fillStyle = '#3a3b3d'; g.fillRect(0, 0, 512, 1024); }
    g.fillStyle = 'rgba(240,240,232,0.92)'; g.fillRect(14, 0, 10, 1024); g.fillRect(488, 0, 10, 1024);
    if (this.th.roadW >= 6) for (let y = 0; y < 1024; y += 256) g.fillRect(251, y, 10, 120);
    g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(110, 0, 50, 1024); g.fillRect(352, 0, 50, 1024);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 16;
    return this.R.roadTex = t;
  },
  *buildRealRoad() {
    const R = this.R, p = this.path, RW = R.RW, f = R.focus;
    if (R.row) return;
    const idx = [];
    for (let i = 0; i < p.n; i++) if (Math.hypot(p.xs[i] - f.x, p.zs[i] - f.z) < NEAR + 300) idx.push(i);
    // road ribbon + photo-textured verges that run from the road edge up/down to the terrain
    const cob = (this.th.road || '').startsWith('cobble') || p.c.allCobbles;
    const rp = [], ru = [], ri = [], buckets = new Map();
    const VS = [0, 2.5, 5.5, 9, VERGE];
    let prev = -2, prevV = null;
    const ov = R.rc.data.ov;
    let it = 0;
    for (const i of idx) {
      if ((++it & 127) === 0) yield;
      const h = p.hd[i], sx = Math.sin(h), sz = -Math.cos(h), y = p.ys[i] + 0.02, d = p.dAt(i), x = p.xs[i], z = p.zs[i];
      const brk = i !== prev + 1; prev = i;
      const base = rp.length / 3;
      for (const [o, dy, u] of [[-RW - 0.3, -0.08, -0.03], [-RW, 0, 0], [0, 0.06, 0.5], [RW, 0, 1], [RW + 0.3, -0.08, 1.03]]) { rp.push(x + sx * o, y + dy, z + sz * o); ru.push(u, d / (cob ? RW * 2 : 12)); }
      if (!brk) { const a = base - 5; for (let k = 0; k < 4; k++) ri.push(a + k, base + k, a + k + 1, a + k + 1, base + k, base + k + 1); }
      const cur = [];
      for (const side of [-1, 1]) {
        const ox = x + sx * side * (RW + 0.25 + VERGE), oz = z + sz * side * (RW + 0.25 + VERGE), oy = this.realGroundAt(ox, oz);
        const row = [];
        // stop the verge where another stretch of this road is closer (inside of hairpins, stacked
        // switchbacks, the start/finish of a loop), so it never lies across a road you ride on
        let stop = false;
        for (const o of VS) {
          const t = o / VERGE, vx = x + sx * side * (RW + 0.25 + o), vz = z + sz * side * (RW + 0.25 + o);
          if (!stop && o > 0) { const nr = p.nearest(vx, vz); if (nr && nr.dist < RW + 0.25 + o - 1.0) stop = true; }
          row.push(stop ? row[row.length - 1].slice() : [vx, lerp(y - 0.1, oy, t), vz]);
        }
        cur.push(row);
      }
      if (!brk && prevV) {
        const key = `${Math.floor(x / TILE)}_${Math.floor(z / TILE)}`, hi = R.rc.chunks.has(key);
        let bk = buckets.get(hi ? key : 'ov'); if (!bk) buckets.set(hi ? key : 'ov', bk = { key, hi, p: [], u: [] });
        for (let s = 0; s < 2; s++) for (let k = 0; k < 4; k++) {
          const A = prevV[s][k], B = prevV[s][k + 1], C = cur[s][k], Dd = cur[s][k + 1];
          for (const v of (s === 0 ? [A, B, C, C, B, Dd] : [A, C, B, B, C, Dd])) {
            bk.p.push(v[0], v[1], v[2]);
            if (hi) { const ci = Math.floor(x / TILE), cj = Math.floor(z / TILE); bk.u.push((v[0] - ci * TILE) / TILE, 1 - (v[2] - cj * TILE) / TILE); }
            else bk.u.push((v[0] - ov.x0) / (ov.x1 - ov.x0), 1 - (v[2] - ov.z0) / (ov.z1 - ov.z0));
          }
        }
      }
      prevV = cur;
    }
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); rg.setAttribute('uv', new THREE.Float32BufferAttribute(ru, 2)); rg.setIndex(ri); rg.computeVertexNormals();
    const rm = cob ? new THREE.MeshStandardMaterial({ map: ASSETS.tex.cobble, normalMap: ASSETS.tex.cobbleN, normalScale: new THREE.Vector2(1.2, 1.2), roughness: 0.75, color: this.th.road === 'cobbleLight' ? 0xffffff : 0xb8b0a4 })
      : new THREE.MeshStandardMaterial({ map: this.roadTexture(), normalMap: ASSETS.tex.asphaltN, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.82, metalness: 0 });
    yield;
    // swap the new road and verges in together
    if (R.road) { this.scene.remove(R.road); R.road.geometry.dispose(); R.dyn = R.dyn.filter(o => o !== R.road); }
    R.road = new THREE.Mesh(rg, rm); R.road.receiveShadow = true; this.scene.add(R.road); R.dyn.push(R.road);
    for (const o of R.verges || []) { this.scene.remove(o); o.geometry.dispose(); }
    R.verges = [];
    for (const bk of buckets.values()) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(bk.p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(bk.u, 2)); g.computeVertexNormals();
      const mat = bk.hi ? (R.vergeMats ||= new Map()).get(bk.key) || R.vergeMats.set(bk.key, (() => { const [ci, cj] = bk.key.split('_').map(Number); const m = R.mkMat(this.chunkTex(bk.key), false, [ci * TILE, cj * TILE]); m.side = THREE.DoubleSide; m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2; return m; })()).get(bk.key)
        : R.ovVergeMat ||= (() => { const m = R.ovMat.clone(); m.side = THREE.DoubleSide; m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2; return m; })(); // offset so verges never flicker against the ground
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; this.scene.add(m); R.verges.push(m);
    }
    R.verge = R.verges[0];
  },
  // where two stretches of road overlap (laps, out-and-back bits, junctions) ride on whichever surface is on top
  roadTop(x, z, y, d) {
    const p = this.path, RW = this.R.RW, own = p.iAt(d);
    for (const q of p.nearParts(x, z, RW + 0.3)) {
      if (Math.abs(q.i - own) <= 12) continue; // your own stretch of road: already exact
      // height of that other stretch exactly here (between its samples, not at the nearest one)
      const h0 = p.hd[q.i], along = (x - p.xs[q.i]) * Math.cos(h0) + (z - p.zs[q.i]) * Math.sin(h0), side = Math.abs((x - p.xs[q.i]) * Math.sin(h0) - (z - p.zs[q.i]) * Math.cos(h0));
      const h = p.elev(p.dAt(q.i) + along) + 0.02 + 0.06 * Math.max(0, 1 - side / RW);
      if (h > y && h - y < 1.2) y = h;
    }
    return y;
  },
  realGroundAt(x, z) { // height of the rendered terrain (near tiles are 8 m grids)
    const key = `${Math.floor(x / TILE)}_${Math.floor(z / TILE)}`, t = this.R.tiles.get(key);
    if (!t) return this.tileHeight(x, z);
    const g = t.mesh.geometry, segs = t.segs, N = segs + 1, cell = TILE / segs, lx = x - Math.floor(x / TILE) * TILE, lz = z - Math.floor(z / TILE) * TILE;
    const i = clamp(Math.floor(lx / cell), 0, segs - 1), j = clamp(Math.floor(lz / cell), 0, segs - 1), u = lx / cell - i, v = lz / cell - j, P = g.attributes.position;
    const a = P.getY(j * N + i), b = P.getY(j * N + i + 1), c = P.getY((j + 1) * N + i), d = P.getY((j + 1) * N + i + 1);
    return u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  },
  cellsAround(f, rad, cell, cache) {
    const out = [], c0 = Math.floor((f.x - rad) / cell), c1 = Math.floor((f.x + rad) / cell), r0 = Math.floor((f.z - rad) / cell), r1 = Math.floor((f.z + rad) / cell);
    for (let i = c0; i <= c1; i++) for (let j = r0; j <= r1; j++) {
      const dx = Math.max(0, Math.abs((i + 0.5) * cell - f.x) - cell / 2), dz = Math.max(0, Math.abs((j + 0.5) * cell - f.z) - cell / 2), d = Math.hypot(dx, dz);
      if (d < rad) out.push([d, `${i}_${j}`]);
    }
    if (cache.size > out.length * 3) for (const k of cache.keys()) { const [i, j] = k.split('_').map(Number); if (Math.hypot((i + 0.5) * cell - f.x, (j + 0.5) * cell - f.z) > rad * 2.5) cache.delete(k); }
    return out.sort((a, b) => a[0] - b[0]).map(e => e[1]);
  },
  addScat(o) { const R = this.R; if (R.pend) R.pend.push(o); else { this.scene.add(o); R.scat.push(o); } },
  // ---------- trees, buildings, crowds ----------
  // built a slice at a time in the background and swapped in all at once, so nothing pops in or stalls a frame
  *scatterReal() {
    const R = this.R, p = this.path, th = this.th, f = R.focus, RW = R.RW, q = this.q;
    R.pend = [];
    const m4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color(), E = new THREE.Euler();
    this.occClear(); yield* this.buildHouses(f); yield;
    // trees where the aerial photo shows woodland (never inside or touching a house)
    const types = (th.trees || [['pine', 0.5]]).map(([t]) => t), species = th.realTrees || (th.mountains ? ['spruce', 'pine', 'pine', 'birch'] : types);
    // detailed Blender trees close to the rider, light versions further away (same placement, no overlap)
    const NEAR_T = q.trees > 5000 ? 320 : q.trees > 2000 ? 220 : 120;
    const mkIm = (geo, cap, shadow) => { const im = new THREE.InstancedMesh(geo, this.treeMat ||= this.makeTreeMat(), cap); im.count = 0; im.castShadow = shadow && q.shadow > 0; im.receiveShadow = true; return im; };
    const nearIms = species.map(sp => mkIm(partGeometry('tree_' + sp) || partGeometry('tree_pine'), NEAR_T, true));
    const farIms = species.map(sp => mkIm(this.lowTreeGeo(sp), Math.ceil(q.trees / species.length), false));
    let placed = 0, it = 0;
    const RAD = 900, SP = 7, CELL = 98, tc = R.treeCells ||= new Map();
    const crownOf = k => (['broadleaf', 'oak', 'plane', 'autumn', 'jungle', 'willow'].includes(species[k]) ? 4.2 : species[k] === 'olive' ? 2.6 : 3.0);
    for (const ck of this.cellsAround(f, RAD, CELL, tc)) {
      let list = tc.get(ck);
      if (!list) {
        list = []; const [cx, cz] = ck.split('_').map(Number);
        for (let wx = cx * 14; wx < cx * 14 + 14; wx++) for (let wz = cz * 14; wz < cz * 14 + 14; wz++) {
          const h1 = hash2(wx, wz), h2 = hash2(wz + 7, wx), x = wx * SP + h1 * SP, z = wz * SP + h2 * SP;
          const [r, g, b] = this.photoColor(x, z), lum = (r + g + b) / 765;
          const forest = g >= r * 0.98 && g >= b * 0.95 && lum < 0.36 ? 1 : (g > r && lum < 0.45 ? 0.12 : 0);
          if (h1 * 1.05 > forest) continue;
          const k = Math.floor(h2 * species.length), sc = 0.75 + h1 * 0.6, crown = crownOf(k) * sc;
          const nr = p.nearest(x, z); if (nr && nr.dist < (R.row ? 10 : RW + 2) + crown) continue;
          if (this.nearHouse(x, z, crown + 0.5) || this.inWater(x, z, crown * 0.7)) continue;
          list.push([x, z, h1, h2, k, sc, crown, this.surfaceAt(x, z)]);
        }
        tc.set(ck, list); yield;
      }
      for (const [x, z, h1, h2, k, sc, crown, y] of list) {
        const im = placed < NEAR_T ? nearIms[k] : farIms[k]; if (im.count >= im.instanceMatrix.count) continue;
        if (!this.occFree(x, z, crown, 0.8)) continue;
        this.occAdd(x, z, crown);
        m4.compose(v.set(x, y - 0.3, z), qt.setFromEuler(E.set(0, h2 * 6.28, 0)), s.set(sc, sc * (0.85 + h2 * 0.3), sc)); im.setMatrixAt(im.count, m4);
        im.setColorAt(im.count, col.setHSL(0, 0, 0.8 + h1 * 0.35)); im.count++; placed++;
      }
      if ((++it & 7) === 0) yield;
    }
    for (const im of [...nearIms, ...farIms]) { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; this.addScat(im); }
    yield* this.groundCover(f); yield;
    yield* this.placeCrowds();
    // swap: old scenery out, new scenery in, in the same frame
    for (const o of R.scat || []) { this.scene.remove(o); o.dispose?.(); if (o.isMesh && !o.isInstancedMesh) o.geometry.dispose(); }
    for (const o of R.pend) this.scene.add(o);
    R.scat = R.pend; R.pend = null;
  },
  // ---------- grass tufts, flowers, ferns, shrubs, pebbles and boulders (Blender models) near the rider ----------
  *groundCover(f) {
    const R = this.R, p = this.path, RW = R.RW, q = this.q, n = q.trees > 5000 ? 1 : q.trees > 2000 ? 0.6 : 0.3;
    const kinds = { grass_tuft: 5000, grass_dry: 1800, flowers: 1200, fern: 1800, shrub: 900, pebbles: 2000, boulder: 300 };
    const ims = {};
    for (const [k, cap] of Object.entries(kinds)) { const g = partGeometry(k); if (!g) return; const im = new THREE.InstancedMesh(g, R.gcMat ||= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }), Math.ceil(cap * n)); im.count = 0; im.receiveShadow = true; im.castShadow = k === 'boulder'; ims[k] = im; }
    const m4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(), E = new THREE.Euler(), col = new THREE.Color();
    const RAD = 240, SP = 1.6, CELL = 40, gcC = R.gcCells ||= new Map(); let it = 0;
    const put = (k, x, z, sc, h2, tint, y) => { const im = ims[k]; if (im.count >= im.instanceMatrix.count) return;
      const solid = k === 'boulder' || k === 'shrub', rad = k === 'boulder' ? 1.3 * sc : k === 'shrub' ? 0.6 * sc : 0;
      if (solid) { if (!this.occFree(x, z, rad, 0.5)) return; this.occAdd(x, z, rad); }
      m4.compose(v.set(x, y - 0.03, z), qt.setFromEuler(E.set(0, h2 * 6.28, 0)), s.set(sc, sc * (0.8 + tint * 0.4), sc)); im.setMatrixAt(im.count, m4); im.setColorAt(im.count++, col.setHSL(0, 0, (k === 'pebbles' ? 0.28 : k === 'boulder' ? 0.4 : 0.8) + tint * 0.25)); };
    for (const ck of this.cellsAround(f, RAD, CELL, gcC)) {
      let list = gcC.get(ck);
      if (!list) {
        list = []; const [cx, cz] = ck.split('_').map(Number);
        const add = (k, x, z, sc, h2, tint) => list.push([k, x, z, sc, h2, tint, this.surfaceAt(x, z)]);
        for (let wx = cx * 25; wx < cx * 25 + 25; wx++) for (let wz = cz * 25; wz < cz * 25 + 25; wz++) {
          const h1 = hash2(wx + 91, wz), h2 = hash2(wz, wx + 37), x = wx * SP + h1 * SP, z = wz * SP + h2 * SP;
          const nr = p.nearest(x, z); if (nr && nr.dist < (R.row ? 10 : RW + 0.7)) continue;
          if (this.nearHouse(x, z, 0.6) || this.inWater(x, z, 0.5)) continue;
          const [r, g, b] = this.photoColor(x, z), lum = (r + g + b) / 765, green = g - Math.max(r, b);
          const pick = hash2(Math.floor(x * 7), Math.floor(z * 7));
          if (green > 3 && lum >= 0.2) { if (pick < 0.55) add(pick < 0.42 ? 'grass_tuft' : 'grass_dry', x, z, 0.8 + h1 * 0.9, h2, h1); else if (pick < 0.6) add('flowers', x, z, 0.8 + h1 * 0.5, h2, h1); }
          else if (green > -2 && lum < 0.2) { if (pick < 0.22) add('fern', x, z, 0.7 + h1 * 0.8, h2, h1); else if (pick < 0.3) add('shrub', x, z, 0.7 + h1 * 1.2, h2, h1); else if (pick < 0.36) add('grass_tuft', x, z, 0.7, h2, h1 * 0.5); }
          else { if (pick < 0.12) add('pebbles', x, z, 0.8 + h1 * 1.2, h2, h1); else if (pick < 0.135 && nr && nr.dist > RW + 8) add('boulder', x, z, 0.5 + h1 * h1 * 1.8, h2, h1); else if (pick < 0.22) add('grass_dry', x, z, 0.7, h2, h1); }
          if ((++it & 127) === 0) yield;
        }
        gcC.set(ck, list);
      }
      for (const e of list) put(...e);
      if ((++it & 7) === 0) yield;
    }
    for (const im of Object.values(ims)) { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; this.addScat(im); }
  },
  // ---------- houses: real OpenStreetMap footprints, Blender-rendered facades and roofs ----------
  houseMats() {
    if (this.R.hm) return this.R.hm;
    const tl = new THREE.TextureLoader(), T = (n, srgb = true) => { const t = tl.load(`./assets/${n}.jpg`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
    const walls = {}; for (const v of ['chalet', 'cream', 'white', 'stone', 'ochre']) walls[v] = new THREE.MeshStandardMaterial({ map: T('facade_' + v), roughness: 0.85, envMapIntensity: 0.3, side: THREE.DoubleSide });
    const roofs = {}; for (const v of ['slate', 'tile', 'wood']) roofs[v] = new THREE.MeshStandardMaterial({ map: T(`roof_${v}_col`), normalMap: T(`roof_${v}_nrm`, false), roughness: 0.75, envMapIntensity: 0.3, side: THREE.DoubleSide });
    const chim = new THREE.MeshStandardMaterial({ color: 0x8c857a, roughness: 0.9 });
    return this.R.hm = { walls, roofs, chim };
  },
  nearHouse(x, z, buf = 3) {
    const H = this.R.houseIdx; if (!H) return false;
    const list = H.get(`${Math.floor(x / 25)}_${Math.floor(z / 25)}`); if (!list) return false;
    for (const pts of list) {
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, zi] = pts[i], [xj, zj] = pts[j];
        if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
        const dx = xj - xi, dz = zj - zi, l2 = dx * dx + dz * dz || 1, t = clamp(((x - xi) * dx + (z - zi) * dz) / l2, 0, 1);
        if (Math.hypot(x - xi - dx * t, z - zi - dz * t) < buf) return true;
      }
      if (inside) return true;
    }
    return false;
  },
  *buildHouses(f) {
    const R = this.R, B = R.rc.data.osm.buildings, q = this.q, M = this.houseMats(), th = this.th;
    const idx = new Map(), add = (pts) => { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } for (let i = Math.floor((x0 - 8) / 25); i <= Math.floor((x1 + 8) / 25); i++) for (let j = Math.floor((z0 - 8) / 25); j <= Math.floor((z1 + 8) / 25); j++) { const k = `${i}_${j}`; (idx.get(k) || idx.set(k, []).get(k)).push(pts); } };
    const bucket = new Map(), put0 = (mat, P, U) => { let b = bucket.get(mat); if (!b) bucket.set(mat, b = { P: [], U: [] }); for (let i = 0; i < P.length; i++) b.P.push(P[i]); for (let i = 0; i < U.length; i++) b.U.push(U[i]); };
    const hc = R.hc ||= new Map(); let cur = null;
    const put = (mat, P, U) => { cur?.parts.push([mat, P, U]); put0(mat, P, U); };
    const alpine = !!th.mountains;
    for (let bi = 0; bi < B.length; bi++) {
      if ((bi & 63) === 0) yield;
      const b = B[bi]; if (b.p.length < 4 || Math.hypot(b.p[0][0] - f.x, b.p[0][1] - f.z) > 1300) continue;
      if (hc.has(bi)) { const e = hc.get(bi); if (e) { add(e.pts); for (const [m, P, U] of e.parts) put0(m, P, U); } continue; }
      hc.set(bi, null); cur = null;
      let pts = b.p.slice();
      if (pts[0][0] === pts.at(-1)[0] && pts[0][1] === pts.at(-1)[1]) pts.pop();
      let area = 0; for (let i = 0; i < pts.length; i++) { const [x1, z1] = pts[i], [x2, z2] = pts[(i + 1) % pts.length]; area += x1 * z2 - x2 * z1; } area /= 2;
      if (Math.abs(area) < 12) continue;
      if (area < 0) pts.reverse();
      add(pts); cur = { pts, parts: [] }; hc.set(bi, cur);
      let gy = Infinity, gmax = -Infinity; for (const [x, z] of pts) { const g = this.surfaceAt(x, z); gy = Math.min(gy, g); gmax = Math.max(gmax, g); }
      if (!this.R.row) { let hit = false; for (const [x, z] of pts) { const nr = this.path.nearest(x, z); if (nr && nr.dist < this.R.RW + 0.5) { hit = true; break; } } if (hit) continue; }
      const big = Math.abs(area) > 260, kind = b.k, rnd = hash2(bi, 7);
      const floors = b.h ? Math.max(1, Math.round(b.h / 3)) : kind === 'apartments' || (big && rnd > 0.4) ? 3 + Math.floor(rnd * 3) : kind === 'garage' || kind === 'shed' || Math.abs(area) < 30 ? 1 : 2 + (rnd > 0.75 ? 1 : 0);
      const top = gmax + floors * 3, base = gy - 0.8;
      const style = alpine ? (big ? (rnd > 0.5 ? 'white' : 'cream') : ['chalet', 'chalet', 'cream', 'stone', 'white'][Math.floor(rnd * 5)]) : ['cream', 'white', 'ochre', 'stone'][Math.floor(rnd * 4)];
      const wall = M.walls[style];
      // walls: one window bay every ~4 m, one storey per 3 m of height
      for (let i = 0; i < pts.length; i++) {
        const [x1, z1] = pts[i], [x2, z2] = pts[(i + 1) % pts.length], len = Math.hypot(x2 - x1, z2 - z1), bays = Math.max(len < 2.5 ? 0.5 : 1, Math.round(len / 4));
        const v0 = (base - gmax) / 3, v1 = (top - gmax) / 3;
        put(wall, [x1, base, z1, x2, base, z2, x2, top, z2, x1, base, z1, x2, top, z2, x1, top, z1], [0, v0, bays, v0, bays, v1, 0, v0, bays, v1, 0, v1]);
      }
      // roof: gabled over the best-fit rectangle for house-like shapes, flat for complex blocks
      let best = null;
      for (let i = 0; i < pts.length; i++) {
        const [x1, z1] = pts[i], [x2, z2] = pts[(i + 1) % pts.length], ang = Math.atan2(z2 - z1, x2 - x1), c = Math.cos(ang), s = Math.sin(ang);
        let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9; for (const [x, z] of pts) { const u = x * c + z * s, v = -x * s + z * c; a0 = Math.min(a0, u); a1 = Math.max(a1, u); b0 = Math.min(b0, v); b1 = Math.max(b1, v); }
        const ar = (a1 - a0) * (b1 - b0); if (!best || ar < best.ar) best = { ar, c, s, a0, a1, b0, b1 };
      }
      const rect = Math.abs(area) / best.ar;
      const roofKind = style === 'chalet' ? (rnd > 0.5 ? 'wood' : 'slate') : alpine ? 'slate' : 'tile';
      if (rect > 0.78 && pts.length <= 12 && !(big && floors > 3)) {
        let { c, s, a0, a1, b0, b1 } = best; if (a1 - a0 < b1 - b0) { [c, s] = [-s, c]; const o = [a0, a1, b0, b1]; a0 = o[2]; a1 = o[3]; b0 = -o[1]; b1 = -o[0]; }
        const ov = 0.7, pitch = style === 'chalet' ? 0.48 : 0.62, half = (b1 - b0) / 2, ridge = top + (half + ov) * Math.tan(pitch) * 0.9;
        const W = (u, v, y) => [u * c - v * s, y, u * s + v * c];
        const bm = (b0 + b1) / 2, A0 = a0 - ov, A1 = a1 + ov, eave = top - ov * Math.tan(pitch);
        const slope = Math.hypot(half + ov, ridge - eave);
        for (const side of [-1, 1]) {
          const ve = side < 0 ? b0 - ov : b1 + ov;
          const p1 = W(A0, ve, eave), p2 = W(A1, ve, eave), p3 = W(A1, bm, ridge), p4 = W(A0, bm, ridge), L = (A1 - A0) / 2;
          put(M.roofs[roofKind], [...p1, ...p2, ...p3, ...p1, ...p3, ...p4], [0, 0, L, 0, L, slope / 2, 0, 0, L, slope / 2, 0, slope / 2]);
          // gable ends (wall texture, plain upper part)
          const ga = side < 0 ? a0 : a1, g1 = W(ga, b0, top), g2 = W(ga, b1, top), g3 = W(ga, bm, ridge);
          put(wall, [...g1, ...g2, ...g3], [0, 0.98, 0.25, 0.98, 0.12, 0.99]);
        }
        if (rnd > 0.35) { const cu = a0 + (a1 - a0) * (0.25 + rnd * 0.5), cv = bm + half * 0.4, [cx, , cz] = W(cu, cv, 0), ch = ridge + 0.4, cb = top; const w = 0.35; for (const [dx, dz] of [[-w, -w], [w, -w], [w, w], [-w, w]]) { } put(M.chim, ...this.boxTris(cx, cz, w, cb, ch)); }
      } else {
        // flat roof with a low parapet
        const shape = pts.map(([x, z]) => new THREE.Vector2(x, z)), tris = THREE.ShapeUtils.triangulateShape(shape, []), P = [], U = [];
        for (const t of tris) for (const k of t) { P.push(pts[k][0], top + 0.05, pts[k][1]); U.push(pts[k][0] / 2, pts[k][1] / 2); }
        put(M.roofs.slate, P, U);
      }
    }
    R.houseIdx = idx;
    for (const [mat, b] of bucket) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(b.P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(b.U, 2)); g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat); m.castShadow = q.shadow > 0; m.receiveShadow = true; this.addScat(m);
    }
  },
  boxTris(cx, cz, w, y0, y1) {
    const c = [[cx - w, cz - w], [cx + w, cz - w], [cx + w, cz + w], [cx - w, cz + w]], P = [], U = [];
    for (let i = 0; i < 4; i++) { const [x1, z1] = c[i], [x2, z2] = c[(i + 1) % 4]; P.push(x1, y0, z1, x2, y0, z2, x2, y1, z2, x1, y0, z1, x2, y1, z2, x1, y1, z1); U.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1); }
    P.push(c[0][0], y1, c[0][1], c[1][0], y1, c[1][1], c[2][0], y1, c[2][1], c[0][0], y1, c[0][1], c[2][0], y1, c[2][1], c[3][0], y1, c[3][1]); U.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
    return [P, U];
  },
  windowTex() {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#5b6470'; g.fillRect(18, 16, 28, 30); g.fillStyle = '#7a4a2a'; g.fillRect(12, 16, 6, 30); g.fillRect(46, 16, 6, 30);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
  },
  makeTreeMat() {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
    m.onBeforeCompile = s => {
      s.uniforms.uTime = this.uTime;
      s.vertexShader = 'uniform float uTime;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
        float ph = instanceMatrix[3].x * 0.05 + instanceMatrix[3].z * 0.07; float sw = max(0.0, position.y - 2.0) * 0.01;
        transformed.x += sin(uTime * 1.3 + ph) * sw; transformed.z += cos(uTime * 1.1 + ph) * sw * 0.7;
        #endif`);
    };
    return m;
  },
  *placeCrowds() {
    const R = this.R, p = this.path, f = R.focus, RW = R.RW, th = this.th, c = p.c, q = this.q;
    const fanB = partGeometry('fan_wave_body'), fanR = partGeometry('fan_wave_rest'), fanB2 = partGeometry('fan_stand_body'), fanR2 = partGeometry('fan_stand_rest');
    if (!fanB) return;
    const cap = q.trees > 3000 ? 700 : 350, mk = g => { const im = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), cap); im.count = 0; im.castShadow = false; return im; };
    const sets = [[mk(fanB), mk(fanR)], [mk(fanB2), mk(fanR2)]];
    const bar = partGeometry('barrier'), barIm = bar ? new THREE.InstancedMesh(bar, new THREE.MeshStandardMaterial({ color: 0xb8bec4, metalness: 0.8, roughness: 0.35 }), 700) : null; if (barIm) barIm.count = 0;
    const rail = partGeometry('guardrail'), railIm = rail ? new THREE.InstancedMesh(rail, new THREE.MeshStandardMaterial({ color: 0xc9cdd1, metalness: 0.85, roughness: 0.3 }), 900) : null; if (railIm) railIm.count = 0;
    const shirts = [0xffd100, 0xffffff, 0xd52b1e, 0x0055a4, 0xff7f00, 0x111111, 0x2ea043, 0xf0a0c0, 0x00a0e0];
    const m4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), col = new THREE.Color(), E = new THREE.Euler();
    const L = p.L;
    // one person, only where there is flat, open ground: not in a hillside, a house, a tree, the water or another person
    const person = (x, z, faceH, i, k, refY) => {
      const [b, r] = sets[hash2(i, k) > 0.45 ? 0 : 1]; if (b.count >= cap) return false;
      if (this.nearHouse(x, z, 0.6) || this.inWater(x, z, 0.8) || !this.occFree(x, z, 0.35, 1)) return false;
      const y = this.surfaceAt(x, z), d1 = Math.abs(this.surfaceAt(x + 0.6, z) - this.surfaceAt(x - 0.6, z)), d2 = Math.abs(this.surfaceAt(x, z + 0.6) - this.surfaceAt(x, z - 0.6));
      if (d1 > 0.45 || d2 > 0.45 || (refY !== undefined && Math.abs(y - refY) > 1.2)) return false;
      this.occAdd(x, z, 0.35);
      m4.compose(v.set(x, y - 0.03, z), qt.setFromEuler(E.set(0, faceH + (hash2(i, k + 7) - 0.5) * 0.6, 0)), one.setScalar(0.9 + hash2(k, i) * 0.2));
      b.setMatrixAt(b.count, m4); r.setMatrixAt(r.count++, m4); b.setColorAt(b.count++, col.set(shirts[Math.floor(hash2(i * 3, k) * shirts.length)]));
      return true;
    };
    for (let i = 0; i < p.n; i++) {
      if ((i & 127) === 0) yield;
      const d = p.dAt(i); if (Math.hypot(p.xs[i] - f.x, p.zs[i] - f.z) > 1100) continue;
      const h = p.hd[i];
      for (const side of [-1, 1]) {
        const sx = Math.sin(h) * side, sz = -Math.cos(h) * side, face = -h + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
        if (R.row) {
          // spectators line the banks near the start and finish
          if (!((d > -40 && d < 120) || (d > L - 450 && d < L + 60)) || i % 2) continue;
          let o = 6; while (o < 400 && this.inWater(p.xs[i] + sx * o, p.zs[i] + sz * o, 0)) o += 2;
          if (o >= 400) continue;
          for (let k = 0; k < 2; k++) { const oo = o + 2.5 + k * 1.2; person(p.xs[i] + sx * oo + Math.cos(h) * (hash2(i, k) - 0.5) * 3, p.zs[i] + sz * oo + Math.sin(h) * (hash2(i, k) - 0.5) * 3, face, i, k); }
          continue;
        }
        const outer = this.realGroundAt(p.xs[i] + sx * (RW + 6), p.zs[i] + sz * (RW + 6)), drop = p.ys[i] - outer;
        // guard rail where the road edge drops away
        if (railIm && drop > 2.5 && railIm.count < 900) { m4.compose(v.set(p.xs[i] + sx * (RW + 0.6), p.ys[i] - 0.05, p.zs[i] + sz * (RW + 0.6)), qt.setFromEuler(E.set(0, -h, 0)), one.set(1, 1, side)); railIm.setMatrixAt(railIm.count++, m4); continue; }
        if (d < 0 || d > L + 80) continue;
        const g = p.grade(d), crowd = c.spectators || th.spectators ? (g > 0.04 ? 0.18 + 0.5 * (d / L) : 0.06) + (d > L - 1000 ? 0.6 : 0) : 0.02;
        if (hash2(i, side + 5) > crowd || drop > 1.2) continue;
        if (d > L - 1000 && barIm && barIm.count < 700 && i % 2 === 0) { m4.compose(v.set(p.xs[i] + sx * (RW + 0.5), p.ys[i] - 0.05, p.zs[i] + sz * (RW + 0.5)), qt.setFromEuler(E.set(0, -h + Math.PI / 2, 0)), one.set(1, 1, 1)); barIm.setMatrixAt(barIm.count++, m4); }
        const n = 1 + Math.floor(hash2(i, side * 9) * 3);
        for (let k = 0; k < n; k++) {
          const off = RW + 1.4 + k * 0.75 + hash2(i + k, 3) * 0.5, al = (hash2(i, k) - 0.5) * 3;
          person(p.xs[i] + sx * off + Math.cos(h) * al, p.zs[i] + sz * off + Math.sin(h) * al, face, i, k, p.ys[i]);
        }
      }
    }
    for (const [b, r] of sets) for (const im of [b, r]) { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; this.addScat(im); }
    for (const im of [barIm, railIm]) if (im) { im.instanceMatrix.needsUpdate = true; im.castShadow = q.shadow > 0; this.addScat(im); }
  },
  // ---------- bridges from OpenStreetMap (decks, parapets and piers) ----------
  buildBridges() {
    const p = this.path, R = this.R, B = R.rc.data.osm.bridges || [], P = [], N = [];
    const mat = new THREE.MeshStandardMaterial({ color: 0xb9b2a6, roughness: 0.85 }), pier = new THREE.MeshStandardMaterial({ color: 0x9c958a, roughness: 0.9 });
    const g = new THREE.Group();
    for (const br of B) {
      const pts = br.p; if (pts.length < 2) continue;
      // skip a bridge that is our own road
      let onRoute = 0; for (const [x, z] of pts) { const nr = p.nearest(x, z); if (nr && nr.dist < 8) onRoute++; } if (!R.row && onRoute > pts.length * 0.4) continue;
      const ends = [this.rcGround(...pts[0]), this.rcGround(...pts.at(-1))], base = R.row ? Math.max(this.waterY + 7.5, Math.max(...ends)) : Math.max(...ends);
      const w = br.w || 8;
      for (let k = 0; k < pts.length - 1; k++) {
        const [x1, z1] = pts[k], [x2, z2] = pts[k + 1], len = Math.hypot(x2 - x1, z2 - z1); if (len < 0.5) continue;
        const ang = Math.atan2(z2 - z1, x2 - x1), mx = (x1 + x2) / 2, mz = (z1 + z2) / 2;
        const deck = new THREE.Mesh(new THREE.BoxGeometry(len + 0.4, 1.3, w), mat); deck.position.set(mx, base - 0.65, mz); deck.rotation.y = -ang; deck.castShadow = deck.receiveShadow = true; g.add(deck);
        for (const s of [-1, 1]) { const pr = new THREE.Mesh(new THREE.BoxGeometry(len + 0.4, 1.0, 0.35), mat); pr.position.set(mx - Math.sin(ang) * s * (w / 2 - 0.2) * -1, base + 0.5, mz + Math.cos(ang) * s * (w / 2 - 0.2)); pr.position.x = mx + Math.sin(ang) * s * (w / 2 - 0.2); pr.position.z = mz - Math.cos(ang) * s * (w / 2 - 0.2); pr.rotation.y = -ang; g.add(pr); }
        // piers that stand clear of the rowing line
        const nr = p.nearest(mx, mz), bottom = Math.min(this.rcGround(mx, mz), R.row ? this.waterY - 3 : 1e9);
        if (k % 2 === 0 && (!R.row || !nr || nr.dist > 14) && base - bottom > 2) { const pp = new THREE.Mesh(new THREE.BoxGeometry(2.2, base - bottom, w * 0.9), pier); pp.position.set(mx, (base + bottom) / 2 - 0.6, mz); pp.rotation.y = -ang; g.add(pp); }
      }
    }
    this.course.add(g);
  },
  rcGround(x, z) { return this.R.rc.heightAt(x, z); },
  // ---------- rowing: lanes, start pontoons, finish line, distance boards on the bank ----------
  buildRowStatic() {
    const p = this.path, L = p.L, c = p.c, G = this.course, wy = this.waterY;
    const buoyG = new THREE.SphereGeometry(0.14, 10, 8), count = Math.ceil(L / 12.5) * 8 + 40;
    const bm = new THREE.InstancedMesh(buoyG, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }), count); const m4 = new THREE.Matrix4(), col = new THREE.Color(); let n = 0;
    const lanes = c.lanes ? [-3, -2, -1, 0, 1, 2, 3].map(k => k * 13.5 + 6.75).filter(o => o < 50) : [];
    if (c.lanes) for (let d = 0; d <= L; d += 12.5) for (const o of [...lanes, -lanes.at(-1)].concat(lanes.map(x => -x))) {
      const pt = p.point(d, o); if (!this.inWater(pt.x, pt.z, 2)) continue;
      m4.makeTranslation(pt.x, wy + 0.05, pt.z); bm.setMatrixAt(n, m4); bm.setColorAt(n++, col.set(d < 100 || d > L - 250 ? 0xd62828 : 0xffd100));
    }
    // start and finish lines of red buoys right across the water
    for (const d of [0, L]) for (let o = -60; o <= 60; o += 2.5) { const pt = p.point(d, o); if (!this.inWater(pt.x, pt.z, 1.5) || n >= count) continue; m4.makeTranslation(pt.x, wy + 0.05, pt.z); bm.setMatrixAt(n, m4); bm.setColorAt(n++, col.set(0xd62828)); }
    bm.count = n; G.add(bm);
    // start pontoons
    const pon = new THREE.MeshStandardMaterial({ color: 0x8a7a66, roughness: 0.85 });
    for (const o of c.lanes ? [-3, -2, -1, 0, 1, 2, 3].map(k => k * 13.5) : [-8, 8]) { const pt = p.point(-6, o); if (!this.inWater(pt.x, pt.z, 3)) continue; const b = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.5, 2.5), pon); b.position.set(pt.x, wy + 0.1, pt.z); b.rotation.y = -pt.h; G.add(b); }
    // distance boards on the bank every 500 m
    for (let d = 500; d < L; d += 500) {
      const pt = p.point(d), h = pt.h, sx = Math.sin(h), sz = -Math.cos(h);
      let o = 8; while (o < 400 && this.inWater(pt.x + sx * o, pt.z + sz * o)) o += 2; if (o >= 400) continue;
      const x = pt.x + sx * (o + 1.5), z = pt.z + sz * (o + 1.5), cv = document.createElement('canvas'); cv.width = 256; cv.height = 128; const g = cv.getContext('2d'); g.fillStyle = '#f4f4f0'; g.fillRect(0, 0, 256, 128); g.fillStyle = '#111'; g.font = '700 70px Archivo, Arial'; g.textAlign = 'center'; g.fillText(`${Math.round(L - d)}`, 128, 98);
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.2, 2.4), new THREE.MeshStandardMaterial({ map: t })); b.position.set(x, this.rcGround(x, z) + 2.2, z); b.rotation.y = -h + Math.PI / 2; G.add(b);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.4, 6), new THREE.MeshStandardMaterial({ color: 0x888888 })); pole.position.set(x, this.rcGround(x, z) + 1.0, z); G.add(pole);
    }
  },
  // ---------- start/finish, hairpin signs, km boards ----------
  buildRealStatic() {
    this.buildBridges();
    if (this.R.row) { this.buildRowStatic(); return; }
    const p = this.path, L = p.L, RW = this.R.RW, G = this.course;
    const arch = part('arch');
    const banner = (txt, col) => { const c = document.createElement('canvas'); c.width = 1024; c.height = 128; const g = c.getContext('2d'); g.fillStyle = col; g.fillRect(0, 0, 1024, 128); g.fillStyle = '#fff'; g.font = '700 84px Archivo, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, 512, 68); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return new THREE.MeshStandardMaterial({ map: t, roughness: 0.7, side: THREE.DoubleSide }); };
    for (const [d, txt, col] of [[0, 'START', '#14161a'], [L, 'FINISH', '#ff4b2b']]) {
      const pt = p.point(d), grp = new THREE.Group(), w = (RW + 1.2) / 5;
      if (arch) { const a = arch.clone(); a.scale.set(1, 1, w); grp.add(a); }
      const b = new THREE.Mesh(new THREE.PlaneGeometry(10 * w, 1.1), banner(txt, col)); b.rotation.y = Math.PI / 2; b.position.set(0.3, 5.9, 0); grp.add(b);
      grp.position.set(pt.x, pt.y, pt.z); grp.rotation.y = -pt.h; grp.traverse(o => o.isMesh && (o.castShadow = true)); G.add(grp);
    }
    // detect real hairpins (heading turns > 150° within ~100 m) and number them like the Alpe
    const pins = []; for (let i = 25; i < p.n - 25; i++) { const d = p.dAt(i); if (d < 0 || d > L) continue; let dh = p.hd[i + 12] - p.hd[i - 12]; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); if (Math.abs(dh) > 2.5 && (!pins.length || d - pins.at(-1).d > 120)) pins.push({ d, i, s: Math.sign(dh) }); }
    this.R.pins = pins;
    pins.forEach((pn, k) => {
      const num = pins.length - k, c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.fillStyle = '#1b5fbf'; g.fillRect(0, 0, 128, 128); g.strokeStyle = '#fff'; g.lineWidth = 6; g.strokeRect(6, 6, 116, 116); g.fillStyle = '#fff'; g.font = '700 70px Archivo, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(num, 64, 70);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      const sg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.75, 0.75), new THREE.MeshStandardMaterial({ map: t })); const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.6, 6), new THREE.MeshStandardMaterial({ color: 0x999999, metalness: 0.8, roughness: 0.4 })); pole.position.y = -1; sg.add(pole);
      const pt = p.point(pn.d - 60, -pn.s * (RW + 1.0)); sg.position.set(pt.x, p.elev(pn.d - 60) + 1.8, pt.z); sg.rotation.y = -pt.h; G.add(sg);
    });
    for (let d = 1000; d < L; d += 1000) {
      const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d'); g.fillStyle = '#f4f4f0'; g.fillRect(0, 0, 256, 128); g.fillStyle = '#d6232a'; g.fillRect(0, 0, 256, 34); g.fillStyle = '#111'; g.font = '700 64px Archivo, Arial'; g.textAlign = 'center'; g.fillText(`${((L - d) / 1000).toFixed(0)} km`, 128, 104);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.8, 1.6), new THREE.MeshStandardMaterial({ map: t })); const pt = p.point(d, -(RW + 1.2)); b.position.set(pt.x, p.elev(d) + 1.4, pt.z); b.rotation.y = -pt.h; G.add(b);
    }
  },
};
