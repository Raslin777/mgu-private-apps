'use strict';
// The cards over the live map, in every state of the app and with every kind of nonsense in their data: nothing
// overlaps, nothing is cut off, everything to press is big enough for a finger, and nothing is claimed that is not known.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const app = path.join(__dirname, '..', 'apps', 'live_gps');
const { drawOverlay, drawAway, status, plain, OTHER } = require(path.join(app, 'overlay'));
const { Camera } = require(path.join(app, 'camera'));
const { stubCanvas } = require('../tools/stub-canvas.cjs');
const { STATES, MANY, OTHERS, BOTH, hud, trip } = require('../tools/card-shots.cjs');

// The places the head unit can show the app in: its renderer draws (touch), the app draws (no touch), and between.
const FULL = { x: 12, y: 25, w: 1576, h: 544 }, SMALL = { x: 0, y: 38, w: 1600, h: 482 }, THIRD = { x: 12, y: 38, w: 1576, h: 482 };
const PLACES = [[FULL, true, 'full'], [SMALL, false, 'small'], [THIRD, false, 'third']];
const MAP_STATES = Object.keys(STATES).filter(n => !STATES[n].list);
const LONG = 'Reverend Doctor Martin Luther King Junior Memorial Drive '.repeat(6).slice(0, 300);
const CREDIT = 16;

// With the app's kit here texts are measured as the car shows them, else roughly.
let fonts = null;
try { fonts = require('../.cache/idrive-kit/kit/runtime/fonts'); } catch (e) { /* not fetched yet */ }

