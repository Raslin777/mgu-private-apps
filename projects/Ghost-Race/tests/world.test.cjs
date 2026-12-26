'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { fakeCar } = require('./fake-car.cjs');
const net = answers => (url, opts, cb) => { const a = answers(url, opts); setImmediate(() => (a.status && a.status !== 200 ? cb(Object.assign(new Error('no'), { status: a.status, body: JSON.stringify(a.body || {}) })) : cb(null, Buffer.from(JSON.stringify(a.body)), { headers: {} }))); };
const soon = () => new Promise(done => setTimeout(done, 20));
const quarter = (c, power) => { c.run(1500, () => 0); assert.strictEqual(c.world.race.state, 'staged'); const go = c.launch(power || 1); c.run(16000, s => (s < 14 ? go(s) : Math.max(0, go(14) - (s - 14) * 40))); };

test('a run on the race page is timed, kept and compared', () => {
  const c = fakeCar(), w = c.world;
  w.raceStock(w.cars.find({ make: 'BMW', text: 'M340i', sort: 'new' }, 'quarter')[0]);
  quarter(c);
  assert.strictEqual(w.race.state, 'done');
  assert.strictEqual(w.store.data.runs.length, 1);
  const r = w.store.data.runs[0].result;
  assert.ok(r.quarter > 11 && r.quarter < 14 && r.sixty > 3.5 && r.sixty < 5.5, JSON.stringify(r));
  const line = w.slip().filter(q => q.kind === 'quarter')[0];
  assert.strictEqual(line.by, Math.round((line.theirs - line.mine) * 100) / 100);
  assert.strictEqual(w.store.data.runs[0].rival, w.rival.title);
  assert.deepStrictEqual(c.log.lines, []);
});

test('driving about with another page open, or before the notice was read, times nothing and keeps nothing', () => {
  const c = fakeCar(), go = c.launch(1);
  c.pages.open(1); c.run(4000, () => 0);
  c.run(14000, go);
  assert.strictEqual(c.world.race.state, 'drive'); assert.strictEqual(c.world.store.data.runs.length, 0);
  const n = fakeCar({ safe: false });
  n.run(2000, () => 0); n.run(14000, go);
  assert.strictEqual(n.world.race.state, 'drive'); assert.strictEqual(n.world.store.data.runs.length, 0);
  // back on the race page while it drives: it has to stand first
  c.pages.open(0); c.run(1000, () => 100);
  assert.strictEqual(c.world.race.state, 'drive');
});

test('leaving the page puts the lights out', () => {
  const c = fakeCar();
  c.run(1500, () => 0); assert.ok(c.world.startLights());
  c.pages.open(4); c.run(4000);
  assert.strictEqual(c.world.race.state, 'drive'); assert.strictEqual(c.world.race.lights, null);
});

test('a race to a speed: the gap is about who was at this speed first', () => {
  const c = fakeCar(), w = c.world;
  w.setCourse('sixty');
  w.raceStock(w.cars.find({ make: 'Toyota', text: 'Prius' }, 'sixty')[0]);
  c.run(1500, () => 0);
  const go = c.launch(1); c.run(3000, go);
  const v = w.race.view(c.t.now);
  assert.ok(v.p > v.q && v.p > 0.4 && v.p < 1, v.p + ' ' + v.q);
  assert.ok(v.seconds > 0.3, 'ahead by ' + v.seconds);
});

test('a rolling race starts at 60 and shows both cars from there', () => {
  const c = fakeCar(), w = c.world;
  w.setCourse('roll');
  w.raceStock(w.cars.find({ make: 'BMW', text: 'M5' }, 'roll')[0]);
  c.run(2000, () => 80);
  c.run(4000, s => 80 + s * 14);
  assert.strictEqual(w.race.state, 'run');
  const v = w.race.view(c.t.now);
  assert.ok(v.p > 0.2 && v.p < 0.6 && v.q > 0 && v.s > 2 && v.s < 4, JSON.stringify(v));
});

test('simulated runs work while parked, and are never kept or posted', () => {
  const c = fakeCar({ settings: { simulate: true } }), w = c.world;
  c.speed(0); c.run(60000);
  assert.strictEqual(w.race.state, 'done');
  assert.ok(w.last && w.last.demo && w.last.result.quarter);
  assert.strictEqual(w.store.data.runs.length, 0);
  assert.strictEqual(w.whyNot(w.last), 'A simulated run is not posted.');
  w.again(); c.run(3000); assert.notStrictEqual(w.race.state, 'done');
  // the car drives off: the simulation ends
  c.run(500, () => 30); assert.strictEqual(w.demo, null);
});

