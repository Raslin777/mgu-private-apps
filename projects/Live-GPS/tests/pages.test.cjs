'use strict';
// The four pages as a whole: drawn in both places the head unit can show them, in every state the app can be in, and
// everything on them pressed.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const app = path.join(__dirname, '..', 'apps', 'live_gps');
const { Pages, TABS, BUTTONS, NAMES } = require(path.join(app, 'pages'));
const words = require(path.join(app, 'words'));
const { make, KEY } = require('./fake-world.cjs');
const { keysFor } = require('./typing.cjs');
const { stubCanvas } = require('../tools/stub-canvas.cjs');

const AREAS = [{ x: 12, y: 25, w: 1576, h: 544 }, { x: 0, y: 38, w: 1600, h: 482 }];
const GAP = 4;

function look(pages, now, area, smooth, dt) {
  const cv = stubCanvas(area === AREAS[0]);
  pages.draw(cv, area, now, dt || 33, smooth !== false);
  return cv;
}
// Everything that can be pressed is inside the part the driver sees, big enough, and does not cover another.
function sound(cv, area, where) {
  cv.targets.forEach((t, i) => {
    assert.ok(t.w >= 60 && t.h >= 52, where + ': ' + t.key + ' is ' + t.w + ' x ' + t.h);
    assert.ok(t.x >= area.x - 1 && t.y >= area.y - 1 && t.x + t.w <= area.x + area.w + 1 && t.y + t.h <= area.y + area.h + 1,
      where + ': ' + t.key + ' reaches out of the page: ' + [t.x, t.y, t.w, t.h].join(' '));
    cv.targets.slice(i + 1).forEach((o) => {
      const over = Math.min(t.x + t.w, o.x + o.w) - Math.max(t.x, o.x), down = Math.min(t.y + t.h, o.y + o.h) - Math.max(t.y, o.y);
      assert.ok(over <= GAP || down <= GAP, where + ': ' + t.key + ' and ' + o.key + ' cover each other');
    });
  });
  cv.texts.forEach((t) => assert.ok(t.size >= 15, where + ': "' + t.text + '" at ' + t.size));
}
function everywhere(w, pages, what) {
  for (let i = 0; i < TABS.length; i++) {
    pages.open(i);
    AREAS.forEach((area, a) => [true, false].forEach((smooth) => sound(look(pages, w.t.now, area, smooth), area, what + ', ' + TABS[i] + ', ' + (a ? 'small' : 'full'))));
  }
}

test('every page in every state', async () => {
  let offline = true, lost = true, refuse = false;
  const w = make({ offline: () => offline, lost: () => lost, answer: () => { if (!refuse) return null; const e = new Error('HTTP 401'); e.status = 401; e.headers = {}; e.body = '{}'; return e; } });
  const pages = new Pages(w.world), draw = now => look(pages, now, AREAS[0]);
  everywhere(w, pages, 'just started');
  await w.run(2000, draw);
  lost = false;
  await w.run(4000, draw);
  everywhere(w, pages, 'no internet, no key');
  offline = false;
  await w.run(12000, draw);
  everywhere(w, pages, 'map, no key');
  refuse = true;
  w.world.saveKey('ak_0123456789abcdef');
  everywhere(w, pages, 'key being tried');
  await w.run(4000, draw);
  everywhere(w, pages, 'key refused');
  refuse = false;
  w.world.saveKey('ak_0123456789abcdef9');
  await w.run(130000, draw);
  everywhere(w, pages, 'reports are there');
  assert.ok(w.world.items.length === 3 && w.world.jams.length === 1);
  w.world.choose('a3');
  everywhere(w, pages, 'one chosen');
  w.world.search('library');
  await w.run(500, draw);
  everywhere(w, pages, 'searching');
  await w.run(3000, draw);
  everywhere(w, pages, 'found');
  w.world.go(w.world.look.results[0]);
  everywhere(w, pages, 'route asked for');
  await w.run(3000, draw);
  assert.strictEqual(w.world.trip.state, 'on');
  everywhere(w, pages, 'on the route');
  w.settings.units = 'km';
  w.car.kmh = 50;
  await w.run(4000, draw);
  everywhere(w, pages, 'driving');
  ['flat', 'north'].forEach((view) => { w.settings.view = view; everywhere(w, pages, view); });
  for (let i = 0; i < 300 && w.world.trip.state !== 'done'; i++) await w.run(1000, draw);
  assert.strictEqual(w.world.trip.state, 'done');
  everywhere(w, pages, 'arrived');
  await w.run(60000, draw);
  assert.strictEqual(w.world.trip, null, 'it has driven on');
  everywhere(w, pages, 'after the trip');
});

