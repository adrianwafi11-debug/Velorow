// VeloRow — app shell, menus, ride runtime
import { World } from './world.js';
import { buildPath, buildRealPath, roadProfile } from './path.js';
import { loadAssets } from './assets.js';
import { loadCourseData, fixTerrain } from './real.js';
import { makeCyclist, makeRower } from './avatars.js';
import { Devices } from './ble.js';
import { buildStandalone, importBundledSave } from './standalone.js';
import { S, loadLocal, connectDB, save, defaultSave, U } from './store.js';
import { COURSES, WORKOUTS, TESTS, ACHIEVEMENTS, CHALLENGE_POOL, CUSTOM, RIVALS, streak } from './data.js';
import * as SIM from './sim.js';
import { PLANS, workoutOf, newPlan, ensurePlan, setTarget, planStatus, completeSession, goalOf, goalRange, parseGoal } from './plans.js';
import { clamp, lerp, esc, fmtTime, todayStr, weekStart, hashStr } from './util.js';

const $ = id => document.getElementById(id);
const boot = (msg, pct) => { $('bootMsg').textContent = msg; $('bootBar').style.width = pct + '%'; };
boot('Building the world…', 40);

await importBundledSave('velorow.save.v1');
loadLocal();
const D = () => S.data;
const world = new World($('gl'));
// phones and tablets start on low graphics (they can raise it in Settings)
const MOBILE = matchMedia('(pointer:coarse)').matches || /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
if (!D().settings.qualityLocked && !D().settings.qInit) { D().settings.qInit = true; if (MOBILE) D().settings.quality = 'low'; save(); }
world.setQuality(D().settings.quality);
const dev = new Devices();
let screen = 'home', R = null, A = null, sel = null, filt = 'all';

// ---------------- helpers ----------------
const ftp = () => D().profile.ftp || SIM.estimateFTP(D().profile);
const rowFtp = () => D().profile.rowFtp || SIM.estimateRowFTP(D().profile);
const thr = kind => kind === 'row' ? rowFtp() : ftp();
const level = () => Math.floor((1 + Math.sqrt(1 + D().xp / 75)) / 2);
const xpFor = L => 300 * L * (L - 1);
const unlocked = c => c.level <= level();
const machine = () => dev.rower ? 'row' : dev.trainer ? 'bike' : (D().settings.machine || 'bike');
const course = id => COURSES.find(c => c.id === id);
const gain = c => { if (c.type === 'row') return 0; let g = 0; const p = c.profile; for (let i = 1; i < p.length; i++) g += Math.max(0, p[i][1] - p[i - 1][1]); return g; };
const waveName = w => w < 0.15 ? 'Flat' : w < 0.35 ? 'Light chop' : w < 0.6 ? 'Choppy' : w < 0.8 ? 'Rough' : 'Storm';
const avgGrade = c => c.type === 'row' ? 0 : (c.profile.at(-1)[1] - c.profile[0][1]) / (c.dist * 1000);
const fmtU = p => `${p[0]} ${p[1]}`;
function toast(t, ms = 2600) { const m = $('msg'); m.textContent = t; m.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => m.classList.remove('on'), ms); }
function modal(html, onMount) { $('mbox').innerHTML = html; $('modal').classList.add('on'); onMount?.($('mbox')); }
function closeModal() { $('modal').classList.remove('on'); }
$('modal').addEventListener('click', e => { if (e.target.id === 'modal' && !R?.finished) closeModal(); });

function avatarFor(kind, cu, ghost) { return kind === 'row' ? makeRower(cu, ghost) : makeCyclist(cu, ghost); }
function rivalCustom(color, i) { const hex = '#' + color.toString(16).padStart(6, '0'); return { ...defaultSave().custom, jersey: hex, pattern: CUSTOM.pattern[i % 4], frame: CUSTOM.frame[(i * 3) % CUSTOM.frame.length], helmet: i % 2 ? '#ffffff' : '#111111', hull: CUSTOM.hull[i % CUSTOM.hull.length], blade: hex, skin: CUSTOM.skin[(i * 2 + 1) % 6], wheels: CUSTOM.wheels[i % 3] }; }

