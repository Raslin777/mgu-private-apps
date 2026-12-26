'use strict';
// Pictures of the pages and of the cluster strip, drawn on the PC with the app kit's own canvas: preview/*.png. The tabs
// above the page are the kit's own; the head unit's clock and status icons are not in these pictures.
//   node tools/preview.cjs [part of a name ...]   draws them, or only those
//   node tools/preview.cjs --guide                draws all and puts the README's into previews/
const fs = require('fs');
const path = require('path');
const Module = require('module');
const root = path.join(__dirname, '..'), app = path.join(root, 'apps', 'ghost_race'), out = path.join(root, 'preview');
const { shot, png, FULL, SMALL, Recorder } = require('./shot.cjs');
const { fakeCar } = require(path.join(root, 'tests', 'fake-car.cjs'));
const { TABS } = require(path.join(app, 'pages'));
const guide = process.argv[2] === '--guide', only = guide ? [] : process.argv.slice(2), strips = [];
const load = Module._load;
Module._load = function (name, parent) { return name === './kit/canvas' ? load.call(this, path.join(root, '.cache', 'idrive-kit', 'kit', 'runtime', 'canvas'), parent) : load.apply(this, arguments); };
const { ClusterView, W, H } = require(path.join(app, 'cluster'));
const { Canvas } = require(path.join(root, '.cache', 'idrive-kit', 'kit', 'runtime', 'canvas'));
Module._load = load;

const picture = (name, c, area) => {
  if (only.length && !only.some(o => name.indexOf(o) >= 0)) return;
  const t0 = process.hrtime(), r = shot(path.join(out, name + '.png'), area || FULL, cv => c.pages.draw(cv, area || FULL, c.t.now), { names: TABS.concat('Settings'), on: c.pages.page, badges: c.world.demo ? [{ text: 'SIMULATED', color: '#ffb300' }] : [] }), d = process.hrtime(t0);
  console.log(name + ': ' + Math.round(r.words().length * 4 / 1024) + ' KB, ' + r.targets.length + ' to press, ' + (d[0] * 1e3 + d[1] / 1e6).toFixed(0) + ' ms');
};
const press = (c, key) => {
  const cv = new Recorder(1600, 520); cv.own = true; c.pages.draw(cv, FULL, c.t.now);
  const t = cv.targets.filter(q => q.key === key)[0];
  if (!t) throw new Error('nothing named ' + key + ': ' + cv.targets.map(q => q.key).join(' '));
  t.run();
};
// The strip as the renderer puts it together from its layers.
function cluster(name, c, view, layers) {
  if (only.length && !only.some(o => name.indexOf(o) >= 0)) return;
  c.t.now += 200; view.update(c.world, c.t.now);
  const cv = new Canvas(W + 40, H + 40); cv.clear('#20262d');
  const all = Object.keys(layers).map(k => layers[k]).filter(l => l.on && l.px).sort((a, b) => a.z - b.z);
  all.forEach((l) => { for (let y = 0; y < l.h; y++) for (let x = 0; x < l.w; x++) { const i = (y * l.w + x) * 4, a = l.px[i + 3]; if (a) cv._blend(20 + l.x - (1920 - W) / 2 + x, 20 + l.y - 70 + y, [l.px[i], l.px[i + 1], l.px[i + 2], 255], a / 255); } });
  fs.writeFileSync(path.join(out, name + '.png'), png(cv)); strips.push(cv);
  console.log(name + ': ' + all.length + ' layers');
}
function fakeRenderer(layers) {
  let n = 0;
  return { ready: true, on() {}, connect() {}, close() {}, removeAllListeners() {}, image(o) { n++; layers[n] = Object.assign({ on: false }, o); return n; }, drop(r) { delete layers[r]; }, pixels(r, x, px) { layers[r].px = Buffer.from(px); }, set(r, o) { Object.assign(layers[r], o); if (o.visible !== undefined) layers[r].on = o.visible; } };
}

