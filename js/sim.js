// Physics, effort mapping, rivals, ghost and session recording
import { clamp, lerp, rng, hashStr } from './util.js';
import { RIVALS } from './data.js';

const G = 9.81, RHO = 1.2;

// ---- fitness estimates ----
export function estimateFTP(p) {
  const base = { beginner: 2.0, intermediate: 2.7, trained: 3.3, advanced: 3.9, elite: 4.7 }[p.level] ?? 2.7;
  const sexF = p.sex === 'female' ? 0.86 : 1, age = Math.max(0, p.age - 35) * 0.005;
  return Math.round(base * sexF * (1 - age) * p.weight);
}
export function estimateRowFTP(p) {
  // rowing threshold watts tend to sit ~85% of cycling FTP for non-specialists
  return Math.round(estimateFTP(p) * (p.level === 'elite' ? 0.95 : 0.85) * (p.height ? clamp(p.height / 178, 0.85, 1.15) : 1));
}
export function maxHR(p) { return p.maxHR || Math.round(208 - 0.7 * p.age); }
export function hrZones(p) { const mx = maxHR(p), rest = p.restHR || 60, r = mx - rest; return [0.5, 0.6, 0.7, 0.8, 0.9, 1].map(f => Math.round(rest + r * f)); } // Karvonen
export function zoneOf(hr, p) { const z = hrZones(p); for (let i = 1; i < z.length; i++) if (hr < z[i]) return i; return 5; }
export function powerZone(pct) { return pct < 0.55 ? 1 : pct < 0.75 ? 2 : pct < 0.9 ? 3 : pct < 1.05 ? 4 : pct < 1.2 ? 5 : 6; }
export const ZONE_COLORS = ['#8a8f98', '#8a8f98', '#3aa0ff', '#2ec27e', '#f6c343', '#ff8a3d', '#ff4d4d'];
export const ZONE_NAMES = ['', 'Recovery', 'Endurance', 'Tempo', 'Threshold', 'VO2 max', 'Anaerobic'];

// target power: threshold × difficulty, trimmed when heart rate runs above the cap
export function targetPower(threshold, difficulty, hr, profile) {
  const cap = hrZones(profile)[4];
  const hrTrim = hr > 0 ? clamp(1 - Math.max(0, hr - cap) / 80, 0.85, 1) : 1;
  return Math.round(threshold * difficulty * hrTrim);
}

// ---- physics ----
export function bikeStep(st, P, grade, dt, o) {
  const m = o.mass + 8.5, th = Math.atan(grade), v = Math.max(st.v, 0.5);
  const cda = 0.32 * (st.draft ? 0.68 : 1), crr = o.crr ?? 0.0045;
  const F = m * G * Math.sin(th) + crr * m * G * Math.cos(th) + 0.5 * RHO * cda * st.v * st.v;
  const a = (P * 0.976 / v - F) / (m + 1.4);
  st.v = Math.max(0, st.v + a * dt);
  if (st.v < 0.05 && P < 5) st.v = 0;
}
// Concept2 relationship P = 2.8 v^3, waves add drag
export function rowStep(st, P, wave, dt) {
  const target = Math.cbrt(Math.max(0, P) / (2.8 * (1 + wave * 0.9)));
  st.v += (target - st.v) * (1 - Math.exp(-dt / 1.6));
}
export function rowPaceFromV(v) { return v > 0.1 ? 500 / v : 0; } // s per 500 m

// calories (kcal)
export function kcalFor(P, dt, machine) {
  return machine === 'row' ? ((4 * P * 0.8604 + 300) / 3600) * dt : (P * dt / 1000) / 0.24 / 4.184;
}

// ---- rivals ----
export function makeRivals(n, target, course, seed = 1) {
  const r = rng(hashStr(course.id) + seed), list = [];
  const pool = [...RIVALS].sort(() => r() - 0.5);
  for (let i = 0; i < n; i++) {
    const [name, cc, color] = pool[i % pool.length];
    const f = lerp(0.8, 0.97, n === 1 ? 0.5 : i / (n - 1));
    list.push({ name, cc, color, factor: f * (0.98 + r() * 0.04), d: 0, v: 0, power: 0, off: course.type === 'row' ? (course.lanes ? [-1, 1, -2, 2, -3, 3, 0][i] * 13.5 : (i % 2 ? 1 : -1) * Math.min(14, 6 + 4 * (i >> 1))) : ((i % 3) - 1) * 1.2 + (i % 2 ? 0.4 : -0.4), lateral: 0, cad: 85, phase: r() * 6, finish: null });
  }
  return list;
}
// course "hardness" makes rivals push harder too (climbs/waves)
export function hardness(path, d) { return path.c.type === 'row' ? path.wave(d) : clamp(path.grade(d) / 0.08, -0.5, 1.4); }

// ---- session analysis ----
export function bestAvg(arr, win) {
  if (arr.length < win) return 0; let s = 0, best = 0;
  for (let i = 0; i < arr.length; i++) { s += arr[i]; if (i >= win) s -= arr[i - win]; if (i >= win - 1) best = Math.max(best, s / win); }
  return Math.round(best);
}
export function normPower(arr) {
  if (arr.length < 30) return Math.round(arr.reduce((a, b) => a + b, 0) / Math.max(1, arr.length));
  let s = 0, n = 0, roll = 0; const q = [];
  for (const p of arr) { q.push(p); roll += p; if (q.length > 30) roll -= q.shift(); if (q.length === 30) { s += (roll / 30) ** 4; n++; } }
  return Math.round((s / n) ** 0.25);
}
export function analyse(rec, profile, threshold) {
  const P = rec.map(r => r.p), H = rec.map(r => r.hr).filter(h => h > 0);
  const dur = rec.length, avgP = P.reduce((a, b) => a + b, 0) / Math.max(1, dur), np = normPower(P);
  const IF = threshold ? np / threshold : 0, tss = threshold ? (dur * np * IF) / (threshold * 3600) * 100 : 0;
  const zones = [0, 0, 0, 0, 0, 0];
  for (const h of H) zones[zoneOf(h, profile) - 1]++;
  const pz = [0, 0, 0, 0, 0, 0]; for (const p of P) pz[powerZone(threshold ? p / threshold : 0) - 1]++;
  let climb = 0; for (let i = 1; i < rec.length; i++) { const dy = rec[i].e - rec[i - 1].e; if (dy > 0) climb += dy; }
  return {
    avgP: Math.round(avgP), np, maxP: Math.max(0, ...P), IF: +IF.toFixed(2), tss: Math.round(tss),
    avgHR: H.length ? Math.round(H.reduce((a, b) => a + b, 0) / H.length) : 0, maxHR: H.length ? Math.max(...H) : 0,
    best: { 5: bestAvg(P, 5), 60: bestAvg(P, 60), 300: bestAvg(P, 300), 1200: bestAvg(P, 1200), 3600: bestAvg(P, 3600) },
    hrZones: zones, pZones: pz, climb: Math.round(climb),
    avgCad: Math.round(rec.reduce((a, r) => a + r.c, 0) / Math.max(1, dur)),
  };
}