function acts() {
  const said = [], act = {};
  ['zoomIn', 'zoomOut', 'zoomAuto', 'view', 'choose', 'stop', 'tab'].forEach((name) => { act[name] = (...a) => { said.push([name].concat(a)); }; });
  return { act, said };
}
function look(h, place, act) {
  const cv = stubCanvas(place[1]), write = cv.text;
  // (without the fonts: about what their letters take)
  cv.textWidth = (s, size, o) => {
    if (!fonts) return String(s).length * size * 0.4;
    const f = fonts.get((o && o.font) || 'label', size, String(s));
    return fonts.measure(f, String(s)) * size / f.size;
  };
  cv.boxes = [];
  cv.text = (s, x, y, size, c, o) => {
    write(s, x, y, size, c, o);
    const w = cv.textWidth(s, size, o), align = o && o.align;
    // (figures do not reach below their line)
    cv.boxes.push({ text: s, size, x: align === 'center' ? x - w / 2 : align === 'right' ? x - w : x, y: y - size * 0.72, w, h: size * (o && o.font === 'num' ? 0.74 : 0.92) });
    return w;
  };
  cv.covered = drawOverlay(cv, place[0], h, act || acts().act).map(r => Object.assign({}, r));
  cv.said = cv.boxes.map(b => b.text);
  return cv;
}
const over = (a, b) => Math.min(Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const inside = (a, b, edge) => a.x >= b.x + edge - 0.01 && a.y >= b.y - 0.01 && a.x + a.w <= b.x + b.w - edge + 0.01 && a.y + a.h <= b.y + b.h + 0.01;
const show = r => [r.x, r.y, r.w, r.h].map(v => Math.round(v)).join(' ');
const pairs = (list, fn) => list.forEach((a, i) => list.slice(i + 1).forEach(b => fn(a, b)));

function sound(cv, place, where) {
  const area = place[0];
  cv.covered.forEach(r => assert.ok(inside(r, area, 0), where + ': a card reaches out of the page: ' + show(r)));
  pairs(cv.covered, (a, b) => assert.ok(over(a, b) <= 0, where + ': cards overlap: ' + show(a) + ' and ' + show(b)));
  cv.targets.forEach((t) => {
    assert.ok(t.w >= 64 && t.h >= 56, where + ': ' + t.key + ' is only ' + t.w + ' x ' + t.h);
    assert.ok(cv.covered.some(r => inside(t, r, 0)), where + ': ' + t.key + ' is not on a card');
  });
  pairs(cv.targets, (a, b) => assert.ok(over(a, b) <= -8, where + ': ' + a.key + ' and ' + b.key + ' are ' + -over(a, b) + ' px apart'));
  if (!place[1]) assert.strictEqual(cv.targets.length, 0, where + ': something to press where there is no touch');
  cv.boxes.forEach((b) => {
    assert.ok(b.size >= 22 || b.size === CREDIT, where + ': "' + b.text + '" is only ' + b.size + ' px');
    assert.ok(b.text.trim(), where + ': an empty text');
    assert.ok(cv.covered.some(r => inside(b, r, 4)), where + ': "' + b.text + '" is not whole on a card: ' + show(b));
  });
  pairs(cv.boxes, (a, b) => assert.ok(over(a, b) <= 0, where + ': "' + a.text + '" lies over "' + b.text + '"'));
  cv.calls.filter(c => c[0] === 'circle').forEach(c => assert.ok(cv.covered.some(r => inside({ x: c[1] - c[3], y: c[2] - c[3], w: c[3] * 2, h: c[3] * 2 }, r, 0)),
    where + ': a round thing beside the cards: ' + c.slice(1).join(' ')));
  assert.ok(cv.said.some(s => /OpenStreetMap contributors/.test(s)), where + ': the map\'s credit is missing');
}

test('every state in every place, in miles and kilometres: nothing overlaps, sticks out or is too small', () => {
  assert.ok(MAP_STATES.length >= 25);
  MAP_STATES.forEach(name => PLACES.forEach(place => ['mi', 'km'].forEach((units) => {
    const h = Object.assign({}, STATES[name].hud, { units });
    sound(look(h, place), place, name + ', ' + place[2] + ', ' + units);
    // and all of it at once: a picked alert, a trip, a zoom by hand
    sound(look(Object.assign({}, h, { chosen: MANY[6], trip: trip(), zoom: { auto: false, step: 5, steps: 6 } }), place), place, name + ' and more, ' + place[2]);
  })));
});

test('odd values break nothing and show no nonsense', () => {
  const item = o => Object.assign({}, MANY[0], o);
  const odd = [undefined, null, '', NaN, Infinity, -1, 0, 1e12, '12', LONG, {}, [], true];
  const huds = [undefined, null, {}, { items: null }, { items: [null, undefined, {}, { id: 1 }, { on: 'road' }, { on: 'road', metres: NaN }] }];
  ['units', 'kmh', 'street', 'mode', 'zoom', 'next', 'chosen', 'items', 'trip', 'waze', 'roads'].forEach(key => odd.forEach(v => huds.push(hud({ [key]: v }))));
  ['name', 'ref'].forEach(key => odd.forEach(v => huds.push(hud({ street: Object.assign({ name: 'Main Street', ref: 'I 90' }, { [key]: v }) }))));
  ['id', 'kind', 'title', 'metres', 'on', 'street', 'city', 'age', 'up'].forEach(key => odd.forEach((v) => {
    huds.push(hud({ next: item({ [key]: v }), items: [item({ [key]: v }), item({ id: 'x', [key]: v })] }), hud({ chosen: item({ id: 'y', [key]: v }) }));
  }));
  ['name', 'address', 'metres', 'seconds', 'state', 'text'].forEach(key => odd.forEach((v) => { huds.push(hud({ trip: trip({ [key]: v }) }), hud({ trip: trip({ state: 'failed', [key]: v }) })); }));
  ['state', 'age', 'wait'].forEach(key => odd.forEach(v => huds.push(hud({ next: null, items: [], waze: Object.assign({ state: 'offline', age: 100, wait: 5 }, { [key]: v }) }))));
  ['title', 'text'].forEach(key => odd.forEach(v => huds.push(hud({ next: null, items: [], note: Object.assign({ title: 'No map', text: 'Why.' }, { [key]: v }) }))));
  assert.ok(huds.length > 400);
  huds.forEach((h, i) => PLACES.forEach((place) => {
    const cv = look(h, place), where = 'case ' + i + ', ' + place[2];
    sound(cv, place, where);
    cv.said.forEach(s => assert.ok(!/undefined|null|NaN|Infinity|\[object/.test(s), where + ': "' + s + '"'));
  }));
});

test('the distance to the next alert is the biggest type on the page', () => {
  PLACES.forEach((place) => {
    const cv = look(hud({ trip: trip() }), place), sizes = cv.boxes.slice().sort((a, b) => b.size - a.size);
    assert.strictEqual(sizes[0].text, '0.8');
    assert.ok(sizes[1].size <= sizes[0].size * 0.7, sizes[1].text + ' at ' + sizes[1].size);
    assert.ok(cv.said.indexOf('mi') >= 0 && cv.said.indexOf('Police') >= 0 && cv.said.indexOf('I-290 E') >= 0 && cv.said.indexOf('3 min ago') >= 0 && cv.said.indexOf('7') >= 0);
  });
  assert.ok(look(hud({ next: MANY.filter(o => o.id === 'a2')[0], units: 'km' }), PLACES[0]).said.indexOf('2.1') >= 0);
  const here = look(hud({ next: Object.assign({}, MANY[3], { metres: 3 }) }), PLACES[0]).said;
  assert.ok(here.indexOf('Here') >= 0 && here.indexOf('ft') < 0 && here.indexOf('0 ft') < 0);
});

// (the widest of the titles waze.js gives)
const WIDE = ['Animals on the shoulder', 'Road closed, road work', 'Hazard on the shoulder', 'Stopped car on road'];
test('the longest titles are whole on the card and in the rows', { skip: !fonts && 'the app kit with the fonts is not here' }, () => {
  WIDE.forEach(title => PLACES.forEach((place) => {
    assert.strictEqual(look(hud({ next: Object.assign({}, MANY[3], { title }), items: [] }), place).said.filter(s => s === title).length, 1, title);
    const items = MANY.filter(o => o.on === 'road').map((o, i) => (i ? Object.assign({}, o, { title }) : o));
    assert.strictEqual(look(hud({ items }), place).said.filter(s => s === title).length, 3, title + ' in the rows');
  }));
});

test('the alerts after it: the next three on the way, none twice, none from beside the road', () => {
  const cv = look(hud(), PLACES[0]);
  assert.deepStrictEqual(cv.targets.map(t => t.key).filter(k => /^alert/.test(k)), ['alert:a2', 'alert:a3', 'alert:a4']);
  const picked = look(hud({ chosen: MANY.filter(o => o.id === 'c5')[0] }), PLACES[0]);
  assert.deepStrictEqual(picked.targets.map(t => t.key).filter(k => /^alert/.test(k)), ['alert:a1', 'alert:a2', 'alert:a3']);
  assert.ok(picked.said.indexOf('Heavy traffic') >= 0);
  const near = MANY.filter(o => o.on === 'near')[0];
  assert.deepStrictEqual(look(hud({ next: near, items: MANY.filter(o => o.on !== 'road') }), PLACES[0]).targets.filter(t => /^alert/.test(t.key)), []);
  assert.ok(look(hud({ next: near }), PLACES[0]).said.some(s => /^Nearby/.test(s)));
  // a picked one that is not on the way says where it is
  const side = (on, o) => look(hud({ chosen: Object.assign({}, near, { on, street: 'Oak St' }, o) }), PLACES[0]).said;
  assert.ok(side('back').indexOf('Behind you, Oak St') >= 0 && side('far').indexOf('In the area, Oak St') >= 0 && side('road').indexOf('Oak St') >= 0);
  assert.ok(side('back', { street: '', city: '' }).indexOf('Behind you') >= 0);
});

test('a report for the other side of the road says so, on the card, in the rows and where it is out of the picture', () => {
  PLACES.forEach((place) => {
    const card = look(hud({ next: OTHERS[0], items: OTHERS }), place), at = card.said.indexOf('Other side');
    assert.ok(at >= 0, place[2] + ': ' + card.said.join(' | '));
    assert.ok(card.said.some(s => s.indexOf('I-290 W') >= 0), 'and still the street');
    assert.ok(card.colours.indexOf(OTHER) >= 0, 'in a colour of its own');
    const rows = look(hud({ items: BOTH }), place);
    assert.strictEqual(rows.said.indexOf('Other side'), -1, 'the card is for the driver\'s own side');
    assert.ok(rows.said.some(s => /^Police, other side$/.test(s)), rows.said.join(' | '));
  });
  assert.ok(look(hud(), PLACES[0]).said.every(s => !/other side/i.test(s)), 'nothing else says it');
  // It counts for how far there is nothing: it is on the card of that road.
  assert.deepStrictEqual(look(hud({ next: null, items: [Object.assign({}, OTHERS[0], { metres: 13000 })], clear: 16000 }), PLACES[0]).said.filter(s => /^No alerts/.test(s)), ['No alerts for 8 mi']);
  // Without a street, or with a very long one, it is said all the same.
  ['', LONG].forEach(street => assert.ok(look(hud({ next: Object.assign({}, OTHERS[0], { street, city: '' }), items: [] }), PLACES[0]).said.some(s => /^Other side/.test(s)), street.slice(0, 9)));
});

test('the rows say it whole for every kind, however long its name', { skip: !fonts && 'the app kit with the fonts is not here' }, () => {
  const { KIND } = require(path.join(app, 'look'));
  Object.keys(KIND).forEach(kind => WIDE.concat('Police').forEach(title => PLACES.forEach((place) => {
    const items = [0, 1, 2].map(i => Object.assign({}, OTHERS[0], { id: 'x' + i, kind, title, metres: 900 + i * 700 }));
    const cv = look(hud({ next: items[0], items }), place), said = cv.said.filter(s => /, other side$/.test(s));
    assert.strictEqual(said.length, 2, kind + ' ' + title + ': ' + cv.said.join(' | '));
    sound(cv, place, kind + ' ' + title);
  })));
});

test('the map does not show through a card, nor between the rows', () => {
  const states = MAP_STATES.map(n => STATES[n].hud).concat(hud({ chosen: MANY[6], trip: trip(), zoom: { auto: false, step: 2, steps: 6 } }));
  states.forEach(h => PLACES.forEach((place) => {
    const cv = look(h, place), grounds = cv.calls.filter((c, i) => c[0] === 'roundRect' && cv.colours[i].length === 7);
    const solid = cv.covered.filter(r => grounds.some(c => c[1] === r.x && c[2] === r.y && c[3] === r.w && c[4] === r.h));
    assert.strictEqual(solid.length, cv.covered.length - 1, place[2] + ': only the line of credits may be see-through');
  }));
  const cv = look(hud(), PLACES[0]), rows = cv.targets.filter(t => /^alert/.test(t.key));
  assert.strictEqual(rows.length, 3);
  assert.strictEqual(cv.covered.filter(r => rows.every(t => inside(t, r, 0))).length, 1, 'the rows lie on one card');
});

test('with nothing ahead it says for how far, small, and only as far as the app can know it', () => {
  const none = o => look(hud(Object.assign({ next: null, items: [], clear: 9000 }, o)), PLACES[0]).said.filter(s => /^No alerts/.test(s));
  const at = (on, metres) => [Object.assign({}, MANY[0], { on, metres })];
  assert.deepStrictEqual(none({}), ['No alerts for 5 mi']);
  assert.deepStrictEqual(none({ units: 'km' }), ['No alerts for 9 km']);
  assert.deepStrictEqual(none({ clear: 16000, items: at('road', 13000) }), ['No alerts for 8 mi'], 'the first one on the way is nearer');
  assert.deepStrictEqual(none({ items: at('road', 26000) }), ['No alerts for 5 mi'], 'that far nobody was asked');
  ['far', 'back'].forEach(on => assert.deepStrictEqual(none({ items: at(on, 2000) }), ['No alerts for 5 mi'], 'not on the way'));
  // less than a mile, or nothing known: then nothing is said
  [0, 1500, -5, undefined, null, NaN, Infinity, '9000'].forEach(clear => assert.deepStrictEqual(none({ clear }), [], String(clear)));
  assert.deepStrictEqual(none({ waze: { state: 'offline', age: 120, wait: null } }), ['No alerts for 5 mi'], 'two minutes old is still true');
  [{ state: 'nokey', age: null }, { state: 'asking', age: null }, { state: 'offline', age: 1000 }, { state: 'ok', age: NaN }, null].forEach((waze) => {
    assert.deepStrictEqual(none({ waze }), [], JSON.stringify(waze));
  });
  assert.deepStrictEqual(none({ note: { title: 'No map', text: '' } }), []);
});

test('one line about the data, the most important thing', () => {
  const says = (waze, roads, demo) => { const s = status({ waze: Object.assign({ age: null, wait: null }, waze), roads: roads || '', demo }); return [s.text, s.tone, s.key]; };
  const ok = { state: 'ok', age: 42 };
  assert.deepStrictEqual(says(ok), ['Waze 40 s ago', '', false]);
  assert.deepStrictEqual(says({ state: 'ok', age: 3 }), ['Waze just now', '', false]);
  assert.deepStrictEqual(says({ state: 'ok', age: 130 }), ['Waze 2 min ago', '', false]);
  assert.deepStrictEqual(says({ state: 'ok', age: 700 }), ['Waze 11 min ago', 'warn', false]);
  // (where the app asks more seldom, by its settings or because the car stands, that is no fault)
  assert.deepStrictEqual(says({ state: 'ok', age: 700, due: 720 }), ['Waze 11 min ago', '', false]);
  assert.deepStrictEqual(says({ state: 'ok', age: 730, due: 720 }), ['Waze 12 min ago', 'warn', false]);
  assert.deepStrictEqual(says({ state: 'nokey' }, 'offline'), ['Type your API key', 'warn', true]);
  assert.deepStrictEqual(says({ state: 'badkey', age: 50 }, 'busy'), ['Key refused', 'warn', true]);
  assert.deepStrictEqual(says({ state: 'limit' }), ['Request limit reached', 'warn', false]);
  assert.deepStrictEqual(says({ state: 'limit', age: 1900 }), ['Request limit reached  ·  alerts 31 min old', 'warn', false]);
  assert.deepStrictEqual(says({ state: 'offline', age: 20 }, 'offline'), ['No internet', 'warn', false], 'once, not twice');
  assert.deepStrictEqual(says(ok, 'offline'), ['No internet', 'warn', false]);
  assert.deepStrictEqual(says({ state: 'busy' }, 'loading'), ['Waze does not answer', 'warn', false]);
  assert.deepStrictEqual(says({ state: 'place' }, 'loading'), ['Waiting for the car\'s position', 'wait', false]);
  assert.deepStrictEqual(says(ok, 'loading'), ['Loading roads', 'wait', false]);
  assert.deepStrictEqual(says(ok, 'busy'), ['The map server is busy', 'warn', false]);
  assert.deepStrictEqual(says(ok, 'full'), ['No room for more roads', 'warn', false]);
  assert.deepStrictEqual(says(ok, 'off'), ['No roads saved here', 'warn', false], 'the download of the map is switched off');
  ['full', 'off', 'busy'].forEach(roads => assert.match(says({ state: 'ok', age: 130 }, roads)[0], /  ·  alerts 2 min old$/, 'how old the reports are is not lost'));
  assert.deepStrictEqual(says({ state: 'asking' }), ['Asking Waze', 'wait', false]);
  assert.deepStrictEqual(says({ state: 'nokey' }, '', true), ['Simulated drive', '', false]);
  assert.strictEqual(status({}).text, 'Asking Waze');
});

test('a note says why there is no map, and the line at the top does not say it again', () => {
  const n = { title: 'Getting the roads round you', text: 'No internet. The head unit needs a phone\'s hotspot or another connection.' };
  PLACES.forEach((place) => {
    const cv = look(hud({ note: n, next: null, items: [], waze: { state: 'offline', age: null, wait: null }, roads: 'offline' }), place);
    assert.ok(cv.said.indexOf(n.title) >= 0);
    assert.strictEqual(cv.said.filter(s => /internet/.test(s)).length, 1);
    assert.ok(cv.said.join(' ').indexOf(n.text) >= 0, 'the whole text');
  });
  // what the driver has to do is still there
  assert.ok(look(hud({ note: n, waze: { state: 'nokey', age: null, wait: null } }), PLACES[0]).targets.some(t => t.key === 'key'));
});

test('every button does what it says', () => {
  const press = (o, key) => {
    const a = acts(), cv = look(hud(o), PLACES[0], a.act), t = cv.targets.filter(q => q.key === key)[0];
    assert.ok(t, key + ' is not there, only ' + cv.targets.map(q => q.key).join(' '));
    t.run();
    return a.said;
  };
  assert.deepStrictEqual(press({}, 'zoom-in'), [['zoomIn']]);
  assert.deepStrictEqual(press({}, 'zoom-out'), [['zoomOut']]);
  assert.deepStrictEqual(press({ zoom: { auto: false, step: 1, steps: 6 } }, 'zoom-auto'), [['zoomAuto']]);
  assert.deepStrictEqual(press({}, 'view'), [['view']]);
  assert.deepStrictEqual(press({}, 'alert:a3'), [['choose', 'a3']]);
  assert.deepStrictEqual(press({ chosen: MANY[2] }, 'close'), [['choose', null]]);
  assert.deepStrictEqual(press({ trip: trip() }, 'stop'), [['stop']]);
  assert.deepStrictEqual(press({ waze: { state: 'nokey', age: null, wait: null } }, 'key'), [['tab', 3]]);
  assert.deepStrictEqual(press({ waze: { state: 'badkey', age: 9, wait: null } }, 'key'), [['tab', 3]]);
  const keys = o => look(hud(o), PLACES[0]).targets.map(t => t.key);
  assert.ok(keys({}).indexOf('zoom-auto') < 0, 'only when the zoom is by hand');
  assert.ok(keys({}).indexOf('close') < 0 && keys({}).indexOf('stop') < 0 && keys({}).indexOf('key') < 0);
  // without the functions (or with none at all) a press does nothing
  [undefined, null, {}].forEach(act => look(hud({ chosen: MANY[2], trip: trip() }), PLACES[0], act || {}).targets.forEach(t => t.run()));
});

test('the view, the speed and the street', () => {
  const said = (o, i) => look(hud(o), PLACES[i || 0]).said;
  [['tilt', 'Tilted'], ['flat', 'Flat'], ['north', 'North'], ['__proto__', 'Tilted'], [null, 'Tilted']].forEach(([mode, name]) => assert.ok(said({ mode }).indexOf(name) >= 0, String(mode)));
  assert.ok(said({ mode: 'flat' }, 1).indexOf('Flat') < 0, 'without touch the bar has that button');
  assert.ok(said({ kmh: 87 }).indexOf('54') >= 0 && said({ kmh: 87 }).indexOf('mph') >= 0);
  assert.ok(said({ kmh: 87, units: 'km' }).indexOf('87') >= 0 && said({ kmh: 87, units: 'km' }).indexOf('km/h') >= 0);
  assert.ok(said({ kmh: 0 }).indexOf('0') >= 0);
  assert.ok(said({ kmh: null }).indexOf('mph') < 0);
  const plates = ref => said({ street: { name: 'Kennedy Expressway', ref } }).filter(s => /^(I|US|IL) ?\d/.test(s));
  assert.deepStrictEqual(plates('I 90;I 94'), ['I 90', 'I 94']);
  assert.deepStrictEqual(plates('I 90;I 90; ;US 41;IL 64'), ['I 90', 'US 41']);
  assert.deepStrictEqual(plates(''), []);
  assert.strictEqual(said({ street: { name: 'I 90', ref: 'I 90' } }).filter(s => s === 'I 90').length, 1);
  assert.ok(said({ street: { name: LONG, ref: 'I 90;I 94' } }).some(s => /^Reverend .*…$/.test(s)));
});

test('a trip: how long, how far, or what has become of it', () => {
  PLACES.forEach((place) => {
    const said = o => look(hud({ trip: trip(o) }), place).said;
    assert.ok(['Millennium Park', '25 min', '12 mi'].every(s => said({}).indexOf(s) >= 0));
    assert.ok(said({ state: 'asking', seconds: null, metres: null }).indexOf('Asking for the route') >= 0);
    assert.ok(said({ state: 'on', seconds: null }).indexOf('Asking for the route') >= 0, 'no time without one');
    assert.ok(['Off the route', 'Getting a new one'].every(s => said({ state: 'off' }).indexOf(s) >= 0));
    assert.ok(['Off the route', 'No internet to get a new one.'].every(s => said({ state: 'off', text: 'No internet to get a new one.' }).indexOf(s) >= 0));
    // asked for, and why it cannot be had yet
    const waits = said({ state: 'asking', seconds: null, metres: null, text: 'One moment.' });
    assert.ok(waits.indexOf('No route yet') >= 0 && waits.indexOf('One moment.') >= 0 && waits.indexOf('Asking for the route') < 0);
    assert.ok(said({ state: 'done' }).indexOf('You are there') >= 0);
    const why = 'The limit of requests in the settings is reached, so no route can be asked for now.';
    assert.ok(said({ state: 'failed', text: why }).join(' ').indexOf(why) >= 0, 'the reason is there to its last word');
    assert.ok(said({ name: '', address: '1 Main St' }).indexOf('1 Main St') >= 0);
    assert.strictEqual(said({}).indexOf('Stop') >= 0, place[1]);
    assert.strictEqual(said({ state: 'done' }).indexOf('Close') >= 0, place[1]);
  });
});

test('who made the map and the reports stands there, and nothing invented is called Waze\'s', () => {
  const credit = o => look(hud(o), PLACES[0]).boxes.filter(b => b.size === CREDIT).map(b => b.text).join(' ');
  assert.ok(/OpenStreetMap contributors.*Waze via OpenWeb Ninja/.test(credit({})));
  assert.ok(/OpenStreetMap contributors/.test(credit({ demo: true })) && !/Waze/.test(credit({ demo: true })));
  assert.ok(!look(hud({ demo: true, waze: { state: 'ok', age: 0, wait: null } }), PLACES[0]).said.some(s => /Waze/.test(s)));
  // the fonts have no copyright sign: it is drawn, a ring with a c in it, just before the line
  PLACES.forEach((place) => {
    const cv = look(hud({}), place), line = cv.boxes.filter(b => b.size === CREDIT)[0];
    const sign = cv.calls.filter(c => c[0] === 'arc' && Math.abs(c[2] - (line.y + line.h / 2)) < 8 && c[1] < line.x && c[1] > line.x - 16);
    assert.strictEqual(sign.length, 2, place[2]);
    assert.ok(sign.every(c => c[1] - c[4] > line.x - 18 && c[1] + c[4] < line.x), place[2] + ': the sign lies in the words');
  });
});

test('it returns the places it covers: one list, made new with every picture', () => {
  const cv = stubCanvas(), first = drawOverlay(cv, FULL, hud({ trip: trip(), chosen: MANY[1] }), acts().act), many = first.length;
  const second = drawOverlay(stubCanvas(), FULL, hud({ next: null, items: [], kmh: null, street: null }), acts().act);
  assert.strictEqual(first, second);
  assert.ok(second.length < many && second.length >= 5);
  second.forEach(r => assert.ok([r.x, r.y, r.w, r.h].every(isFinite)));
});

test('names are written with the letters the fonts have', () => {
  assert.strictEqual(plain('Calle de la Montaña Azul'), 'Calle de la Montana Azul');
  assert.strictEqual(plain('Łódź, Strasse Weißensee, Ærø, Čačak'), 'Lodz, Strasse Weissensee, Aero, Cacak');
  assert.strictEqual(plain('Cafe\u0301 “Zoë’s”'), 'Cafe "Zoe\'s"');
  assert.strictEqual(plain('  a \t b\n\u0000c '), 'a b c');
  assert.strictEqual(plain('Невский проспект'), '', 'the fonts have no letter of it');
  assert.strictEqual(plain('강남대로'), '');
  [undefined, null, 5, {}, [], NaN, true].forEach(v => assert.strictEqual(plain(v), ''));
  const cv = look(hud({ next: Object.assign({}, MANY[3], { street: 'Señor Peña Blvd' }), street: { name: 'Avenida José Martí', ref: '' } }), PLACES[0]);
  assert.ok(cv.said.indexOf('Senor Pena Blvd') >= 0 && cv.said.indexOf('Avenida Jose Marti') >= 0);
});

test('a picked alert that is not in the picture: a small card near the car with the way there, free of the others', () => {
  const full = hud({ next: MANY[0], chosen: MANY[1], items: MANY, trip: trip({ state: 'off' }) });
  PLACES.slice(0, 2).forEach((place) => {
    const area = place[0];
    ['tilt', 'flat', 'north'].forEach((mode) => {
      const cam = new Camera().set(mode, 0.9, area).place({ at: [500, -300], sin: 0.6, cos: 0.8 });
      for (let deg = 0; deg < 360; deg += 5) {
        // `deg` clockwise from what is up in the picture, 2 km off
        const cards = look(full, place).covered, n = cards.length, up = Math.atan2(cam.sin, cam.cos) + deg * Math.PI / 180, cv = stubCanvas(place[1]), where = [mode, place[2], deg].join(' ');
        const alert = { id: 'x', kind: 'police', at2: [500 + 2000 * Math.sin(up), -300 + 2000 * Math.cos(up)] };
        const box = Object.assign({}, drawAway(cv, area, cam, alert, 13000, 'mi'));
        assert.ok(inside(box, area, 0), where + ': it reaches out of the page');
        assert.deepStrictEqual(cards.filter(c => over(box, c) > 0).map(show), [], where + ': it lies on another card');
        assert.ok(Math.max(box.x - cam.cx, cam.cx - box.x - box.w, box.y - cam.cy, cam.cy - box.y - box.h) > 50, where + ': it lies on the car: ' + show(box));
        // the arrow's tip is on the way there, as far as its middle allows
        const q = cv.calls.filter(c => c[0] === 'quad')[0], tip = [q[1] - box.x - 27, q[2] - box.y - box.h / 2];
        assert.ok(Math.abs(tip[0] - 14 * Math.sin(deg * Math.PI / 180)) < 0.1 && Math.abs(tip[1] + 14 * Math.cos(deg * Math.PI / 180)) < 0.1, where + ': it points to ' + tip);
        assert.deepStrictEqual(cv.texts.map(t => t.text), ['8.1 mi'], 'the same distance as on the big card');
        // The map keeps its names off it, and a tap there is not for the map.
        const list = drawOverlay(stubCanvas(place[1]), area, full, acts().act), same = drawAway(stubCanvas(place[1]), area, cam, alert, 13000, 'mi');
        assert.ok(list.length === n + 1 && list[n] === same);
      }
      const said = (metres, units) => { const cv = stubCanvas(true); drawAway(cv, area, cam, { id: 'x', kind: 'police', at2: [500, -2300] }, metres, units); return cv.texts[0].text; };
      assert.deepStrictEqual([said(undefined, 'km'), said(NaN, 'mi'), said(1e12, 'mi'), said(2600, 'km')], ['2.0 km', '1.2 mi', '1.2 mi', '2.6 km'], 'else as the crow flies');
      assert.strictEqual(drawAway(stubCanvas(true), area, cam, { id: 'x', kind: 'police', at2: [500, -300] }), null, 'at the car itself');
    });
  });
});
