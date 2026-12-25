'use strict';
// Draws the live map as the app would, from saved map answers of central Chicago (.cache/osm), into
// .cache/shots/map-*.png.
//   node tools/map-shots.cjs [part of a name]   the pictures
//   node tools/map-shots.cjs time               how long a picture takes and how many pieces it has
// Runs on Node 8 too.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..'), app = path.join(root, 'apps', 'live_gps');
const osmDir = path.join(root, '.cache', 'osm');
const geo = require(path.join(app, 'geo'));
const osm = require(path.join(app, 'osm'));
const { measure, pointAt, dirAt, slice, nearest } = require(path.join(app, 'line'));
const { Roads, prepare } = require(path.join(app, 'roads'));
const { Camera, STEPS } = require(path.join(app, 'camera'));
const { MapView, wanted } = require(path.join(app, 'mapview'));
const { drawOverlay } = require(path.join(app, 'overlay'));
const { shot, Recorder, FULL, SMALL } = require('./shot.cjs');

const ORIGIN = [-87.65, 41.88], local = geo.flat(ORIGIN);
const KMH = [92, 70, 48, 42, 38, 32, 30, 20, 55, 45, 40, 36, 32];       // by rank, to find a quick way
const PLACES = {
  west: [-87.6955, 41.8747], park: [-87.6243, 41.8826], north: [-87.6873, 41.9345], loop: [-87.6310, 41.8790],
  racine: [-87.6568, 41.8781],
};
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// ---- the roads ----
const roads = new Roads(), ways = new Map();
fs.readdirSync(osmDir).filter(f => /^[nw]_.*\.json$/.test(f)).forEach((f) => {
  const key = f.replace('.json', '');
  let raw = null;
  try { raw = JSON.parse(fs.readFileSync(path.join(osmDir, f), 'utf8')); } catch (e) { return; }   // the server was busy
  const list = osm.open(osm.slim(raw, key, 20812)).ways;
  roads.put(key, prepare(list, local));
  list.forEach((w) => { if (!ways.has(w.id)) ways.set(w.id, w); });
});

// The quickest way between two places over the points that roads share.
const nodes = new Map();
function node(place) {
  const name = place[0].toFixed(5) + ',' + place[1].toFixed(5);
  if (!nodes.has(name)) nodes.set(name, { at: local(place), out: [] });
  return nodes.get(name);
}
ways.forEach((w) => {
  for (let i = 1; i < w.pts.length; i++) {
    const a = node(w.pts[i - 1]), b = node(w.pts[i]), cost = apart(a.at, b.at) / KMH[w.rank];
    if (w.oneway >= 0) a.out.push({ to: b, cost });
    if (w.oneway <= 0) b.out.push({ to: a, cost });
  }
});
function nodeAt(place) {
  const p = local(place);
  let best = null;
  nodes.forEach((n) => { if (n.out.length && (!best || apart(n.at, p) < apart(best.at, p))) best = n; });
  return best;
}
function wayFrom(from, to) {
  const start = nodeAt(from), goal = nodeAt(to), cost = new Map([[start, 0]]), before = new Map();
  const open = new Set([start]), done = new Set();
  while (open.size) {
    let n = null;
    open.forEach((x) => { if (!n || cost.get(x) < cost.get(n)) n = x; });
    if (n === goal) break;
    open.delete(n);
    done.add(n);
    n.out.forEach((o) => {
      const c = cost.get(n) + o.cost;
      if (done.has(o.to) || cost.get(o.to) <= c) return;
      cost.set(o.to, c);
      before.set(o.to, n);
      open.add(o.to);
    });
  }
  const pts = [];
  for (let n = goal; n; n = before.get(n)) pts.unshift(n.at);
  return measure(pts);
}
const lines = {};
function route(name) {
  if (!lines[name]) { const ends = name.split('-'); lines[name] = wayFrom(PLACES[ends[0]], PLACES[ends[1]]); }
  return lines[name];
}

