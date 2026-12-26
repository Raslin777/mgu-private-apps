'use strict';
// Pictures of the race nights: preview/night-*.png, in the full and in the small size. The nights in them are played on the
// relay's own code beside this folder; nobody in them is real.
//   node tools/preview-nights.cjs [part of a name ...]
//   node tools/preview-nights.cjs --guide          draws all and puts the README's into previews/
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..'), app = path.join(root, 'apps', 'ghost_race'), out = path.join(root, 'preview');
const { shot, Recorder, FULL, SMALL } = require('./shot.cjs');
const { fakeCar } = require(path.join(root, 'tests', 'fake-car.cjs'));
const { relay } = require(path.join(root, 'tests', 'relay-stand-in.cjs'));
const { TABS } = require(path.join(app, 'pages'));
const { results } = require(path.join(app, 'rules'));
const guide = process.argv[2] === '--guide', only = guide ? [] : process.argv.slice(2), known = [], pause = ms => new Promise(done => setTimeout(done, ms));
const waits = c => c.world.nights.busy || Object.keys(c.world.nights.asked).length || c.world.rivalBusy;
const soon = async () => { await pause(1); for (let i = 0; i < 1000 && known.some(waits); i++) await pause(2); };
if (!fs.existsSync(out)) fs.mkdirSync(out);
const picture = (name, c) => {
  if (only.length && !only.some(o => name.indexOf(o) >= 0)) return;
  [['', FULL], ['-small', SMALL]].forEach((s) => { const r = shot(path.join(out, 'night-' + name + s[0] + '.png'), s[1], cv => c.pages.draw(cv, s[1], c.t.now), { names: TABS.concat('Settings'), on: c.pages.page, badges: [] }); if (!s[0]) console.log(name + ': ' + Math.round(r.words().length * 4 / 1024) + ' KB, ' + r.targets.length + ' to press'); });
};
const press = (c, key) => { const cv = new Recorder(1600, 520); cv.own = true; c.pages.draw(cv, FULL, c.t.now); const t = cv.targets.filter(q => q.key === key)[0]; if (!t) throw new Error('nothing named ' + key + ': ' + cv.targets.map(q => q.key).join(' ')); t.run(); };
const pull = p => Array.from({ length: 260 }, (_, i) => [i * 100, Math.round(Math.min(280, 285 * (1 - Math.exp(-i / 10 * p / 11.6))) * 100) / 100]);
const made = new Map();
function trace(s) { if (!made.has(s)) { let a = 0.3, b = 4; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (results(pull(m)).quarter > s) a = m; else b = m; } made.set(s, pull(b)); } return made.get(s); }
let ids = 0;