// ---------------- icons ----------------
const IC = {
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  courses: '<path d="M3 18l5-8 4 5 3-4 6 7z"/><circle cx="17" cy="6" r="2"/>',
  train: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4M7 13h3M7 17h3M13 13h4"/>',
  progress: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4"/>',
  stats: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  garage: '<path d="M12 3l3 4h4l-2 5 2 5h-4l-3 4-3-4H5l2-5-2-5h4z"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
};
const icon = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${IC[k]}</svg>`;
const NAV = [['home', 'Home'], ['courses', 'Courses'], ['train', 'Train'], ['progress', 'Goals'], ['stats', 'Stats'], ['garage', 'Garage'], ['settings', 'Settings']];
function renderNav() { $('nav').innerHTML = NAV.map(([k, l]) => `<button data-nav="${k}" class="${screen === k ? 'on' : ''}" aria-label="${l}">${icon(k)}<span>${l}</span></button>`).join(''); }
$('nav').addEventListener('click', e => { const b = e.target.closest('[data-nav]'); if (b) go(b.dataset.nav); });

function renderTop() {
  const L = level(), a = xpFor(L), b = xpFor(L + 1), pct = clamp((D().xp - a) / (b - a) * 100, 0, 100);
  $('lvl').innerHTML = `<span class="badge">${L}</span><span>Level ${L}<div class="xp"><i style="width:${pct}%"></i></div></span>`;
  const st = dev.status(), m = machine();
  $('devPills').innerHTML = [
    st.trainer ? `<span class="pill ok"><i></i>${esc(st.trainer)}${st.controllable ? ' · smart' : ''}</span>` : '',
    st.rower ? `<span class="pill ok"><i></i>${esc(st.rower)}</span>` : '',
    st.hr ? `<span class="pill ok"><i></i>${esc(st.hr)}</span>` : '',
    !st.trainer && !st.rower ? `<button class="pill" data-go="settings#devices"><i></i>Simulator · ${m === 'row' ? 'rower' : 'bike'}</button>` : '',
  ].join('');
}
$('devPills').addEventListener('click', e => { if (e.target.closest('[data-go]')) { go('settings'); setTimeout(() => $('devices')?.scrollIntoView(), 50); } });

// ---------------- course loading (real map data is fetched once, then cached) ----------------
const RC = {}; let loadTok = 0;
function showLoad(msg, p = 0.1) { $('boot').classList.remove('gone'); $('bootMsg').textContent = msg; $('bootBar').style.width = Math.round(10 + p * 90) + '%'; }
function hideLoad() { $('boot').classList.add('gone'); }
async function pathFor(c) {
  if (!c.data) return buildPath(c);
  if (!RC[c.id]) { showLoad(`Loading ${c.name}: real terrain and aerial photos…`); RC[c.id] = await loadCourseData(c.id, p => showLoad(`Loading ${c.name}: real terrain and aerial photos…`, p)); }
  showLoad(`Building ${c.name}…`, 1);
  await new Promise(r => setTimeout(r, 30));
  const rc = RC[c.id]; if (c.roadFix && !rc.fixed) { rc.heightAt = fixTerrain(rc, c, roadProfile); rc.fixed = true; }
  const p = buildRealPath(c, rc.data, rc.heightAt); p.rc = rc; return p;
}

// ---------------- attract mode (menus) ----------------
async function attract(c, opts = {}) {
  const tok = ++loadTok;
  let path; try { path = await pathFor(c); } catch (e) { console.error(e); hideLoad(); toast('Could not load ' + c.name); return; }
  if (tok !== loadTok) return;
  world.load(path); hideLoad();
  const cu = D().custom, kind = c.type, n = opts.solo ? 0 : 3;
  const me = { avatar: avatarFor(kind, cu), d: opts.d ?? 120, off: kind === 'row' ? 0 : 0.6, v: opts.solo ? 0 : kind === 'row' ? 4.2 : 7.5, cad: opts.solo ? 0 : kind === 'row' ? 24 : 88, power: 200 };
  const riv = [...Array(n)].map((_, i) => ({ avatar: avatarFor(kind, rivalCustom(RIVALS[i][2], i)), d: me.d - 6 - i * 5, off: kind === 'row' ? (i % 2 ? 1 : -1) * (c.lanes ? 13.5 * (1 + (i >> 1)) : 7 + 5 * i) : ((i % 3) - 1) * 1.3, v: me.v, cad: me.cad, power: 200 }));
  A = { c, path, me, list: [me, ...riv], solo: opts.solo };
  world.setActors(A.list); world.camMode = path.real && !opts.solo ? 'chase' : 'orbit'; world.camInit = false;
}
function menuOffset(on) {
  const cam = world.camera, w = innerWidth, h = innerHeight;
  if (on && w > 700) { const pw = $('panel').getBoundingClientRect().right; const shift = Math.min(w * 0.3, pw * 0.5); cam.setViewOffset(w, h, -shift, 0, w, h); } else cam.clearViewOffset();
}
function stepAttract(dt) {
  for (const a of A.list) { a.d += a.v * dt; }
  if (A.me.d > A.path.L - 50) { const back = A.me.d - 120; for (const a of A.list) a.d -= back; if (world.R) world.updateReal({ d: A.me.d }, true); else world.rebuild(A.me.d, true); }
  const g = screen === 'garage';
  world.update(dt, { d: A.me.d, off: A.me.off, orbitR: g ? (A.c.type === 'row' ? 6 : 3.6) : A.c.type === 'row' ? 14 : 8, orbitY: g ? 1.4 : 3, lookY: g ? 0.8 : 1, orbitA: g ? 0 : 1 });
}

// ---------------- screens ----------------
function go(s) {
  screen = s; renderNav(); renderTop();
  const P = $('panel'); P.className = ['stats', 'courses', 'train', 'progress'].includes(s) ? 'wide' : s === 'garage' ? 'min' : '';
  ({ home, courses, train, progress, stats, garage, settings })[s](P);
  P.scrollTop = 0; menuOffset(true);
  if (s === 'garage') { const want = D().garageKind || 'bike'; if (!A || A.c.type !== want || !A.solo) attract(course(want === 'row' ? 'rotsee' : 'richmond'), { solo: true, d: 150 }); }
  else if (A?.solo) attract(course(sel?.id || featured().id));
}
function featured() { const last = D().history[0]; return course(last?.course) || course(machine() === 'row' ? 'bled' : 'alpe'); }

function home(P) {
  const h = D().history, m = machine(), ps = planState();
  const wk = weekTotals();
  P.innerHTML = `<div class="hero"><p class="k">${new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
    <h1>Ride the Alps.<br>Row the Thames.</h1>
    <p>Connect your Wattbike or rowing machine and race 20 real courses, rebuilt from maps and aerial photos. Any machine can take any course: ride a bike and you'll row the Boat Race in a single scull.</p></div>
    <div class="row" style="margin:16px 0 8px">
      <button class="btn pri" data-act="courses">Choose a course</button>
      <button class="btn" data-act="quick">Quick ride</button>
      <button class="btn" data-act="train">Workouts</button>
    </div>
    <h2 class="sec">Your machine</h2>
    <div class="row"><div class="seg" id="mSeg"><button data-m="bike" class="${m === 'bike' ? 'on' : ''}">Wattbike / bike</button><button data-m="row" class="${m === 'row' ? 'on' : ''}">Rowing machine</button></div>
      <button class="btn sm" data-act="connect">${dev.trainer || dev.rower ? 'Devices' : 'Connect Bluetooth'}</button></div>
    <p class="note">Target power: <b>${thr(m)} W</b> threshold on the ${m === 'row' ? 'rower' : 'bike'}${D().profile.ftp || D().profile.rowFtp ? '' : ' (estimated from your profile — take a test for an exact figure)'}.</p>
    ${ps ? `<h2 class="sec">${ps.next ? 'Up next' : 'Plan complete'} · ${esc(ps.def.name)}</h2>${goalBar(ps)}${ps.next ? sessionRow(ps.next, true) : '<button class="btn sm" data-act="train">See your result</button>'}` : `<h2 class="sec">Training plans</h2><p class="sub" style="margin-top:0">Pick a plan for structured weeks: base strength, fat loss, FTP, climbing, 2K rowing and more.</p><button class="btn sm" data-act="train">Browse plans</button>`}
    <h2 class="sec">This week</h2>
    <div class="grid g3">
      <div class="stat"><b>${fmtU(U.dist(wk.dist, 1))}</b><span>distance</span></div>
      <div class="stat"><b>${fmtTime(wk.time)}</b><span>time</span></div>
      <div class="stat"><b>${fmtU(U.energy(wk.kcal))}</b><span>burned</span></div>
      <div class="stat"><b>${streak(D())}</b><span>day streak</span></div>
    </div>
    ${h[0] ? `<h2 class="sec">Last session</h2><button class="card" data-sess="${h[0].id}"><h3>${esc(h[0].name)}</h3><p>${h[0].date} · ${fmtTime(h[0].dur)} · ${h[0].avgP} W avg · ${fmtU(U.energy(h[0].kcal))}${h[0].pr ? ' · new record' : ''}</p></button>` : ''}`;
  P.onclick = e => {
    const a = e.target.closest('[data-act]')?.dataset.act, mm = e.target.closest('[data-m]')?.dataset.m, ss = e.target.closest('[data-sess]')?.dataset.sess, ps = e.target.closest('[data-plansess]');
    if (mm) { D().settings.machine = mm; save(); home(P); renderTop(); }
    if (a === 'courses' || a === 'train') go(a);
    if (a === 'connect') { go('settings'); setTimeout(() => $('devices')?.scrollIntoView(), 50); }
    if (a === 'quick') preRide({ course: featured(), mode: 'course' });
    if (ss) sessionDetail(D().history.find(x => x.id === ss));
    if (ps) launchPlanSession(JSON.parse(ps.dataset.plansess));
  };
}

function profileSVG(c, w = 520, h = 90) {
  const path = c.type === 'row' ? c.waves : c.profile; const n = 120, pts = [];
  const L = c.dist; let lo = Infinity, hi = -Infinity; const vals = [];
  for (let i = 0; i <= n; i++) { const km = i / n * L; let v = path[0][1]; for (let k = 1; k < path.length; k++) if (km <= path[k][0]) { const t = (km - path[k - 1][0]) / (path[k][0] - path[k - 1][0]); v = path[k - 1][1] + (path[k][1] - path[k - 1][1]) * t; break; } else v = path[k][1]; vals.push(v); lo = Math.min(lo, v); hi = Math.max(hi, v); }
  if (c.type === 'row') { lo = 0; hi = 1; } else if (hi - lo < 40) { hi = lo + 40; }
  vals.forEach((v, i) => pts.push(`${(i / n * w).toFixed(1)},${(h - 6 - (v - lo) / (hi - lo) * (h - 14)).toFixed(1)}`));
  const col = c.type === 'row' ? 'var(--acc2)' : 'var(--acc)';
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" class="chart" style="height:${h}px"><polygon points="0,${h} ${pts.join(' ')} ${w},${h}" fill="${col}" opacity=".25"/><polyline points="${pts.join(' ')}" fill="none" stroke="${col}" stroke-width="2"/></svg>`;
}
function courseCard(c) {
  const lock = !unlocked(c), pr = D().prs[c.id], col = c.type === 'row' ? 'var(--acc2)' : 'var(--acc)';
  const stat = c.type === 'row' ? waveName(Math.max(...c.waves.map(w => w[1]))) + ' water' : `${fmtU(U.elev(gain(c)))} up · ${(avgGrade(c) * 100).toFixed(1)}%`;
  return `<button class="card ${lock ? 'lock' : ''}" data-c="${c.id}">${c.data ? `<img class="thumb" src="./courses/${c.id}/ov.jpg" alt="">` : `<div class="stripe" style="background:${col}"></div>`}<span class="tag">${lock ? 'Level ' + c.level : c.data ? 'Real map' : c.real ? (c.type === 'row' ? 'Rowing' : 'Cycling') : 'Original'}</span>
    <h3>${esc(c.name)}</h3><p>${esc(c.region)}</p><p style="color:var(--ink);margin-top:8px">${fmtU(U.dist(c.dist * 1000))} · ${stat}</p>${pr ? `<p>Record ${fmtTime(pr.time)}</p>` : ''}</button>`;
}
function courses(P) {
  const list = COURSES.filter(c => filt === 'all' || (filt === 'bike' && c.type === 'bike') || (filt === 'row' && c.type === 'row') || (filt === 'real' && c.real) || (filt === 'orig' && !c.real));
  P.innerHTML = `<h1 style="font-size:40px">Courses</h1><p class="sub">${COURSES.length} real courses, rebuilt from map data with the real roads, rivers, hills and aerial photos. Ride a rowing course on the bike or row a cycling course: you'll appear as the course's athlete.</p>
    <div class="seg tabs" id="cf">${[['all', 'All'], ['bike', 'Cycling'], ['row', 'Rowing']].map(([k, l]) => `<button data-f="${k}" class="${filt === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="grid">${list.map(courseCard).join('')}</div>`;
  P.onclick = e => { const f = e.target.closest('[data-f]'); if (f) { filt = f.dataset.f; courses(P); return; } const b = e.target.closest('[data-c]'); if (b) courseDetail(course(b.dataset.c)); };
}
function courseDetail(c) {
  sel = c; attract(c);
  const P = $('panel'); P.className = ''; requestAnimationFrame(() => menuOffset(true)); const lock = !unlocked(c), pr = D().prs[c.id], m = machine();
  const hist = D().history.filter(h => h.course === c.id).slice(0, 5);
  P.innerHTML = `<button class="btn sm" data-back>← All courses</button>
    ${c.data ? `<img class="hero-img" src="./courses/${c.id}/ov.jpg" alt="Aerial photo of ${esc(c.name)}">` : ''}
    <p class="k" style="margin-top:16px">${esc(c.region)}</p><h1 style="font-size:40px">${esc(c.name)}</h1><p class="sub">${esc(c.blurb)}${c.data ? ' Built from real map data: the real road, the real hills and aerial photos of the place.' : ''}</p>
    ${profileSVG(c)}
    <div class="grid g3" style="margin:12px 0">
      <div class="stat"><b>${fmtU(U.dist(c.dist * 1000))}</b><span>distance</span></div>
      ${c.type === 'row' ? `<div class="stat"><b>${waveName(Math.max(...c.waves.map(w => w[1])))}</b><span>roughest water</span></div><div class="stat"><b>${c.lanes ? 'Lanes' : 'Open'}</b><span>${c.lanes ? 'buoyed regatta course' : 'river / open water'}</span></div>`
      : `<div class="stat"><b>${fmtU(U.elev(gain(c)))}</b><span>climbing</span></div><div class="stat"><b>${(avgGrade(c) * 100).toFixed(1)}%</b><span>average grade</span></div>`}
      <div class="stat"><b>${pr ? fmtTime(pr.time) : '—'}</b><span>personal record</span></div>
    </div>
    ${m !== c.type ? `<p class="note">You're on the ${m === 'row' ? 'rower' : 'bike'}: you'll ${c.type === 'row' ? 'row this in a single scull' : 'ride this as a cyclist'}. Your effort is scaled by your two thresholds so it feels the same.</p>` : ''}
    ${lock ? `<p class="note">Reach level ${c.level} to unlock. You're level ${level()}: every session earns XP.</p>` : `
    <h2 class="sec">Difficulty</h2><div class="seg" id="dif">${[['Easy', 0.62], ['Steady', 0.75], ['Hard', 0.88], ['Race', 1]].map(([l, v]) => `<button data-d="${v}" class="${(D().settings.lastDif || 0.75) == v ? 'on' : ''}">${l}</button>`).join('')}</div>
    <p class="sub" id="difTxt"></p>
    <div class="row"><button class="btn pri" data-start>Start ${c.type === 'row' ? 'row' : 'ride'}</button>${pr && D().settings.ghost ? '<span class="k">Your record ghost will race you</span>' : ''}</div>`}
    ${hist.length ? `<h2 class="sec">Your attempts</h2><table><tr><th>Date</th><th>Time</th><th>Avg W</th><th>Place</th></tr>${hist.map(h => `<tr><td>${h.date}</td><td>${h.finished ? fmtTime(h.dur) : 'DNF'}</td><td>${h.avgP}</td><td>${h.pos ? h.pos + '/' + h.of : '—'}</td></tr>`).join('')}</table>` : ''}`;
  const dt = () => { const v = +(D().settings.lastDif || 0.75); const tp = Math.round(thr(m) * v); $('difTxt') && ($('difTxt').textContent = `Target ${tp} W on your ${m === 'row' ? 'rower' : 'bike'}. Rivals ride at 80–97% of your target and push harder on ${c.type === 'row' ? 'rough water' : 'climbs'}.`); };
  dt();
  P.onclick = e => {
    if (e.target.closest('[data-back]')) { go('courses'); return; }
    const d = e.target.closest('[data-d]'); if (d) { D().settings.lastDif = +d.dataset.d; save(); P.querySelectorAll('#dif button').forEach(b => b.classList.toggle('on', b === d)); dt(); }
    if (e.target.closest('[data-start]')) preRide({ course: c, mode: 'course', difficulty: +(D().settings.lastDif || 0.75) });
  };
}

