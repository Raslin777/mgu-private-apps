'use strict';
// Every page in every state, on a canvas that refuses anything the head unit could not draw.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { fakeCar } = require('./fake-car.cjs');
const { stubCanvas } = require('../tools/stub-canvas.cjs');
const FULL = { x: 11, y: 25, w: 1577, h: 545 }, SMALL = { x: 0, y: 38, w: 1600, h: 482 };
const app = path.join(__dirname, '..', 'apps', 'ghost_race');
function look(c, own) {
  const cv = stubCanvas(own), area = own === false ? SMALL : FULL;
  c.pages.draw(cv, area, c.t.now);
  cv.targets.forEach((t) => { assert.ok(t.x >= area.x - 1 && t.y >= area.y - 1 && t.x + t.w <= area.x + area.w + 1 && t.y + t.h <= area.y + area.h + 9, t.key + ' lies outside: ' + [t.x, t.y, t.w, t.h]); assert.ok(t.w >= 44 && t.h >= 40, t.key + ' is too small to press: ' + t.w + 'x' + t.h); });
  return cv;
}
const both = c => { look(c, false); return look(c, true); };
const press = (c, key) => { const t = look(c, true).targets.filter(q => q.key === key)[0]; assert.ok(t, 'nothing named ' + key + ': ' + look(c, true).targets.map(q => q.key).join(' ')); t.run(); };
const says = (cv, re) => assert.ok(cv.texts.some(t => re.test(t.text)), re + ' not in: ' + cv.texts.map(t => t.text).join(' | '));

test('the first start: the notice, then the name', () => {
  const c = fakeCar({ safe: false });
  says(both(c), /closed course/); assert.strictEqual(look(c, true).targets.length, 1);
  press(c, 'safe'); assert.strictEqual(c.pages.page, 6); says(both(c), /Not chosen yet/);
});

test('the race page in all its states has nothing to press while the car races', () => {
  const c = fakeCar(), w = c.world;
  says(both(c), /Waiting for the car/);
  w.raceStock(400); c.run(1500, () => 0); says(both(c), /Ready/);
  press(c, 'lights'); for (let i = 0; i < 8; i++) { c.run(400); assert.strictEqual(both(c).targets.length, 0); }
  const go = c.launch(1); c.run(6000, go); assert.strictEqual(w.race.state, 'run'); assert.strictEqual(both(c).targets.length, 0); says(both(c), /ahead|behind|side/);
  c.run(12000, s => (s < 8 ? go(s + 6) : 0)); assert.strictEqual(w.race.state, 'done'); says(both(c), /You win|You lose|Dead heat/);
  press(c, 'post'); assert.strictEqual(c.pages.page, 6, 'a name first');
  c.pages.open(0); press(c, 'again'); assert.notStrictEqual(w.race.state, 'done');
  ['sixty', 'eighth', 'roll'].forEach((k) => { press(c, 'course:' + k); both(c); assert.strictEqual(w.race.course, k); });
});

test('the rivals: filters by press, thousands of cars, both ways of drawing', () => {
  const c = fakeCar(); c.pages.open(2);
  says(both(c), /8,4\d\d rivals/);
  press(c, 'list:down'); c.pages.scroll(333); both(c);
  press(c, 'pick:make'); both(c); press(c, 'v:Audi'); press(c, 'pick:model'); both(c); press(c, 'v:A4');
  ['year', 'kind', 'power', 'drive', 'gearbox'].forEach((k) => { press(c, 'pick:' + k); both(c); press(c, 'leave'); });
  for (let i = 0; i < 4; i++) press(c, 'sort');
  press(c, 'tested'); press(c, 'pick:group'); both(c); press(c, 'g:favorites'); says(both(c), /Nothing fits/); press(c, 'clear');
  press(c, 'show:stock'); says(both(c), /Stock cars hidden/); says(both(c), /No runs yet/); press(c, 'show:drivers'); press(c, 'show:own'); says(both(c), /Everything is hidden/);
  press(c, 'clear'); press(c, 'search'); 'GOLF'.split('').forEach((ch) => { const k = c.pages.all[2].board.keys.filter(q => q.ch === ch)[0]; press(c, k.name); });
  press(c, 'main'); assert.strictEqual(c.world.filter.text, 'Golf');
  const t = look(c, true).targets.filter(q => /^r:s\d+$/.test(q.key))[0]; t.run();
  assert.strictEqual(c.pages.page, 0); assert.match(c.world.rival.title, /golf/i);
});