const lines = (names, base) => names.map((n, i) => ({ id: String(i + 1).repeat(32).slice(0, 32), driver: n[0].split('').reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7).toString(16).padStart(16, '0'), name: n[0], model: n[1], s: Math.round((base + i * 0.31) * 100) / 100, entry: i + 2 }));
const CODE = 'ABCD2345EFGH6789';           // the driver code in the pictures: nobody's
const first = fakeCar({ safe: false }); first.world.store.data.code = CODE;
picture('start-1-notice', first);
press(first, 'safe'); first.run(100);
picture('start-2-name', first);
const c = fakeCar(), w = c.world, layers = {}, view = new ClusterView(() => fakeRenderer(layers), console);
w.store.data.code = CODE; w.store.data.name = 'Night Owl'; w.store.data.car = { model: 'BMW M340i', class: 'stock' };
w.online.board = { v: 1, stock: { sixty: lines([['Example One', 'Supra']], 4.1), eighth: [], quarter: lines([['Example One', 'Supra'], ['Example Two', 'BMW M3'], ['Example Three', 'Golf R']], 11.62), roll: [] }, tuned: { sixty: [], eighth: [], quarter: [], roll: [] } };
w.online.boardAt = c.t.now - 40000; w.stamp++;
picture('race-1-no-rival', c);
const car = (make, words) => { const l = w.cars.find({ make, text: words, sort: 'new' }, 'quarter'); return l[0]; };
w.raceStock(car('Toyota', 'Supra 3.0'));
c.run(1500, () => 0);
picture('race-2-ready', c); cluster('cluster-1-ready', c, view, layers);
press(c, 'lights'); c.run(2600);
picture('race-3-lights', c); cluster('cluster-2-lights', c, view, layers);
c.run(800);
const go = c.launch(1.02);
c.run(5200, go);
picture('race-4-running', c); cluster('cluster-3-running', c, view, layers);
let at = 5.2; c.run(9000, s => (s + at < 13.6 ? go(s + at) : Math.max(0, go(13.6) - (s + at - 13.6) * 25)));
picture('race-5-slip', c); cluster('cluster-4-result', c, view, layers);
picture('race-6-slip-small', c, SMALL); c.run(3000, () => 0);
c.pages.open(2); picture('rivals-1-all', c);
press(c, 'pick:make'); picture('rivals-2-makes', c); press(c, 'v:BMW');
press(c, 'pick:model'); picture('rivals-3-models', c); press(c, 'leave');
press(c, 'pick:year'); press(c, 'v:2023'); press(c, 'pick:kind'); press(c, 'v:C'); press(c, 'within'); picture('rivals-4-filters', c);
press(c, 'search'); picture('rivals-5-search', c); press(c, 'leave');
press(c, 'clear'); press(c, 'show:stock'); picture('rivals-6-no-stock', c);
picture('rivals-7-small', c, SMALL);
press(c, 'show:stock');
c.pages.open(3); press(c, 'new'); 'TRACK'.split('').forEach((ch) => { const k = c.pages.all[3].board.keys.filter(q => String(q.ch).toUpperCase() === ch)[0]; press(c, k.name); }); picture('groups-1-name', c); press(c, 'main');
const g = w.groups.list[1]; w.groups.rename(g.id, 'Track Night'); w.stamp++; picture('groups-2-empty', c);
press(c, 'add');
const pick = (make, words) => { w.setFilter({ make, text: words }); const cv = new Recorder(1600, 520); cv.own = true; c.pages.draw(cv, FULL, c.t.now); const t = cv.targets.filter(q => /^r:s\d+$/.test(q.key))[0]; if (t) t.run(); w.clearFilter(); };
w.racers().slice(0, 2).forEach(e => w.toggle(g.id, e));
[['Ford', 'Mustang GT'], ['Tesla', 'Model 3 Performance'], ['BMW', 'M340i'], ['Chevrolet', 'Corvette']].forEach(p => pick(p[0], p[1]));
picture('groups-3-adding', c); w.setFilter({ make: 'BMW' }); picture('groups-4-adding-bmw', c); w.clearFilter(); press(c, 'done');
picture('groups-5-one', c); picture('groups-5-one-small', c, SMALL); press(c, 'leave');
w.toggle('favorites', w.racers()[2]); w.toggle('favorites', { type: 'stock', i: car('Porsche', '911 Turbo') }); w.groups.create(); w.stamp++;
picture('groups-6-all', c);
press(c, 'open:' + g.id); press(c, 'rivals'); picture('groups-7-race-them', c); press(c, 'pick:group'); picture('groups-8-choose', c); press(c, 'g:');
{ const cv = new Recorder(1600, 520); cv.own = true; c.pages.draw(cv, FULL, c.t.now); cv.targets.filter(q => /:side$/.test(q.key))[2].run(); } picture('groups-9-put-in', c); press(c, 'leave');
c.pages.open(4); press(c, 'group'); press(c, 'g:' + g.id); press(c, 'factory'); picture('groups-10-board', c); press(c, 'factory'); press(c, 'group'); press(c, 'g:');
c.pages.open(0); press(c, 'post'); picture('post-1-ask', c); picture('post-1-ask-small', c, SMALL); press(c, 'no');
c.pages.open(4); picture('board-1', c); press(c, 'factory'); picture('board-2-factory', c); press(c, 'race:roll'); press(c, 'factory'); picture('board-3-empty', c);
c.pages.open(5); picture('runs-1', c); picture('runs-2-small', c, SMALL); { const cv = new Recorder(1600, 520); cv.own = true; c.pages.draw(cv, FULL, c.t.now); cv.targets.filter(q => /^post/.test(q.key))[0].run(); } picture('post-2-ask-runs', c); press(c, 'no');
c.settings.simulate = true; c.pages.open(0); c.run(200); picture('race-7-simulated', c); c.settings.simulate = false; c.run(200);
c.pages.open(6); w.store.data.linked = true; picture('driver-1', c); c.speed(60); picture('driver-2-driving', c);