// ---------- training: plans + workouts ----------
function itemInfo(it) {
  const [k, a] = it;
  if (k === 'course') { const c = course(a); return { name: c.name, sub: `${c.type === 'row' ? 'Row' : 'Ride'} · ${fmtU(U.dist(c.dist * 1000))}`, kind: 'course' }; }
  if (k === 'test') { const t = TESTS.find(x => x.id === a); return { name: t.name, sub: 'Fitness test · ' + t.dur, kind: 'test' }; }
  const w = workoutOf(it); const mins = Math.round(w.steps.reduce((s, x) => s + x[0], 0) / 60); return { name: w.name, sub: `${w.kind} · ${mins} min · ${w.desc}`, kind: 'workout' };
}
function planState() { const p = ensurePlan(D(), machine()); return p && { p, ...planStatus(p, D()) }; }
function goalBar(ps) {
  const { p, g } = ps, est = !g.total && !Object.keys(p.done).length;
  return `<div class="goal"><div class="row"><span><b>${g.fmt(p.from)}</b>start${est ? ' (estimate)' : ''}</span><span><b>${g.fmt(ps.now)}</b>now</span><span><b>${g.fmt(p.target)}</b>target</span></div><div class="prog" role="progressbar" aria-label="Progress to goal" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(ps.frac * 100)}"><i style="width:${ps.frac * 100}%"></i></div><p>${esc(g.label)}${ps.hit ? ' · target reached!' : ps.check ? ` · ${ps.check.tag === 'Goal day' ? 'goal day' : 'next test'} in week ${ps.check.w}` : ''}</p></div>`;
}
function sessionRow(s, big) { const inf = itemInfo(s.it), done = D().plan?.done?.[`${s.w}-${s.i}`]; return `<div class="sess ${done ? 'done' : ''}"><span class="dot">${done ? '✓' : ''}</span><div class="t"><b>${s.tag ? `${s.tag}: ` : ''}${esc(inf.name)}</b><span>Week ${s.w} · ${esc(inf.sub)}</span></div><button class="btn sm ${big ? 'pri' : ''}" data-plansess='${JSON.stringify({ w: s.w, i: s.i, it: s.it })}'>${done ? 'Again' : 'Start'}</button></div>`; }
function launchPlanSession(s) {
  const [k, a, pace] = s.it, ref = { w: s.w, i: s.i };
  // courses in a plan are open whatever the rider's level, so a plan never gets stuck
  if (k === 'course') preRide({ course: course(a), mode: 'course', difficulty: pace || 0.8, planRef: ref });
  else if (k === 'test') startTest(a, ref);
  else pickWorkoutCourse(workoutOf(s.it), ref);
}
// choose the target, for a new plan or the current one
function goalDialog(p, isNew, done) {
  const def = PLANS.find(x => x.id === p.id), g = goalOf(def), { s, r } = goalRange(p, D());
  const lo = g.fmt(r[0]), hi = g.fmt(r[1]), val = v => g.time ? fmtTime(v) : Math.round(v);
  modal(`<h2>${isNew ? 'Set your goal' : 'Change your goal'}</h2><p class="sub">${esc(def.name)} · ${def.weeks} weeks</p>
    ${g.total ? '' : `<p>Starting point: <b>${g.fmt(p.from)}</b></p>`}
    <div class="field"><label for="gt">${esc(g.label)} (${g.unit})</label><input id="gt" ${g.time ? '' : 'inputmode="numeric"'} value="${val(p.target)}"></div>
    <p class="note">Suggested: <b>${g.fmt(s)}</b>${g.total ? '' : `, a realistic gain for your level in ${def.weeks} weeks`}. You can pick anything from ${lo} to ${hi}.${isNew && !g.total ? ' If your starting point is an estimate, the test in week 1 replaces it, and the suggested target moves with it.' : ''}</p>
    ${isNew && def.machine && def.machine !== machine() ? `<p class="note">This plan is for the ${def.machine === 'row' ? 'rowing machine' : 'bike'}. ${dev.trainer || dev.rower ? 'Connect it before you start.' : 'Your machine will be switched to it.'}</p>` : ''}
    <p id="gerr" role="alert" style="color:var(--acc)"></p>
    <div class="row"><button class="btn pri" id="gy">${isNew ? 'Start plan' : 'Save goal'}</button><button class="btn" id="gn">Cancel</button></div>`, b => {
    b.querySelector('#gn').onclick = closeModal;
    b.querySelector('#gy').onclick = () => {
      const v = parseGoal(g, b.querySelector('#gt').value);
      // the field shows whole numbers, so an untouched value counts as the current target
      const same = b.querySelector('#gt').value === String(val(p.target));
      if (!same && !(v >= Math.floor(r[0]) && v <= Math.ceil(r[1]))) { b.querySelector('#gerr').textContent = `Enter a target from ${lo} to ${hi}.`; return; }
      setTarget(p, D(), same ? p.target : v); closeModal(); done(p);
    };
  });
}
function startPlan(id) {
  goalDialog(newPlan(id, D(), machine()), true, p => {
    D().plan = p; if (planState().def.machine) D().settings.machine = p.machine;
    save(); renderTop(); go('train'); toast('Plan started. Week 1 is ready');
  });
}
function train(P) {
  const ps = planState(), plan = ps?.def;
  let html = `<h1 style="font-size:40px">Train</h1><p class="sub">Pick a plan, set a target, and each week builds towards it. Every effort is a percentage of your threshold, so sessions get harder as your tests improve.</p>`;
  if (plan) {
    const cur = ps.next?.w ?? plan.weeks, road = [];
    for (const w of ps.weeks) { const l = road.at(-1); if (l?.phase === w.phase) { l.to = w.w; } else road.push({ phase: w.phase, from: w.w, to: w.w }); }
    html += `<div class="card" style="margin-bottom:16px"><span class="tag">${ps.next ? `Week ${cur} of ${plan.weeks}` : 'Complete'}</span><h3>${esc(plan.name)}</h3><p>${esc(plan.goal)}</p>${goalBar(ps)}
      ${ps.next ? '' : `<p class="note">${ps.hit ? `You did it: ${ps.g.fmt(ps.now)} against a target of ${ps.g.fmt(ps.p.target)}.` : `You finished every session and reached ${ps.g.fmt(ps.now)}. The target was ${ps.g.fmt(ps.p.target)}.`} Start again to set a new target from where you are now.</p><div class="row" style="margin-top:12px"><button class="btn sm pri" data-plan="${plan.id}">Set my next goal</button></div>`}
      <div class="road">${road.map(x => `<span class="${cur > x.to || !ps.next ? 'past' : cur >= x.from ? 'on' : ''}" style="flex-grow:${x.to - x.from + 1}"><b>${esc(x.phase)}</b>${x.from === x.to ? `Week ${x.from}` : `Weeks ${x.from}–${x.to}`}</span>`).join('')}</div>
      <p>${ps.done} of ${ps.total} sessions done${ps.next && ps.behind ? ` · ${ps.behind} behind schedule. Carry on from the next one, there’s no need to double up` : ''}</p>
      ${ps.weeks.map(wk => `<details ${wk.w === cur ? 'open' : ''}><summary>Week ${wk.w} · ${esc(wk.phase)}${wk.items.every(s => ps.p.done[`${s.w}-${s.i}`]) ? ' ✓' : ''}</summary><p style="margin:0 0 8px">${esc(wk.focus)}</p><div class="wk">${wk.items.map(s => sessionRow(s, s.w === ps.next?.w && s.i === ps.next.i)).join('')}</div></details>`).join('')}
      <div class="row" style="margin-top:12px">${ps.next ? '<button class="btn sm" data-goal>Change goal</button>' : ''}<button class="btn sm" data-quit>Leave plan</button></div></div>`;
  }
  html += `<h2 class="sec">${plan ? 'Other plans' : 'Plans'}</h2><div class="grid">${PLANS.filter(p => p.id !== plan?.id).map(p => `<div class="card"><span class="tag">${p.weeks} weeks</span><h3>${esc(p.name)}</h3><p style="color:var(--ink)">${esc(p.goal)}</p><p>${esc(p.desc)}</p><p>Goal: ${esc(goalOf(p).label.toLowerCase().replace('alpe d’huez', 'Alpe d’Huez'))}</p><p>Up to ${p.perWeek} sessions a week · ${esc(p.level)}</p><button class="btn sm pri" style="margin-top:10px" data-plan="${p.id}">Set goal and start</button></div>`).join('')}</div>
    <h2 class="sec">Single workouts</h2><div class="grid">${[['endurance', 60], ['fatburn', 45], ['tempo', 3], ['sweetspot', 3], ['threshold', 2], ['overunder', 3], ['vo2', 5], ['hiit', 10], ['sprint', 8], ['strength', 4], ['pyramid'], ['recovery', 30]].map(([k, a]) => { const w = WORKOUTS[k](a); return `<button class="card" data-wo='${JSON.stringify([k, a])}'><span class="tag">${w.kind}</span><h3>${esc(w.name)}</h3><p>${Math.round(w.steps.reduce((s, x) => s + x[0], 0) / 60)} min · ${esc(w.desc)}</p>${workoutBars(w)}</button>`; }).join('')}</div>`;
  P.innerHTML = html;
  P.onclick = e => {
    const pl = e.target.closest('[data-plan]'); if (pl) { startPlan(pl.dataset.plan); return; }
    if (e.target.closest('[data-goal]')) { goalDialog(D().plan, false, () => { save(); train(P); toast('Goal updated'); }); return; }
    if (e.target.closest('[data-quit]')) { modal(`<h2>Leave this plan?</h2><p class="sub">Your finished sessions stay in your history.</p><div class="row"><button class="btn pri" id="yq">Leave plan</button><button class="btn" id="nq">Keep going</button></div>`, b => { b.querySelector('#yq').onclick = () => { D().plan = null; save(); closeModal(); train(P); }; b.querySelector('#nq').onclick = closeModal; }); return; }
    const ps2 = e.target.closest('[data-plansess]'); if (ps2) { launchPlanSession(JSON.parse(ps2.dataset.plansess)); return; }
    const wo = e.target.closest('[data-wo]'); if (wo) { const [k, a] = JSON.parse(wo.dataset.wo); pickWorkoutCourse(WORKOUTS[k](a)); }
  };
}
function workoutBars(w) { const tot = w.steps.reduce((s, x) => s + x[0], 0); return `<div class="wsteps" style="height:28px">${w.steps.map(([d, p]) => `<i style="width:${d / tot * 100}%;height:${clamp(p / 1.7, 0.1, 1) * 100}%;background:${SIM.ZONE_COLORS[SIM.powerZone(p)]}"></i>`).join('')}</div>`; }
function pickWorkoutCourse(w, planRef) {
  const m = machine(), opts = COURSES.filter(unlocked);
  const def = D().settings.woCourse?.[m] || (m === 'row' ? 'rotsee' : 'richmond');
  modal(`<h2>${esc(w.name)}</h2><p class="sub">${esc(w.desc)}</p>${workoutBars(w)}
    <div class="field"><label for="woc">Scenery</label><select id="woc">${opts.map(c => `<option value="${c.id}" ${c.id === def ? 'selected' : ''}>${esc(c.name)} (${c.type === 'row' ? 'water' : 'road'})</option>`).join('')}</select></div>
    <div class="field"><label for="woe">Trainer ERG mode (holds the watts for you)</label><input type="checkbox" id="woe" ${D().settings.erg ? 'checked' : ''}></div>
    <p class="note">Targets are set from your ${m === 'row' ? 'rowing' : 'cycling'} threshold of ${thr(m)} W. The course loops if the workout outlasts it, and rivals ride the intervals with you.</p>
    <div class="row"><button class="btn pri" id="wgo">Start workout</button><button class="btn" id="wno">Cancel</button></div>`, b => {
    b.querySelector('#wno').onclick = closeModal;
    b.querySelector('#wgo').onclick = () => { const id = b.querySelector('#woc').value; D().settings.woCourse = { ...(D().settings.woCourse || {}), [m]: id }; D().settings.erg = b.querySelector('#woe').checked; save(); closeModal(); preRide({ course: course(id), mode: 'workout', workout: w, planRef }); };
  });
}

// ---------- goals: tests, challenges, achievements ----------
function weekTotals(start = weekStart()) {
  const t = { dist: 0, time: 0, kcal: 0, climb: 0, rowDist: 0, n: 0, prs: 0, fantasy: 0 };
  for (const h of D().history) { if (new Date(h.ts) < start) continue; t.dist += h.dist; t.time += h.dur; t.kcal += h.kcal; t.climb += h.climb || 0; if (h.kind === 'row') t.rowDist += h.dist; t.n++; if (h.pr) t.prs++; if (h.finished && course(h.course)) t.fantasy++; }
  return t;
}
function weeklyChallenges() { const wk = Math.floor(weekStart().getTime() / 6048e5); const pool = [...CHALLENGE_POOL]; const out = []; let s = wk; for (let i = 0; i < 3; i++) { s = (s * 9301 + 49297) % 233280; out.push(pool.splice(s % pool.length, 1)[0]); } return out; }
function progress(P) {
  const wt = weekTotals(), ch = weeklyChallenges(), tests = D().tests;
  const fmtGoal = (c, v) => c.unit === 'km' ? `${(v / 1000).toFixed(1)} / ${c.goal / 1000} km` : c.unit === 'h' ? `${(v / 3600).toFixed(1)} / ${c.goal / 3600} h` : `${Math.round(v)} / ${c.goal}${c.unit ? ' ' + c.unit : ''}`;
  P.innerHTML = `<h1 style="font-size:40px">Goals</h1><p class="sub">Fitness tests show where you're starting from and how far you've come. Weekly challenges reset every Monday.</p>
    <div class="grid g3"><div class="stat"><b>${ftp()} W</b><span>cycling FTP${D().profile.ftp ? '' : ' (estimate)'}</span></div><div class="stat"><b>${(ftp() / D().profile.weight).toFixed(2)}</b><span>W/kg</span></div><div class="stat"><b>${rowFtp()} W</b><span>rowing threshold${D().profile.rowFtp ? '' : ' (estimate)'}</span></div><div class="stat"><b>${SIM.maxHR(D().profile)}</b><span>max heart rate</span></div></div>
    <h2 class="sec">Fitness tests</h2><div class="grid">${TESTS.map(t => { const hist = tests.filter(x => x.id === t.id); const last = hist[0], first = hist.at(-1); return `<div class="card"><span class="tag">${t.machine === 'any' ? 'Bike or rower' : t.machine === 'row' ? 'Rower' : 'Bike'}</span><h3>${esc(t.name)}</h3><p>${esc(t.desc)}</p><p style="color:var(--ink);margin-top:8px">${last ? `Last: ${esc(testLabel(last))}${first && first !== last ? ` · first ${esc(testLabel(first))}` : ''}` : 'Not taken yet'}</p>${hist.length > 1 ? spark(hist.map(x => x.value).reverse()) : ''}<button class="btn sm pri" style="margin-top:10px" data-test="${t.id}">Take test · ${t.dur}</button></div>`; }).join('')}</div>
    <h2 class="sec">This week's challenges</h2><div class="grid">${ch.map(c => { const v = wt[c.key]; return `<div class="card"><h3>${esc(c.name)}</h3><p>${esc(c.desc)}</p><div class="prog" style="margin:10px 0 6px"><i style="width:${clamp(v / c.goal, 0, 1) * 100}%"></i></div><p>${v >= c.goal ? 'Complete · +250 XP' : fmtGoal(c, v)}</p></div>`; }).join('')}</div>
    <h2 class="sec">Achievements</h2><div class="grid g3">${ACHIEVEMENTS.map(([id, n, d, f]) => { const ok = f(D()); return `<div class="card ${ok ? '' : 'lock'}"><h3 style="font-size:18px">${ok ? '★ ' : ''}${esc(n)}</h3><p>${esc(d)}</p></div>`; }).join('')}</div>
    <h2 class="sec">Unlocks</h2><div class="grid g3">${COURSES.filter(c => c.level > 1).sort((a, b) => a.level - b.level).map(c => `<div class="card ${unlocked(c) ? '' : 'lock'}"><span class="tag">L${c.level}</span><h3 style="font-size:17px">${esc(c.name)}</h3><p>${unlocked(c) ? 'Unlocked' : `${xpFor(c.level) - D().xp} XP to go`}</p></div>`).join('')}</div>`;
  P.onclick = e => { const t = e.target.closest('[data-test]'); if (t) startTest(t.dataset.test); };
}
function testLabel(t) { return t.time ? `${fmtTime(t.time, true)} · ${t.avgP} W` : `${t.value} W`; }
function spark(vals) { const w = 200, h = 34, lo = Math.min(...vals), hi = Math.max(...vals) || 1; const pts = vals.map((v, i) => `${i / (vals.length - 1) * w},${h - 4 - (v - lo) / ((hi - lo) || 1) * (h - 8)}`).join(' '); return `<svg viewBox="0 0 ${w} ${h}" style="width:100%;height:${h}px"><polyline points="${pts}" fill="none" stroke="var(--acc)" stroke-width="2"/></svg>`; }
function startTest(id, planRef) {
  const t = TESTS.find(x => x.id === id), m = machine();
  if (t.machine !== 'any' && t.machine !== m) { toast(`${t.name} needs the ${t.machine === 'row' ? 'rowing machine' : 'bike'} — switch machine on Home`); return; }
  const base = thr(m);
  const cfg = {
    ramp: { course: course(m === 'row' ? 'rotsee' : 'richmond'), mode: 'test', test: id, workout: { name: 'Ramp Test', kind: 'Test', steps: [[300, 0.45]], ramp: { start: Math.max(60, Math.round(base * 0.45 / 10) * 10), step: 20 } } },
    ftp20: { course: course(m === 'row' ? 'rotsee' : 'richmond'), mode: 'test', test: id, workout: { name: '20-Minute FTP Test', kind: 'Test', steps: [[600, 0.6], [180, 1.05], [240, 0.5], [1200, 1.0], [480, 0.45]], free: [3], } },
    sprint15: { course: course(m === 'row' ? 'dorney' : 'champs'), mode: 'test', test: id, workout: { name: '15-Second Sprint', kind: 'Test', steps: [[600, 0.6], [60, 0.5], [15, 2.2], [300, 0.45]], free: [2] } },
    row2k: { course: course('dorney'), mode: 'test', test: id, testDist: 2000 },
    row500: { course: course('dorney'), mode: 'test', test: id, testDist: 500 },
    row5k: { course: course('como'), mode: 'test', test: id, testDist: 5000 },
  }[id];
  modal(`<h2>${esc(t.name)}</h2><p class="sub">${esc(t.desc)}</p><p class="note">${id === 'ramp' ? 'Keep going until you can’t hold the target, then press End. The test ends on its own if you drop well below for 15 seconds.' : cfg.workout?.free ? 'During the all-out block there is no target: go as hard as you can sustain.' : 'Go as fast as you can. Rivals are set close to your estimate.'}</p><div class="row"><button class="btn pri" id="tgo">Start test</button><button class="btn" id="tno">Cancel</button></div>`, b => { b.querySelector('#tno').onclick = closeModal; b.querySelector('#tgo').onclick = () => { closeModal(); preRide({ ...cfg, difficulty: id.startsWith('row') ? (id === 'row5k' ? 0.98 : id === 'row2k' ? 1.12 : 1.35) : 0.8, planRef }); }; });
}