(async () => {
  const t = { now: Date.parse('2026-12-26T23:10:00Z') }, net = await relay(() => t.now), cars = {};
  const driver = async (name, model, cls) => { const c = fakeCar({ t, get: net.get }); c.world.store.set('car', { model, class: cls || 'stock' }); await new Promise((done, no) => c.world.takeName(name, r => (r.ok ? done() : no(new Error(r.why))))); cars[name] = c; known.push(c); return c; };
  const see = async (c, code, sub) => { c.world.note = null; c.world.nights.close(); c.pages.page = 1; c.pages.all[1].see(code, sub); c.world.nights.open(code); await soon(); c.world.nights.load('open'); await soon(); c.world.note = null; };
  const make = async (c, o) => { c.world.nights.make(Object.assign({ course: 'quarter', size: 0, rule: 'quick', cars: 'both', when: 'tonight', open: 'all' }, o)); await soon(); if (!c.world.nights.night) throw new Error(c.world.note.text); return c.world.nights.night.code; };
  const join = async (c, code) => { c.world.nights.open(code); await soon(); c.world.nights.join(); await soon(); if (!c.world.nights.night.in) throw new Error(c.world.note.text); };
  const run = async (c, code, s) => { const w = c.world, r = { id: (++ids).toString(16).padStart(32, '0'), at: w.wall(), car: Object.assign({}, w.store.data.car), result: results(trace(s)), trace: trace(s), rival: null, sent: null }; w.store.data.runs.unshift(r); w.nights.open(code); await soon(); w.nights.count(r, w.nights.night); await soon(); if (w.note && w.note.bad) throw new Error(w.note.text); w.note = null; return r; };
  const say = async (c, code, s) => { c.world.nights.open(code); await soon(); c.world.nights.act('predict', { s }); await soon(); };
  const later = min => { t.now += min * 60000; };
  const you = await driver('Night Owl', 'BMW M340i'), others = {};
  for (const [n, m, k] of [['Example One', 'Toyota Supra'], ['Example Two', 'BMW M3', 'tuned'], ['Example Three', 'Golf R'], ['Example Four', 'BMW M240i'], ['Example Five', 'Audi RS3', 'tuned'], ['Example Six', 'BMW M5'], ['Example Seven', 'Mustang GT']]) others[n.slice(8)] = await driver(n, m, k);
  const o = others;
  you.pages.open(1); await soon(); picture('1-empty', you);

  // two nights that are over, for the hall
  const old = await make(o.Six, { name: 'Holiday Drag Night' }); await join(o.Two, old); await run(o.Six, old, 11.36); await run(o.Two, old, 11.62); o.Six.world.nights.open(old); await soon(); o.Six.world.nights.act('end'); await soon();
  later(20); const old2 = await make(o.One, { name: 'Friday Eighth', course: 'eighth' }); await join(o.Six, old2); await run(o.One, old2, 12.02); await run(o.Six, old2, 11.4); o.One.world.nights.open(old2); await soon(); o.One.world.nights.act('end'); await soon();
  later(15);

  // tonight's best run
  const best = await make(o.One, { name: 'Saturday Night Quarter' }); for (const c of [you, o.Two, o.Three, o.Four, o.Seven]) await join(c, best);
  await run(o.Two, best, 11.62); later(4); await run(o.One, best, 11.94); later(3); await run(you, best, 12.38); later(5); await run(o.Four, best, 12.71); later(2); await run(o.Three, best, 13.05); later(6);
  // a bracket of eight that people join
  const lobby = await make(you, { name: 'Weekend Bracket', size: 8, when: 'weekend', open: 'code' }); for (const c of [o.One, o.Three, o.Four, o.Seven]) await join(c, lobby); await run(o.One, lobby, 11.98); await run(o.Four, lobby, 12.66);
  // an invitation, and one that starts tomorrow
  const g = o.Two.world.groups.create(); o.Two.world.groups.rename(g.id, 'Track Night'); const mine = you.world.nights.night.drivers.filter(d => d.you)[0].id; o.Two.world.groups.put(g.id, { racer: mine, name: 'Night Owl' }, true);
  await make(o.Two, { name: 'Tuned Bracket', size: 4, cars: 'both', when: 'day', day: 1, open: 'group', group: o.Two.world.groups.get(g.id), course: 'sixty' });
  await make(o.Five, { name: 'Closest Call', rule: 'near', when: 'week' });

  you.world.nights.lists.open = null; you.pages.page = 1; you.pages.all[1]._go('home'); you.world.nights.load('open'); await soon(); you.world.note = null; picture('2-list', you);
  press(you, 'hall'); you.world.nights.load('hall'); await soon(); picture('3-hall', you); press(you, 'leave');
  press(you, 'new'); picture('4-new', you); press(you, 'open:group'); picture('4-new-group', you); press(you, 'leave'); press(you, 'when:day'); picture('4-new-day', you); press(you, 'leave'); press(you, 'name'); picture('4-new-name', you); press(you, 'leave'); press(you, 'leave');
  press(you, 'code'); picture('5-code-empty', you); you.pages.all[1].typed = best; you.world.nights.open(best); await soon(); picture('5-code-in', you);
  const guest = o.Five; await see(guest, best); guest.pages.all[1]._go('code'); guest.pages.all[1].typed = lobby; guest.world.nights.open(lobby); await soon(); picture('5-code-found', guest); guest.pages.all[1].typed = 'ABCDEF'; guest.world.nights.open('ABCDEF'); await soon(); picture('5-code-none', guest);
  await see(you, lobby); picture('6-lobby-host', you); await see(o.Three, lobby); picture('6-lobby-guest', o.Three);
  await see(you, best); picture('7-best', you); await see(o.Two, best); picture('7-best-leads', o.Two); await see(o.Seven, best); picture('7-best-no-run', o.Seven); await see(guest, best); picture('7-best-not-in', guest); await see(o.One, best, 'share'); picture('7-best-share', o.One);

  // closest to the own prediction
  const near = await make(you, { name: 'Call Your Shot', rule: 'near' }); for (const c of [o.One, o.Three, o.Four]) await join(c, near); await say(o.One, near, 11.9); later(1); await run(o.One, near, 11.94); await say(o.Three, near, 13.1); later(1); await run(o.Three, near, 13.05);
  await see(you, near); picture('8-near-first', you); press(you, 'call'); '12.4'.split('').forEach(k => press(you, 'p:' + k)); picture('8-near-call', you); await say(you, near, 12.3); later(1); await run(you, near, 12.38); await see(you, near); picture('8-near', you);

  // the bracket of eight goes on
  await run(you, lobby, 13.2); await run(o.Three, lobby, 13.05); you.world.nights.open(lobby); await soon(); you.world.nights.act('draw'); await soon(); later(1);
  await see(you, lobby); picture('9-bracket-start', you); press(you, 'mine'); picture('9-match-first', you);
  const foe = you.world.nights.rivalOf(you.world.nights.night), by = foe.stock ? null : Object.keys(o).filter(k => o[k].world.store.data.name === foe.name)[0];
  if (by) await run(o[by], lobby, 12.61); await run(you, lobby, 12.44); await run(you, lobby, 12.52); await see(you, lobby); picture('9-bracket', you); press(you, 'mine'); picture('9-match', you);
  // the question after a run
  you.pages.open(0); const w = you.world; w.race.setCourse('quarter'); you.run(1500, () => 0); const go = you.launch(1.02); you.run(16000, s => (s < 14 ? go(s) : 0)); await soon(); w.nights.load('open'); await soon(); picture('10-slip', you); press(you, 'night'); picture('10-ask', you); you.pages.open(5); picture('10-runs', you);
  // until the final and its end
  const quick = [[you, 11.8], [o.One, 11.96], [o.Four, 12.4], [o.Three, 12.9]];
  for (let i = 0; i < 6; i++) {
    you.world.nights.open(lobby); await soon(); const n = you.world.nights.night; if (n.state !== 'open') break;
    for (const [c, s] of quick.slice().reverse()) { c.world.nights.open(lobby); await soon(); if (c === you) { if (n.stage === 2) { await see(you, lobby); picture('11-semifinal', you); } if (n.stage === n.stages - 1) { await see(you, lobby); picture('11-final', you); press(you, 'mine'); picture('11-final-match', you); } } if (c.world.nights.night.why === '') await run(c, lobby, Math.round((s - i / 50) * 100) / 100); }
    you.world.nights.open(lobby); await soon(); if (you.world.nights.night.stage === n.stage) t.now += Math.max(0, n.until - t.now) + 1000;
  }
  await see(you, lobby); picture('12-champion', you); press(you, 'all'); picture('12-champion-bracket', you); const other = Object.keys(o).map(k => o[k]).filter(c => c !== o.Five)[0]; await see(other, lobby); picture('12-champion-other', other); await see(other, best); picture('12-champion-best', other);

  // brackets of four and of sixteen
  for (const size of [4, 16]) {
    const code = await make(you, { name: size === 4 ? 'Quick Four' : 'Big Sixteen', size }); for (const c of Object.keys(o).map(k => o[k]).slice(0, size === 4 ? 3 : 7)) { await join(c, code); await run(c, code, 11.5 + Math.round(Math.sin(ids * 7) * 60) / 100); } await run(you, code, 12.4);
    you.world.nights.open(code); await soon(); you.world.nights.act(size === 4 ? 'end' : 'draw'); await soon(); if (size === 4) { const c4 = await make(you, { name: 'Quick Four', size }); await join(o.One, c4); await join(o.Four, c4); await run(you, c4, 12.4); await run(o.One, c4, 11.9); you.world.nights.act('draw'); await soon(); await run(o.One, c4, 11.95); await see(you, c4); picture('13-four', you); continue; }
    await see(you, code); picture('14-sixteen', you); press(you, 'half:Lower half'); picture('14-sixteen-low', you); press(you, 'half:Final'); picture('14-sixteen-final', you);
  }
  // the leaderboard with a crown
  const id = Array.from(you.world.nights.crowns); you.world.online.board = { v: 1, stock: { sixty: [], eighth: [], roll: [], quarter: ['Example Six', 'Example One', 'Night Owl', 'Example Four'].map((n, i) => ({ id: String(i + 1).repeat(32), driver: i === 2 || i === 0 ? id[i ? 1 : 0] || id[0] : 'e'.repeat(15) + i, name: n, model: ['BMW M5', 'Toyota Supra', 'BMW M340i', 'BMW M240i'][i], s: [11.36, 11.94, 12.1, 12.66][i], entry: i })) }, tuned: { sixty: [], eighth: [], quarter: [], roll: [] } }; you.world.online.boardAt = t.now; you.world.stamp++; you.world.note = null; you.pages.open(4); await soon(); picture('15-crown', you);
  net.state.off = true; const lost = fakeCar({ t, get: net.get }); known.push(lost); lost.pages.open(1); lost.world.nights.load('open'); await soon(); picture('16-offline', lost);
  const GUIDE = { '2-list': 'race-nights', '4-new': 'race-night-new', '6-lobby-host': 'race-night-code', '7-best': 'race-night-best-run', '8-near-call': 'race-night-your-time', '11-final': 'race-night-bracket', '9-match': 'race-night-match', '10-ask': 'race-night-question', '12-champion': 'race-night-champion', '3-hall': 'hall-of-champions', '15-crown': 'leaderboard-crown' };
  if (guide) Object.keys(GUIDE).forEach(k => fs.copyFileSync(path.join(out, 'night-' + k + '.png'), path.join(root, 'previews', GUIDE[k] + '.png')));
})().catch((e) => { console.error(e); process.exit(1); });
