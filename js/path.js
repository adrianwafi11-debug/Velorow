// Course geometry: a 2 m–sampled centre line with heading, elevation, grade and wave state.
import { rng, hashStr, clamp } from './util.js';

export const STEP = 4, PRE = 400, POST = 900;

export function buildPath(c) {
  const L = c.dist * 1000, n = Math.ceil((L + PRE + POST) / STEP) + 1;
  const r = rng(hashStr(c.id));
  const xs = new Float32Array(n), zs = new Float32Array(n), ys = new Float32Array(n), hd = new Float32Array(n), wv = new Float32Array(n);
  // curvature: sum of slow sines + optional hairpins
  const amp = (c.straight ? 0 : (c.curve ?? 1)) * 0.0045;
  const waves = [0, 1, 2].map(() => ({ l: 120 + r() * 380, p: r() * 6.28, a: 0.4 + r() * 0.6 }));
  const pins = [];
  if (c.hairpins) {
    const [a, b] = c.hairpinRange || [0.1, 0.95];
    for (let k = 0; k < c.hairpins; k++) pins.push({ d: L * (a + (b - a) * (k + 0.5) / c.hairpins), s: k % 2 ? 1 : -1 });
  }
  const PIN_LEN = 150, PIN_ANG = Math.PI;
  const zone = pins.length ? [-1e9, 1e9] : null;
  let x = 0, z = 0, h = 0;
  for (let i = 0; i < n; i++) {
    const d = i * STEP - PRE;
    let k = 0;
    if (d > 30 && d < L) {
      const inZone = zone && d > zone[0] && d < zone[1];
      for (const w of waves) k += w.a * Math.sin(d / w.l + w.p);
      k *= amp * (inZone ? 0 : 1);
      if (inZone) { let a = 0, b = L; for (const p of pins) { if (p.d + PIN_LEN / 2 <= d) a = p.d + PIN_LEN / 2; else { b = p.d - PIN_LEN / 2; break; } } if (d > a && d < b) k += 0.0004 * Math.sin(2 * Math.PI * (d - a) / (b - a)); }
      for (const p of pins) if (d >= p.d - PIN_LEN / 2 && d < p.d + PIN_LEN / 2) k += p.s * PIN_ANG / PIN_LEN;
      if (!pins.length && !c.straight) k += Math.sin(h * 0.5) * -0.0006; // keeps rivers from looping back
    }
    hd[i] = h; xs[i] = x; zs[i] = z;
    h += k * STEP; x += Math.cos(h) * STEP; z += Math.sin(h) * STEP;
  }
  // elevation from profile, smoothed
  const prof = c.profile || [[0, 0], [c.dist, 0]];
  const raw = new Float32Array(n);
  for (let i = 0; i < n; i++) raw[i] = interp(prof, clamp((i * STEP - PRE) / 1000, 0, c.dist));
  const win = 25;
  for (let i = 0; i < n; i++) { let s = 0, m = 0; for (let j = -win; j <= win; j++) { const k = clamp(i + j, 0, n - 1); s += raw[k]; m++; } ys[i] = c.type === 'row' ? 0 : s / m; }
  const wprof = c.waves || [[0, 0], [c.dist, 0]];
  for (let i = 0; i < n; i++) wv[i] = interp(wprof, clamp((i * STEP - PRE) / 1000, 0, c.dist));

  return makeAPI(c, L, n, xs, zs, ys, hd, wv);
}

function interp(p, km) {
  if (km <= p[0][0]) return p[0][1];
  for (let i = 1; i < p.length; i++) if (km <= p[i][0]) { const t = (km - p[i - 1][0]) / (p[i][0] - p[i - 1][0]); return p[i - 1][1] + (p[i][1] - p[i - 1][1]) * t; }
  return p[p.length - 1][1];
}