test('everything that can be pressed does something and breaks nothing', async () => {
  const w = make(), pages = new Pages(w.world), draw = now => look(pages, now, AREAS[0]);
  w.useKey();
  await w.run(70000, draw);
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < TABS.length; i++) {
      pages.open(i);
      const keys = look(pages, w.t.now, AREAS[0]).targets.map(t => t.key);
      for (const key of keys) {
        const there = look(pages, w.t.now, AREAS[0]).targets.filter(t => t.key === key)[0];
        if (there) there.run();
        await w.run(250, draw);
        pages.open(i);
      }
      for (let b = 0; b < BUTTONS.length; b++) { pages.bar(b); await w.run(250, draw); pages.open(i); }
      [40, -30, 500, -900].forEach(dy => pages.scroll(dy));
      pages.tap(800, 300);
      look(pages, w.t.now, AREAS[0]);
    }
  }
  assert.strictEqual(NAMES.length, TABS.length);
  NAMES.forEach(n => assert.strictEqual(n.length, BUTTONS.length));
});

test('a tap on an alert on the map chooses it, a tap beside it lets it go', async () => {
  const w = make(), pages = new Pages(w.world), draw = now => look(pages, now, AREAS[0]);
  w.useKey();
  for (let i = 0; i < 3; i++) w.world.zoomBy(1);     // the car stands, so the map would show little more than its street
  await w.run(40000, draw);
  look(pages, w.t.now, AREAS[0]);
  const hit = pages.hits.filter(h => h.id === 'a1')[0];
  assert.ok(hit, 'the police report 900 m ahead is on the map');
  pages.tap(hit.x + 5, hit.y - 5);
  assert.strictEqual(w.world.chosen, 'a1');
  look(pages, w.t.now, AREAS[0]);
  const card = pages.map.keep[pages.map.keep.length - 1];
  assert.ok(pages.map.keep.length > 3 && card.w > 50);
  pages.map.keep.forEach((k) => { pages.tap(k.x + k.w / 2, k.y + k.h / 2); assert.strictEqual(w.world.chosen, 'a1', 'a tap on a card is not for the map'); });
  const free = (x, y) => !pages.map.keep.some(k => x >= k.x && x <= k.x + k.w && y >= k.y && y <= k.y + k.h) && !pages.hits.some(h => Math.hypot(h.x - x, h.y - y) < h.r + 20);
  const spot = [[700, 300], [1000, 300], [600, 400], [1200, 250]].filter(p => free(p[0], p[1]))[0];
  assert.ok(spot, 'there is open map');
  pages.tap(spot[0], spot[1]);
  assert.strictEqual(w.world.chosen, null);
});

test('a typed key is saved and tried, and a half typed one is forgotten after a while', async () => {
  const w = make(), pages = new Pages(w.world), draw = now => look(pages, now, AREAS[0]);
  const press = (name) => {
    const all = look(pages, w.t.now, AREAS[0]).targets, t = all.filter(q => q.key === name)[0];
    assert.ok(t, 'no button ' + name + ' among ' + all.map(q => q.key).join(' '));
    t.run();
  };
  await w.run(3000, draw);
  pages.open(3);
  keysFor('key', KEY).forEach(press);
  assert.strictEqual(w.world.keys.get(), '', 'nothing is saved before Save is pressed');
  press('main');
  assert.strictEqual(w.world.keys.get(), KEY);
  assert.strictEqual(w.world.keyState, 'testing');
  await w.run(2000, draw);
  assert.strictEqual(w.world.keyState, 'works');
  assert.strictEqual(w.waze()[0].headers['x-api-key'], KEY);
  // a new one, typed only in part
  press('side');
  keysFor('key', 'zz_zz').forEach(press);
  pages.open(0);
  await w.run(60000, draw);
  pages.open(3);
  assert.strictEqual(pages.key.board.text, 'zz_zz', 'a minute on the map does not lose it');
  pages.open(0);
  await w.run(6 * 60000, draw);
  pages.open(3);
  look(pages, w.t.now, AREAS[0]);
  assert.strictEqual(pages.key.board.text, '');
  assert.strictEqual(w.world.keys.get(), KEY, 'the one in use stays');
  // taken away again: with two presses
  press('remove');
  assert.strictEqual(w.world.keys.get(), KEY);
  press('remove');
  assert.strictEqual(w.world.keys.get(), '');
  assert.ok(!w.log.join(' ').includes(KEY));
});

