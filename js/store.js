// Save data (Claude artifact database when available, localStorage as a cache) and unit formatting
import { fmtTime } from './util.js';
const KEY = 'velorow.save.v1';

export function defaultSave() {
  return {
    v: 1, savedAt: 0,
    profile: { name: 'Rider', sex: 'male', age: 30, weight: 75, height: 178, level: 'intermediate', restHR: 60, maxHR: 0, ftp: 0, rowFtp: 0, ftpManual: false, rowManual: false },
    settings: { speed: 'kmh', dist: 'km', weight: 'kg', energy: 'kcal', elev: 'm', rowPace: '500', quality: 'high', camera: 'chase', difficulty: 50, smoothing: 3, erg: true, ghost: true, rivals: 5, hud: { hr: 1, power: 1, cad: 1, speed: 1, dist: 1, time: 1, kcal: 1, grade: 1, target: 1, wkg: 0, np: 0, avgp: 0 } },
    custom: { jersey: '#c8102e', pattern: 'Sash', shorts: '#111111', helmet: '#ffffff', frame: '#1b1b1d', finish: 'Gloss', wheels: 'Deep carbon', tape: '#111111', hull: '#f4f4f0', deck: '#1b1b1d', blade: '#1c3f94', bladeStyle: 'Tipped', skin: '#e0ac85' },
    history: [], prs: {}, prCount: 0, tests: [], bests: {}, ftpLog: [], xp: 0, plan: null, onboarded: false,
    totals: { dist: 0, time: 0, kcal: 0, climb: 0, sessions: 0 },
  };
}

export const S = { data: defaultSave(), db: null, uid: null, listeners: [] };
function merge(base, add) { for (const k in add) { if (add[k] && typeof add[k] === 'object' && !Array.isArray(add[k]) && base[k] && typeof base[k] === 'object') merge(base[k], add[k]); else base[k] = add[k]; } return base; }

export function loadLocal() {
  try { const raw = localStorage.getItem(KEY); if (raw) S.data = merge(defaultSave(), JSON.parse(raw)); } catch { }
  return S.data;
}
export async function connectDB(onLoaded) {
  try {
    const [db, user] = await Promise.all([window.claude?.use?.('db'), window.claude?.use?.('user')]);
    if (!db || !user) return;
    const id = await user.id(); if (!id) return;
    S.db = db; S.uid = id;
    const snap = await db.doc(`data/users/${id}/save`).get();
    if (snap.exists) { const remote = snap.data(); if ((remote.savedAt || 0) > (S.data.savedAt || 0)) { S.data = merge(defaultSave(), JSON.parse(JSON.stringify(remote))); onLoaded?.(); } }
  } catch (e) { console.warn('db unavailable', e); }
}
let timer = null;
export function save(now = false) {
  S.data.savedAt = Date.now();
  try { localStorage.setItem(KEY, JSON.stringify(S.data)); } catch { }
  clearTimeout(timer);
  const push = () => { if (S.db && S.uid) S.db.doc(`data/users/${S.uid}/save`).set(JSON.parse(JSON.stringify(S.data))).catch(e => console.warn('save failed', e)); };
  if (now) push(); else timer = setTimeout(push, 2500);
}

// ---- units ----
const st = () => S.data.settings;
export const U = {
  speed(ms) { return st().speed === 'mph' ? [(ms * 2.23694).toFixed(1), 'mph'] : [(ms * 3.6).toFixed(1), 'km/h']; },
  dist(m, dp) { if (st().dist === 'mi') { const v = m / 1609.34; return [v.toFixed(dp ?? (v < 10 ? 2 : 1)), 'mi']; } const v = m / 1000; return [v.toFixed(dp ?? (v < 10 ? 2 : 1)), 'km']; },
  shortDist(m) { return st().dist === 'mi' ? [Math.round(m * 1.09361), 'yd'] : [Math.round(m), 'm']; },
  elev(m) { return st().elev === 'ft' ? [Math.round(m * 3.28084), 'ft'] : [Math.round(m), 'm']; },
  energy(kcal) { return st().energy === 'kj' ? [Math.round(kcal * 4.184), 'kJ'] : [Math.round(kcal), 'kcal']; },
  weight(kg) { return st().weight === 'lb' ? [(kg * 2.20462).toFixed(1), 'lb'] : [(+kg).toFixed(1), 'kg']; },
  pace(v) { // rowing split
    if (v < 0.2) return ['–:––', st().rowPace === '500' ? '/500m' : '/km'];
    return st().rowPace === '500' ? [fmtTime(500 / v, true), '/500m'] : [fmtTime(1000 / v), '/km'];
  },
  s(pair) { return pair.join(' '); },
};
