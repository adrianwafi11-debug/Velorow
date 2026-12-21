// Loads the Blender-made models (assets/assets.glb) and textures, and hands out parts by name
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const ASSETS = { ok: false, parts: {}, tex: {} };

// Blender exports are shipped as glTF JSON; rebuild a binary GLB in memory so nothing is fetched from a data: URL
async function loadJsonGltf(url) {
  const js = await (await fetch(url)).json();
  const b64 = js.buffers[0].uri.split(',')[1], bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0)); delete js.buffers[0].uri;
  const jb = new TextEncoder().encode(JSON.stringify(js)), jl = (jb.length + 3) & ~3, bl = (bin.length + 3) & ~3;
  const glb = new Uint8Array(12 + 8 + jl + 8 + bl), dv = new DataView(glb.buffer);
  dv.setUint32(0, 0x46546C67, true); dv.setUint32(4, 2, true); dv.setUint32(8, glb.length, true);
  dv.setUint32(12, jl, true); dv.setUint32(16, 0x4E4F534A, true); glb.fill(0x20, 20, 20 + jl); glb.set(jb, 20);
  dv.setUint32(20 + jl, bl, true); dv.setUint32(24 + jl, 0x004E4942, true); glb.set(bin, 28 + jl);
  return new GLTFLoader().parseAsync(glb.buffer, './assets/');
}

export async function loadAssets(onProgress) {
  try {
    const gltf = await loadJsonGltf('./assets/assets.json'); onProgress?.(0.7);
    try { const g2 = await loadJsonGltf('./assets/ground.json'); for (const ch of [...g2.scene.children]) { gltf.scene.add(ch); } } catch (e) { console.warn('ground cover missing', e); }
    gltf.scene.traverse(o => { if (o.isMesh || o.isGroup) { if (o.name && !ASSETS.parts[o.name]) ASSETS.parts[o.name] = o; } });
    // multi-material meshes come in as a Group of meshes: keep the group under the object's name
    for (const ch of gltf.scene.children) ASSETS.parts[ch.name] = ch;
    // Blender's 'Col' vertex colours arrive as the second colour set; use them as the main one
    gltf.scene.traverse(m => { if (m.isMesh && m.geometry.attributes.color_1) { m.geometry.setAttribute('color', m.geometry.attributes.color_1); m.geometry.deleteAttribute('color_1'); } });
    ASSETS.ok = true;
  } catch (e) { console.warn('assets.glb failed', e); }
  const tl = new THREE.TextureLoader();
  const load = (name, srgb) => new Promise(res => tl.load(`./assets/${name}.jpg`, t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; res(t); }, undefined, () => res(null)));
  const [ac, an, cc, cn, dc, dn] = await Promise.all([load('tex_asphalt_col', 1), load('tex_asphalt_nrm'), load('tex_cobble_col', 1), load('tex_cobble_nrm'), load('tex_detail_col'), load('tex_detail_nrm')]);
  const gk = ['grass', 'forest', 'rock', 'gravel'], gt = await Promise.all(gk.flatMap(k => [load(`ground_${k}_col`, 1), load(`ground_${k}_nrm`)]));
  ASSETS.avg = {};
  gk.forEach((k, i) => {
    const t = gt[i * 2]; ASSETS.tex['g_' + k] = t; ASSETS.tex['g_' + k + 'N'] = gt[i * 2 + 1];
    if (t?.image) { const c = document.createElement('canvas'); c.width = c.height = 1; const g = c.getContext('2d'); g.drawImage(t.image, 0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; const lin = v => (v / 255) ** 2.2; ASSETS.avg['g_' + k] = new THREE.Vector3(lin(d[0]), lin(d[1]), lin(d[2])); }
  });
  Object.assign(ASSETS.tex, { asphalt: ac, asphaltN: an, cobble: cc, cobbleN: cn, detail: dc, detailN: dn });
  return ASSETS;
}

// a deep copy of a named part with its own materials (so colours can differ per rider)
export function part(name) {
  const src = ASSETS.parts[name]; if (!src) return null;
  const o = src.clone(true);
  o.traverse(m => { if (m.isMesh) { m.material = Array.isArray(m.material) ? m.material.map(x => x.clone()) : m.material.clone(); m.castShadow = true; m.receiveShadow = true; } });
  o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1);
  return o;
}
// merged geometry of a part (for instancing trees, rocks, fans…)
export function partGeometry(name) {
  const src = ASSETS.parts[name]; if (!src) return null;
  let g = null; src.traverse(m => { if (m.isMesh && !g) g = m.geometry; });
  return g;
}
// recolour materials by Blender material name
export function paintPart(o, map) {
  o.traverse(m => {
    if (!m.isMesh) return;
    for (const mt of Array.isArray(m.material) ? m.material : [m.material]) {
      const k = mt.name.replace(/\.\d+$/, '');
      const v = map[k]; if (v == null) continue;
      if (typeof v === 'function') v(mt); else mt.color.set(v);
    }
  });
}