// ---------- stats ----------
function svgBars(vals, labels, color = 'var(--acc)', fmt = v => v) {
  const w = 600, h = 180, mx = Math.max(1, ...vals), bw = w / vals.length;
  return `<svg viewBox="0 0 ${w} ${h + 18}" class="chart" style="height:200px">${vals.map((v, i) => { const bh = v / mx * (h - 20); return `<rect x="${i * bw + 3}" y="${h - bh}" width="${bw - 6}" height="${bh}" rx="3" fill="${Array.isArray(color) ? color[i] : color}"><title>${labels[i]}: ${fmt(v)}</title></rect><text x="${i * bw + bw / 2}" y="${h + 14}" fill="#5d636b" font-size="11" text-anchor="middle">${labels[i]}</text>${v ? `<text x="${i * bw + bw / 2}" y="${h - bh - 5}" fill="#14161a" font-size="11" text-anchor="middle">${fmt(v)}</text>` : ''}`; }).join('')}</svg>`;
}
function svgLines(series, labels, h = 180) {
  const w = 600, all = series.flatMap(s => s.v), lo = Math.min(0, ...all), hi = Math.max(1, ...all), n = Math.max(2, series[0].v.length);
  const y = v => h - 16 - (v - lo) / (hi - lo) * (h - 30);
  return `<svg viewBox="0 0 ${w} ${h}" class="chart" style="height:${h}px"><line x1="0" x2="${w}" y1="${y(0)}" y2="${y(0)}" stroke="#14161a22"/>${series.map(s => `<polyline fill="none" stroke="${s.c}" stroke-width="2.2" points="${s.v.map((v, i) => `${i / (n - 1) * w},${y(v)}`).join(' ')}"/>`).join('')}${series.map((s, k) => `<text x="${6 + k * 120}" y="14" fill="${s.c}" font-size="12">● ${s.n} · now ${Math.round(s.v.at(-1))}</text>`).join('')}${labels ? labels.map((l, i) => l ? `<text x="${i / (n - 1) * w}" y="${h - 2}" fill="#5d636b" font-size="11" text-anchor="${i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}">${l}</text>` : '').join('') : ''}</svg>`;
}
function stats(P) {
  const h = D().history, T = D().totals;
  if (!h.length) { P.innerHTML = `<h1 style="font-size:40px">Stats</h1><p class="sub">Finish your first session and this page fills with your training load, power curve, heart-rate zones, records and more.</p><button class="btn pri" data-go>Choose a course</button>`; P.onclick = e => e.target.closest('[data-go]') && go('courses'); return; }
  // weekly volume, last 12 weeks
  const weeks = [], labels = []; for (let k = 11; k >= 0; k--) { const s = weekStart(); s.setDate(s.getDate() - k * 7); const e = new Date(s); e.setDate(e.getDate() + 7); let t = 0; for (const x of h) { const d = new Date(x.ts); if (d >= s && d < e) t += x.dur; } weeks.push(+(t / 3600).toFixed(1)); labels.push(`${s.getDate()}/${s.getMonth() + 1}`); }
  // fitness / fatigue (90 days)
  const daily = {}; for (const x of h) daily[x.date] = (daily[x.date] || 0) + (x.tss || 0);
  let ctl = 0, atl = 0; const C = [], Aa = [], B = [], dl = []; const d0 = new Date(); d0.setDate(d0.getDate() - 89);
  for (let i = 0; i < 90; i++) { const d = new Date(d0); d.setDate(d0.getDate() + i); const t = daily[todayStr(d)] || 0; ctl += (t - ctl) / 42; atl += (t - atl) / 7; C.push(ctl); Aa.push(atl); B.push(ctl - atl); dl.push(i % 30 === 0 ? `${d.getDate()}/${d.getMonth() + 1}` : ''); }
  const b = D().bests, wins = [5, 60, 300, 1200, 3600], wl = ['5s', '1m', '5m', '20m', '60m'];
  const zones = [0, 0, 0, 0, 0, 0]; const pz = [0, 0, 0, 0, 0, 0]; const cut = Date.now() - 30 * 864e5; for (const x of h) if (x.ts > cut) { x.hrZones?.forEach((v, i) => zones[i] += v); x.pZones?.forEach((v, i) => pz[i] += v); }
  const zc = SIM.ZONE_COLORS.slice(1), recs = Object.entries(D().prs);
  const avgW = Math.round(h.slice(0, 20).reduce((a, x) => a + x.avgP, 0) / Math.min(20, h.length));
  P.innerHTML = `<h1 style="font-size:40px">Stats</h1><p class="sub">Everything from ${h.length} session${h.length > 1 ? 's' : ''}.</p>
    <div class="grid g3">
      <div class="stat"><b>${fmtU(U.dist(T.dist, 0))}</b><span>total distance</span></div><div class="stat"><b>${Math.round(T.time / 3600)} h</b><span>total time</span></div>
      <div class="stat"><b>${fmtU(U.energy(T.kcal))}</b><span>total burned</span></div><div class="stat"><b>${fmtU(U.elev(T.climb))}</b><span>total climbing</span></div>
      <div class="stat"><b>${T.sessions}</b><span>sessions</span></div><div class="stat"><b>${D().prCount}</b><span>records set</span></div>
      <div class="stat"><b>${ftp()} W</b><span>FTP · ${(ftp() / D().profile.weight).toFixed(2)} W/kg</span></div><div class="stat"><b>${avgW} W</b><span>avg power, last 20</span></div>
      <div class="stat"><b>${Math.round(C.at(-1))}</b><span>fitness (CTL)</span></div><div class="stat"><b>${Math.round(B.at(-1))}</b><span>form (TSB) ${B.at(-1) > 5 ? '· fresh' : B.at(-1) < -20 ? '· tired' : '· balanced'}</span></div>
    </div>
    <h2 class="sec">Hours per week</h2>${svgBars(weeks, labels, 'var(--acc)', v => v)}
    <h2 class="sec">Fitness, fatigue and form</h2><p class="sub" style="margin-top:-4px">Fitness is your 42-day training load, fatigue the 7-day load; form is the difference. Build fitness slowly and arrive at big days with positive form.</p>${svgLines([{ n: 'Fitness', c: '#4cc2ff', v: C }, { n: 'Fatigue', c: '#ff5a36', v: Aa }, { n: 'Form', c: '#2ec27e', v: B }], dl)}
    <h2 class="sec">Power curve (best efforts)</h2>${svgBars(wins.map(w => b[w] || 0), wl, 'var(--acc)', v => v + ' W')}
    ${D().ftpLog.length > 1 ? `<h2 class="sec">Threshold history</h2>${svgLines([{ n: 'FTP', c: '#ff5a36', v: D().ftpLog.filter(x => x.kind === 'bike').map(x => x.v).reverse().concat([]) }], null, 140)}` : ''}
    <h2 class="sec">Last 30 days: time in heart-rate zones</h2>${svgBars(zones.map(z => Math.round(z / 60)), ['Z1 recovery', 'Z2 endurance', 'Z3 tempo', 'Z4 threshold', 'Z5 VO2', 'Z5+ max'], zc, v => v + 'm')}
    <h2 class="sec">Last 30 days: time in power zones</h2>${svgBars(pz.map(z => Math.round(z / 60)), ['Recovery', 'Endurance', 'Tempo', 'Threshold', 'VO2', 'Anaerobic'], zc, v => v + 'm')}
    <h2 class="sec">Personal records</h2>${recs.length ? `<div class="scroll"><table><tr><th>Course</th><th>Time</th><th>Avg W</th><th>Machine</th><th>Date</th></tr>${recs.map(([id, r]) => `<tr><td>${esc(course(id)?.name || id)}</td><td>${fmtTime(r.time, true)}</td><td>${r.avgP}</td><td>${r.machine === 'row' ? 'Rower' : 'Bike'}</td><td>${r.date}</td></tr>`).join('')}</table></div>` : '<p class="sub">Finish a course to set your first record.</p>'}
    <h2 class="sec">Sessions</h2><div class="scroll"><table><tr><th>Date</th><th>Session</th><th>Time</th><th>Dist</th><th>Avg W</th><th>NP</th><th>HR</th><th>TSS</th><th>Energy</th></tr>${h.slice(0, 40).map(x => `<tr data-sess="${x.id}" style="cursor:pointer"><td>${x.date}</td><td>${esc(x.name)}${x.pr ? ' ★' : ''}</td><td>${fmtTime(x.dur)}</td><td>${fmtU(U.dist(x.dist))}</td><td>${x.avgP}</td><td>${x.np}</td><td>${x.avgHR || '—'}</td><td>${x.tss}</td><td>${fmtU(U.energy(x.kcal))}</td></tr>`).join('')}</table></div>`;
  P.onclick = e => { const s = e.target.closest('[data-sess]'); if (s) sessionDetail(h.find(x => x.id === s.dataset.sess)); };
}
function sessionDetail(x) {
  if (!x) return;
  modal(`<h2>${esc(x.name)}</h2><p class="sub">${x.date} · ${x.machine === 'row' ? 'Rowing machine' : 'Bike'}${x.cross ? ' · crossover' : ''}${x.pos ? ` · ${ordinal(x.pos)} of ${x.of}` : ''}</p>
   <div class="grid g3">${[['Time', fmtTime(x.dur)], ['Distance', fmtU(U.dist(x.dist))], ['Avg power', x.avgP + ' W'], ['Normalised', x.np + ' W'], ['Max power', x.maxP + ' W'], ['Avg HR', (x.avgHR || '—') + ' bpm'], ['Max HR', (x.maxHR || '—') + ' bpm'], ['Energy', fmtU(U.energy(x.kcal))], ['Climbing', fmtU(U.elev(x.climb || 0))], ['TSS', x.tss], ['Intensity', x.IF], ['Cadence', x.avgCad + (x.machine === 'row' ? ' spm' : ' rpm')]].map(([k, v]) => `<div class="stat"><b>${v}</b><span>${k}</span></div>`).join('')}</div>
   ${x.series ? `<h2 class="sec">Power and heart rate</h2>${svgLines([{ n: 'W', c: '#ff5a36', v: x.series.p }, ...(x.series.h.some(v => v) ? [{ n: 'bpm', c: '#ff8ab0', v: x.series.h }] : [])], null, 160)}` : ''}
   <div class="row" style="margin-top:14px"><button class="btn" id="mx">Close</button></div>`, b => b.querySelector('#mx').onclick = closeModal);
}
const ordinal = n => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');

