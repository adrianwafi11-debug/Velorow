// Goal-based training plans: every plan has a measurable goal, phases that build on each other,
// check-ins along the way and a goal day at the end.
import { clamp, fmtTime, todayStr } from './util.js';
import { COURSES, WORKOUTS } from './data.js';
import * as SIM from './sim.js';

export const workoutOf = ([k, ...a]) => WORKOUTS[k](...a);
const thrOf = (d, m) => m === 'row' ? d.profile.rowFtp || SIM.estimateRowFTP(d.profile) : d.profile.ftp || SIM.estimateFTP(d.profile);

// ---------- predictions, using the same physics as the ride itself ----------
const DORNEY_DRAG = 2.8 * 1.058; // Concept2 formula plus Dorney Lake's light chop
const rowTime2k = P => 2000 / Math.cbrt(P / DORNEY_DRAG);
const rowPower2k = t => DORNEY_DRAG * (2000 / t) ** 3;
const TEST2K = 1.25; // the 2K test sets the threshold at 80% of 2K power
const CLIMB = 0.9;   // share of threshold most riders hold up Alpe d'Huez
function climbTime(P, mass) {
  const p = COURSES.find(c => c.id === 'alpe').profile, st = { v: 0 }; let d = 0, t = 0, i = 1;
  while (i < p.length && t < 5 * 3600) {
    SIM.bikeStep(st, P, (p[i][1] - p[i - 1][1]) / ((p[i][0] - p[i - 1][0]) * 1000), 0.5, { mass });
    d += st.v * 0.5; t += 0.5; while (i < p.length && d >= p[i][0] * 1000) i++;
  }
  return Math.round(t);
}
function climbPower(time, mass) { let lo = 40, hi = 700; for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (climbTime(m, mass) > time) lo = m; else hi = m; } return hi; }
// minutes needed to ride `km` at endurance pace on rolling roads
function rideMinutes(km, d) { const st = { v: 5 }; for (let i = 0; i < 400; i++) SIM.bikeStep(st, thrOf(d, 'bike') * 0.66, 0, 0.5, { mass: d.profile.weight }); return km * 1000 / (st.v * 0.9) / 60; }

// ---------- goals ----------
// now(d, p): the current value · suggest(from, gain, d, p): a realistic target · step: how it is typed in
const since = (d, p) => d.history.filter(h => h.ts >= p.startTs);
const testsOf = (d, p, id) => { const all = d.tests.filter(t => t.id === id), mine = all.filter(t => t.date >= p.start); return mine.length ? mine : all.slice(0, 1); };
const GOALS = {
  thr: { label: 'Threshold power', unit: 'W', fmt: v => `${Math.round(v)} W`, range: f => [f + 1, Math.round(f * 1.3)],
    now: (d, p) => thrOf(d, p.machine), suggest: (f, g) => Math.max(f + 1, Math.round(f * (1 + g))) },
  row2k: { label: '2,000 m time', unit: 'min:sec', time: true, lower: true, fmt: v => fmtTime(v), range: f => [Math.round(f * 0.85), Math.ceil(f) - 1],
    now: (d, p) => { const t = testsOf(d, p, 'row2k'); return t.length ? Math.min(...t.map(x => x.time)) : Math.round(rowTime2k(thrOf(d, 'row') * TEST2K)); },
    suggest: (f, g) => Math.min(Math.ceil(f) - 1, Math.round(f / Math.cbrt(1 + g))) },
  climb: { label: 'Alpe d’Huez time', unit: 'h:min:sec', time: true, lower: true, fmt: v => fmtTime(v), range: f => [Math.round(f * 0.75), Math.ceil(f) - 1],
    now: (d, p) => { const r = since(d, p).filter(h => h.course === 'alpe' && h.mode === 'course' && h.finished); return r.length ? Math.min(...r.map(h => h.dur)) : climbTime(thrOf(d, 'bike') * CLIMB, d.profile.weight); },
    suggest: (f, g, d) => Math.min(f - 1, climbTime(climbPower(f, d.profile.weight) * (1 + g), d.profile.weight)) },
  sprint: { label: '15-second sprint', unit: 'W', fmt: v => `${Math.round(v)} W`, range: f => [f + 1, Math.round(f * 1.5)],
    now: (d, p) => { const t = testsOf(d, p, 'sprint15'); return t.length ? Math.max(...t.map(x => x.value)) : thrOf(d, p.machine) * 3; }, suggest: (f, g) => Math.round(f * (1 + g * 1.5)) },
  mins: { label: 'Longest session', unit: 'minutes', total: true, fmt: v => `${Math.floor(v)} min`, range: () => [20, 60],
    now: (d, p) => Math.max(0, ...since(d, p).map(h => h.dur / 60)), suggest: () => 30 },
  dist: { label: 'Longest ride', unit: 'km', total: true, fmt: v => `${Math.floor(v)} km`, range: () => [40, 160],
    now: (d, p) => Math.max(0, ...since(d, p).filter(h => h.kind === 'bike').map(h => h.dist / 1000)), suggest: () => 100 },
  kcal: { label: 'Calories burned', unit: 'kcal', total: true, fmt: v => `${Math.round(v).toLocaleString()} kcal`, range: (f, s) => [Math.round(s * 0.6), Math.round(s * 1.4)],
    now: (d, p) => since(d, p).reduce((s, h) => s + h.kcal, 0), suggest: (f, g, d, p) => Math.round(planKcal(d, p, 1) * 0.9 / 100) * 100 },
};
export const goalOf = def => GOALS[def.metric];