test('while the car moves nothing can be typed, so that time does not count for a half typed key', async () => {
  const w = make(), pages = new Pages(w.world), draw = now => look(pages, now, AREAS[0]);
  const press = name => look(pages, w.t.now, AREAS[0]).targets.filter(q => q.key === name)[0].run(), typed = () => pages.key.board.text;
  await w.run(3000, draw);
  pages.open(3);
  keysFor('key', 'zz_zz').forEach(press);
  // (it stays on the key's page, where the keyboard is locked meanwhile)
  w.car.kmh = 60;
  await w.run(8 * 60000, draw);
  assert.strictEqual(typed(), 'zz_zz');
  pages.open(0);
  await w.run(8 * 60000, draw);
  w.car.kmh = 0;
  await w.run(4 * 60000, draw);
  assert.strictEqual(typed(), 'zz_zz', 'eight minutes on the way, and four standing');
  await w.run(90000, draw);
  assert.strictEqual(typed(), '', 'five standing');
});

test('the button for the next report goes round those that lie ahead', async () => {
  const w = make(), pages = new Pages(w.world), draw = now => look(pages, now, AREAS[1], false), seen = [];
  w.useKey();
  w.car.kmh = 30;
  await w.run(8000, draw);
  assert.deepStrictEqual(w.world.items.map(i => i.id + ' ' + i.on), ['a1 road', 'a3 near', 'a2 back']);
  for (let i = 0; i < 5; i++) { pages.bar(4); draw(w.t.now); seen.push(w.world.chosen); }
  assert.deepStrictEqual(seen, ['a1', 'a3', 'a1', 'a3', 'a1']);
  // from one behind, picked in the list, to the first ahead
  w.world.choose('a2');
  pages.bar(4);
  assert.strictEqual(w.world.chosen, 'a1');
  w.world.items = w.world.items.filter(i => i.on === 'back');
  pages.bar(4);
  assert.strictEqual(w.world.chosen, 'a1', 'none ahead: nothing changes');
});

test('the button for the next report also stops at one for the other side of the road', async () => {
  const w = make(), pages = new Pages(w.world), draw = now => look(pages, now, AREAS[1], false), seen = [];
  w.useKey();
  w.car.kmh = 30;
  await w.run(8000, draw);
  w.world.items = w.world.items.map(i => (i.id === 'a3' ? Object.assign({}, i, { on: 'other' }) : i));
  for (let i = 0; i < 4; i++) { pages.bar(4); seen.push(w.world.chosen); }
  assert.deepStrictEqual(seen, ['a1', 'a3', 'a1', 'a3']);
});

test('a place typed, found, and driven to', async () => {
  const w = make(), pages = new Pages(w.world), draw = now => look(pages, now, AREAS[0]);
  const press = name => look(pages, w.t.now, AREAS[0]).targets.filter(q => q.key === name)[0].run();
  w.useKey();
  await w.run(3000, draw);
  pages.open(2);
  keysFor('place', 'north library').forEach(press);
  const before = w.waze().length;
  press('main');
  await w.run(2000, draw);
  const asked = w.waze().slice(before).filter(a => /autocomplete/.test(a.path));
  assert.strictEqual(asked.length, 1, 'one request for a search, none while typing');
  assert.strictEqual(asked[0].q.get('q').toLowerCase(), 'north library');
  press('row0');
  assert.strictEqual(pages.page, 0, 'the map shows');
  await w.run(3000, draw);
  assert.strictEqual(w.world.trip.state, 'on');
  pages.open(2);
  look(pages, w.t.now, AREAS[0]);
  assert.strictEqual(pages.goto.board.text, '', 'the search is done with');
  press('stop');
  assert.strictEqual(w.world.trip, null);
});

