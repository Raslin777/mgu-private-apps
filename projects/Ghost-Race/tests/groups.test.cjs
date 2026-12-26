'use strict';
// Groups of cars and racers, and the yes that a run needs before it is posted.
const test = require('node:test');
const assert = require('node:assert');
const { fakeCar } = require('./fake-car.cjs');
const { stubCanvas } = require('../tools/stub-canvas.cjs');
const { MOST, EACH } = require('../apps/ghost_race/groups');
const FULL = { x: 11, y: 25, w: 1577, h: 545 }, SMALL = { x: 0, y: 38, w: 1600, h: 482 };
function look(c, own) {
  const cv = stubCanvas(own), a = own === false ? SMALL : FULL;
  c.pages.draw(cv, a, c.t.now);
  cv.targets.forEach((t) => { assert.ok(t.x >= a.x - 1 && t.y >= a.y - 1 && t.x + t.w <= a.x + a.w + 1 && t.y + t.h <= a.y + a.h + 9, t.key + ' lies outside: ' + [t.x, t.y, t.w, t.h]); assert.ok(t.w >= 44 && t.h >= 40, t.key + ' is too small to press'); });
  return cv;
}
const both = c => { look(c, false); return look(c, true); };
const keys = c => both(c).targets.map(t => t.key), has = (c, k) => keys(c).indexOf(k) >= 0;
const press = (c, key) => { const all = both(c).targets, t = all.filter(q => (key instanceof RegExp ? key.test(q.key) : q.key === key))[0]; assert.ok(t, 'nothing named ' + key + ': ' + all.map(q => q.key).join(' ')); t.run(); return t.key; };
const says = (c, re) => { const t = both(c).texts.map(q => q.text); assert.ok(t.some(s => re.test(s)), re + ' not in: ' + t.join(' | ')); };
const ID = n => (n + 10).toString(16).padStart(16, '0');
const line = (n, name, model, s) => ({ id: (n + 'a').repeat(32).slice(0, 32).replace(/[^0-9a-f]/g, 'b'), driver: ID(n), name, model, s, entry: n });
const none = () => ({ sixty: [], eighth: [], quarter: [], roll: [] });
function board(c, names) {
  const b = { v: 1, stock: none(), tuned: none() };
  names.forEach((n, i) => { b.stock.quarter.push(line(i, n, 'BMW M3', 11 + i / 10)); if (!i) b.tuned.sixty.push(line(i, n, 'Supra', 3.4)); });
  c.online.board = b; c.online.boardAt = c.t.now; c.world.stamp++;
}