// ---- what is on them ----
const KINDS = ['police', 'accident', 'hazard', 'works', 'closed', 'jam', 'weather', 'camera', 'other'];
// Invented reports: most along the route, some in the streets beside it. The same every time.
function reports(line, from, count) {
  let seed = 7;
  const next = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const out = [];
  for (let i = 0; i < count; i++) {
    const s = from + 60 + next() * next() * 4200, p = pointAt(line, Math.min(s, line.length)), far = i % 3 ? 6 : 700;
    const at2 = [p[0] + (next() - 0.5) * far * 2, p[1] + (next() - 0.5) * far * 2];
    out.push({ id: 'a' + i, kind: KINDS[i * 5 % KINDS.length], at2 });
  }
  return out;
}
function jam(id, level, pts) {
  const e = pts.map(p => p[0]), n = pts.map(p => p[1]);
  return { id, level, closed: level === 5, pts, box: [Math.min(...e), Math.min(...n), Math.max(...e), Math.max(...n)] };
}
const SLOW = [                                   // level, and from where to where, in metres from the car
  [2, 250, 420], [3, 420, 700], [4, 700, 860], [1, 1100, 1700], [3, 2300, 3100], [4, 3100, 3400], [2, 3400, 4400],
];
function jams(line, s) {
  const list = SLOW.map((j, i) => jam('j' + i, j[0], slice(line, s + j[1], s + j[2])));
  // some on streets that are not on the route, and some that are closed
  let n = 0;
  roads.pick(pointAt(line, s + 300), 900, { minor: 900, most: 1e6 }).forEach((r) => {
    if (r.length < 160 || !r.name || nearest(line, r.pts[0]).apart < 60) return;
    n++;
    if (r.rank === 3 && n % 5 === 0) list.push(jam('s' + r.id, 1 + n % 4, r.pts));
    if (r.rank >= 4 && r.rank <= 6 && n % 23 === 0) list.push(jam('c' + r.id, 5, r.pts));
  });
  return list.filter(j => j.pts.length > 1);
}

// ---- the pictures ----
// on, s: the car is on that route, so many metres from its start. bare: without the route's line. cards: with what
// the app draws over the map.
const SHOTS = [
  { name: 'close', on: 'racine-park', s: 420, step: 0, bare: true },
  { name: 'mid', on: 'racine-park', s: 420, step: 2, bare: true },
  { name: 'wide', on: 'racine-park', s: 420, step: 3, bare: true },
  { name: 'motorway', on: 'west-park', s: 1500, step: 1, bare: true },
  { name: 'motorway-far', on: 'loop-north', s: 4000, step: 4, bare: true },
  { name: 'motorway-furthest', on: 'loop-north', s: 4000, step: 5, bare: true },
  { name: 'busy-close', on: 'west-park', s: 5100, step: 0, traffic: 20, cards: true },
  { name: 'busy-mid', on: 'west-park', s: 3000, step: 2, traffic: 20, chosen: 'a4', cards: true },
  { name: 'busy-far', on: 'west-park', s: 1500, step: 3, traffic: 40 },
  { name: 'north', on: 'racine-park', s: 420, step: 2, mode: 'north', traffic: 12 },
  { name: 'flat', on: 'racine-park', s: 420, step: 2, mode: 'flat', traffic: 12 },
  { name: 'arrival', on: 'west-park', s: -260, step: 0, traffic: 4 },
  { name: 'soft-mid', on: 'west-park', s: 3000, step: 2, traffic: 20, smooth: false },
  { name: 'soft-close', on: 'racine-park', s: 420, step: 0, traffic: 8, smooth: false },
  { name: 'soft-far', on: 'loop-north', s: 4000, step: 4, smooth: false },
];
const cam = new Camera();
function sceneOf(o, area, s, now) {
  const line = route(o.on), at = s < 0 ? line.length + s : s, dir = dirAt(line, at), smooth = o.smooth !== false;
  const car = { at: pointAt(line, at), sin: dir[0], cos: dir[1], kmh: 50 }, mode = o.mode || 'tilt';
  cam.set(mode, o.k || STEPS[o.step], area).place(car);
  if (!o.fixed) {
    const alerts = o.traffic ? reports(line, at, o.traffic) : [];
    o.fixed = { alerts, jams: o.traffic ? jams(line, at) : [], version: 0, roads: null, from: null };
  }
  const f = o.fixed, want = wanted(f.from, cam, smooth);
  if (want !== f.from) { f.roads = roads.pick(want.at, want.reach, want); f.from = want; f.version++; }
  return {
    now, car, mode, roads: f.roads, version: f.version, jams: f.jams, route: o.bare ? null : { line, s: at },
    target: o.bare ? null : line.pts[line.pts.length - 1], alerts: f.alerts, chosen: o.chosen || null, smooth,
  };
}
const ALERT = { id: 'a1', kind: 'police', title: 'Hidden police', street: 'W Jackson Blvd', on: 'route' };
const HUD = {
  units: 'mi', kmh: 42, mode: 'tilt', zoom: { step: 2, auto: true, steps: STEPS.length }, roads: 'ok', chosen: null,
  waze: { state: 'ok', age: 24 }, items: [], street: { name: 'West Ida B Wells Drive', ref: '' },
  next: Object.assign({ metres: 640, age: 300, up: 3 }, ALERT),
  trip: { state: 'on', name: 'Millennium Park', seconds: 540, metres: 4300, text: '' },
};
const s7 = v => String(v).padStart(7);

