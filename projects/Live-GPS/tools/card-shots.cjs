'use strict';
// Draws the cards over the map, the list of alerts and the icons into .cache/shots/card-*.png, to be looked at.
//   node tools/card-shots.cjs            all of them
//   node tools/card-shots.cjs trip km    only those with one of these words in their name
// The tests use the same states (STATES), and need no kit for it.
const path = require('path');
const app = path.join(__dirname, '..', 'apps', 'live_gps'), out = path.join(__dirname, '..', '.cache', 'shots');
const { C, JAM, text } = require(path.join(app, 'look'));
const { icon, arrow, sign, BADGES, SIGNS } = require(path.join(app, 'icons'));
const { drawOverlay } = require(path.join(app, 'overlay'));
const { AlertsPage } = require(path.join(app, 'alertspage'));

// ---- invented data, the nearest first as the app sorts it ----
const item = (id, kind, title, metres, on, street, city, age, up) => ({ id, kind, title, metres, on, street, city, age, up });
const MANY = [
  item('a1', 'police', 'Police', 1290, 'road', 'I-290 E', 'Chicago', 190, 7),
  item('a2', 'works', 'Road work', 2100, 'road', 'I-290 E', 'Chicago', 86000, 12),
  item('a3', 'hazard', 'Car on the shoulder', 3900, 'road', 'I-290 E', 'Chicago', 420, 3),
  item('a4', 'accident', 'Major accident', 5200, 'road', 'W Ida B Wells Dr', 'Chicago', 660, 4),
  item('a5', 'jam', 'Standstill traffic', 5600, 'road', 'W Ida B Wells Dr', 'Chicago', 45, 0),
  item('b1', 'closed', 'Road closed', 620, 'near', 'S Racine Ave', 'Chicago', 40000, 5),
  item('b2', 'police', 'Hidden police', 840, 'near', 'W Adams St', 'Chicago', 900, 2),
  item('b3', 'camera', 'Speed camera', 1100, 'near', 'S Ashland Ave', 'Chicago', 9000000, 31),
  item('b4', 'weather', 'Ice on the road', 1380, 'near', 'Dr. Martin Luther King Jr. Memorial Expressway Frontage Road North', 'Chicago', 1500, 1),
  item('c1', 'hazard', 'Pothole', 2600, 'far', 'S Wabash Ave', 'Chicago', 5200, 1),
  item('c2', 'other', 'Alert', 3300, 'far', '', 'Cicero', 7000, 0),
  item('c3', 'hazard', 'Object on the road', 4100, 'far', 'N Lake Shore Dr', 'Chicago', 1500, 1),
  item('c4', 'accident', 'Minor accident', 4900, 'far', 'S DuSable Lake Shore Dr', 'Chicago', 240, 6),
  item('c5', 'jam', 'Heavy traffic', 6100, 'far', 'N Michigan Ave', 'Chicago', 300, 0),
  item('c6', 'works', 'Road work', 7400, 'far', 'S State St', 'Chicago', 130000, 9),
  item('c7', 'police', 'Police', 8800, 'far', 'Calle de la Montaña Azul', 'San José', 77, 0),
  item('c8', 'hazard', 'Traffic light out of order', 9300, 'far', 'W Roosevelt Rd', 'Oak Park', 3000, 2),
  item('c9', 'closed', 'Road closed', 11200, 'far', 'W Grand Ave', 'Franklin Park', 250000, 0),
].sort((a, b) => a.metres - b.metres);
// The same road, for those who come the other way.
const OTHERS = [
  item('o1', 'police', 'Police', 640, 'other', 'I-290 W', 'Chicago', 260, 5),
  item('o2', 'accident', 'Major accident', 2900, 'other', 'I-290 W', 'Chicago', 540, 3),
  item('o3', 'hazard', 'Emergency vehicle stopped on the shoulder', 4700, 'other', 'I-290 W', 'Chicago', 900, 0),
];
const BOTH = MANY.concat(OTHERS).sort((a, b) => a.metres - b.metres);
const get = id => MANY.filter(o => o.id === id)[0], ahead = MANY.filter(o => o.on === 'road'), beside = MANY.filter(o => o.on !== 'road');
const trip = o => Object.assign({ name: 'Millennium Park', address: '201 E Randolph St, Chicago', metres: 19900, seconds: 1470, state: 'on', text: '' }, o);
const hud = o => Object.assign({
  units: 'mi', kmh: 87, street: { name: 'Dwight D. Eisenhower Expressway', ref: 'I 290' }, mode: 'tilt', zoom: { auto: true, step: 2, steps: 6 },
  note: null, next: get('a1'), chosen: null, items: MANY, clear: 14000, trip: null, waze: { state: 'ok', age: 42, wait: 20 }, roads: '', demo: false,
}, o);
const act = { zoomIn() {}, zoomOut() {}, zoomAuto() {}, view() {}, choose() {}, stop() {}, tab() {} };