test('a group by finger: new, named, filled from the list, used, emptied, deleted', () => {
  const c = fakeCar(), w = c.world; board(c, ['Ann', 'Bob']);
  c.pages.open(3); says(c, /Favorites/);
  press(c, 'new'); 'TRACK'.split('').forEach((ch) => { const k = c.pages.all[3].board.keys.filter(q => String(q.ch).toUpperCase() === ch)[0]; press(c, k.name); }); press(c, 'main');
  const g = w.groups.list[1]; assert.strictEqual(g.name, 'Track'); says(c, /Nobody in it yet/);
  press(c, 'add'); assert.strictEqual(c.pages.page, 2); says(c, /Adding to Track/);
  const rival = w.rival; press(c, /^r:b/); const car = press(c, /^r:s\d+$/); says(c, /1 car, 1 racer/);
  assert.strictEqual(w.rival, rival, 'a press marks, it does not race'); assert.strictEqual(c.pages.page, 2);
  press(c, car); says(c, /^1 racer/); press(c, car); assert.strictEqual(g.cars.length, 1); assert.strictEqual(g.racers[0].name, 'Ann');
  press(c, 'done'); assert.strictEqual(c.pages.page, 3); assert.strictEqual(w.adding, null); says(c, /1 car, 1 racer/); says(c, /Ann/);
  press(c, 'rivals'); assert.strictEqual(c.pages.page, 2); assert.strictEqual(w.rivals().list.length, 2); says(c, /Track/);
  c.pages.open(3); press(c, 'board'); assert.strictEqual(c.pages.page, 4); says(c, /Ann/); assert.ok(!both(c).texts.some(t => /Bob/.test(t.text)), 'only the group is on the leaderboard');
  c.pages.open(3); press(c, /^m:b.*:side$/); assert.strictEqual(g.racers.length, 0); press(c, /^m:s.*:side$/); says(c, /Nobody in it yet/);
  press(c, 'delete'); assert.strictEqual(w.groups.list.length, 2); press(c, 'delete'); assert.strictEqual(w.groups.list.length, 1); assert.strictEqual(w.filter.group || null, null, 'the filter goes with the group');
});
test('from the lists: a car and a racer into a group with the button on their row', () => {
  const c = fakeCar(), w = c.world; board(c, ['Ann']);
  c.pages.open(2); const side = press(c, /^r:s\d+:side$/); press(c, 'g:favorites'); press(c, 'leave');
  assert.strictEqual(w.groups.list[0].cars.length, 1); assert.ok(w.grouped(w.rivals().list.filter(e => 'r:s' + e.i + ':side' === side)[0]));
  c.pages.open(4); press(c, /side$/); press(c, 'g:new'); press(c, 'leave'); assert.deepStrictEqual(w.groups.list[1].racers, [{ id: ID(0), name: 'Ann' }]);
  press(c, 'group'); press(c, 'g:favorites'); says(c, /Nobody|No /); press(c, 'group'); press(c, 'g:'); says(c, /Ann/);
});
test('groups stay after a restart; limits, names and what was broken', () => {
  const c = fakeCar(), w = c.world, g = w.newGroup({ type: 'stock', i: 7 });
  assert.strictEqual(w.groups.rename(g, 'favorites!'), 'You have a group of that name.'); assert.notStrictEqual(w.groups.rename(g, '  '), ''); assert.strictEqual(w.groups.rename(g, 'Friday Night'), '');
  const b = fakeCar({ dataDir: c.dataDir }).world; assert.strictEqual(b.groups.get(g).name, 'Friday Night'); assert.ok(b.inGroup(g, { type: 'stock', i: 7 }));
  for (let i = 0; i < 30; i++) w.newGroup(null); assert.strictEqual(w.groups.list.length, MOST); assert.strictEqual(w.newGroup(null), ''); assert.strictEqual(new Set(w.groups.list.map(q => q.name)).size, MOST);
  for (let i = 0; i < EACH + 5; i++) w.groups.put(g, { car: 'k' + i }, true); assert.strictEqual(w.groups.get(g).cars.length, EACH); w.note = null; c.pages.open(3); both(c); press(c, 'open:' + g); says(c, /200 cars/); press(c, 'list:down');
  const fs = require('fs'), path = require('path'), f = path.join(c.dataDir, 'ghost_race.json'), o = JSON.parse(fs.readFileSync(f, 'utf8')); o.groups = [null, { id: 'x' }, { id: 'y', name: 'Y', cars: [1, 'a'], racers: [{ id: 'no' }, { id: ID(1), name: 5 }] }]; fs.writeFileSync(f, JSON.stringify(o));
  assert.deepStrictEqual(fakeCar({ dataDir: c.dataDir }).world.groups.list, [{ id: 'y', name: 'Y', cars: ['a'], racers: [{ id: ID(1), name: '5' }] }]);
});
test('a racer with a new name stays in the group; one off the board and a car off the list are said', () => {
  const c = fakeCar(), w = c.world; board(c, ['Ann', 'Bob']);
  w.racers().forEach(e => w.toggle('favorites', e)); w.groups.put('favorites', { car: 'Nomake|Nomodel|x' }, true); w.toggle('favorites', { type: 'stock', i: 3 });
  board(c, ['Anna']); const m = w.members('favorites'); assert.deepStrictEqual(m.filter(e => e.m.racer).map(e => (e.line ? e.line.name : e.name)).sort(), ['Anna', 'Bob']);
  c.pages.open(3); press(c, 'open:favorites'); both(c);
  ['m:b' + ID(1), 'm:cNomake|Nomodel|x'].forEach((k) => { w.note = null; press(c, k); says(c, /not on the leaderboard|no longer in the list/); });
  w.setCourse('sixty'); both(c); assert.strictEqual(w.members('favorites').filter(e => e.m.racer === ID(0))[0].s, 3.4); w.setCourse('roll'); both(c); w.note = null; press(c, 'm:b' + ID(0)); says(c, /no time in this race/);
});
test('marking for a group survives moving, filters and leaving', () => {
  const c = fakeCar(), w = c.world; c.pages.open(3); press(c, 'open:favorites'); c.speed(60); both(c); press(c, 'add');
  press(c, 'pick:make'); press(c, 'v:Audi'); press(c, /^r:s\d+$/); assert.ok(!has(c, 'pick:group')); c.pages.open(0); assert.strictEqual(w.adding, null); assert.strictEqual(w.groups.list[0].cars.length, 1);
  c.pages.open(2); assert.ok(has(c, 'pick:group'));
});
test('all filters at once still fit on their line', () => {
  const c = fakeCar(), w = c.world, g = w.newGroup(null); w.groups.rename(g, 'WWWWWWWWWWWWWWWWWWWW'); c.run(1500, () => 0); const go = c.launch(1); c.run(16000, s => (s < 14 ? go(s) : 0));
  const f = { group: g, make: 'Mercedes-Benz', tested: true, within: 0.5 }; w.setFilter(f); c.pages.open(2); both(c);
  ['model', 'year', 'kind', 'power', 'drive', 'gearbox'].forEach((k) => { const all = w.choices(k).map(v => (v && v.value !== undefined ? v.value : v)); w.setFilter({ [k]: all.length ? all[all.length - 1] : null }); both(c); });
});