// ---------- plans ----------
// gen(x) => one entry per week: [phase, what the week is for, sessions]
// x.goal: goal effort as a share of threshold · x.target: the target itself · x.scale: volume that fits the target
export const PLANS = [
  { id: 'base', name: 'Aerobic Base Builder', goal: 'Long-term strength & endurance', metric: 'thr', weeks: 12, perWeek: 4, level: 'All levels',
    desc: 'Easy volume first, then strength, then sustained power. Tests in weeks 1, 8 and 12 show your threshold rising.',
    gen: x => [
      ['Foundation', 'Find your starting point, then keep it easy.', [['test', 'ftp20'], ['endurance', 50], ['endurance', 60]]],
      ['Foundation', 'First tempo and strength work.', [['endurance', 55], ['tempo', 2], ['strength', 3], ['endurance', 70]]],
      ['Foundation', 'Longer tempo, longer weekend session.', [['endurance', 60], ['tempo', 3], ['strength', 3], ['endurance', 80]]],
      ['Recovery', 'Back off so the work sinks in.', [['recovery', 30], ['endurance', 45], ['tempo', 2]]],
      ['Strength', 'More low-cadence force.', [['strength', 4], ['endurance', 60], ['tempo', 3], ['endurance', 90]]],
      ['Strength', 'Sweet spot joins the mix.', [['strength', 5], ['endurance', 65], ['sweetspot', 2], ['endurance', 95]]],
      ['Strength', 'The biggest strength week.', [['strength', 6], ['tempo', 4], ['endurance', 70], ['endurance', 105]]],
      ['Recovery', 'Rest, then check your progress.', [['recovery', 30], ['endurance', 45], ['test', 'ftp20']]],
      ['Build', 'Turn the base into sustained power.', [['sweetspot', 3], ['endurance', 70], ['tempo', 4], ['endurance', 110]]],
      ['Build', 'First threshold blocks and your longest session.', [['sweetspot', 3], ['threshold', 2], ['endurance', 70], ['endurance', 120]]],
      ['Build', 'Get used to your goal power.', [['sweetspot', 4], ['goalpow', 3, 8, x.goal], ['endurance', 60], ['endurance', 90]]],
      ['Goal week', 'Freshen up, then go for your target.', [['recovery', 30], ['openers'], ['test', 'ftp20']]],
    ] },
  { id: 'burn', name: 'Fat Loss & Fitness', goal: 'Burn calories & lose weight', metric: 'kcal', weeks: 8, perWeek: 5, level: 'Beginner–intermediate',
    desc: 'Works towards a total calorie burn. Session lengths are set to reach your target, with intervals that grow. Pair it with a modest calorie deficit.',
    gen: x => { const f = m => ['fatburn', Math.max(20, Math.round(m * x.scale / 5) * 5)]; return [
      ['Get going', 'Build the habit with steady sessions.', [f(40), ['hiit', 6], f(45), ['tempo', 2], f(50)]],
      ['Get going', 'A little longer, a little sharper.', [f(45), ['hiit', 8], f(50), ['tempo', 2], f(55)]],
      ['Get going', 'Tempo steps up.', [f(50), ['hiit', 10], f(50), ['tempo', 3], f(65)]],
      ['Recovery', 'An easier week to stay fresh.', [['recovery', 30], f(45), ['hiit', 6], f(50)]],
      ['Burn', 'Sweet spot: more work in the same time.', [f(55), ['hiit', 10], f(55), ['sweetspot', 2], f(70)]],
      ['Burn', 'More intervals, longer steady work.', [f(55), ['hiit', 12], f(60), ['pyramid'], f(75)]],
      ['Burn', 'The biggest week of the plan.', [f(60), ['vo2', 4], f(60), ['hiit', 12], f(80)]],
      ['Goal week', 'Finish with your longest burn.', [f(50), ['hiit', 8], ['tempo', 2], f(90)]],
    ]; } },
  { id: 'ftp', name: 'FTP Booster', goal: 'Raise your threshold power', metric: 'thr', weeks: 6, perWeek: 4, level: 'Intermediate',
    desc: 'Sweet spot, then threshold, then efforts at your goal power. Tests in weeks 1, 4 and 6.',
    gen: x => [
      ['Baseline', 'Test, then settle in with sweet spot.', [['test', 'ftp20'], ['endurance', 60], ['sweetspot', 2], ['endurance', 60]]],
      ['Build', 'More time just under threshold.', [['sweetspot', 3], ['endurance', 60], ['threshold', 2], ['endurance', 75]]],
      ['Build', 'The biggest load of the plan.', [['sweetspot', 4], ['threshold', 3], ['overunder', 2], ['endurance', 75]]],
      ['Recovery', 'Rest, then re-test to reset your targets.', [['recovery', 30], ['endurance', 45], ['test', 'ftp20']]],
      ['Peak', 'Short of volume, high on quality: work at your goal power.', [['vo2', 5], ['goalpow', 4, 8, x.goal], ['endurance', 60], ['overunder', 3]]],
      ['Goal week', 'Freshen up, then go for your target.', [['recovery', 30], ['openers'], ['test', 'ftp20']]],
    ] },
  { id: 'climb', name: "Climber's Program", goal: 'Get faster up the mountains', metric: 'climb', machine: 'bike', weeks: 10, perWeek: 4, level: 'Intermediate–advanced',
    desc: 'Low-cadence strength, then threshold, then goal-pace climbing on bigger and bigger mountains, finishing with your timed ride up Alpe d’Huez.',
    gen: x => [
      ['Strength', 'Test, then a first short climb.', [['test', 'ftp20'], ['strength', 3], ['endurance', 60], ['course', 'boxhill']]],
      ['Strength', 'Big gears and steep cobbles.', [['strength', 4], ['endurance', 60], ['tempo', 3], ['course', 'kwaremont']]],
      ['Strength', 'Your first long mountain.', [['strength', 5], ['sweetspot', 3], ['endurance', 75], ['course', 'calobra']]],
      ['Recovery', 'An easy week before the hard climbing.', [['recovery', 30], ['endurance', 45], ['course', 'boxhill']]],
      ['Threshold', 'Long blocks at your limit.', [['threshold', 2], ['strength', 5], ['endurance', 75], ['course', 'trollstigen']]],
      ['Threshold', 'Raise the ceiling above threshold.', [['threshold', 3], ['vo2', 4], ['endurance', 75], ['course', 'calobra']]],
      ['Recovery', 'Rest, then re-test. Your predicted time updates.', [['recovery', 30], ['endurance', 45], ['test', 'ftp20']]],
      ['Peak', 'Practise the power your target time needs.', [['threshold', 4], ['goalpow', 3, 12, x.goal], ['endurance', 60], ['course', 'tourmalet']]],
      ['Peak', 'Longest goal-pace blocks, then a sharp climb.', [['vo2', 5], ['goalpow', 3, 15, x.goal], ['endurance', 60], ['course', 'trollstigen']]],
      ['Goal week', 'Freshen up, then race the 21 hairpins.', [['recovery', 40], ['openers'], ['course', 'alpe', x.goal]]],
    ] },
  { id: 'row2k', name: '2K Row Ready', goal: 'Your best 2,000 m', metric: 'row2k', machine: 'row', weeks: 8, perWeek: 4, level: 'All levels',
    desc: 'Steady metres first, then intervals at your goal 2K pace that get longer until test day. 2K tests in weeks 1, 4 and 8.',
    gen: x => [
      ['Base', 'Set your baseline 2K, then steady rowing.', [['test', 'row2k'], ['endurance', 40], ['strength', 3], ['endurance', 45]]],
      ['Base', 'More metres, first threshold work.', [['endurance', 45], ['threshold', 2], ['endurance', 50], ['course', 'henley']]],
      ['Base', 'Threshold grows, VO2 begins.', [['endurance', 50], ['threshold', 3], ['vo2', 4], ['course', 'rotsee']]],
      ['Recovery', 'Rest, then check your 2K.', [['recovery', 25], ['endurance', 40], ['test', 'row2k']]],
      ['Race pace', 'Meet your goal pace in short pieces.', [['race2k', 5, 500, x.goal, x.target], ['endurance', 55], ['threshold', 3], ['vo2', 5]]],
      ['Race pace', 'More of it, and longer.', [['race2k', 7, 500, x.goal, x.target], ['endurance', 60], ['overunder', 2], ['race2k', 4, 750, x.goal, x.target]]],
      ['Race pace', 'The hardest week: long pieces at goal pace.', [['race2k', 8, 500, x.goal, x.target], ['endurance', 50], ['vo2', 4], ['race2k', 3, 1000, x.goal, x.target]]],
      ['Goal week', 'Freshen up, then race 2,000 m.', [['recovery', 25], ['openers'], ['test', 'row2k']]],
    ] },
  { id: 'c2', name: 'Couch to 30 Minutes', goal: 'Start from zero', metric: 'mins', weeks: 4, perWeek: 3, level: 'Beginner',
    desc: 'Short blocks with easy breaks that slowly join up into one non-stop session.',
    gen: x => { const n = v => Math.max(2, Math.round(v * x.target / 30)), m = v => Math.max(15, Math.round(v * x.target / 30)); return [
      ['First steps', 'Short blocks with plenty of rest.', [['build', n(4), 2], ['recovery', 12], ['build', n(5), 2]]],
      ['Longer blocks', 'Same idea, longer blocks.', [['build', n(4), 3], ['recovery', 15], ['build', n(4), 4]]],
      ['Join it up', 'The breaks start to disappear.', [['build', n(3), 6], ['endurance', m(18)], ['build', n(3), 7]]],
      ['Goal week', 'All the way through, no breaks.', [['recovery', 15], ['endurance', m(24)], ['endurance', x.target]]],
    ]; } },
  { id: 'gran', name: 'Gran Fondo / 100 km Prep', goal: 'Ride a long sportive', metric: 'dist', machine: 'bike', weeks: 16, perWeek: 4, level: 'Intermediate',
    desc: 'The weekend ride grows step by step to your target distance, with tempo and sweet spot midweek.',
    gen: x => { const L = f => ['endurance', Math.max(45, Math.round(x.rideMins * f / 5) * 5)]; return [
      ['Base', 'Test, then a first longer ride.', [['test', 'ftp20'], ['endurance', 50], L(0.35)]],
      ['Base', 'Steady riding and light tempo.', [['endurance', 50], ['tempo', 2], ['endurance', 60], L(0.42)]],
      ['Base', 'Halfway to your distance.', [['endurance', 60], ['tempo', 3], ['strength', 3], L(0.5)]],
      ['Recovery', 'An easy week.', [['recovery', 40], ['endurance', 60], ['tempo', 2]]],
      ['Strength', 'Low-cadence force for the hills.', [['strength', 4], ['endurance', 60], ['tempo', 3], L(0.5)]],
      ['Strength', 'Sweet spot begins.', [['strength', 4], ['endurance', 60], ['sweetspot', 2], L(0.57)]],
      ['Strength', 'The biggest strength week.', [['strength', 5], ['endurance', 60], ['sweetspot', 3], L(0.64)]],
      ['Recovery', 'Rest, then re-test to reset your targets.', [['recovery', 40], ['endurance', 60], ['test', 'ftp20']]],
      ['Build', 'Long sweet spot, longer rides.', [['sweetspot', 3], ['endurance', 60], ['tempo', 4], L(0.62)]],
      ['Build', 'Two hard days and a big weekend.', [['sweetspot', 4], ['endurance', 60], ['threshold', 2], L(0.7)]],
      ['Build', 'Over three quarters of the way there.', [['sweetspot', 4], ['endurance', 75], ['threshold', 3], L(0.78)]],
      ['Recovery', 'Absorb the build.', [['recovery', 40], ['endurance', 75], ['tempo', 2]]],
      ['Distance', 'Practise pacing, eating and drinking.', [['sweetspot', 3], ['endurance', 60], ['overunder', 2], L(0.8)]],
      ['Distance', 'Your longest ride before the big day.', [['tempo', 4], ['endurance', 75], ['sweetspot', 3], L(0.88)]],
      ['Taper', 'Less riding, fresher legs.', [['sweetspot', 2], ['endurance', 45], L(0.4)]],
      ['Goal week', 'Two easy spins, then the full distance.', [['recovery', 30], ['openers'], L(1)]],
    ]; } },
  { id: 'hybrid', name: 'Hybrid Strength Endurance', goal: 'Rowing + cycling all-rounder', metric: 'thr', weeks: 12, perWeek: 5, level: 'Intermediate',
    desc: 'Mixes road and water courses with strength, intervals and long steady work. Your threshold is tested in weeks 1, 8 and 12.',
    gen: x => [
      ['Foundation', 'Test, then steady work.', [['test', 'ftp20'], ['endurance', 45], ['strength', 3], ['course', 'richmond']]],
      ['Foundation', 'Strength and steady volume.', [['strength', 3], ['endurance', 50], ['tempo', 2], ['hiit', 6], ['course', 'boatrace']]],
      ['Foundation', 'A step up in every session.', [['strength', 4], ['endurance', 55], ['tempo', 3], ['hiit', 8], ['course', 'charles']]],
      ['Recovery', 'An easier week.', [['recovery', 30], ['endurance', 45], ['tempo', 2], ['course', 'rotsee']]],
      ['Strength', 'Longer force blocks.', [['strength', 5], ['endurance', 60], ['sweetspot', 2], ['hiit', 8], ['course', 'kwaremont']]],
      ['Strength', 'Sweet spot grows.', [['strength', 5], ['endurance', 65], ['sweetspot', 3], ['hiit', 10], ['course', 'boatrace']]],
      ['Strength', 'The biggest strength week.', [['strength', 6], ['endurance', 70], ['sweetspot', 3], ['vo2', 4], ['course', 'boxhill']]],
      ['Recovery', 'Rest, then check your progress.', [['recovery', 30], ['endurance', 45], ['test', 'ftp20']]],
      ['Race fit', 'Swap strength for speed.', [['threshold', 2], ['endurance', 65], ['vo2', 5], ['strength', 4], ['course', 'charles']]],
      ['Race fit', 'Longer threshold, more surges.', [['threshold', 3], ['endurance', 70], ['overunder', 2], ['vo2', 5], ['course', 'kwaremont']]],
      ['Race fit', 'Get used to your goal power.', [['goalpow', 4, 8, x.goal], ['endurance', 60], ['overunder', 3], ['hiit', 10], ['course', 'boatrace']]],
      ['Goal week', 'Freshen up, then go for your target.', [['recovery', 30], ['openers'], ['test', 'ftp20']]],
    ] },
  { id: 'sprint', name: 'Sprint Power', goal: 'Explosive top-end power', metric: 'sprint', weeks: 6, perWeek: 3, level: 'Advanced',
    desc: 'More sprints each week, backed by strength and VO2 work. Peak power is tested in weeks 1, 4 and 6.',
    gen: () => [
      ['Baseline', 'Test your peak, then learn the sprints.', [['test', 'sprint15'], ['sprint', 6], ['endurance', 50]]],
      ['Force', 'Add low-cadence strength.', [['sprint', 8], ['strength', 4], ['endurance', 50]]],
      ['Force', 'More of both.', [['sprint', 10], ['strength', 5], ['vo2', 4]]],
      ['Recovery', 'Rest, then check your peak.', [['recovery', 30], ['endurance', 45], ['test', 'sprint15']]],
      ['Speed', 'Repeat sprints when tired.', [['sprint', 12], ['vo2', 6], ['endurance', 45]]],
      ['Goal week', 'Fresh legs, one huge sprint.', [['recovery', 25], ['openers'], ['test', 'sprint15']]],
    ] },
];