function makeAPI(c, L, n, xs, zs, ys, hd, wv) {
  // spatial hash (40 m cells)
  const CELL = 40, hash = new Map();
  for (let i = 0; i < n; i++) { const key = Math.floor(xs[i] / CELL) * 73856093 ^ Math.floor(zs[i] / CELL) * 19349663; let a = hash.get(key); if (!a) hash.set(key, a = []); a.push(i); }

  const idx = d => clamp((d + PRE) / STEP, 0, n - 1.001);
  const sample = (arr, d) => { const f = idx(d), i = Math.floor(f), t = f - i; return arr[i] + (arr[i + 1] - arr[i]) * t; };
  const path = {
    c, L, n, xs, zs, ys, hd, wv, CELL,
    elev: d => sample(ys, d),
    wave: d => sample(wv, d),
    grade(d) { return (sample(ys, d + 8) - sample(ys, d - 8)) / 16; },
    point(d, off = 0) {
      const f = idx(d), i = Math.floor(f), t = f - i;
      const x = xs[i] + (xs[i + 1] - xs[i]) * t, z = zs[i] + (zs[i + 1] - zs[i]) * t, y = ys[i] + (ys[i + 1] - ys[i]) * t;
      // heading blends smoothly between samples, so riders turn gradually instead of in 4 m steps
      let dh = hd[i + 1] - hd[i]; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); const h = hd[i] + dh * t;
      return { x: x + Math.sin(h) * off, y, z: z - Math.cos(h) * off, h };
    },
    // nearest centre-line sample within ~100 m
    nearest(x, z) {
      const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL); let best = 1e9, bi = -1;
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
        const arr = hash.get((cx + a) * 73856093 ^ (cz + b) * 19349663); if (!arr) continue;
        for (const i of arr) { const dx = xs[i] - x, dz = zs[i] - z, q = dx * dx + dz * dz; if (q < best) { best = q; bi = i; } }
      }
      if (bi < 0) return null;
      // signed side: + = left of travel direction
      const h = hd[bi], side = (x - xs[bi]) * Math.sin(h) - (z - zs[bi]) * Math.cos(h);
      return { i: bi, dist: Math.sqrt(best), side };
    },
    // weighted road height of all samples within ~100 m (smooth between switchbacks)
    roadField(x, z) {
      const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL); let sw = 0, sy = 0, best = 1e9, bi = -1;
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
        const arr = hash.get((cx + a) * 73856093 ^ (cz + b) * 19349663); if (!arr) continue;
        for (const i of arr) { const dx = xs[i] - x, dz = zs[i] - z, q = dx * dx + dz * dz; if (q < best) { best = q; bi = i; } const w = 1 / ((q + 16) * (q + 16)); sw += w; sy += w * ys[i]; }
      }
      if (bi < 0) return null;
      const h = hd[bi], side = (x - xs[bi]) * Math.sin(h) - (z - zs[bi]) * Math.cos(h);
      return { i: bi, dist: Math.sqrt(best), side, y: sy / sw };
    },
    // the closest sample of each separate stretch of road within r metres (switchback legs, a road
    // passing over or under itself, a second lap), nearest first
    nearParts(x, z, r) {
      const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), R = Math.ceil(r / CELL), r2 = r * r, c = [];
      for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) {
        const arr = hash.get((cx + a) * 73856093 ^ (cz + b) * 19349663); if (!arr) continue;
        for (const i of arr) { const q = (xs[i] - x) ** 2 + (zs[i] - z) ** 2; if (q < r2) c.push([q, i]); }
      }
      c.sort((p, q) => p[0] - q[0]); const out = [];
      for (const [q, i] of c) if (out.every(o => Math.abs(o.i - i) > 8)) out.push({ i, dist: Math.sqrt(q) });
      return out;
    },
    dAt: i => i * STEP - PRE,
    iAt: d => Math.round(idx(d)),
  };
  return path;

}

// Real course: centre line straight from map data (4 m samples), heights from the real terrain
export function buildRealPath(c, data, heightAt) {
  const L = data.length, { n, xs, zs, ys } = realLine(c, data, heightAt), hd = new Float32Array(n), wv = new Float32Array(n);
  for (let i = 0; i < n; i++) { const j = Math.min(n - 1, i + 1), q = Math.max(0, i - 1); hd[i] = Math.atan2(zs[j] - zs[q], xs[j] - xs[q]); }
  const wprof = c.waves || [[0, 0], [L / 1000, 0]];
  for (let i = 0; i < n; i++) wv[i] = interp(wprof, Math.max(0, Math.min(L / 1000, (i * STEP - PRE) / 1000)));
  const p = makeAPI(c, L, n, xs, zs, ys, hd, wv); p.real = data; return p;
}