// The four strips of the cluster in one picture.
if (strips.length === 4) {
  const a = strips[0], all = new Canvas(a.w * 2, a.h * 2);
  strips.forEach((s, i) => { for (let y = 0; y < a.h; y++) s.d.copy ? s.d.copy(all.d, ((i >> 1) * a.h + y) * all.w * 4 + (i & 1) * a.w * 4, y * a.w * 4, (y + 1) * a.w * 4) : all.d.set(s.d.subarray(y * a.w * 4, (y + 1) * a.w * 4), ((i >> 1) * a.h + y) * all.w * 4 + (i & 1) * a.w * 4); });
  fs.writeFileSync(path.join(out, 'cluster-all.png'), png(all));
}
const GUIDE = {
  'start-1-notice': 'first-start', 'start-2-name': 'pick-a-name', 'race-2-ready': 'race-ready', 'race-3-lights': 'start-lights', 'race-4-running': 'race', 'race-5-slip': 'time-slip', 'cluster-all': 'cluster',
  'rivals-1-all': 'rivals', 'rivals-2-makes': 'rivals-makes', 'rivals-4-filters': 'rivals-filters', 'rivals-5-search': 'rivals-search', 'groups-6-all': 'groups', 'groups-3-adding': 'groups-add', 'groups-5-one': 'group', 'groups-9-put-in': 'group-from-a-row',
  'board-1': 'leaderboard', 'groups-10-board': 'leaderboard-group', 'post-1-ask': 'post-question', 'runs-1': 'my-runs', 'driver-1': 'driver', 'race-7-simulated': 'simulated-run',
};
if (guide) {
  const to = path.join(root, 'previews'); if (!fs.existsSync(to)) fs.mkdirSync(to);
  Object.keys(GUIDE).forEach(k => fs.writeFileSync(path.join(to, GUIDE[k] + '.png'), fs.readFileSync(path.join(out, k + '.png'))));
}
