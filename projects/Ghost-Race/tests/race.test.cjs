'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { Race, Drive, compare } = require('../apps/ghost_race/race');
const { Cars, modelOf } = require('../apps/ghost_race/cars');
const { results, readRun } = require('../apps/ghost_race/rules');
const sync = require('../tools/sync.cjs');
const cars = new Cars(JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '..', 'apps', 'ghost_race', 'stock.wad'))).toString('utf8')));
const near = (a, b, d, what) => assert.ok(Math.abs(a - b) <= d, (what || '') + ' ' + a + ' is not ' + b);

// Drives a race with readings as the car sends them: every `step` ms, only when the speed (in 1/64 km/h) has changed.
function run(race, trace, opts) {
  const o = Object.assign({ step: 50, stand: 3000, lights: false, jitter: 0 }, opts), at = 1000000;
  let t = at, sent = null, go = at + o.stand;
  const speed = (ms) => { if (ms <= 0) return trace[0][1]; for (let i = 1; i < trace.length; i++) if (trace[i][0] >= ms) { const a = trace[i - 1], b = trace[i]; return a[1] + (b[1] - a[1]) * (ms - a[0]) / (b[0] - a[0]); } return Math.max(0, trace[trace.length - 1][1] - (ms - trace[trace.length - 1][0]) / 1000 * 15); };
  for (; t < at + 90000 && race.state !== 'done'; t += 10) {
    if (o.lights && race.state === 'staged' && !race.lights) { race.start(t); go = race.lights.green + 400; }
    if ((t - at) % o.step === 0 && !(o.drop && t - go > o.drop[0] && t - go < o.drop[1])) { const v = Math.round(speed(t - go) * 64) / 64; if (v !== sent) { race.feed(t, v); sent = v; } }
    race.idle(t);
  }
  return race;
}

test('rules.js and sim.js are the race repo\'s', { skip: !sync.here && 'the race repo is not beside the app' }, () => {
  sync.FILES.forEach(([a, b]) => assert.equal(fs.readFileSync(path.join(sync.to, b), 'utf8'), sync.turned(a), b));
});
test('a car that drives a stock car\'s run gets that car\'s times, and the relay takes the run', () => {
  for (let i = 3; i < cars.size; i += 401) {
    const c = cars.car(i), slip = run(new Race('quarter'), cars.trace(i)).slip;
    assert.ok(slip, c.title);
    near(slip.result.sixty, c.sixty, 0.06, c.title + ' 0-60'); near(slip.result.quarter, c.quarter, 0.06, c.title + ' 1/4');
    const sent = readRun({ v: 1, id: 'a'.repeat(32), driver: 'b'.repeat(64), car: { model: 'Test', class: 'stock' }, app: '0.1.0', trace: slip.trace });
    assert.deepEqual(sent.result, slip.result);
  }
});
test('against its own run the gap stays closed; a quicker rival pulls away', () => {
  const list = cars.find({ gearbox: 'automatic' }, 'quarter'), me = list[2000], quick = list[200];
  for (const [rival, sign] of [[me, 0], [quick, -1]]) {
    const race = new Race('quarter'); race.setRival({ trace: cars.trace(rival) });
    let worst = 0; const view = race.idle.bind(race);
    race.idle = (t) => { view(t); if (race.state === 'run') { const v = race.view(t); if (v.s > 1) worst = sign ? Math.min(worst, v.metres) : Math.max(worst, Math.abs(v.metres)); } };
    run(race, cars.trace(me));
    if (sign) { assert.ok(worst < -10, 'gap ' + worst); const v = race.view(0); assert.ok(v.seconds < -0.2 && v.metres < 0); } else assert.ok(worst < 1.6, 'gap ' + worst);
  }
});
test('the lights: green comes at a random time, a reaction is timed, an early start is told', () => {
  const race = run(new Race('quarter', { random: () => 0.5 }), cars.trace(100), { lights: true });
  near(race.slip.reaction, 0.4, 0.06, 'reaction'); assert.equal(race.slip.early, false);
  const early = new Race('quarter', { random: () => 0 });
  for (let t = 0; t <= 2000; t += 50) { early.feed(t, 0); early.idle(t); }
  assert.ok(early.start(2000)); assert.equal(early.light(3100), 1); assert.equal(early.light(4600), 4);
  early.feed(3500, 0); early.feed(3550, 3);
  assert.equal(early.state, 'run'); assert.equal(early.early, true); assert.equal(early.light(3560), -1);
});
test('60-130 from a rolling start', () => {
  const i = cars.find({}, 'roll')[300], full = cars.trace(i), race = new Race('roll'); race.setRival({ trace: full });
  run(race, [[0, 60], [2000, 80]].concat(full.filter(p => p[1] > 82).map((p, k, a) => [p[0] - a[0][0] + 2300, p[1]])), { stand: 0 });
  near(race.slip.result.roll, cars.car(i).roll, 0.08, '60-130'); assert.equal(race.slip.result.sixty, null);
  assert.ok(race.slip.trace[0][1] < 96.6);
});
test('a creep is no run, a lost signal ends one, a short one says why', () => {
  const race = new Race('quarter');
  let t = 0;
  const go = (v, ms) => { for (const end = t + ms; t < end; t += 50) { race.feed(t, v); race.idle(t); } };
  go(0, 1500); assert.equal(race.state, 'staged'); go(2, 500); assert.equal(race.state, 'run'); go(0, 1200); assert.equal(race.state, 'staged');
  for (let v = 1; v < 70; v += 1.2) go(v, 50);
  for (let v = 70; v > 40; v -= 2) go(v, 50);
  assert.equal(race.state, 'done'); assert.equal(race.slip, null); assert.match(race.why, /before 60/);
  const lost = run(new Race('quarter'), cars.trace(500), { drop: [2000, 9000] });
  assert.equal(lost.state, 'done'); assert.match(lost.why || lost.slip.note, /signal/);
});
test('a slow signal still gives the time to a few hundredths', () => {
  const i = cars.find({ make: 'BMW' }, 'quarter')[40], c = cars.car(i);
  for (const step of [20, 100, 200]) near(run(new Race('quarter'), cars.trace(i), { step }).slip.result.quarter, c.quarter, 0.1, step + ' ms');
});
test('compare says who was ahead', () => {
  const r = compare({ sixty: 4, quarter: 12, roll: null }, { sixty: 4.5, quarter: 11.9, eighth: 8, roll: 9 });
  assert.deepEqual(r.map(x => x.by), [0.5, null, -0.1, null]);
});