// ---------- garage ----------
function garage(P) {
  const cu = D().custom, k = D().garageKind || 'bike';
  const sw = (key, list) => `<div class="row" style="margin:6px 0 14px">${list.map(c => `<button class="sw ${cu[key] === c ? 'on' : ''}" style="background:${c}" data-k="${key}" data-v="${c}" aria-label="${key} ${c}"></button>`).join('')}</div>`;
  const seg = (key, list) => `<div class="seg" style="margin:6px 0 14px">${list.map(v => `<button class="${cu[key] === v ? 'on' : ''}" data-k="${key}" data-v="${v}">${v}</button>`).join('')}</div>`;
  P.innerHTML = `<h1 style="font-size:36px">Garage</h1><p class="sub">Looks only: nothing here changes speed.</p>
    <div class="seg" id="gk"><button data-g="bike" class="${k === 'bike' ? 'on' : ''}">Bike & kit</button><button data-g="row" class="${k === 'row' ? 'on' : ''}">Boat & kit</button></div>
    <h2 class="sec">Kit</h2><p class="k">Jersey / suit</p>${sw('jersey', CUSTOM.jersey)}<p class="k">Pattern</p>${seg('pattern', CUSTOM.pattern)}<p class="k">Skin tone</p>${sw('skin', CUSTOM.skin)}
    ${k === 'bike' ? `<p class="k">Shorts</p>${sw('shorts', CUSTOM.shorts)}<p class="k">Helmet</p>${sw('helmet', CUSTOM.helmet)}
      <h2 class="sec">Bike</h2><p class="k">Frame</p>${sw('frame', CUSTOM.frame)}<p class="k">Finish</p>${seg('finish', CUSTOM.finish)}<p class="k">Wheels</p>${seg('wheels', CUSTOM.wheels)}<p class="k">Bar tape</p>${sw('tape', CUSTOM.tape)}`
      : `<h2 class="sec">Boat</h2><p class="k">Hull</p>${sw('hull', CUSTOM.hull)}<p class="k">Deck</p>${sw('deck', CUSTOM.deck)}<p class="k">Oar blades</p>${sw('blade', CUSTOM.blade)}<p class="k">Blade design</p>${seg('bladeStyle', CUSTOM.bladeStyle)}`}`;
  P.onclick = e => {
    const g = e.target.closest('[data-g]'); if (g) { D().garageKind = g.dataset.g; save(); attract(course(g.dataset.g === 'row' ? 'rotsee' : 'richmond'), { solo: true, d: 150 }); garage(P); return; }
    const b = e.target.closest('[data-k]'); if (!b) return; cu[b.dataset.k] = b.dataset.v; save(); garage(P);
    if (A) { const old = A.me; old.avatar = avatarFor(A.c.type, cu); world.setActors(A.list); }
  };
}