test('a picked report is in the picture, or the way to it is shown', async () => {
  for (const view of ['tilt', 'flat', 'north']) {
    for (const area of AREAS) {
      const w = make({ settings: { view } }), pages = new Pages(w.world), draw = now => look(pages, now, area, true, 250), where = view + (area === AREAS[0] ? ', full' : ', small');
      w.useKey();
      await w.run(8000, draw);
      const base = w.world.step, clear = h => !pages.map.keep.some(k => h.x + h.r > k.x && h.x - h.r < k.x + k.w && h.y + h.r > k.y && h.y - h.r < k.y + k.h);
      const pick = async (id) => { w.world.choose(id); await w.run(4000, draw); return pages.hits.filter(h => h.id === id)[0]; };
      // one 900 m ahead, and one ahead to the right
      for (const id of ['a1', 'a3']) {
        const h = await pick(id);
        // (1200 m to the north is more than the map shows above the car with north up)
        if (view === 'north' && id === 'a3') { assert.strictEqual(w.world.away.id, id, where); continue; }
        assert.ok(h && !w.world.away, where + ': ' + id + ' is not in the picture');
        assert.ok(h.x > area.x + h.r && h.x < area.x + area.w - h.r && h.y > area.y + h.r && h.y < area.y + area.h && clear(h), where + ': ' + id + ' is under a card');
        assert.ok(w.world.step > base, where + ': the map went out');
        assert.strictEqual(w.world.hud(w.t.now).zoom.auto, true, 'the driver did not touch the zoom');
      }
      // one 700 m behind: where the road runs up the picture nothing shows it
      const back = await pick('a2');
      if (view === 'north') assert.ok(back && !w.world.away && clear(back), where + ': north up it is in the picture');
      else {
        assert.strictEqual(w.world.away.id, 'a2', where);
        assert.strictEqual(w.world.step, base, where + ': no use going out for it');
        // The small card with the way there: the map writes nothing under it and takes no tap on it.
        const cv = draw(w.t.now), card = pages.map.keep[pages.map.keep.length - 1], far = words.distance(w.world.hud(w.t.now).chosen.metres, 'mi');
        assert.ok(card.h === 48 && cv.texts.some(t => t.text === far && t.x > card.x && t.x < card.x + card.w && t.y > card.y && t.y < card.y + card.h), where + ': ' + far);
        pages.tap(card.x + 20, card.y + 20);
        assert.strictEqual(w.world.chosen, 'a2');
        // With a notice over the map there is no car to show a way from.
        const hud = w.world.hud, n = pages.map.keep.length;
        w.world.hud = now => Object.assign(hud.call(w.world, now), { note: { title: 'Waiting', text: 'For something.' } });
        draw(w.t.now);
        assert.ok(!pages.map.keep.some(k => k.h === 48 && k.w === card.w && k.x === card.x), where + ': with a notice, ' + n);
        delete w.world.hud;
      }
      w.world.choose(null);
      draw(w.t.now);
      assert.deepStrictEqual([w.world.step, w.world.away], [base, null], where);
    }
  }
});

test('nearing a picked report the map comes back in; a zoom by hand is the driver\'s', async () => {
  const w = make(), pages = new Pages(w.world), steps = [], draw = (now) => { look(pages, now, AREAS[0]); if (steps[steps.length - 1] !== w.world.step) steps.push(w.world.step); };
  w.useKey();
  await w.run(8000, draw);
  w.car.kmh = 45;
  steps.length = 0;
  w.world.choose('a1');
  await w.run(24000, draw);
  assert.deepStrictEqual(steps, [2, 1], 'out once, and in once');
  await w.run(3000, draw);
  assert.strictEqual(w.world.chosen, null, 'nobody looks at it any more');
  assert.strictEqual(w.world.step, 0);
  w.car.kmh = 0;
  w.world.choose('a3');
  draw(w.t.now);
  const out = w.world.step;
  assert.ok(out > 1);
  w.world.zoomBy(-1);
  draw(w.t.now);
  assert.deepStrictEqual([w.world.step, w.world.hud(w.t.now).zoom.auto, w.world.away.id], [out - 1, false, 'a3'], 'one step in from what was seen, and the way there');
  w.world.zoomAuto();
  draw(w.t.now);
  assert.deepStrictEqual([w.world.step, w.world.away], [out, null]);
});
