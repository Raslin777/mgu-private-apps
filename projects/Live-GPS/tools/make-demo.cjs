'use strict';
// Makes apps/live_gps/demo.wad: the roads round a drive from the Eisenhower Expressway to Millennium Park in Chicago,
// that drive, and invented reports along it. Needs the saved map answers in .cache/osm (fetch them once, by hand).
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const root = path.join(__dirname, '..'), app = path.join(root, 'apps', 'live_gps');
const osm = require(path.join(app, 'osm')), geo = require(path.join(app, 'geo'));
const { measure, nearest, pointAt, dirAt, slice } = require(path.join(app, 'line'));

const FROM = [-87.6955, 41.8747], TO = [-87.6243, 41.8826];   // on I-290 eastbound; Michigan Avenue at Millennium Park
const GOAL = { name: 'Millennium Park', address: '201 E Randolph St, Chicago' };
const KMH = [92, 70, 48, 42, 38, 32, 30, 20, 55, 45, 40, 36, 32];   // by osm.ROADS
const STREETS = 750, ROADS = 1900;                                  // metres from the drive to which roads are kept

const files = ['n_837_-1754', 'n_837_-1753'];
const tiles = files.map(k => osm.slim(JSON.parse(fs.readFileSync(path.join(root, '.cache', 'osm', k + '.json'), 'utf8')), k, 20812));
const ways = [].concat(...tiles.map(t => osm.open(t).ways));

// The quickest way from FROM to TO over the points the roads share.
const name = p => p[0].toFixed(5) + ',' + p[1].toFixed(5), nodes = new Map(), local = geo.flat(FROM);
const node = (p) => { const k = name(p); if (!nodes.has(k)) nodes.set(k, { k, p, out: [], cost: Infinity, from: null }); return nodes.get(k); };
ways.forEach((w) => {
  for (let i = 1; i < w.pts.length; i++) {
    const a = node(w.pts[i - 1]), b = node(w.pts[i]), cost = geo.apart(a.p, b.p) / KMH[w.rank];
    if (w.oneway >= 0) a.out.push({ to: b, cost, rank: w.rank });
    if (w.oneway <= 0) b.out.push({ to: a, cost, rank: w.rank });
  }
});
const closest = (p, good) => { let best = null, d = Infinity; nodes.forEach((n) => { const a = geo.apart(p, n.p); if (a < d && good(n)) { d = a; best = n; } }); return best; };
const start = closest(FROM, n => n.out.some(e => e.rank === 0 && e.to.p[0] > n.p[0])), goal = closest(TO, n => n.out.some(e => e.rank >= 2 && e.rank <= 6));
start.cost = 0;
const open = new Set([start]), done = new Set();
while (open.size) {
  let n = null;
  open.forEach((x) => { if (!n || x.cost < n.cost) n = x; });
  open.delete(n); done.add(n);
  if (n === goal) break;
  n.out.forEach((e) => { const c = n.cost + e.cost; if (c < e.to.cost) { e.to.cost = c; e.to.from = { n, e }; open.add(e.to); } });
}
if (!goal.from) throw new Error('no way found');
const drive = [];
for (let n = goal, rank = 3; n; n = n.from && n.from.n) { drive.unshift([+n.p[0].toFixed(6), +n.p[1].toFixed(6), KMH[rank]]); if (n.from) { rank = n.from.e.rank; drive[0][2] = KMH[rank]; } }
const line = measure(drive.map(local)), back = geo.unflat(FROM);

// Only the roads near the drive are kept.
const keep = new Set();
ways.forEach((w) => { const far = w.rank >= 4 && w.rank <= 7 || w.rank === 12 ? STREETS : ROADS; if (w.pts.some((p) => { const q = nearest(line, local(p)); return q && q.apart < far; })) keep.add(w.id); });
const trimmed = files.map((k) => {
  const raw = JSON.parse(fs.readFileSync(path.join(root, '.cache', 'osm', k + '.json'), 'utf8'));
  raw.elements = raw.elements.filter(e => keep.has(e.id));
  return osm.slim(raw, k, 20812);
});