// The road's line (with a straight run-up and run-out) and its height at every 4 m sample
export function realLine(c, data, heightAt) {
  const r = data.route, nPre = PRE / STEP, nPost = POST / STEP, m = r.length, n = nPre + m + nPost;
  const xs = new Float32Array(n), zs = new Float32Array(n);
  const dir = (i, j) => { const dx = r[j][0] - r[i][0], dz = r[j][1] - r[i][1], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; };
  const d0 = dir(0, 5), d1 = dir(m - 6, m - 1);
  for (let i = 0; i < n; i++) {
    let x, z;
    if (i < nPre) { const k = (nPre - i) * STEP; x = r[0][0] - d0[0] * k; z = r[0][1] - d0[1] * k; }
    else if (i < nPre + m) { x = r[i - nPre][0]; z = r[i - nPre][1]; }
    else { const k = (i - nPre - m + 1) * STEP; x = r[m - 1][0] + d1[0] * k; z = r[m - 1][1] + d1[1] * k; }
    xs[i] = x; zs[i] = z;
  }
  // gentle smoothing of the line itself so bends are flowing, never sudden
  for (let pass = 0; pass < 2; pass++) { const X = xs.slice(), Z = zs.slice(); for (let i = 2; i < n - 2; i++) { xs[i] = (X[i - 2] + X[i - 1] + X[i] + X[i + 1] + X[i + 2]) / 5; zs[i] = (Z[i - 2] + Z[i - 1] + Z[i] + Z[i + 1] + Z[i + 2]) / 5; } }
  const ys = new Float32Array(n);
  if (c.type === 'row') { ys.fill(data.water ?? 0); return { n, xs, zs, ys }; }
  // how tightly the road bends at each sample (radians per metre)
  const curv = new Float32Array(m);
  for (let k = 0; k < m; k++) { const i = k + nPre, a = Math.max(0, i - 3), b = Math.min(n - 1, i + 3); const h1 = Math.atan2(zs[a + 1] - zs[a], xs[a + 1] - xs[a]), h2 = Math.atan2(zs[b] - zs[b - 1], xs[b] - xs[b - 1]); let dh = h2 - h1; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); curv[k] = Math.abs(dh) / ((b - a - 1) * STEP); }
  // road heights: the terrain sampled exactly on the mapped road (not on the run-up/run-out, which leave the road)
  ys.set(roadProfile(c, bridgeHeights(data, r.map(q => heightAt(q[0], q[1])), heightAt), nPre, nPost, curv));
  matchCrossings(xs, zs, ys);
  return { n, xs, zs, ys };
}

// Where the route passes the same spot twice (a loop's start and finish, laps, a crossroads) give both
// passes the same height there, easing in over ~100 m, so neither road is buried in the other.
function matchCrossings(xs, zs, ys) {
  const n = xs.length, C = 8, H = new Map(), key = (i, j) => i * 92821 + j;
  for (let i = 0; i < n; i++) { const k = key(Math.floor(xs[i] / C), Math.floor(zs[i] / C)); (H.get(k) || H.set(k, []).get(k)).push(i); }
  for (let pass = 0; pass < 40; pass++) {
    const corr = new Float32Array(n), hit = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      // every other stretch of road whose surface overlaps this one (within 7 m): meet at their average height
      const ci = Math.floor(xs[i] / C), cj = Math.floor(zs[i] / C), cand = [];
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of H.get(key(ci + a, cj + b)) || []) {
        const q = (xs[j] - xs[i]) ** 2 + (zs[j] - zs[i]) ** 2; if (q >= 49 || Math.abs(j - i) * STEP < 3 * Math.sqrt(q) + 10 || Math.abs(ys[j] - ys[i]) >= 4) continue; cand.push([q, j]); // another leg (not this stretch's own neighbours) close enough that the roads overlap
      }
      if (!cand.length) continue;
      cand.sort((u, v) => u[0] - v[0]); const parts = [];
      for (const [, j] of cand) if (parts.every(k => Math.abs(k - j) > 8)) parts.push(j);
      corr[i] = parts.reduce((t, j) => t + ys[j], ys[i]) / (parts.length + 1) - ys[i]; hit[i] = 1;
    }
    if (!hit.some(Boolean)) return;
    let worst = 0; for (let i = 0; i < n; i++) if (hit[i]) worst = Math.max(worst, Math.abs(corr[i])); if (worst < 0.02) return;
    const out = new Float32Array(n), R = 30;
    for (let i = 0; i < n; i++) {
      // spread each correction smoothly along the road so it never makes a step between samples
      let sw = 0, sc = 0, sh = 0; for (let k = -R; k <= R; k++) { const j = i + k; if (j < 0 || j >= n || !hit[j]) continue; const w = Math.exp(-((k / (hit[i] ? 3 : 12)) ** 2)); sw += w; sc += w * corr[j]; }
      out[i] = sw > 1e-4 ? sc / sw * Math.min(1, sw) : 0;
    }
    for (let i = 0; i < n; i++) ys[i] += out[i];
  }
}