// ---- a dark ground with a few roads, as the map draws it ----
function ground(cv, a) {
  const x = a.x + a.w / 2, y = a.y + a.h * 0.78;
  cv.gradientRect(a.x - 20, a.y, a.w + 40, a.h + 40, [[0, C.landFar], [1, C.land]]);
  const road = (pts, w, c) => { cv.polyline(pts, w + 5, C.casing); cv.polyline(pts, w, c); };
  for (let i = -7; i <= 7; i++) road([[x + i * 90, a.y], [x + i * 230, a.y + a.h]], 3 + Math.abs(i % 2) * 2, C.small);
  [0.1, 0.2, 0.33, 0.5, 0.72, 0.97].forEach((s, i) => road([[a.x - 9, a.y + a.h * s], [a.x + a.w + 9, a.y + a.h * s + 6]], 3 + i, i % 2 ? C.street : C.small));
  road([[a.x - 9, a.y + a.h * 0.42], [x + 250, a.y + a.h * 0.35], [a.x + a.w + 9, a.y + a.h * 0.6]], 12, C.main);
  const way = [[x + 90, a.y], [x + 64, a.y + a.h * 0.2], [x + 8, a.y + a.h * 0.5], [x, y], [x - 20, a.y + a.h]];
  road(way, 20, C.freeway);
  cv.polyline(way.slice(0, 2), 9, JAM[4]);
  cv.polyline(way.slice(1, 4), 9, C.blue);
  icon(cv, 'accident', x + 74, a.y + a.h * 0.16, 17); icon(cv, 'police', x + 26, a.y + a.h * 0.4, 20); icon(cv, 'works', x + 330, a.y + a.h * 0.37, 17);
  icon(cv, 'closed', x - 270, a.y + a.h * 0.52, 17); icon(cv, 'jam', x + 520, a.y + a.h * 0.5, 17);
  arrow(cv, x, y, 30, 0.03, 1);
}

// ---- the pictures ----
// hud: what is different from the usual. small: where the app draws every pixel itself, without touch. list: the page
// with all alerts, and `first`, what is done with it before the picture.
const FULL = false, SMALL = true;
const over = (h, small) => ({ hud: hud(h), small: small === SMALL, list: false });
const list = (h, small, first) => ({ hud: hud(h), small: small === SMALL, list: true, first });
const STATES = {
  'many': over({}),
  'many-small': over({}, SMALL),
  'km': over({ units: 'km', next: get('a2'), items: MANY.filter(o => o.id !== 'a1') }),
  'chosen': over({ chosen: get('b4'), zoom: { auto: false, step: 0, steps: 6 }, mode: 'flat' }),
  'chosen-small': over({ chosen: get('b4'), mode: 'north' }, SMALL),
  'chosen-back': over({ chosen: Object.assign({}, get('c3'), { on: 'back' }) }),
  'other': over({ items: BOTH }),
  'other-small': over({ items: BOTH }, SMALL),
  'other-only': over({ next: OTHERS[0], items: OTHERS.concat(beside) }),
  'other-chosen': over({ chosen: OTHERS[1], items: BOTH }),
  'none': over({ next: null, items: beside, mode: 'north', street: { name: 'W Jackson Blvd', ref: '' }, kmh: 0 }),
  'none-far': over({ next: null, items: [item('z', 'police', 'Police', 26000, 'road', 'I-90', '', 60, 0)] }),
  'none-small': over({ next: null, items: [], street: { name: '', ref: 'I 90;I 94' } }, SMALL),
  'long': over({ next: item('l', 'hazard', 'Emergency vehicle stopped on the shoulder', 120, 'road', 'Reverend Doctor Martin Luther King Junior Memorial Drive', '', 3550, 1204),
    street: { name: 'Reverend Doctor Martin Luther King Junior Memorial Drive', ref: 'US 41;IL 64;I 55' }, trip: trip({ name: 'The Museum of Contemporary Photography at Columbia College', seconds: 45900, metres: 1290000 }), kmh: 187, units: 'km' }),
  'trip': over({ trip: trip() }),
  'trip-small': over({ trip: trip() }, SMALL),
  'trip-asking': over({ trip: trip({ state: 'asking', metres: null, seconds: null }) }),
  'trip-asking-why': over({ trip: trip({ state: 'asking', metres: null, seconds: null, text: 'No internet at the moment.' }), waze: { state: 'offline', age: 340, wait: null } }),
  'trip-off': over({ trip: trip({ state: 'off' }) }),
  'trip-done': over({ trip: trip({ state: 'done', metres: 0, seconds: 0 }), next: null, items: [], kmh: 4 }),
  'trip-failed': over({ trip: trip({ state: 'failed', text: 'No route came back for this place.' }) }),
  'trip-why': over({ trip: trip({ state: 'asking', metres: null, seconds: null, text: 'The limit of requests in the settings is reached, so no route can be asked for now.' }) }),
  'nokey': over({ next: null, items: [], waze: { state: 'nokey', age: null, wait: null } }),
  'nokey-small': over({ next: null, items: [], waze: { state: 'nokey', age: null, wait: null } }, SMALL),
  'badkey': over({ waze: { state: 'badkey', age: 700, wait: null } }),
  'limit': over({ waze: { state: 'limit', age: 1900, wait: null } }),
  'offline': over({ waze: { state: 'offline', age: 130, wait: null }, roads: 'offline' }),
  'busy': over({ waze: { state: 'busy', age: 95, wait: 60 }, roads: 'loading' }),
  'place': over({ waze: { state: 'place', age: null, wait: null }, next: null, items: [], street: null, kmh: null,
    note: { title: 'Waiting for the car\'s position', text: 'The map shows as soon as the head unit says where the car is.' } }),
  'note-nokey': over({ waze: { state: 'nokey', age: null, wait: null }, next: null, items: [], street: null, kmh: null,
    note: { title: 'Getting the roads around you', text: 'No internet. The head unit needs a phone\'s hotspot or another connection.' } }),
  'note-small': over({ waze: { state: 'ok', age: 20, wait: null }, next: null, items: [], street: null, roads: 'loading',
    note: { title: 'Getting the roads around you', text: 'This takes a few seconds. They are kept for the next drive.' } }, SMALL),
  'loading': over({ roads: 'loading' }),
  'list': list({}),
  'list-scrolled': list({ units: 'km' }, FULL, (p) => p.scroll(130)),
  'list-end': list({ chosen: get('c9') }, FULL, (p) => { p.turn(1); }),
  'list-small': list({}, SMALL, (p) => { p.move(3); }),
  'list-small-end': list({ units: 'km', waze: { state: 'offline', age: 900, wait: null } }, SMALL, (p) => { p.move(12); }),
  'list-police': list({ waze: { state: 'offline', age: 900, wait: null } }, FULL, (p) => p.filter(1)),
  'list-route': list({ items: MANY.slice(0, 7).map(o => Object.assign({}, o, { on: o.on === 'road' ? 'route' : o.on })) }),
  'list-other': list({ items: BOTH }),
  'list-other-small': list({ items: BOTH }, SMALL),
  'list-back': list({ items: MANY.map((o, i) => (o.on === 'far' && i % 2 ? Object.assign({}, o, { on: 'back' }) : o)) }),
  'list-none': list({ items: [] }),
  'list-none-group': list({ items: ahead.slice(0, 3) }, FULL, (p) => p.filter(2)),
  'list-nokey': list({ items: [], waze: { state: 'nokey', age: null, wait: null } }),
  'list-nokey-small': list({ items: [], waze: { state: 'nokey', age: null, wait: null } }, SMALL),
  'list-badkey': list({ items: [], waze: { state: 'badkey', age: null, wait: null } }),
  'list-offline': list({ items: [], waze: { state: 'offline', age: null, wait: null } }),
  'list-asking': list({ items: [], waze: { state: 'asking', age: null, wait: null } }, SMALL),
  'demo': over({ demo: true, trip: trip(), next: get('a4'), items: MANY.filter(o => o.metres >= 5200) }),
};