// ---------- settings ----------
function settings(P) {
  const s = D().settings, p = D().profile, st = dev.status();
  const sel2 = (id, val, opts) => `<select id="${id}">${opts.map(([v, l]) => `<option value="${v}" ${String(val) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const hudKeys = [['hr', 'Heart rate'], ['power', 'Power'], ['cad', 'Cadence / stroke rate'], ['speed', 'Speed / split'], ['dist', 'Distance'], ['time', 'Time'], ['kcal', 'Calories'], ['grade', 'Gradient / waves'], ['target', 'Target power'], ['wkg', 'Watts per kg'], ['np', 'Normalised power'], ['avgp', 'Average power']];
  P.innerHTML = `<h1 style="font-size:36px">Settings</h1>
    <h2 class="sec" id="getapp" style="margin-top:8px">Phone app &amp; Bluetooth</h2><p class="sub" style="margin-top:0">Inside Claude, browsers block Bluetooth, so your Wattbike and rower can't connect here. Download VeloRow as its own app: put the folder on a free website (instructions are inside the download), open it in Chrome on your phone or computer, and install it. Your profile and records come with it.</p>
    <div class="row"><button class="btn pri" id="standalone">Download VeloRow app (about 145 MB)</button><span class="k" id="saProg"></span></div>
    <h2 class="sec" id="devices">Devices</h2>
    <p class="sub" style="margin-top:0">${dev.supported ? 'Turn your machine on and pedal or pull to wake it, then connect.' : 'This browser can’t use Bluetooth. Use Chrome or Edge on a computer or Android, and open the app in its own tab. Until then the simulator stands in for your machine.'}</p>
    <div class="row"><button class="btn ${st.trainer ? '' : 'pri'}" data-bt="bike">${st.trainer ? '✓ ' + esc(st.trainer) : 'Connect Wattbike / trainer'}</button><button class="btn ${st.rower ? '' : 'blue'}" data-bt="row">${st.rower ? '✓ ' + esc(st.rower) : 'Connect rower'}</button><button class="btn" data-bt="hr">${st.hr ? '✓ ' + esc(st.hr) : 'Connect heart-rate strap'}</button></div>
    <p class="note">Works with FTMS bikes and trainers (Wattbike Atom, Wahoo, Tacx, Elite and others), Cycling Power meters, FTMS rowers and the Concept2 PM5. Smart trainers get real resistance on hills. On a rower, hills and waves slow the boat and rivals push harder, so you have to pull harder to keep up.</p>
    <div class="field"><label>Simulator machine (no device)</label>${sel2('machine', s.machine || 'bike', [['bike', 'Bike'], ['row', 'Rower']])}</div>
    <h2 class="sec">Profile</h2><p class="sub" style="margin-top:0">Used to estimate your target power, calories and heart-rate zones.</p>
    <div class="field"><label for="pname">Name</label><input id="pname" value="${esc(p.name)}"></div>
    <div class="field"><label>Sex</label>${sel2('psex', p.sex, [['male', 'Male'], ['female', 'Female']])}</div>
    <div class="field"><label for="page">Age</label><input id="page" type="number" min="10" max="99" value="${p.age}"></div>
    <div class="field"><label for="pw">Weight (${s.weight})</label><input id="pw" type="number" step="0.1" value="${s.weight === 'lb' ? (p.weight * 2.20462).toFixed(1) : p.weight}"></div>
    <div class="field"><label for="ph">Height (cm)</label><input id="ph" type="number" value="${p.height}"></div>
    <div class="field"><label>Fitness</label>${sel2('plv', p.level, [['beginner', 'Beginner'], ['intermediate', 'Intermediate'], ['trained', 'Trained'], ['advanced', 'Advanced'], ['elite', 'Elite']])}</div>
    <div class="field"><label for="prhr">Resting heart rate</label><input id="prhr" type="number" value="${p.restHR}"></div>
    <div class="field"><label for="pmhr">Max heart rate (0 = estimate ${208 - Math.round(0.7 * p.age)})</label><input id="pmhr" type="number" value="${p.maxHR}"></div>
    <div class="field"><label for="pftp">Cycling FTP, W (0 = estimate ${SIM.estimateFTP(p)})</label><input id="pftp" type="number" value="${p.ftp}"></div>
    <div class="field"><label for="prow">Rowing threshold, W (0 = estimate ${SIM.estimateRowFTP(p)})</label><input id="prow" type="number" value="${p.rowFtp}"></div>
    <h2 class="sec">Units</h2>
    <div class="field"><label>Speed</label>${sel2('speed', s.speed, [['kmh', 'km/h'], ['mph', 'mph']])}</div>
    <div class="field"><label>Distance</label>${sel2('dist', s.dist, [['km', 'Kilometres'], ['mi', 'Miles']])}</div>
    <div class="field"><label>Elevation</label>${sel2('elev', s.elev, [['m', 'Metres'], ['ft', 'Feet']])}</div>
    <div class="field"><label>Weight</label>${sel2('weight', s.weight, [['kg', 'kg'], ['lb', 'lb']])}</div>
    <div class="field"><label>Energy</label>${sel2('energy', s.energy, [['kcal', 'Calories (kcal)'], ['kj', 'Kilojoules']])}</div>
    <div class="field"><label>Rowing split</label>${sel2('rowPace', s.rowPace, [['500', 'per 500 m'], ['1000', 'per km']])}</div>
    <h2 class="sec">Ride screen</h2>
    ${hudKeys.map(([k, l]) => `<div class="field"><label for="hud_${k}">${l}</label><input type="checkbox" id="hud_${k}" ${s.hud[k] ? 'checked' : ''}></div>`).join('')}
    <div class="field"><label>Camera</label>${sel2('camera', s.camera, [['chase', 'Chase'], ['pov', 'First person'], ['side', 'Side'], ['front', 'Front'], ['heli', 'Helicopter']])}</div>
    <div class="field"><label for="smoothing">Power smoothing: ${s.smoothing} s</label><input type="range" id="smoothing" min="1" max="10" value="${s.smoothing}"></div>
    <h2 class="sec">Gameplay</h2>
    <div class="field"><label for="difficulty">Smart-trainer hill feel: ${s.difficulty}%</label><input type="range" id="difficulty" min="0" max="100" step="5" value="${s.difficulty}"></div>
    <div class="field"><label for="rivals">Rivals: ${s.rivals}</label><input type="range" id="rivals" min="0" max="7" value="${s.rivals}"></div>
    <div class="field"><label for="ghost">Race my record ghost</label><input type="checkbox" id="ghost" ${s.ghost ? 'checked' : ''}></div>
    <div class="field"><label for="erg">ERG mode in workouts</label><input type="checkbox" id="erg" ${s.erg ? 'checked' : ''}></div>
    <h2 class="sec">Graphics</h2>
    <div class="field"><label>Quality</label>${sel2('quality', s.quality, [['low', 'Low (laptops)'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra (gaming PC)']])}</div>
    <h2 class="sec">Data</h2><p class="sub" style="margin-top:0">Saved to your Claude account when you're signed in, and in this browser.</p>
    <div class="row"><button class="btn sm" id="exp">Copy my data</button><button class="btn sm" id="rst">Reset everything</button></div>`;
  P.onclick = async e => {
    const bt = e.target.closest('[data-bt]');
    if (bt) { try { toast('Choose your device…'); const n = await dev.request(bt.dataset.bt); toast('Connected: ' + n); settings(P); renderTop(); } catch (err) { modal(`<h2>Couldn't connect</h2><p class="sub">${esc(err.message)}</p><button class="btn" id="mx">OK</button>`, b => b.querySelector('#mx').onclick = closeModal); } }
    if (e.target.id === 'standalone') {
      const b = e.target, pr = $('saProg'); if (b.disabled) return; b.disabled = true; packing = true;
      try {
        const blob = await buildStandalone(D(), f => { pr.textContent = `Packing… ${Math.round(f * 100)}%`; });
        pr.textContent = 'Ready – confirm the download';
        const dl = await window.claude?.use?.('downloads');
        if (dl) await dl.save({ filename: 'VeloRow.zip', data: blob });
        else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'VeloRow.zip'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
        pr.textContent = 'Downloaded VeloRow.zip – open README.txt inside for the next steps';
      } catch (err) { pr.textContent = err?.code === 'declined' ? 'Download cancelled' : err?.code === 'host_unavailable' ? 'Open VeloRow in a web browser on a computer to download it' : 'Download failed: ' + (err?.message || err); }
      b.disabled = false; packing = false; return;
    }
    if (e.target.id === 'exp') { try { await navigator.clipboard.writeText(JSON.stringify(D())); toast('Copied to clipboard'); } catch { toast('Copy was blocked'); } }
    if (e.target.id === 'rst') modal(`<h2>Reset everything?</h2><p class="sub">This deletes your history, records, plan and settings.</p><div class="row"><button class="btn pri" id="yr">Delete it all</button><button class="btn" id="nr">Cancel</button></div>`, b => { b.querySelector('#nr').onclick = closeModal; b.querySelector('#yr').onclick = () => { S.data = defaultSave(); save(true); closeModal(); go('home'); }; });
  };
  P.onchange = P.oninput = e => {
    const t = e.target, id = t.id; if (!id) return; const num = +t.value;
    if (id.startsWith('hud_')) s.hud[id.slice(4)] = t.checked;
    else if (['speed', 'dist', 'elev', 'weight', 'energy', 'rowPace', 'camera'].includes(id)) s[id] = t.value;
    else if (id === 'machine') { s.machine = t.value; renderTop(); }
    else if (id === 'quality') { if (e.type === 'change') { s.quality = t.value; s.qualityLocked = true; world.setQuality(t.value); if (A) attract(A.c, { solo: A.solo, d: A.me.d }); } }
    else if (['smoothing', 'difficulty', 'rivals'].includes(id)) { s[id] = num; t.previousElementSibling.textContent = t.previousElementSibling.textContent.replace(/:.*$/, `: ${num}${id === 'smoothing' ? ' s' : id === 'difficulty' ? '%' : ''}`); }
    else if (id === 'ghost' || id === 'erg') s[id] = t.checked;
    else if (id === 'pname') p.name = t.value.slice(0, 40);
    else if (id === 'psex') p.sex = t.value;
    else if (id === 'page' && num > 0) p.age = num;
    else if (id === 'pw' && num > 0) p.weight = s.weight === 'lb' ? +(num / 2.20462).toFixed(1) : num;
    else if (id === 'ph' && num > 0) p.height = num;
    else if (id === 'plv') p.level = t.value;
    else if (id === 'prhr') p.restHR = num;
    else if (id === 'pmhr') p.maxHR = num;
    else if (id === 'pftp') { p.ftp = num; if (num) D().ftpLog.unshift({ kind: 'bike', v: num, date: todayStr() }); }
    else if (id === 'prow') { p.rowFtp = num; if (num) D().ftpLog.unshift({ kind: 'row', v: num, date: todayStr() }); }
    save();
    if (e.type === 'change' && (id === 'weight' || id === 'page')) settings(P);
  };
}

// ---------------- ride runtime ----------------
function preRide(o) {
  const m = machine();
  if (!dev.trainer && !dev.rower && !D().settings.simSeen) {
    D().settings.simSeen = true; save();
    modal(`<h2>No machine connected</h2><p class="sub">You can ride with the simulator: it rides at your target, or set watts with the slider or the ↑ ↓ keys. To use your ${m === 'row' ? 'rower' : 'Wattbike'}, connect it in Settings → Devices.</p><div class="row"><button class="btn pri" id="sg">Ride with simulator</button><button class="btn" id="sc">Connect a device</button></div>`, b => { b.querySelector('#sg').onclick = () => { closeModal(); startRide(o); }; b.querySelector('#sc').onclick = () => { closeModal(); go('settings'); setTimeout(() => $('devices')?.scrollIntoView(), 50); }; });
    return;
  }
  startRide(o);
}
async function startRide(o) {
  const tok = ++loadTok, c = o.course;
  let path; try { path = await pathFor(c); } catch (e) { console.error(e); hideLoad(); toast('Could not load ' + c.name); return; }
  if (tok !== loadTok) return;
  const s = D().settings, m = machine(), kind = c.type;
  A = null; world.load(path); hideLoad();
  const mThr = thr(m), cThr = thr(kind), dif = o.difficulty ?? 0.75;
  R = { ...o, c, path, m, kind, mThr, cThr, dif, t: 0, me: { d: 0, v: 0, P: 0, dispP: 0, cad: 0, hr: 0, kcal: 0, draft: false, simP: Math.round(mThr * dif), auto: true, simHR: D().profile.restHR + 25 }, rec: [], recT: 0, cdown: 3.6, paused: false, finished: false, ctrlT: 0, hudT: 0, low: 0 };
  const nR = o.mode === 'test' && !o.testDist ? Math.min(3, s.rivals) : s.rivals;
  R.rivals = SIM.makeRivals(nR, cThr * dif, c);
  R.rivals.forEach((r, i) => { r.avatar = avatarFor(kind, rivalCustom(r.color, i)); r.d = 2.5 + (i % 3) * 2.2 + (i >> 1) * 2.5; if (kind === 'row') r.d = 0; });
  const pr = D().prs[c.id];
  R.ghost = o.mode === 'course' && s.ghost && pr?.trace ? { trace: pr.trace, avatar: avatarFor(kind, D().custom, true), d: 0, off: kind === 'row' ? (c.lanes ? 0 : -4) : -1.2, v: 0, cad: 0, power: 0 } : null;
  const meA = { avatar: avatarFor(kind, D().custom), d: 0, off: kind === 'row' ? 0 : 0.4, v: 0, cad: 0, power: 0 };
  R.meA = meA;
  const actors = [meA, ...R.rivals.map(r => ({ get d() { return r.d; }, get off() { return r.off; }, get v() { return r.v; }, get cad() { return r.cad; }, get power() { return r.power; }, avatar: r.avatar }))];
  if (R.ghost) actors.push(R.ghost);
  world.setActors(actors); world.camMode = s.camera; world.camInit = false;
  $('ui').style.display = 'none'; $('hud').classList.add('on'); menuOffset(false);
  buildProfile(); renderSim(); buildWorkoutBar();
  $('cd').classList.add('on');
}
function workoutTotal(w) { return w.ramp ? 3600 : w.steps.reduce((s, x) => s + x[0], 0); }
function workoutStep(w, t) {
  if (w.ramp) { const k = Math.floor(t / 60); return { idx: k, pct: null, watts: w.ramp.start + k * w.ramp.step, left: 60 - t % 60, next: w.ramp.start + (k + 1) * w.ramp.step }; }
  let acc = 0; for (let i = 0; i < w.steps.length; i++) { const [d, p] = w.steps[i]; if (t < acc + d) return { idx: i, pct: p, left: acc + d - t, free: w.free?.includes(i), next: w.steps[i + 1]?.[1] }; acc += d; }
  return { idx: w.steps.length, pct: 0.45, left: 0, done: true };
}
function currentTarget() {
  const me = R.me;
  if (R.workout) { const st = workoutStep(R.workout, R.t); R.step = st; if (st.watts) return st.watts; return Math.round(R.mThr * st.pct); }
  return SIM.targetPower(R.mThr, R.dif, me.hr, D().profile);
}
function readMachine(dt, target) {
  const me = R.me, d = dev.data, live = (R.m === 'row' ? dev.rower : dev.trainer) && performance.now() - d.t < 4000;
  let P, cad;
  if (live) { P = Math.max(0, d.power); cad = d.cadence; }
  else {
    if (me.auto) { me.simP += (Math.min(R.mThr * 1.18, R.step?.free ? target * 1.04 : target) * (1 + 0.04 * Math.sin(R.t * 0.7) + 0.02 * Math.sin(R.t * 2.3)) - me.simP) * Math.min(1, dt * 1.5); }
    P = Math.max(0, me.simP);
    const rel = P / R.mThr;
    cad = R.m === 'row' ? clamp(17 + rel * 12, 14, 40) : clamp(78 + rel * 14 - Math.max(0, R.path.grade(me.d)) * 120, 55, 120);
    if (P < 5) cad = 0;
  }
  // heart rate: device or modelled
  if (dev.hrDev || (live && d.hr)) me.hr = d.hr;
  else { const pr = D().profile, mx = SIM.maxHR(pr), rest = pr.restHR || 60; const goal = rest + (mx - rest) * clamp(0.3 + 0.62 * P / R.mThr, 0.25, 1); me.simHR += (goal - me.simHR) * dt / 25; me.hr = Math.round(me.simHR); }
  return { P, cad };
}
function stepRide(dt) {
  const me = R.me, path = R.path, c = R.c;
  if (R.paused) { world.update(0.0001, { d: me.d, off: R.meA.off }); return; }
  if (R.cdown > 0) {
    R.cdown -= dt; const n = Math.ceil(R.cdown - 0.6); $('cd').textContent = n > 0 ? n : 'GO'; if (R.cdown <= 0) $('cd').classList.remove('on');
    world.update(dt, { d: me.d, off: R.meA.off }); renderHUD(true); return;
  }
  if (!R.finished) R.t += dt;
  const target = currentTarget();
  const { P, cad } = R.finished ? { P: 0, cad: 0 } : readMachine(dt, target);
  me.P = P; me.cad = cad;
  me.dispP += (P - me.dispP) * Math.min(1, dt / Math.max(0.3, D().settings.smoothing * 0.5));
  // effort mapping between machines, then course physics
  const vP = P * (R.cThr / R.mThr);
  if (R.kind === 'bike') {
    me.draft = R.rivals.some(r => r.d - me.d > 1 && r.d - me.d < 7 && Math.abs(r.off - R.meA.off) < 1.6);
    SIM.bikeStep(me, vP, path.grade(me.d), dt, { mass: D().profile.weight, crr: c.cobbles && inCobbles(c, me.d) ? 0.011 : c.crr });
  } else SIM.rowStep(me, vP, path.wave(me.d), dt);
  if (R.finished) me.v *= Math.exp(-dt * 0.5);
  me.d += me.v * dt;
  // loop long workouts
  if ((R.mode === 'workout' || (R.mode === 'test' && !R.testDist)) && me.d > path.L - 20) { me.d -= path.L - 40; R.looped = (R.looped || 0) + path.L - 40; for (const r of R.rivals) r.d -= path.L - 40; if (world.R) world.updateReal({ d: me.d }, true); else world.rebuild(me.d, true); world.camInit = false; }
  me.kcal += SIM.kcalFor(P, dt, R.m);
  // trainer resistance
  R.ctrlT -= dt;
  if (R.ctrlT <= 0 && dev.ctrlReady && R.m === 'bike') {
    R.ctrlT = 1;
    if ((R.workout) && D().settings.erg && !R.step?.free) dev.setErg(target);
    else { const g = R.kind === 'bike' ? path.grade(me.d) : path.wave(me.d) * 0.06; dev.setGrade(g * D().settings.difficulty / 50 * 0.5); }
  }
  // rivals: push harder on climbs / rough water
  for (const r of R.rivals) {
    const hard = SIM.hardness(path, r.d), boost = R.kind === 'row' ? 1 + 0.22 * hard : 1 + 0.12 * Math.max(0, hard);
    const base = R.workout ? (R.step?.watts ? R.step.watts * R.cThr / R.mThr : R.cThr * (R.step?.pct ?? 0.6)) : R.cThr * R.dif;
    r.power = r.finish != null ? 60 : base * r.factor * boost * (1 + 0.035 * Math.sin(R.t * 0.21 + r.phase));
    if (R.kind === 'bike') SIM.bikeStep(r, r.power, path.grade(r.d), dt, { mass: 72, crr: c.cobbles && inCobbles(c, r.d) ? 0.011 : c.crr }); else SIM.rowStep(r, r.power, path.wave(r.d), dt);
    if (r.finish != null) r.v *= Math.exp(-dt * 0.6);
    r.d += r.v * dt; r.cad = R.kind === 'row' ? clamp(18 + r.power / R.cThr * 10, 16, 36) : clamp(84 - Math.max(0, path.grade(r.d)) * 100, 60, 100);
    const goal = R.testDist || path.L;
    if (R.mode !== 'workout' && r.finish == null && r.d >= goal) r.finish = R.t;
  }
  if (R.ghost) { const tr = R.ghost.trace, k = R.t / 2, i = Math.floor(k); R.ghost.d = i + 1 < tr.length ? lerp(tr[i], tr[i + 1], k - i) : tr.at(-1); R.ghost.v = i + 1 < tr.length ? (tr[i + 1] - tr[i]) / 2 : 0; R.ghost.cad = R.kind === 'row' ? 24 : 85 * (R.ghost.v > 0.5); }
  R.meA.d = me.d; R.meA.v = me.v; R.meA.cad = me.cad; R.meA.power = P;
  // record
  R.recT += dt; if (R.recT >= 1 && !R.finished) { R.recT -= 1; R.rec.push({ p: Math.round(P), hr: me.hr, c: Math.round(cad), v: +me.v.toFixed(2), d: Math.round(me.d), e: Math.round(R.kind === 'bike' ? path.elev(me.d) : 0) }); }
  // finish conditions
  if (!R.finished) {
    const goal = R.testDist || path.L;
    if ((R.mode === 'course' || R.testDist) && me.d >= goal) finishRide(true);
    else if (R.workout && !R.workout.ramp && R.t >= workoutTotal(R.workout)) finishRide(true);
    else if (R.workout?.ramp && R.t > 120) { const avg = R.rec.slice(-3).reduce((a, x) => a + x.p, 0) / 3; R.low = avg < target * 0.8 ? R.low + dt : 0; if (R.low > 15) finishRide(true); }
  }
  world.update(dt, { d: me.d, off: R.meA.off });
  R.hudT -= dt; if (R.hudT <= 0) { R.hudT = 0.2; renderHUD(); }
}
function inCobbles(c, d) { const k = c.cobbles; for (let i = 0; i < k.length; i += 2) if (d / 1000 >= k[i] && d / 1000 <= k[i + 1]) return true; return false; }

function tile(k, v, u, cls = '', extra = '') { return `<div class="tile ${cls}" ${extra}><span class="k">${k}</span><span class="v">${v}</span><span class="u">${u}</span></div>`; }
function renderHUD() {
  const me = R.me, s = D().settings, H = s.hud, path = R.path, row = R.kind === 'row';
  const tgt = currentTarget(), pct = R.mThr ? me.dispP / R.mThr : 0, z = SIM.powerZone(pct), hz = me.hr ? SIM.zoneOf(me.hr, D().profile) : 0;
  const goal = R.testDist || path.L, left = Math.max(0, goal - me.d);
  const rank = 1 + R.rivals.filter(r => r.d > me.d).length;
  const P = R.rec.map(x => x.p);
  let t = '';
  if (H.power) t += `<div class="tile power" style="--z:${SIM.ZONE_COLORS[z]}"><span class="k">Power · ${SIM.ZONE_NAMES[z]}</span><span class="v">${Math.round(me.dispP)}</span><span class="u">W</span>${H.target ? `<div class="tg">${R.step?.free ? 'All out' : `target ${tgt} W`}</div>` : ''}</div>`;
  if (H.hr) t += tile(`Heart rate${hz ? ' · Z' + hz : ''}`, me.hr || '—', 'bpm', '', hz ? `style="border-bottom:4px solid ${SIM.ZONE_COLORS[hz]}"` : '');
  if (H.cad) t += tile(R.m === 'row' ? 'Stroke rate' : 'Cadence', Math.round(me.cad), R.m === 'row' ? 'spm' : 'rpm');
  if (H.speed) t += row ? tile('Split', ...U.pace(me.v)) : tile('Speed', ...U.speed(me.v));
  if (H.dist) t += R.mode === 'workout' ? tile('Distance', ...U.dist(me.d + (R.looped || 0))) : (row ? tile('To go', ...U.shortDist(left)) : tile('To go', ...U.dist(left)));
  if (H.time) t += tile(R.workout && !R.workout.ramp ? 'Time left' : 'Time', R.workout && !R.workout.ramp ? fmtTime(workoutTotal(R.workout) - R.t) : fmtTime(R.t), '');
  if (H.kcal) t += tile('Burned', ...U.energy(me.kcal));
  if (H.grade) t += row ? tile('Water', waveName(path.wave(me.d)), '') : tile('Gradient', (path.grade(me.d) * 100).toFixed(1), '%');
  if (H.wkg) t += tile('W/kg', (me.dispP / D().profile.weight).toFixed(1), '');
  if (H.np) t += tile('NP', SIM.normPower(P), 'W');
  if (H.avgp) t += tile('Avg', Math.round(P.reduce((a, b) => a + b, 0) / Math.max(1, P.length)), 'W');
  if (R.mode !== 'workout' && R.rivals.length) t += tile('Place', rank, `/ ${R.rivals.length + 1}`);
  $('tiles').innerHTML = t;
  // leaderboard
  const ents = [{ n: D().profile.name || 'You', d: me.d, me: 1, fin: R.finishT }, ...R.rivals.map(r => ({ n: r.name, d: r.d, col: '#' + r.color.toString(16).padStart(6, '0'), fin: r.finish })), ...(R.ghost ? [{ n: 'Your record', d: R.ghost.d, gh: 1 }] : [])]
    .sort((a, b) => (a.fin != null || b.fin != null) ? ((a.fin ?? 1e9) - (b.fin ?? 1e9)) || b.d - a.d : b.d - a.d);
  $('board').innerHTML = ents.length > 1 ? ents.map((e, i) => { const gap = e.d - me.d, sec = gap / Math.max(1, me.v); return `<div class="${e.me ? 'me' : e.gh ? 'gh' : ''}"><span>${i + 1}</span><span><i style="background:${e.me ? '#fff' : e.gh ? '#9ab' : e.col}"></i>${esc(e.n)}</span><span>${e.me ? '' : e.fin != null ? 'fin' : (gap > 0 ? '+' : '−') + (Math.abs(sec) < 60 ? Math.abs(sec).toFixed(1) + 's' : fmtTime(Math.abs(sec)))}</span></div>`; }).join('') : '';
  $('board').style.display = ents.length > 1 ? '' : 'none';
  // profile markers
  const W = 1000, L = Math.max(goal, 1), mk = $('profMk');
  if (mk) mk.innerHTML = [...R.rivals.map(r => `<circle cx="${clamp(r.d / L, 0, 1) * W}" cy="${profY(r.d)}" r="5" fill="#${r.color.toString(16).padStart(6, '0')}"/>`), R.ghost ? `<circle cx="${clamp(R.ghost.d / L, 0, 1) * W}" cy="${profY(R.ghost.d)}" r="5" fill="#9ab"/>` : '', `<line x1="${clamp(me.d / L, 0, 1) * W}" x2="${clamp(me.d / L, 0, 1) * W}" y1="0" y2="78" stroke="#fff" stroke-width="2"/><circle cx="${clamp(me.d / L, 0, 1) * W}" cy="${profY(me.d)}" r="7" fill="var(--acc)" stroke="#fff" stroke-width="2"/>`].join('');
  // workout bar
  if (R.workout) {
    const st = R.step || workoutStep(R.workout, R.t);
    $('wNow').textContent = st.free ? 'All out!' : st.watts ? `${st.watts} W` : `${Math.round(R.mThr * st.pct)} W · ${SIM.ZONE_NAMES[SIM.powerZone(st.pct)]}`;
    $('wLeft').textContent = fmtTime(st.left);
    $('wNext').textContent = st.watts ? `next ${st.next} W` : st.next != null ? `next ${Math.round(R.mThr * st.next)} W` : 'last block';
    $('wsteps').querySelectorAll('i').forEach((el, i) => { el.className = i === st.idx ? 'now' : i < st.idx ? 'done' : ''; });
  }
  if ($('simP') && document.activeElement !== $('simP')) { $('simP').value = Math.round(R.me.simP); $('simPv').textContent = Math.round(R.me.simP) + ' W'; }
}
function profY(d) { const pr = R.profVals; if (!pr) return 40; const i = clamp(Math.round(d / (R.testDist || R.path.L) * (pr.length - 1)), 0, pr.length - 1); return pr[i]; }
function buildProfile() {
  const c = R.c, path = R.path, L = R.testDist || path.L, n = 200, W = 1000, H = 78, vals = [];
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i <= n; i++) { const v = R.kind === 'row' ? path.wave(i / n * L) : path.elev(i / n * L); vals.push(v); lo = Math.min(lo, v); hi = Math.max(hi, v); }
  if (R.kind === 'row') { lo = 0; hi = 1; } else if (hi - lo < 30) hi = lo + 30;
  R.profVals = vals.map(v => H - 8 - (v - lo) / (hi - lo) * (H - 22));
  const pts = R.profVals.map((y, i) => `${i / n * W},${y.toFixed(1)}`).join(' '), col = R.kind === 'row' ? '#4cc2ff' : '#ff5a36';
  $('prof').innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><polygon points="0,${H} ${pts} ${W},${H}" fill="${col}" opacity=".28"/><polyline points="${pts}" fill="none" stroke="${col}" stroke-width="2" vector-effect="non-scaling-stroke"/><text x="8" y="16" fill="#cfd3d8" font-size="13">${esc(c.name)}${R.kind === 'row' ? ' · wave height' : ` · ${Math.round(lo)}–${Math.round(hi)} m`}</text><g id="profMk"></g></svg>`;
}
function buildWorkoutBar() {
  const w = R.workout, el = $('wbar'); if (!w) { el.classList.remove('on'); return; }
  el.classList.add('on');
  const steps = w.ramp ? [...Array(20)].map((_, k) => [60, (w.ramp.start + k * w.ramp.step) / R.mThr]) : w.steps, tot = steps.reduce((s, x) => s + x[0], 0);
  el.innerHTML = `<div class="row"><div><span class="k">${esc(w.name)}</span><div class="big" id="wNow"></div></div><div style="text-align:right"><span class="k" id="wNext"></span><div class="big" id="wLeft"></div></div></div><div class="wsteps" id="wsteps">${steps.map(([d, p]) => `<i style="width:${d / tot * 100}%;height:${clamp(p / 1.8, 0.08, 1) * 100}%"></i>`).join('')}</div>`;
}
function renderSim() {
  const live = dev.trainer || dev.rower, el = $('sim');
  if (live) { el.classList.remove('on'); return; }
  el.classList.add('on');
  el.innerHTML = `<b>Simulator</b> · ${R.m === 'row' ? 'rower' : 'bike'}<div class="row" style="justify-content:space-between;margin:6px 0"><label><input type="checkbox" id="simAuto" ${R.me.auto ? 'checked' : ''} style="width:auto"> Ride to target</label><span id="simPv">${Math.round(R.me.simP)} W</span></div><input type="range" id="simP" min="0" max="${Math.round(R.mThr * 2.5)}" value="${Math.round(R.me.simP)}" aria-label="Simulated power"><span class="k">↑ ↓ keys change watts</span>`;
  el.oninput = e => { if (e.target.id === 'simP') { R.me.simP = +e.target.value; R.me.auto = false; $('simAuto').checked = false; $('simPv').textContent = e.target.value + ' W'; } if (e.target.id === 'simAuto') R.me.auto = e.target.checked; };
}
$('hPause').onclick = () => togglePause();
$('hCam').onclick = () => cycleCam();
$('hEnd').onclick = () => confirmEnd();
$('hFull').onclick = async () => { try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); } catch { toast('Full screen isn’t allowed here'); } };
function togglePause() { if (!R || R.finished) return; R.paused = !R.paused; $('hPause').textContent = R.paused ? 'Resume' : 'Pause'; toast(R.paused ? 'Paused' : 'Go!'); }
const CAMS = ['chase', 'pov', 'side', 'front', 'heli'];
function cycleCam() { world.camMode = CAMS[(CAMS.indexOf(world.camMode) + 1) % CAMS.length]; world.camInit = false; toast('Camera: ' + world.camMode); }
function confirmEnd() {
  if (!R) return; if (R.finished) { exitRide(); return; }
  R.paused = true;
  modal(`<h2>End this session?</h2><p class="sub">${R.t > 60 ? 'It will be saved to your history.' : 'Sessions under a minute aren’t saved.'}</p><div class="row"><button class="btn pri" id="ye">End and save</button><button class="btn" id="ne">Keep going</button><button class="btn" id="qe">Quit without saving</button></div>`, b => {
    b.querySelector('#ne').onclick = () => { closeModal(); R.paused = false; };
    b.querySelector('#ye').onclick = () => { closeModal(); R.paused = false; if (R.t > 60) finishRide(R.workout?.ramp ? true : false); else exitRide(); };
    b.querySelector('#qe').onclick = () => { closeModal(); exitRide(); };
  });
}
addEventListener('resize', () => { if (!R) menuOffset(true); });
addEventListener('keydown', e => {
  if (!R || e.target.tagName === 'INPUT') return;
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { R.me.auto = false; R.me.simP = clamp(R.me.simP + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 50 : 10), 0, 2000); $('simAuto') && ($('simAuto').checked = false); e.preventDefault(); }
  if (e.key === 'c' || e.key === 'C') cycleCam();
  if (e.key === 'p' || e.key === ' ') { togglePause(); e.preventDefault(); }
  if (e.key === 'Escape') confirmEnd();
});

function finishRide(complete) {
  R.finished = true; R.finishT = R.t; const me = R.me, c = R.c, d = D();
  const a = SIM.analyse(R.rec, d.profile, R.mThr);
  const goal = R.testDist || R.path.L, reached = me.d >= goal - 1;
  const dist = me.d + (R.looped || 0); // long workouts loop the course
  const time = R.t, kind = R.kind, finishedCourse = (R.mode === 'course' || R.testDist) && reached;
  const pos = finishedCourse && R.rivals.length ? 1 + R.rivals.filter(r => r.finish != null && r.finish < time).length : 0;
  let pr = false, prev = d.prs[c.id];
  if (R.mode === 'course' && finishedCourse && (!prev || time < prev.time)) {
    pr = true; d.prCount = (d.prCount || 0) + 1;
    const tr = []; for (let i = 0; i < R.rec.length; i += 2) tr.push(R.rec[i].d); tr.push(Math.round(goal));
    d.prs[c.id] = { time: +time.toFixed(1), date: todayStr(), machine: R.m, avgP: a.avgP, trace: tr };
  }
  // tests
  let testRes = null;
  if (R.mode === 'test') {
    const id = R.test, P = R.rec.map(x => x.p), log = v => d.ftpLog.unshift({ kind: R.m, v, date: todayStr() });
    if (id === 'ramp') { const v = Math.round(SIM.bestAvg(P, 60) * 0.75); testRes = { id, value: v, note: `Best minute ${SIM.bestAvg(P, 60)} W → threshold ${v} W` }; if (R.m === 'row') d.profile.rowFtp = v; else d.profile.ftp = v; log(v); }
    if (id === 'ftp20') { const blk = P.slice(1020, 2220), avg = Math.round(blk.reduce((x, y) => x + y, 0) / Math.max(1, blk.length)); const v = Math.round(avg * 0.95); testRes = { id, value: v, note: `20-minute average ${avg} W → threshold ${v} W` }; if (blk.length > 600) { if (R.m === 'row') d.profile.rowFtp = v; else d.profile.ftp = v; log(v); } }
    if (id === 'sprint15') { const v = Math.max(...P.slice(660, 690), 0); testRes = { id, value: v, note: `Peak ${v} W · ${(v / d.profile.weight).toFixed(1)} W/kg` }; }
    if (id.startsWith('row') && finishedCourse) { testRes = { id, value: a.avgP, time: +time.toFixed(1), avgP: a.avgP, note: `${fmtTime(time, true)} at ${a.avgP} W average · split ${fmtTime(500 / (goal / time), true)}/500m` }; if (id === 'row2k') { const v = Math.round(a.avgP * 0.8); d.profile.rowFtp = v; log(v); testRes.note += ` → rowing threshold ${v} W`; } }
    if (testRes) d.tests.unshift({ ...testRes, date: todayStr() });
  }
  // xp
  const kj = R.rec.reduce((x, y) => x + y.p, 0) / 1000, before = level();
  const wkBefore = weekTotals(), chBefore = weeklyChallenges().filter(ch => wkBefore[ch.key] >= ch.goal).length;
  let xp = Math.round(kj * 0.6 + R.t / 60 * 4 + (complete ? 50 : 0) + (pr ? 100 : 0) + (pos === 1 ? 50 : 0));
  const entry = {
    id: Date.now().toString(36), ts: Date.now(), date: todayStr(), course: c.id, name: R.workout ? `${R.workout.name} · ${c.name}` : R.mode === 'test' ? `${TESTS.find(t => t.id === R.test).name}` : c.name,
    mode: R.mode, kind, machine: R.m, cross: kind !== R.m, dur: Math.round(R.t), dist: Math.round(dist), kcal: Math.round(me.kcal), finished: !!(finishedCourse || (R.workout && complete)),
    pos, of: R.rivals.length + 1, pr, ...a, best: undefined,
    series: { p: downs(R.rec.map(x => x.p), 120), h: downs(R.rec.map(x => x.hr), 120) },
  };
  let planNote = '';
  if (R.t > 60) {
    d.history.unshift(entry); if (d.history.length > 400) d.history.length = 400;
    d.totals.dist += entry.dist; d.totals.time += entry.dur; d.totals.kcal += entry.kcal; d.totals.climb += a.climb; d.totals.sessions++;
    for (const w in a.best) d.bests[w] = Math.max(d.bests[w] || 0, a.best[w]);
    if (R.planRef && ensurePlan(d, R.m)) {
      // only sessions that were really done count towards the goal
      if (complete || (R.workout && !R.workout.ramp && R.t >= workoutTotal(R.workout) * 0.8)) {
        completeSession(d.plan, d, R.planRef, entry.id); const ps = planState();
        planNote = ps.next ? `Plan session done · ${ps.g.label}: ${ps.g.fmt(ps.now)}, target ${ps.g.fmt(ps.p.target)}` : `Plan complete! ${ps.g.label}: ${ps.g.fmt(ps.now)}, target ${ps.g.fmt(ps.p.target)}${ps.hit ? '. Goal reached!' : ''}`;
      } else planNote = 'Ended early, so this session is still open in your plan.';
    }
    const chAfter = weeklyChallenges().filter(ch => weekTotals()[ch.key] >= ch.goal).length; xp += (chAfter - chBefore) * 250;
    d.xp += xp;
  }
  save(true);
  const after = level(), newC = COURSES.filter(x => x.level > before && x.level <= after);
  const T = (k, v) => `<div class="stat"><b>${v}</b><span>${k}</span></div>`;
  setTimeout(() => modal(`<p class="k">${finishedCourse ? 'Finished' : 'Session complete'}${pos ? ` · ${ordinal(pos)} of ${R.rivals.length + 1}` : ''}</p><h2 style="font-size:40px">${esc(entry.name)}</h2>
    ${pr ? `<p class="note" style="color:var(--ink);background:#ff5a3630">New personal record: ${fmtTime(time, true)}${prev ? ` (${(prev.time - time).toFixed(1)} s faster)` : ''}</p>` : prev && finishedCourse ? `<p class="note">Record ${fmtTime(prev.time, true)} · you were ${(time - prev.time).toFixed(1)} s slower</p>` : ''}
    ${testRes ? `<p class="note" style="color:var(--ink)">${esc(testRes.note)}</p>` : ''}
    ${planNote ? `<p class="note">${esc(planNote)}</p>` : ''}
    <div class="grid g3">${T('Time', fmtTime(time))}${T('Distance', fmtU(U.dist(dist)))}${T('Avg power', a.avgP + ' W')}${T('Normalised', a.np + ' W')}${T('Max power', a.maxP + ' W')}${T('Avg HR', (a.avgHR || '—') + ' bpm')}${T('Energy', fmtU(U.energy(me.kcal)))}${T(kind === 'row' ? 'Avg split' : 'Climbing', kind === 'row' ? U.pace(dist / Math.max(1, time))[0] : fmtU(U.elev(a.climb)))}${T('Training load', a.tss + ' TSS')}</div>
    ${R.t > 60 ? `<p class="note">+${xp} XP${after > before ? ` · Level ${after}!` : ''}${newC.length ? ` · Unlocked: ${newC.map(x => esc(x.name)).join(', ')}` : ''}</p>` : ''}
    ${svgLines([{ n: 'W', c: '#ff5a36', v: downs(R.rec.map(x => x.p), 150) }, ...(R.rec.some(x => x.hr) ? [{ n: 'bpm', c: '#ff8ab0', v: downs(R.rec.map(x => x.hr), 150) }] : [])], null, 150)}
    <div class="row" style="margin-top:14px"><button class="btn pri" id="fx">Done</button><button class="btn" id="fa">Ride it again</button></div>`, b => {
    b.querySelector('#fx').onclick = () => { closeModal(); exitRide(); };
    b.querySelector('#fa').onclick = () => { const o = { course: R.c, mode: R.mode, workout: R.workout, test: R.test, testDist: R.testDist, difficulty: R.dif }; closeModal(); exitRide(true); startRide(o); };
  }), 1400);
}
function downs(arr, n) { if (arr.length <= n) return arr.length ? arr : [0, 0]; const out = [], k = arr.length / n; for (let i = 0; i < n; i++) { let s = 0, m = 0; for (let j = Math.floor(i * k); j < Math.floor((i + 1) * k); j++) { s += arr[j]; m++; } out.push(Math.round(s / Math.max(1, m))); } return out; }
function exitRide(silent) {
  if (!R) return; const c = R.c; R = null;
  $('hud').classList.remove('on'); $('cd').classList.remove('on');
  if (silent) return;
  $('ui').style.display = ''; attract(c); go(screen);
}

// ---------------- onboarding ----------------
function onboarding() {
  const p = D().profile;
  modal(`<h2 style="font-size:36px">Welcome to VeloRow</h2><p class="sub">A few details set your starting target power, heart-rate zones and calorie maths. You can change them any time in Settings.</p>
   <div class="field"><label>Main machine</label><select id="o_m"><option value="bike">Wattbike / smart bike</option><option value="row">Rowing machine</option></select></div>
   <div class="field"><label>Sex</label><select id="o_s"><option value="male">Male</option><option value="female">Female</option></select></div>
   <div class="field"><label for="o_a">Age</label><input id="o_a" type="number" value="${p.age}"></div>
   <div class="field"><label for="o_w">Weight (kg)</label><input id="o_w" type="number" value="${p.weight}"></div>
   <div class="field"><label for="o_h">Height (cm)</label><input id="o_h" type="number" value="${p.height}"></div>
   <div class="field"><label>Fitness</label><select id="o_l"><option value="beginner">Beginner</option><option value="intermediate" selected>Intermediate</option><option value="trained">Trained</option><option value="advanced">Advanced</option><option value="elite">Elite</option></select></div>
   <p class="note">Tip: take the Ramp Test or 2K Row Test in Goals to measure exactly where you're starting from.</p>
   <div class="row"><button class="btn pri" id="o_go">Let's go</button></div>`, b => {
    b.querySelector('#o_go').onclick = () => { const g = id => b.querySelector(id).value; D().settings.machine = g('#o_m'); Object.assign(p, { sex: g('#o_s'), age: +g('#o_a') || 30, weight: +g('#o_w') || 75, height: +g('#o_h') || 178, level: g('#o_l') }); D().onboarded = true; save(true); closeModal(); go('home'); };
  });
}