// On bridges the height data gives the river or ravine below, so carry the road level from one end of
// the bridge (OpenStreetMap) to the other instead.
export function bridgeHeights(data, raw, heightAt) {
  const r = data.route, B = data.osm?.bridges || [], out = raw.slice();
  const segDist = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1, t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / l2, 0, 1); return [Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t), t]; };
  for (const br of B) {
    const P = br.p; if (!P || P.length < 2 || /foot|path|steps|cycle|track|bridleway/.test(br.k || '')) continue;
    const cum = [0]; for (let k = 1; k < P.length; k++) cum.push(cum[k - 1] + Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]));
    const len = cum.at(-1); if (len < 8) continue;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of P) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const hits = [];
    for (let i = 0; i < r.length; i++) {
      const [x, z] = r[i]; if (x < x0 - 8 || x > x1 + 8 || z < z0 - 8 || z > z1 + 8) continue;
      let best = 1e9, s = 0; for (let k = 0; k < P.length - 1; k++) { const [d, t] = segDist(x, z, P[k], P[k + 1]); if (d < best) { best = d; s = cum[k] + t * (cum[k + 1] - cum[k]); } }
      if (best < 6) hits.push([i, s]);
    }
    if (hits.length * STEP < len * 0.5) continue; // a bridge crossing over or under our road, not ours
    const hA = heightAt(...P[0]), hB = heightAt(...P.at(-1));
    for (const [i, s] of hits) out[i] = hA + (hB - hA) * (s / len);
  }
  return out;
}