function iconSheet(cv) {
  cv.fillRect(0, 0, 1600, 570, C.land);
  [[C.freeway, 90], [C.main, 150], [JAM[4], 215]].forEach(([c, y]) => { cv.line(-9, y, 1610, y, 16, C.casing); cv.line(-9, y, 1610, y, 11, c); });
  BADGES.forEach((k, i) => {
    const x = 80 + i * 158;
    icon(cv, k, x, 90, 17); icon(cv, k, x, 150, 22); icon(cv, k, x, 215, 28); icon(cv, k, x, 330, 60);
    if (k !== 'flag') { icon(cv, k, x + 58, 90, 17, true); icon(cv, k, x + 62, 150, 22, true); icon(cv, k, x + 70, 215, 28, true); }
    text(cv, k, x, 424, 24, C.dim, { align: 'center' });
  });
  [0, 1].forEach(t => [0, 0.8, 1.6, 2.4, 3.6].forEach((a, i) => arrow(cv, 70 + i * 90 + t * 480, 500, 30, a, t)));
  SIGNS.forEach((s, i) => sign(cv, s, 1050 + i * 60, 500, 40, C.text, C.land));
}

// Only when it is run itself: the drawing needs the app's kit.
if (require.main === module) {
  const { shot, FULL: full, SMALL: small } = require('./shot.cjs');
  const only = process.argv.slice(2), wanted = n => !only.length || only.some(w => n.indexOf(w) >= 0);
  const file = n => path.join(out, 'card-' + n + '.png');
  if (wanted('icons')) shot(file('icons'), full, iconSheet);
  Object.keys(STATES).filter(wanted).forEach((name) => {
    const s = STATES[name], area = s.small ? small : full, page = new AlertsPage();
    const fill = (cv) => { cv.fillRect(0, area.y, 1600, area.h + 60, C.page); page.draw(cv, area, s.hud, act); };
    if (s.list && s.first) { shot(file(name), area, fill); s.first(page); }      // (it counts from the page as it was drawn)
    shot(file(name), area, s.list ? fill : (cv) => { ground(cv, area); drawOverlay(cv, area, s.hud, act); });
    console.log(file(name));
  });
}
module.exports = { STATES, MANY, OTHERS, BOTH, hud, trip };