test('stock cars, drivers and own runs can each be hidden; the filters narrow the list and are remembered', () => {
  const c = fakeCar(), w = c.world;
  const line = (name, model, s, i) => ({ id: String(i).repeat(32), name, model, s, entry: i });
  w.online.board = { v: 1, stock: { sixty: [], eighth: [], quarter: [line('Ann', 'BMW M3', 11.5, 1), line('Bob', 'Golf R', 12.4, 2)], roll: [] }, tuned: { sixty: [], eighth: [], quarter: [line('Cy', 'BMW M2', 10.9, 3)], roll: [] } };
  quarter(c);
  const all = w.rivals();
  assert.strictEqual(all.stock, w.cars.size); assert.strictEqual(all.people, 4);
  for (let i = 1; i < all.list.length; i++) assert.ok(all.list[i - 1].s <= all.list[i].s, 'in order');
  w.show('stock'); assert.strictEqual(w.rivals().list.length, 4);
  w.show('own'); assert.deepStrictEqual(w.rivals().list.map(e => e.name), ['Cy', 'Ann', 'Bob']);
  w.show('drivers'); assert.strictEqual(w.rivals().list.length, 0);
  w.clearFilter(); assert.strictEqual(w.rivals().list.length, all.list.length);
  w.setFilter({ make: 'BMW' });
  const bmw = w.rivals(); assert.strictEqual(bmw.people, 2); assert.ok(bmw.stock > 200 && bmw.stock < 900, String(bmw.stock));
  w.setFilter({ year: 2020 }); assert.strictEqual(w.rivals().people, 0, 'a driver\'s car has no year');
  w.nextWithin(); const best = w.best('quarter');
  w.rivals().list.forEach(e => assert.ok(Math.abs(e.s - best) <= 0.2));
  const again = fakeCar({ dataDir: c.dataDir }); assert.strictEqual(again.world.filter.make, 'BMW'); assert.strictEqual(again.world.filter.year, 2020);
  w.setFilter({ make: 'Audi' }); assert.strictEqual(w.filter.model, null);
  w.clearFilter(); w.toggle('favorites', { type: 'stock', i: 100 }); w.setFilter({ group: 'favorites' }); assert.deepStrictEqual(w.rivals().list.map(e => e.i), [100]);
  // only cars that reach 130 mph are in the 60-130 list
  w.clearFilter(); w.setCourse('roll'); assert.ok(w.rivals().stock < 4000); w.rivals().list.forEach(e => assert.ok(e.s > 0));
});

test('the last rival is there again after a restart', () => {
  const c = fakeCar(), i = c.world.cars.find({ make: 'Porsche', text: '911 Turbo' }, 'quarter')[0];
  c.world.raceStock(i);
  const b = fakeCar({ dataDir: c.dataDir });
  assert.strictEqual(b.world.rival.title, c.world.rival.title); assert.strictEqual(b.world.rival.result.quarter, c.world.rival.result.quarter);
});

test('a name is taken once; a taken one is said; a run is posted once', async () => {
  const asked = [];
  const c = fakeCar({ get: net((url, o) => { asked.push([url, o.json]);
    if (/names$/.test(url)) return o.json.name === 'Taken' ? { status: 409, body: { error: 'name_taken' } } : { body: { name: o.json.name } };
    if (/runs$/.test(url)) return { body: { entry: 7, result: {} } };
    return { status: 404 }; }) }), w = c.world;
  quarter(c);
  const run = w.store.data.runs[0];
  assert.strictEqual(w.whyNot(run), 'Choose a name first.');
  let r = null; w.takeName('Taken', (x) => { r = x; }); await soon();
  assert.strictEqual(r.ok, false); assert.match(r.why, /taken/i); assert.strictEqual(w.store.data.name, null);
  w.takeName('Mine', (x) => { r = x; }); await soon();
  assert.ok(r.ok); assert.strictEqual(w.store.data.name, 'Mine');
  assert.strictEqual(w.whyNot(run), 'Say what you drive first.');
  w.store.set('car', { model: 'BMW M340i', class: 'stock' });
  assert.strictEqual(w.whyNot(run), '');
  w.post(run); w.post(run); await soon();
  const sent = asked.filter(a => /runs$/.test(a[0]));
  assert.strictEqual(sent.length, 1); assert.strictEqual(sent[0][1].car.model, 'BMW M340i');
  assert.deepStrictEqual(Object.keys(sent[0][1]).sort(), ['app', 'car', 'driver', 'id', 'trace', 'v'], 'nothing else about the car or the place goes out');
  assert.strictEqual(run.sent.entry, 7); assert.strictEqual(w.whyNot(run), 'Posted');
});

test('a run from the leaderboard becomes the rival', async () => {
  const c0 = fakeCar(); const trace = c0.world.cars.trace(50).map(p => [Math.round(p[0]), p[1]]);
  const c = fakeCar({ get: net(url => (/runs\/a+\.json$/.test(url) ? { body: { trace } } : { status: 404 })) }), w = c.world;
  let ok = null; w.raceBoard({ id: 'a'.repeat(32), name: 'Ann', model: 'BMW M3' }, (x) => { ok = x; }); await soon();
  assert.strictEqual(ok, true); assert.strictEqual(w.rival.title, 'Ann'); assert.ok(w.race.ghost);
  w.raceBoard({ id: 'b'.repeat(32), name: 'Bob', model: 'Golf' }, (x) => { ok = x; }); await soon();
  assert.strictEqual(ok, false); assert.strictEqual(w.rival.title, 'Ann'); assert.ok(w.note.bad);
});