// Turn terrain heights sampled along the road into the road's real profile.
// Height data is a grid of the ground, so on hairpins, cuttings and bridges it reads the slope
// above or the valley below the road, giving false walls and dips. A median filter removes the
// spikes, a robust smoothing pass ignores what is left (so a bridge stays level over a valley),
// and a gradient cap (the steepest real ramp on that climb) irons out anything still impossible.
export function roadProfile(c, raw, nPre, nPost, curv = null) {
  const m = raw.length, PAD = 60;
  // pad both ends with the local slope so the filters don't bend the start and finish
  const slope = (a, b) => (raw[b] - raw[a]) / (b - a);
  const g0 = slope(0, Math.min(m - 1, 25)), g1 = slope(Math.max(0, m - 26), m - 1);
  const N = m + 2 * PAD, y = new Float64Array(N);
  for (let i = 0; i < N; i++) { const k = i - PAD; y[i] = k < 0 ? raw[0] + g0 * k : k >= m ? raw[m - 1] + g1 * (k - m + 1) : raw[k]; }
  // 1. median over 60 m
  const med = new Float64Array(N), win = [];
  for (let i = 0; i < N; i++) { win.length = 0; for (let j = -7; j <= 7; j++) win.push(y[Math.min(N - 1, Math.max(0, i + j))]); win.sort((a, b) => a - b); med[i] = win[7]; }
  // 2. robust gaussian smoothing (σ ≈ 50 m), down-weighting points far from the trend
  const S = 12, R = 36, ker = []; for (let j = -R; j <= R; j++) ker.push(Math.exp(-0.5 * (j / S) ** 2));
  let w = new Float64Array(N).fill(1), a = new Float64Array(N);
  for (let it = 0; it < 4; it++) {
    for (let i = 0; i < N; i++) { let sw = 0, sy = 0; for (let j = -R; j <= R; j++) { const q = Math.min(N - 1, Math.max(0, i + j)), k = ker[j + R] * w[q]; sw += k; sy += k * med[q]; } a[i] = sw > 1e-9 ? sy / sw : med[i]; }
    const res = Array.from(med, (v, i) => Math.abs(v - a[i])).sort((p, q) => p - q), sc = Math.max(res[N >> 1] * 6, 4);
    for (let i = 0; i < N; i++) { const u = (med[i] - a[i]) / sc; w[i] = Math.abs(u) < 1 ? (1 - u * u) ** 2 : 0; }
  }
  // 3. real roads level out in tight bends and hairpins and climb on the straights between them:
  // take the climbing out of the bends and put it back into the neighbouring straights
  if (curv) {
    const f = new Float64Array(N - 1), g = new Float64Array(N - 1);
    for (let i = 0; i < N - 1; i++) { const k = Math.min(m - 1, Math.max(0, i - PAD)), q = curv[k], s = Math.min(1, Math.max(0, (q - 0.02) / 0.06)); f[i] = 1 - 0.7 * s * s * (3 - 2 * s); g[i] = a[i + 1] - a[i]; }
    const sm = (arr, S = 16) => { const o = new Float64Array(arr.length), K = Math.ceil(S * 2.5); for (let i = 0; i < arr.length; i++) { let sw = 0, sv = 0; for (let j = -K; j <= K; j += S > 40 ? 2 : 1) { const q = i + j; if (q < 0 || q >= arr.length) continue; const w = Math.exp(-0.5 * (j / S) ** 2); sw += w; sv += w * arr[q]; } o[i] = sv / sw; } return o; };
    const A = sm(g), B = sm(Array.from(g, (v, i) => v * f[i]));
    const b2 = new Float64Array(N); b2[0] = a[0];
    for (let i = 0; i < N - 1; i++) b2[i + 1] = b2[i] + g[i] * f[i] * (Math.abs(B[i]) > 1e-6 ? Math.min(3, Math.max(0, A[i] / B[i])) : 1);
    // remove the slow drift this leaves so every point stays true to its real height overall
    const drift = sm(Array.from(b2, (v, i) => a[i] - v), 120);
    for (let i = 0; i < N; i++) a[i] = b2[i] + drift[i];
  }
  // 4. cap the gradient at the steepest real ramp, moving height between neighbours (keeps the total climb)
  const lim = (c.maxGrade || 0.15) * STEP;
  for (let it = 0; it < 8000; it++) {
    let bad = false;
    for (let i = 0; i < N - 1; i++) { const g = a[i + 1] - a[i]; if (Math.abs(g) > lim) { bad = true; const mid = (a[i] + a[i + 1]) / 2, s = Math.sign(g) * lim * 0.4995; a[i] = mid - s; a[i + 1] = mid + s; } }
    if (!bad) break;
  }
  // 5. course-specific corrections where the height data itself is wrong (see data.js)
  if (c.roadFix) for (const [km0, km1, h0] of c.roadFix) {
    const i0 = Math.max(0, Math.round(km0 * 1000 / STEP)) + PAD, i1 = Math.min(m - 1, Math.round(km1 * 1000 / STEP)) + PAD, h1 = a[i1];
    for (let i = 0; i <= i1; i++) if (i >= i0 || km0 <= 0) { const t = i < i0 ? 0 : (i - i0) / Math.max(1, i1 - i0), e = t * t * (3 - 2 * t); a[i] = h0 + (h1 - h0) * (0.5 * t + 0.5 * e); }
  }
  // run-up and run-out: level off smoothly instead of following the terrain off the end of the road
  const out = new Float32Array(nPre + m + nPost), s0 = (a[PAD + 6] - a[PAD]) / 6, s1 = (a[PAD + m - 1] - a[PAD + m - 7]) / 6, E = 12;
  for (let i = 0; i < out.length; i++) {
    const k = i - nPre;
    out[i] = k < 0 ? a[PAD] + s0 * E * (1 - Math.exp(k / E)) * -1 : k >= m ? a[PAD + m - 1] + s1 * E * (1 - Math.exp(-(k - m + 1) / E)) : a[PAD + k];
  }
  return out;
}