// ---------------- main loop ----------------
let last = performance.now(), frames = 0, perf = { t: 0, n: 0, done: false };
function adaptQuality(dt) {
  if (perf.done || R || frames < 30) return; perf.t += dt; perf.n++;
  if (perf.t > 5) { perf.done = true; const fps = perf.n / perf.t, order = ['low', 'medium', 'high', 'ultra'], cur = order.indexOf(D().settings.quality);
    if (fps < 30 && cur > 0 && !D().settings.qualityLocked) { const q = order[cur - 1]; D().settings.quality = q; save(); world.setQuality(q); if (A) attract(A.c, { solo: A.solo, d: A.me.d }); toast(`Graphics set to ${q} for smoother frames (change in Settings)`, 4000); if (cur - 1 > 0) setTimeout(() => { perf = { t: 0, n: 0, done: false }; }, 1500); }
  }
}
let dynT = 0, dynN = 0;
function dynRes(dt) { if (document.hidden) return; dynT += dt; dynN++; if (dynT < 2) return; world.tuneRes(dynN / dynT); dynT = dynN = 0; }
let packing = false;
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (packing) { requestAnimationFrame(loop); return; } // the 3D view rests while the app download is packed
  try { if (R) stepRide(dt); else if (A) stepAttract(dt); world.render(); adaptQuality(dt); dynRes(dt); }
  catch (e) { console.error(e); }
  if (++frames === 3) { $('boot').classList.add('gone'); }
  requestAnimationFrame(loop);
}
dev.on(e => { if (e.type === 'status') { renderTop(); if (R) renderSim(); } });
boot('Generating terrain…', 75);
setTimeout(async () => {
  boot('Loading Blender models…', 50);
  await loadAssets(p => boot('Loading Blender models…', 50 + p * 30));
  attract(featured());
  go('home');
  requestAnimationFrame(loop);
  if (!D().onboarded) setTimeout(onboarding, 600);
  connectDB(() => { go(screen); });
  window.__velorow = { world, D, startRide, course, go, R: () => R, ff: s => { for (let i = 0; i < s * 10; i++) stepRide(0.1); }, cam: m => { world.camMode = m; world.camInit = false; } };
}, 30);