function finished(more) {
  const sent = [], c = fakeCar(Object.assign({ get: (url, o, cb) => { if (o.json) sent.push([url, o.json]); setImmediate(() => cb(null, Buffer.from('{"entry":3,"result":{}}'), { headers: {} })); } }, more)), go = c.launch(1);
  c.world.store.data.name = 'Ann'; c.world.store.data.car = { model: 'BMW M340i', class: 'tuned' };
  c.run(1500, () => 0); c.run(16000, s => (s < 14 ? go(s) : 0)); c.run(500, () => 0); assert.strictEqual(c.world.race.state, 'done');
  return { c, sent };
}
const soon = () => new Promise(done => setTimeout(done, 20));
test('nothing is posted before the driver says yes', async () => {
  const { c, sent } = finished();
  press(c, 'post'); await soon(); assert.strictEqual(sent.length, 0); says(c, /Post this run\?/); says(c, /Ann/); says(c, /BMW M340i, tuned/); says(c, /Everybody can see it/);
  press(c, 'no'); await soon(); assert.strictEqual(sent.length, 0); assert.strictEqual(c.world.store.data.runs.length, 1, 'the run stays'); assert.strictEqual(c.world.store.data.runs[0].sent, null);
  press(c, 'post'); press(c, 'yes'); await soon(); assert.strictEqual(sent.length, 1); assert.match(sent[0][0], /runs$/); assert.ok(!has(c, 'yes'), 'the question is gone'); says(c, /Posted/);
});
test('the question in My runs, and it does not outlive the page or a new race', async () => {
  const { c, sent } = finished();
  c.pages.open(5); press(c, /^post/); says(c, /Post this run\?/); c.pages.open(4); c.pages.open(5); assert.ok(!has(c, 'yes')); press(c, /^post/); press(c, 'no'); assert.ok(!has(c, 'yes'));
  c.pages.open(0); press(c, 'post'); c.run(1500, () => 0); const go = c.launch(1); c.run(3000, go); assert.strictEqual(c.world.race.state === 'run' && has(c, 'yes'), false, 'no question over a running race');
  await soon(); assert.strictEqual(sent.filter(q => !/nights\/list$/.test(q[0])).length, 0, 'the leaderboard asks who wears a crown, and that is all that goes out');
});