test('typing is locked while the car moves', () => {
  const c = fakeCar(); c.pages.open(6); c.speed(50);
  says(both(c), /parked/); assert.ok(!look(c, true).targets.some(t => /^k\d/.test(t.key)));
  c.pages.open(2); press(c, 'search'); says(both(c), /parked/);
  c.settings.passenger = true; assert.ok(look(c, true).targets.some(t => /^k\d/.test(t.key)));
});

test('the leaderboard and the own runs, empty and full', () => {
  const c = fakeCar(), w = c.world; c.pages.open(4); says(both(c), /No leaderboard yet/);
  const line = i => ({ id: ('0' + i).slice(-2).repeat(16), name: 'Driver ' + i, model: 'Car ' + i, s: 11 + i / 10, entry: i });
  w.online.board = { v: 1, stock: { sixty: [], eighth: [], quarter: Array.from({ length: 25 }, (_, i) => line(i)), roll: [] }, tuned: { sixty: [], eighth: [], quarter: [], roll: [] } }; w.stamp++;
  says(both(c), /25 drivers/); press(c, 'factory'); both(c); press(c, 'list:down'); both(c); press(c, 'class:tuned'); press(c, 'factory'); says(both(c), /Be the first/);
  c.pages.open(5); says(both(c), /No runs yet/);
  const go = c.launch(1); c.pages.open(0);
  for (let n = 0; n < 3; n++) { if (w.race.state === 'done') w.again(); c.run(2500, () => 0); c.run(16000, s => (s < 14 ? go(s) : 0)); }
  assert.strictEqual(w.store.data.runs.length, 3); c.pages.open(5); both(c);
  press(c, 'run:' + w.store.data.runs[1].id); both(c); press(c, 'delete'); assert.strictEqual(w.store.data.runs.length, 3); press(c, 'delete'); assert.strictEqual(w.store.data.runs.length, 2);
  press(c, 'own'); assert.strictEqual(c.pages.page, 0); assert.strictEqual(w.rival.type, 'own');
});

test('a car, a class and a code are typed on the driver page', () => {
  const c = fakeCar(), w = c.world, page = c.pages.all[6]; c.pages.open(6); both(c);
  press(c, 'field:car'); 'bmw m3'.split('').forEach((ch) => press(c, ch === ' ' ? 'space' : page.boards.car.keys.filter(q => q.ch === ch)[0].name));
  press(c, 'main'); assert.strictEqual(w.store.data.car.model, 'Bmw M3');
  press(c, 'class:tuned'); assert.strictEqual(w.store.data.car.class, 'tuned');
  const old = w.store.data.code; press(c, 'field:code'); page.boards.code._set('ABCD'); press(c, 'main'); says(both(c), /16 letters/); assert.strictEqual(w.store.data.code, old);
  page.boards.code._set('abcd efgh jkmn pqrs'); press(c, 'main'); assert.strictEqual(w.store.data.code, 'ABCDEFGHJKMNPQRS'); both(c);
});

test('without the renderer the bar\'s five buttons reach everything', () => {
  const c = fakeCar(); c.pages.open(2); look(c, false);
  const seen = new Set(); for (let i = 0; i < 12; i++) { c.pages.bar(1); look(c, false); seen.add(c.pages.cursor.key); }
  c.pages.bar(3); look(c, false); c.pages.bar(3); look(c, false); assert.match(c.pages.cursor.key, /^r:/); assert.ok(seen.size > 4);
  c.pages.bar(4); assert.strictEqual(c.pages.page, 0); assert.ok(c.world.rival);
});

test('the files read by the pages exist', () => { ['stock.wad', 'app.json'].forEach(f => assert.ok(require('fs').existsSync(path.join(app, f)))); });
