'use strict';
// The page with all alerts: drawn in every state, scrolled, turned, filtered, moved through with the head unit's own
// buttons, and with lists that change under it.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const app = path.join(__dirname, '..', 'apps', 'live_gps');
const { AlertsPage, GROUPS } = require(path.join(app, 'alertspage'));
const { C, KIND } = require(path.join(app, 'look'));
const { stubCanvas } = require('../tools/stub-canvas.cjs');
const { STATES, MANY, OTHERS, BOTH, hud } = require('../tools/card-shots.cjs');

const FULL = { x: 12, y: 25, w: 1576, h: 544 }, SMALL = { x: 0, y: 38, w: 1600, h: 482 }, THIRD = { x: 12, y: 38, w: 1576, h: 482 };
const PLACES = [[FULL, true, 'full'], [SMALL, false, 'small'], [THIRD, false, 'third']], TOUCH = PLACES[0], BAR = PLACES[1];
const LONG = 'Reverend Doctor Martin Luther King Junior Memorial Drive '.repeat(6).slice(0, 300);

let fonts = null;
try { fonts = require('../.cache/idrive-kit/kit/runtime/fonts'); } catch (e) { /* not fetched yet */ }

function acts() {
  const said = [], act = {};
  ['zoomIn', 'zoomOut', 'zoomAuto', 'view', 'choose', 'stop', 'tab'].forEach((name) => { act[name] = (...a) => { said.push([name].concat(a)); }; });
  return { act, said };
}
// Draws the page. cv.boxes: the texts that can be seen whole, without what the edges of the list cut off.
function look(page, h, place, act) {
  const cv = stubCanvas(place[1]), write = cv.text, fill = cv.fillRect;
  // (without the fonts: about what their letters take)
  cv.textWidth = (s, size, o) => {
    if (!fonts) return String(s).length * size * 0.4;
    const f = fonts.get((o && o.font) || 'label', size, String(s));
    return fonts.measure(f, String(s)) * size / f.size;
  };
  let edge = null;
  cv.clip = (x, y, w, h2) => { edge = { x, y, w, h: h2 }; return cv; };
  cv.noclip = () => { edge = null; return cv; };
  cv.boxes = [];
  cv.text = (s, x, y, size, c, o) => {
    write(s, x, y, size, c, o);
    const w = cv.textWidth(s, size, o), align = o && o.align;
    const b = { text: s, size, x: align === 'center' ? x - w / 2 : align === 'right' ? x - w : x, y: y - size * 0.72, w, h: size * 0.92 };
    if (!edge || inside(b, edge, 0)) cv.boxes.push(b);
    return w;
  };
  cv.fillRect = (x, y, w, h2, c) => {
    if (c === C.page) cv.boxes = cv.boxes.filter(b => over(b, { x, y, w, h: h2 }) <= 0);
    return fill(x, y, w, h2, c);
  };
  page.draw(cv, place[0], h, act || acts().act);
  cv.said = cv.boxes.map(b => b.text);
  cv.rows = cv.targets.filter(t => /^alert:/.test(t.key)).map(t => t.key.slice(6));
  return cv;
}
const over = (a, b) => Math.min(Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const inside = (a, b, edge) => a.x >= b.x + edge - 0.01 && a.y >= b.y - 0.01 && a.x + a.w <= b.x + b.w - edge + 0.01 && a.y + a.h <= b.y + b.h + 0.01;
const show = r => [r.x, r.y, r.w, r.h].map(v => Math.round(v)).join(' ');
const pairs = (list, fn) => list.forEach((a, i) => list.slice(i + 1).forEach(b => fn(a, b)));
function sound(cv, place, where) {
  const area = place[0];
  cv.targets.forEach((t) => {
    assert.ok(t.w >= 64 && t.h >= 56, where + ': ' + t.key + ' is only ' + t.w + ' x ' + t.h);
    assert.ok(inside(t, area, 8), where + ': ' + t.key + ' reaches out of the page: ' + show(t));
  });
  pairs(cv.targets, (a, b) => assert.ok(over(a, b) <= -8, where + ': ' + a.key + ' and ' + b.key + ' are ' + -over(a, b) + ' px apart'));
  if (!place[1]) assert.strictEqual(cv.targets.length, 0, where + ': something to press where there is no touch');
  cv.boxes.forEach((b) => {
    assert.ok(b.size >= 22 && b.text.trim(), where + ': "' + b.text + '" at ' + b.size + ' px');
    assert.ok(inside(b, area, 8), where + ': "' + b.text + '" is cut off: ' + show(b));
  });
  pairs(cv.boxes, (a, b) => assert.ok(over(a, b) <= 0, where + ': "' + a.text + '" lies over "' + b.text + '"'));
  if (cv.scroll) assert.ok(inside(cv.scroll.bar, area, 0) && cv.scroll.y > area.y, where + ': the scroll bar');
}
const many = n => Array.from({ length: n }, (v, i) => Object.assign({}, MANY[i % MANY.length], { id: 'n' + i, metres: 300 + i * 80 }));
const fresh = (h, place, act) => { const page = new AlertsPage(); look(page, h, place, act); return page; };

test('every state in every place: nothing overlaps, sticks out or is too small', () => {
  Object.keys(STATES).forEach(name => PLACES.forEach(place => ['mi', 'km'].forEach((units) => {
    const page = new AlertsPage(), h = Object.assign({}, STATES[name].hud, { units }), where = name + ', ' + place[2] + ', ' + units;
    sound(look(page, h, place), place, where);
    if (STATES[name].first) { STATES[name].first(page); sound(look(page, h, place), place, where + ', then'); }
    GROUPS.forEach((g, i) => { page.filter(i); sound(look(page, h, place), place, where + ', ' + g.name); });
  })));
});

test('sound at every point of a long list', () => {
  const h = hud({ items: many(200) }), page = fresh(h, TOUCH);
  for (let i = 0; i < 600 && page.scroll(37); i++) sound(look(page, h, TOUCH), TOUCH, 'scrolled to ' + page.y);
  assert.strictEqual(page.y, page.max);
});

test('odd values break nothing and show no nonsense', () => {
  const odd = [undefined, null, '', NaN, Infinity, -1, 0, 1e12, '12', LONG, {}, [], true], huds = [undefined, null, {}];
  ['units', 'items', 'waze', 'roads', 'chosen', 'next', 'demo'].forEach(key => odd.forEach(v => huds.push(hud({ [key]: v }))));
  ['id', 'kind', 'title', 'metres', 'on', 'street', 'city', 'age', 'up'].forEach(key => odd.forEach((v) => {
    huds.push(hud({ items: [Object.assign({}, MANY[0], { [key]: v }), null, undefined, 5, {}, Object.assign({}, MANY[1], { [key]: v })] }));
  }));
  ['state', 'age', 'wait'].forEach(key => odd.forEach(v => huds.push(hud({ items: [], waze: Object.assign({ state: 'offline', age: 100, wait: 5 }, { [key]: v }) }))));
  assert.ok(huds.length > 200);
  huds.forEach((h, i) => PLACES.forEach((place) => {
    const page = new AlertsPage(), cv = look(page, h, place), where = 'case ' + i + ', ' + place[2];
    sound(cv, place, where);
    cv.said.forEach(s => assert.ok(!/undefined|null|NaN|Infinity|\[object/.test(s), where + ': "' + s + '"'));
    page.move(1); page.scroll(50); page.turn(1); page.press();
    sound(look(page, h, place), place, where + ', then');
  }));
});

test('the nearest stands top left, and the list runs down the left column first', () => {
  const cv = look(new AlertsPage(), hud(), TOUCH), rows = cv.targets.filter(t => /^alert:/.test(t.key));
  assert.deepStrictEqual(cv.rows, MANY.slice(0, 10).map(o => o.id));
  assert.ok(rows.slice(0, 5).every(t => t.x === rows[0].x) && rows.slice(5).every(t => t.x === rows[5].x) && rows[5].x > rows[0].x);
  assert.ok(rows[1].y > rows[0].y && rows[5].y === rows[0].y);
  // a row says what, where, how far, which way, how old, and who agreed
  const c = look(new AlertsPage(), hud({ items: MANY.filter(o => o.id === 'a1') }), TOUCH).said;
  ['Police', 'I-290 E, Chicago', '0.8 mi', 'Ahead on your road', '3 min ago', '7'].forEach(s => assert.ok(c.indexOf(s) >= 0, s));
  const said = o => look(new AlertsPage(), hud({ items: [Object.assign({}, MANY[0], o)] }), TOUCH).said;
  assert.ok(said({ on: 'route' }).indexOf('On your route') >= 0 && said({ on: 'near' }).indexOf('Nearby') >= 0 && said({ on: 'far' }).indexOf('In the area') >= 0 && said({ on: 'back' }).indexOf('Behind you') >= 0);
  assert.strictEqual(said({ up: 0 }).filter(s => s === '0').length, 3, 'no thumbs, no nought (the three are the empty filters\')');
});

test('the longest titles are whole', { skip: !fonts && 'the app kit with the fonts is not here' }, () => {
  ['Animals on the shoulder', 'Road closed, road work', 'Hazard on the shoulder'].forEach(title => PLACES.forEach((place) => {
    assert.ok(look(new AlertsPage(), hud({ items: [Object.assign({}, MANY[0], { title, age: 9e7, up: 1200 })] }), place).said.indexOf(title) >= 0, title);
  }));
});

test('a report for the other side of the road says so in its row', () => {
  PLACES.forEach((place) => {
    const cv = look(new AlertsPage(), hud({ items: BOTH }), place);
    const own = look(new AlertsPage(), hud({ items: MANY }), place);
    assert.ok(cv.said.filter(s => s === 'Other side').length >= 2, place[2] + ': ' + cv.said.join(' | '));
    assert.strictEqual(own.said.indexOf('Other side'), -1);
  });
  assert.strictEqual(look(new AlertsPage(), hud({ items: OTHERS }), TOUCH).said.filter(s => s === 'Other side').length, OTHERS.length);
});

test('a press on a row chooses that alert, then shows the map', () => {
  const a = acts(), cv = look(new AlertsPage(), hud(), TOUCH, a.act);
  cv.targets.filter(t => t.key === 'alert:b3')[0].run();
  assert.deepStrictEqual(a.said, [['choose', 'b3'], ['tab', 0]]);
});

test('scrolling tells whether it moved, and stops at both ends', () => {
  const page = new AlertsPage(), h = hud({ items: many(23) });
  assert.strictEqual(page.scroll(50), false, 'before it was ever drawn');
  let cv = look(page, h, TOUCH);
  assert.ok(cv.scroll && cv.scroll.bar.h > 20, 'the kit is told that a list scrolls');
  assert.strictEqual(page.scroll(-10), false);
  assert.strictEqual(page.scroll(0), false);
  [NaN, undefined, null, '5', Infinity].forEach(v => assert.strictEqual(page.scroll(v), false, String(v)));
  assert.strictEqual(page.scroll(30), true);
  const bar = look(page, h, TOUCH).scroll.bar.y;
  assert.ok(bar > cv.scroll.bar.y);
  assert.strictEqual(page.scroll(1e6), true);
  assert.strictEqual(page.scroll(1), false);
  cv = look(page, h, TOUCH);
  assert.strictEqual(cv.rows[cv.rows.length - 1], 'n22', 'the last alert is there');
  assert.strictEqual(cv.rows.length, 10);
  assert.strictEqual(page.scroll(-1e6), true);
  assert.strictEqual(look(page, h, TOUCH).rows[0], 'n0');
  // all on one page: nothing to scroll
  const few = new AlertsPage(), short = look(few, hud({ items: many(10) }), TOUCH);
  assert.ok(!short.scroll && few.scroll(100) === false);
  assert.ok(!short.targets.some(t => t.key === 'next' || t.key === 'previous'));
});

test('the two buttons turn the list by a page, with whole rows at its top', () => {
  const page = new AlertsPage(), h = hud({ items: many(47) });
  const press = (key) => { look(page, h, TOUCH).targets.filter(t => t.key === key)[0].run(); return look(page, h, TOUCH); };
  let cv = press('next');
  assert.strictEqual(cv.rows[0], 'n10');
  assert.ok(cv.said.indexOf('11 to 20 of 47') >= 0, cv.said.slice(-4).join(', '));
  page.scroll(40);
  assert.strictEqual(press('next').rows[0], 'n20');
  page.scroll(-40);
  assert.strictEqual(press('previous').rows[0], 'n10');
  for (let i = 0; i < 6; i++) cv = press('next');
  assert.strictEqual(cv.rows[9], 'n46');
  assert.ok(cv.said.indexOf('38 to 47 of 47') >= 0);
  for (let i = 0; i < 6; i++) cv = press('previous');
  assert.strictEqual(cv.rows[0], 'n0');
});

test('only what can be seen is drawn, of two hundred alerts too', () => {
  const page = new AlertsPage(), h = hud({ items: many(200) }), calls = look(page, h, TOUCH).calls.length;
  page.scroll(5000);
  const cv = look(page, h, TOUCH);
  assert.ok(cv.calls.length < calls * 1.4 && cv.calls.length < 420, String(cv.calls.length));
  assert.ok(cv.rows.length <= 12);
  assert.ok(cv.targets.every(t => !/^alert:/.test(t.key) || t.y >= cv.scroll.y), 'a row under the buttons cannot be pressed there');
});

test('the filters: every kind belongs to one, and they show only theirs', () => {
  const kinds = GROUPS.slice(1).reduce((all, g) => all.concat(g.kinds), []);
  assert.deepStrictEqual(kinds.slice().sort(), Object.keys(KIND).sort());
  const page = new AlertsPage(), h = hud();
  GROUPS.forEach((g) => {
    look(page, h, TOUCH).targets.filter(t => t.key === 'group:' + g.name)[0].run();
    const want = MANY.filter(o => !g.kinds || g.kinds.indexOf(o.kind) >= 0).map(o => o.id), cv = look(page, h, TOUCH);
    assert.deepStrictEqual(cv.rows, want.slice(0, 10), g.name);
    assert.ok(cv.said.indexOf(String(want.length)) >= 0, g.name + ' says how many');
  });
  assert.strictEqual(page.filter(0), true);
  assert.strictEqual(page.filter(0), false);
  [-1, 9, NaN, undefined, null, 'x'].forEach(v => assert.strictEqual(page.filter(v), false, String(v)));
  look(page, h, TOUCH);
  assert.ok(page.scroll(300));
  page.filter(3);
  assert.strictEqual(page.y, 0, 'a new filter starts with the nearest');
  assert.deepStrictEqual(look(page, hud({ items: [Object.assign({}, MANY[0], { kind: 'something new' })] }), TOUCH).rows, [MANY[0].id], 'a kind not known is among the hazards');
});

test('no place of its own for the filters where there is no touch', () => {
  const page = new AlertsPage();
  look(page, hud(), TOUCH);
  page.filter(1);
  assert.strictEqual(look(page, hud(), TOUCH).rows.length, 4);
  look(page, hud(), BAR);
  assert.strictEqual(page.list.length, MANY.length, 'all of them again: nothing there could change it back');
});

test('the head unit\'s own buttons move a mark and open its alert', () => {
  const a = acts(), page = new AlertsPage(), h = hud({ items: many(23) }), marked = (cv) => {
    const ring = cv.calls.filter((c, i) => c[0] === 'strokeRoundRect' && cv.colours[i] === C.blue);
    assert.strictEqual(ring.length, 1, 'one mark');
    return ring[0];
  };
  assert.strictEqual(page.press(), false, 'before it was ever drawn');
  assert.strictEqual(page.move(1), false);
  const first = marked(look(page, h, BAR, a.act));
  assert.strictEqual(page.move(-1), false, 'at the top');
  assert.strictEqual(page.move(1), true);
  const second = marked(look(page, h, BAR, a.act));
  assert.ok(second[1] === first[1] && second[2] > first[2], 'one further down');
  assert.strictEqual(page.move(5), true);
  const right = marked(look(page, h, BAR, a.act));
  assert.ok(right[1] > first[1] && right[2] === second[2], 'five further is beside it');
  page.press();
  assert.deepStrictEqual(a.said, [['choose', 'n6'], ['tab', 0]]);
  page.move(5);
  const cv = look(page, h, BAR, a.act);
  assert.ok(cv.said.some(s => /11 to 20 of 23/.test(s)), 'the page turned with the mark');
  marked(cv);
  assert.strictEqual(page.move(500), true);
  assert.strictEqual(page.move(5), false, 'at the end');
  a.said.length = 0;
  look(page, h, BAR, a.act);
  page.press();
  assert.deepStrictEqual(a.said[0], ['choose', 'n22']);
  [NaN, undefined, null, 'x'].forEach(v => assert.strictEqual(page.move(v), false));
});

test('the mark stays on its alert when the list is sorted anew, and beside it when the alert is gone', () => {
  const page = new AlertsPage(), a = acts(), list = many(12), chosen = () => { a.said.length = 0; page.press(); return a.said[0][1]; };
  look(page, hud({ items: list }), BAR, a.act);
  page.move(4);
  look(page, hud({ items: list.slice().reverse() }), BAR, a.act);
  assert.strictEqual(chosen(), 'n4');
  look(page, hud({ items: list }), BAR, a.act);
  look(page, hud({ items: list.filter(o => o.id !== 'n4') }), BAR, a.act);
  assert.strictEqual(chosen(), 'n5');
  look(page, hud({ items: list.slice(0, 2) }), BAR, a.act);
  assert.strictEqual(chosen(), 'n1');
  look(page, hud({ items: [] }), BAR, a.act);
  a.said.length = 0;
  assert.strictEqual(page.press(), false);
  assert.strictEqual(page.move(1), false);
  assert.deepStrictEqual(a.said, []);
  look(page, hud({ items: list }), BAR, a.act);
  assert.ok(/^n\d+$/.test(chosen()));
});

test('a list that gets shorter does not leave the page empty', () => {
  const page = new AlertsPage();
  look(page, hud({ items: many(60) }), TOUCH);
  page.scroll(1e6);
  const cv = look(page, hud({ items: many(12) }), TOUCH);
  assert.strictEqual(cv.rows[cv.rows.length - 1], 'n11');
  assert.strictEqual(cv.rows.length, 10);
  assert.strictEqual(look(page, hud({ items: many(3) }), TOUCH).rows.length, 3);
});

test('the same alert twice, or alerts without a name of their own, are one row each', () => {
  const twice = [MANY[0], MANY[0], MANY[1], Object.assign({}, MANY[2], { id: null }), Object.assign({}, MANY[3], { id: null })];
  const cv = look(new AlertsPage(), hud({ items: twice }), TOUCH);
  assert.deepStrictEqual(cv.rows, [MANY[0].id, MANY[1].id, 'null']);
});

test('an empty page says why, in a sentence, and helps with the key', () => {
  const said = (waze, o) => look(new AlertsPage(), hud(Object.assign({ items: [], waze: Object.assign({ age: null, wait: null }, waze) }, o)), TOUCH).said.join(' | ');
  assert.ok(/No alerts around you/.test(said({ state: 'ok', age: 20 })));
  assert.ok(/API key/.test(said({ state: 'nokey' })) && /Type your API key/.test(said({ state: 'nokey' })));
  assert.ok(/refused/.test(said({ state: 'badkey' })) && /Open the key page/.test(said({ state: 'badkey' })));
  assert.ok(/limit/.test(said({ state: 'limit' })));
  assert.ok(/No internet/.test(said({ state: 'offline' })));
  assert.ok(/does not answer/.test(said({ state: 'busy' })));
  assert.ok(/position/.test(said({ state: 'place' })));
  assert.ok(/Asking Waze/.test(said({ state: 'asking' })));
  ['nokey', 'badkey', 'limit', 'offline', 'busy', 'place', 'asking'].forEach(state => assert.ok(!/No alerts/.test(said({ state })), state + ' does not mean that there are none'));
  assert.ok(/No alerts around you/.test(said({ state: 'ok', age: 0 }, { demo: true })));
  // filtered down to nothing
  const page = new AlertsPage(), h = hud({ items: MANY.filter(o => o.kind === 'police') });
  look(page, h, TOUCH);
  page.filter(2);
  assert.ok(/No accidents around you/.test(look(page, h, TOUCH).said.join()) && /3 alerts of other kinds/.test(look(page, h, TOUCH).said.join()));
  const a = acts(), none = hud({ items: [], waze: { state: 'nokey', age: null, wait: null } });
  look(new AlertsPage(), none, TOUCH, a.act).targets.filter(t => t.key === 'key')[0].run();
  assert.deepStrictEqual(a.said, [['tab', 3]]);
  // and the same with the head unit's own buttons
  const b = acts(), bar = fresh(none, BAR, b.act);
  assert.strictEqual(bar.press(), true);
  assert.deepStrictEqual(b.said, [['tab', 3]]);
});

test('what can be pressed comes in the order it is read: filters, page buttons, rows', () => {
  const keys = look(new AlertsPage(), hud({ items: many(23) }), TOUCH).targets.map(t => t.key);
  assert.deepStrictEqual(keys.slice(0, 8), ['group:All', 'group:Police', 'group:Accidents', 'group:Hazards', 'group:Traffic', 'previous', 'next', 'alert:n0']);
});