const spot = (share, side) => { const s = line.length * share, p = pointAt(line, s), q = pointAt(line, Math.min(line.length, s + 5)), e = q[0] - p[0], n = q[1] - p[1], l = Math.hypot(e, n) || 1; return back([p[0] + n / l * side, p[1] - e / l * side]).map(v => +v.toFixed(6)); };
const part = (a, b) => slice(line, line.length * a, line.length * b).map(back).map(p => p.map(v => +v.toFixed(6)));
// The nearest place on a one-way main road that runs against the drive there.
function opposite(share) {
  const p = pointAt(line, line.length * share), dir = dirAt(line, line.length * share);
  let best = null;
  ways.forEach((w) => {
    if (!w.oneway || w.rank > 3) return;
    const pts = w.pts.map(local), way = measure(w.oneway < 0 ? pts.reverse() : pts), q = nearest(way, p);
    if (!q || q.apart > 70 || best && best.apart <= q.apart) return;
    const d = dirAt(way, q.s);
    if (d[0] * dir[0] + d[1] * dir[1] < -0.9) best = { apart: q.apart, at: pointAt(way, q.s) };
  });
  if (!best) throw new Error('no other side at ' + share);
  console.log('the other side at ' + share + ' is ' + best.apart.toFixed(0) + ' m away');
  return back(best.at).map(v => +v.toFixed(6));
}
const alerts = [
  { at: 0.13, side: 4, kind: 'hazard', title: 'Car on the shoulder', street: 'I-290 E', age: 420, up: 3 },
  { at: 0.27, side: 3, kind: 'police', title: 'Police', street: 'I-290 E', age: 190, up: 7 },
  { at: 0.42, side: 0, kind: 'accident', title: 'Minor accident', street: 'I-290 E', age: 660, up: 4 },
  { at: 0.55, side: 2, kind: 'works', title: 'Road work', street: 'I-290 E', age: 86000, up: 12 },
  { at: 0.7, side: -4, kind: 'hazard', title: 'Object on the road', street: 'W Ida B Wells Dr', age: 1500, up: 1 },
  { at: 0.83, side: 3, kind: 'police', title: 'Hidden police', street: 'S Michigan Ave', age: 80, up: 2 },
  { at: 0.95, side: 0, kind: 'jam', title: 'Heavy traffic', street: 'N Michigan Ave', age: 300, up: 0 },
  { at: 0.34, side: 620, kind: 'closed', title: 'Road closed', street: 'S Racine Ave', age: 40000, up: 5 },
  { at: 0.6, side: -520, kind: 'police', title: 'Police', street: 'W Adams St', age: 900, up: 2 },
  { at: 0.72, side: 430, kind: 'works', title: 'Road work', street: 'S State St', age: 130000, up: 9 },
  { at: 0.88, side: -380, kind: 'hazard', title: 'Pothole', street: 'S Wabash Ave', age: 5200, up: 1 },
  { at: 0.9, side: 700, kind: 'accident', title: 'Accident', street: 'S DuSable Lake Shore Dr', age: 240, up: 6 },
  // Two for the other side of the road: on the lanes that come the other way.
  { at: 0.2, side: 0, kind: 'police', title: 'Police', street: 'I-290 W', age: 260, up: 5, other: true },
  { at: 0.47, side: 0, kind: 'accident', title: 'Accident', street: 'I-290 W', age: 540, up: 3, other: true },
].map((a) => {
  const out = { place: a.other ? opposite(a.at) : spot(a.at, a.side), kind: a.kind, title: a.title, street: a.street, age: a.age, up: a.up };
  if (a.other) out.way = dirAt(line, line.length * a.at).map(v => +(-v).toFixed(3));
  return out;
});
const jams = [{ level: 2, pts: part(0.33, 0.39) }, { level: 4, pts: part(0.39, 0.425) }, { level: 3, pts: part(0.62, 0.68) }, { level: 1, pts: part(0.8, 0.86) }, { level: 3, pts: part(0.92, 0.985) }];

const data = { tiles: trimmed, drive, seconds: 360, goal: GOAL, alerts, jams };
const packed = zlib.gzipSync(Buffer.from(JSON.stringify(data)), { level: 9 });
fs.writeFileSync(path.join(app, 'demo.wad'), packed);
console.log('drive ' + (line.length / 1000).toFixed(1) + ' km, ' + drive.length + ' points; ' + keep.size + ' of ' + ways.length + ' roads; ' + Math.round(packed.length / 1024) + ' KB');