function picture(o, form, area) {
  const map = new MapView(), name = o.name + form, start = Date.now();
  let count = 0, points = 0;
  const r = shot(path.join(root, '.cache', 'shots', 'map-' + name + '.png'), area, (cv) => {
    const s = sceneOf(o, area, o.s, 1000), before = new Recorder(1600, 520);
    s.roads.forEach((road) => { points += road.pts.length; });
    // twice: the names must be there at once, and stay where they are
    before.own = cv.own;
    if (o.cards) map.keep = drawOverlay(before, area, HUD, {});
    map.draw(before, area, s, cam);
    map.draw(cv, area, Object.assign(s, { now: 1033 }), cam);
    count = map.pieces;
    if (o.cards) drawOverlay(cv, area, HUD, {});
  });
  console.log(name.padEnd(28) + s7(o.fixed.roads.length) + ' roads' + s7(points) + ' points' + s7(count) + ' pieces'
    + s7(r.words().length) + ' words' + s7(Date.now() - start) + ' ms');
}

// ---- the times ----
// Drives the car along its route and draws a picture every 33 ms of it, into a canvas that does nothing, and into the
// kit's recording, which is what the head unit gets. New roads come every 60 pictures, far more often than in the app.
function counting() {
  const none = () => 0, count = () => { cv.n++; }, cv = { w: 1600, h: 520, own: true, n: 0 };
  ['fillRect', 'gradientRect', 'roundRect', 'strokeRoundRect', 'circle', 'arc', 'line', 'quad', 'polyline']
    .forEach((f) => { cv[f] = count; });
  ['alpha', 'clip', 'noclip', 'target'].forEach((f) => { cv[f] = none; });
  cv.text = (str) => { cv.n++; return str.length * 11; };
  cv.textWidth = str => str.length * 11;
  return cv;
}
const since = (t) => { const d = process.hrtime(t); return d[0] * 1e3 + d[1] / 1e6; };
const ms = v => (v || 0).toFixed(2).padStart(8);
// The middle one, and the slowest but 2 %.
function both(list) {
  list.sort((x, y) => x - y);
  return ms(list[list.length >> 1]) + ms(list[Math.floor(list.length * 0.98)]);
}
function drive(o, to) {
  const map = new MapView(), took = { plain: [], laid: [], fresh: [] };
  o.fixed = null;
  took.most = 0;
  for (let i = 0; i < 900; i++) {
    const now = 1000 + i * 33;
    if (o.fixed && i % 60 === 0) o.fixed.from = null;
    const s = sceneOf(o, FULL, o.s + i * 0.45 * (o.s < 0 ? 0.3 : 1), now);
    const fresh = map.netVersion !== s.version || map.work !== null;                   // roads are being made ready
    if (to.reset) to.reset(); else to.n = 0;
    const t = process.hrtime();
    map.draw(to, FULL, s, cam);
    const d = since(t);
    if (i > 200) took[fresh ? 'fresh' : map.laid === now ? 'laid' : 'plain'].push(d);
    took.most = Math.max(took.most, to.reset ? to.words().length : to.n);
  }
  return took;
}
function times() {
  console.log('node ' + process.version + ': ms for one picture, the middle one and the slowest but 2 %');
  console.log(''.padEnd(20) + ' nothing drawn        recorded      names laid out     new roads     drawn    words'
    + '   played by the app');
  SHOTS.forEach((o) => {
    const none = drive(o, counting()), rec = new Recorder(1600, 520), real = drive(o, rec);
    console.log(o.name.padEnd(20) + [none.plain, real.plain, real.laid, real.fresh].map(both).join(' ')
      + s7(none.most) + '  ' + s7(real.most) + (o.smooth === false ? ms(played(rec)) : ''));
  });
}
// How long the app's own drawing takes for a picture.
function played(rec) {
  const kit = path.join(root, '.cache', 'idrive-kit', 'kit', 'runtime'), { play } = require(path.join(kit, 'record'));
  const { Canvas } = require(path.join(kit, 'canvas')), cv = new Canvas(1600, 520), all = [];
  for (let i = 0; i < 12; i++) { const t = process.hrtime(); play(rec.words(), cv); all.push(since(t)); }
  return all.sort((x, y) => x - y)[6];
}

const what = process.argv[2] || '';
if (what === 'time') times();
else {
  SHOTS.filter(o => o.name.indexOf(what) >= 0).forEach((o) => { picture(o, '', FULL); picture(o, '-small', SMALL); });
}