test('filters: each narrows, together they do, and none is offered that leaves nothing', () => {
  const all = cars.find({}, 'quarter'); assert.equal(all.length, cars.size);
  for (let i = 1; i < all.length; i++) assert.ok(cars.car(all[i - 1]).quarter <= cars.car(all[i]).quarter);
  const bmw = cars.find({ make: 'BMW' }, 'quarter'); assert.ok(bmw.length > 300 && bmw.every(i => cars.car(i).make === 'BMW'));
  const f = { make: 'BMW', model: 'M3', year: 2018, gearbox: 'manual' }, m3 = cars.find(f, 'quarter').map(i => cars.car(i));
  assert.ok(m3.length >= 1 && m3.every(c => c.from <= 2018 && c.to >= 2018 && c.gearbox === 'M' && /^M3\b/.test(c.name)));
  for (const what of ['make', 'model', 'year', 'kind', 'power', 'drive', 'gearbox']) {
    const list = cars.choices(what, { make: 'Ford', power: 'gas' }); assert.ok(list.length, what);
    for (const v of list.slice(0, 40)) assert.ok(cars.find(Object.assign({ make: 'Ford', power: 'gas' }, { [what]: v }), 'quarter').length, what + ' ' + v);
  }
});
test('close to a time, search, favorites, newest, 60-130 only where there is one', () => {
  const close = cars.find({ near: { kind: 'quarter', s: 12.5, within: 0.3 } }, 'quarter'); assert.ok(close.length > 50 && close.every(i => Math.abs(cars.car(i).quarter - 12.5) <= 0.3));
  assert.ok(cars.find({ text: 'corv zr1' }, 'quarter').length >= 1); assert.ok(cars.find({ text: 'f-150' }, 'quarter').length > 5); assert.equal(cars.find({ text: 'zzzz' }, 'quarter').length, 0);
  const keys = new Set([cars.key(7), cars.key(4000)]); assert.deepEqual(cars.find({ keys }, 'quarter').sort((a, b) => a - b), [7, 4000]);
  assert.ok(cars.car(cars.find({ sort: 'new' }, 'quarter')[0]).to === 2027);
  assert.ok(cars.find({}, 'roll').every(i => cars.car(i).roll !== null));
  assert.equal(new Set(cars.rows.map((_, i) => cars.key(i))).size, cars.size, 'each car has a key of its own');
});
test('models: one name for one model', () => {
  assert.equal(modelOf('Ford', 'F-150 4X4'), 'F150'); assert.equal(modelOf('Mercedes-Benz', 'AMG C 63 S'), 'C'); assert.equal(modelOf('Tesla', 'Model 3 Performance'), 'Model 3');
});
test('a broken list is refused', () => { [null, {}, { v: 1 }, { v: 2, fields: [], cars: [1], fit: {} }].forEach(d => assert.throws(() => new Cars(d))); });