// ---------- a rider's plan ----------
const GAIN = { beginner: 0.1, intermediate: 0.07, trained: 0.05, advanced: 0.035, elite: 0.02 }; // realistic gain over 8 weeks
export const planDef = p => PLANS.find(x => x.id === p?.id);
const suggestFor = (def, p, d) => goalOf(def).suggest(p.from, (GAIN[d.profile.level] ?? 0.07) * clamp(def.weeks / 8, 0.75, 1.5), d, p);

function planKcal(d, p, scale) {
  const m = p.machine, thr = thrOf(d, m); let k = 0;
  for (const [, , items] of planDef(p).gen({ scale })) for (const it of items) for (const [s, pct] of workoutOf(it).steps) k += SIM.kcalFor(thr * pct, s, m);
  return k;
}
function fitScale(d, p) { let lo = 0.3, hi = 2.5; for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (planKcal(d, p, m) * 0.9 < p.target) lo = m; else hi = m; } return hi; }
export function setTarget(p, d, target) {
  const def = planDef(p), s = suggestFor(def, p, d), [lo, hi] = goalOf(def).range(p.from, s);
  p.custom = target != null && target !== s;
  p.target = p.custom ? clamp(target, lo, hi) : s;
  if (def.metric === 'kcal') p.scale = fitScale(d, p);
  return p;
}
export function newPlan(id, d, machine) {
  const def = PLANS.find(x => x.id === id), p = { id, start: todayStr(), startTs: Date.now(), machine: def.machine || machine, done: {} };
  p.from = goalOf(def).total ? 0 : goalOf(def).now(d, p);
  return setTarget(p, d);
}
// plans started before goals existed get a target from today's fitness
export function ensurePlan(d, machine) {
  const p = d.plan; if (!p) return null; const def = planDef(p); if (!def) return null;
  if (p.target == null) { const [y, m, dd] = p.start.split('-').map(Number); p.startTs = +new Date(y, m - 1, dd); p.machine = def.machine || machine; p.done = p.done || {}; p.from = goalOf(def).total ? 0 : goalOf(def).now(d, p); setTarget(p, d); }
  return p;
}
export function planWeeks(p, d) {
  const def = planDef(p), g = goalOf(def), x = { target: p.target, scale: p.scale || 1, goal: 1 };
  if (def.metric === 'thr') x.goal = clamp(p.target / g.now(d, p), 1, 1.12);
  if (def.metric === 'row2k') x.goal = clamp(rowPower2k(p.target) / thrOf(d, 'row'), 1, 1.45);
  if (def.metric === 'climb') x.goal = clamp(climbPower(p.target, d.profile.weight) / thrOf(d, 'bike'), 0.8, 1.05);
  if (def.metric === 'dist') x.rideMins = Math.min(420, rideMinutes(p.target, d));
  x.goal = +x.goal.toFixed(3);
  return def.gen(x).map(([phase, focus, items], wi) => ({ w: wi + 1, phase, focus, items: items.map((it, i) => ({
    w: wi + 1, i, it, tag: wi === def.weeks - 1 && i === items.length - 1 ? 'Goal day' : it[0] === 'test' ? (wi ? 'Check-in' : 'Baseline') : '' })) }));
}
export function planStatus(p, d) {
  const def = planDef(p), g = goalOf(def), weeks = planWeeks(p, d), all = weeks.flatMap(w => w.items);
  const isDone = s => !!p.done[`${s.w}-${s.i}`], next = all.find(s => !isDone(s)) || null, now = g.now(d, p);
  const week = Math.max(1, Math.floor(Math.round((new Date(todayStr()) - new Date(p.start)) / 864e5) / 7) + 1);
  return {
    def, g, weeks, next, now, week, total: all.length, done: all.filter(isDone).length,
    behind: all.filter(s => s.w < week && !isDone(s)).length,
    check: all.find(s => s.tag && !isDone(s)) || null,
    hit: g.lower ? now <= p.target : now >= p.target, frac: clamp((now - p.from) / ((p.target - p.from) || 1), 0, 1),
  };
}
// Tick a session off. The baseline test replaces the estimated starting point (and target, unless the rider chose one).
export function completeSession(p, d, ref, entryId) {
  const def = planDef(p), g = goalOf(def), s = planWeeks(p, d)[ref.w - 1]?.items[ref.i], first = !p.done[`${ref.w}-${ref.i}`];
  p.done[`${ref.w}-${ref.i}`] = entryId;
  if (s?.tag === 'Baseline' && first && !g.total) {
    p.from = g.now(d, p); const [lo, hi] = g.range(p.from); setTarget(p, d, p.custom && p.target >= lo && p.target <= hi ? p.target : undefined);
  }
}
export function parseGoal(g, text) {
  const s = String(text).trim(); if (!g.time) return Math.round(parseFloat(s.replace(/,/g, '')));
  if (!/^\d+(:\d{1,2}){1,2}$/.test(s)) return NaN; return s.split(':').reduce((a, b) => a * 60 + +b, 0);
}
export const goalRange = (p, d) => { const def = planDef(p), s = suggestFor(def, p, d); return { s, r: goalOf(def).range(p.from, s) }; };
