'use strict';
// The roads round the car: made ready, held in squares, picked for drawing, the one the car is on, and how it goes on.
// First on made-up streets, then on squares of a real city where they are saved (.cache/osm, not part of the package).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const app = path.join(__dirname, '..', 'apps', 'live_gps');
const { Roads, prepare } = require(path.join(app, 'roads'));
const { measure, pointAt, dirAt } = require(path.join(app, 'line'));
const geo = require(path.join(app, 'geo'));
const osm = require(path.join(app, 'osm'));

const { equal, deepEqual, notEqual, ok } = assert.strict;
const about = (a, b, by, what) => ok(Math.abs(a - b) <= by, (what || '') + ' ' + a + ' is not ' + b);
const [MOTORWAY, PRIMARY, SECONDARY, STREET, LIVING, LINK, TERTIARY_LINK] = [0, 2, 3, 6, 7, 8, 12];
const ORDER = [7, 6, 5, 12, 11, 4, 10, 3, 9, 2, 1, 8, 0];   // ranks as they are drawn, the last on top

// Places are given in metres here, and made what osm.js gives: whole millionths of a degree.
const HOME = [20, 50], local = geo.flat(HOME), back = geo.unflat(HOME);
const place = p => back(p).map(v => Math.round(v * 1e6) / 1e6);
const way = (id, rank, pts, more) => Object.assign(
  { id, rank, lanes: 0, name: '', ref: '', oneway: 0, round: false, pts: pts.map(place) }, more);
const street = (id, name, pts, more) => way(id, STREET, pts, Object.assign({ name }, more));
const ready = (...ways) => prepare(ways, local);
const make = (...ways) => { const roads = new Roads(); roads.put('n_1', ready(...ways)); return roads; };
const ids = list => list.map(r => r.id);
const points = list => list.reduce((sum, r) => sum + r.pts.length, 0);
const [N, E, S, W] = [[0, 1], [1, 0], [0, -1], [-1, 0]];

// Noise that is the same in every run: `size` metres in a direction that changes with every look.
const noise = size => k => [Math.sin(k * 2.399) * size, Math.cos(k * 2.399) * size];
// Drives along a line, four looks a second, `aside` metres to the right of it; gives what match() said each time.
function drive(roads, pts, options) {
  const o = Object.assign({ speed: 14, aside: 0, noise: () => [0, 0] }, options), line = measure(pts), out = [];
  let last = null;
  for (let s = 0, k = 0; s < line.length; s += o.speed / 4, k++) {
    const p = pointAt(line, s), d = dirAt(line, s), w = o.noise(k);
    last = roads.match([p[0] + d[1] * o.aside + w[0], p[1] - d[0] * o.aside + w[1]], d, last);
    out.push({ s, match: last, id: last && last.road.id });
  }
  return out;
}

/* ---------- prepare ---------- */

test('a way becomes a road: flat points, its box, its length, and names for its two ends', () => {
  const more = { lanes: 3, name: 'North', ref: 'US 5', oneway: 1 };
  const [a, b, c] = ready(way(1, PRIMARY, [[0, 0], [0, 100], [50, 100]], more),
    way(2, STREET, [[50, 100], [90, 100]]), way(3, STREET, [[0, 100], [50.5, 100]]));
  deepEqual([a.id, a.rank, a.lanes, a.name, a.ref, a.oneway, a.round], [1, PRIMARY, 3, 'North', 'US 5', 1, false]);
  equal(a.pts.length, 3);
  about(a.length, 150, 0.2);
  [0, 0, 50, 100].forEach((v, i) => about(a.box[i], v, 0.1));
  equal(a.last, b.first);
  [a.first, b.last, c.first, c.last].forEach(n => notEqual(n, a.last));
});

test('long pieces are split, without a change to the line', () => {
  const [r] = ready(way(1, MOTORWAY, [[0, 0], [0, 1000], [30, 1000], [30, 1250]])), at = measure(r.pts).at;
  at.forEach((s, i) => { if (i) ok(s - at[i - 1] <= 120.01); });
  equal(r.pts.length, 1 + 9 + 1 + 3);
  about(r.length, 1280, 0.3);
  about(at[13], r.length, 1e-6);
});

test('a road with a piece of more than 120 km is an error of the map, not a road', () => {
  const far = m => ready(way(1, MOTORWAY, [[0, 0], [0, m]]), street(2, 'Good', [[0, 0], [0, 9]]));
  deepEqual(ids(far(119000)), [1, 2]);
  equal(far(119000)[0].pts.length, 993);
  deepEqual(ids(far(121000)), [2]);
  deepEqual(ids(ready(way(1, MOTORWAY, [[0, 0], [0, 50], [400000, 300000], [0, 100]]), street(2, 'Good', [[0, 0], [0, 9]]))), [2]);
});

test('what cannot be a road is left out, and bad points of a good one', () => {
  const line = [[0, 0], [0, 10]];
  const bad = [null, undefined, {}, { pts: null, rank: 1 }, way(1, STREET, []), way(2, STREET, [[5, 5]]),
    way(3, STREET, [[5, 5], [5, 5], [5, 5]]), way(4, 99, line), way(5, undefined, line)];
  deepEqual(ids(ready(...bad, way(9, STREET, line))), [9]);
  [null, undefined, 'x', {}, []].forEach(w => deepEqual(prepare(w, local), []));
  const holes = way(1, STREET, [[0, 0], [0, 10], [0, 20]]);
  holes.pts.splice(1, 0, null, [NaN, 50], [20], holes.pts[0].slice());
  equal(ready(holes)[0].pts.length, 3);
});

test('two places a decimetre apart have two names, all over the globe, and so have two far apart', () => {
  const names = new Set(), at = [[-179.99, -85], [-87.6, 41.8], [0, 0], [20, 50], [151.2, -33.8], [179.99, 85]];
  const name = p => prepare([{ id: 1, rank: 1, pts: [p, [p[0] + 0.001, p[1]]] }], geo.flat(p))[0].first;
  at.forEach((p) => {
    for (let x = 0; x < 30; x++) {
      for (let y = 0; y < 30; y++) names.add(name([p[0] + x * 1e-6, p[1] + y * 1e-6]));
    }
  });
  equal(names.size, at.length * 900);
  // a number that counts round after some power of two would show here
  for (let k = 1; k < 25; k++) {
    const by = Math.pow(2, k) * 1e-6;
    names.add(name([-120 + by, 0])).add(name([-120, by]));
  }
  equal(names.size, at.length * 900 + 48);
});

/* ---------- squares ---------- */

test('squares come and go, and the version changes with them', () => {
  const a = ready(way(1, STREET, [[0, 0], [0, 100]])), b = ready(way(2, STREET, [[9, 0], [9, 100]]));
  const roads = new Roads();
  deepEqual([roads.version, roads.keys(), roads.all()], [0, [], []]);
  roads.put('n_1', a);
  roads.put('n_2', b);
  deepEqual(roads.keys(), ['n_1', 'n_2']);
  deepEqual(ids(roads.all()), [1, 2]);
  let v = roads.version;
  roads.drop('n_7');
  equal(roads.version, v, 'nothing changed');
  roads.drop('n_1');
  ok(roads.version > v);
  deepEqual(ids(roads.all()), [2]);
  roads.put('n_2', a);                                      // read anew: the old roads of the square go
  deepEqual(ids(roads.all()), [1]);
  roads.clear();
  deepEqual([roads.keys(), roads.all(), roads.pick([0, 0], 500, {})], [[], [], []]);
  equal(roads.match([0, 0], null, null), null);
  v = roads.version;
  roads.clear();
  equal(roads.version, v);
  [null, undefined, [], [null, {}, { pts: [] }]].forEach(list => roads.put('n_3', list));
  deepEqual([roads.keys(), roads.all()], [['n_3'], []]);
});

test('a road that several squares hold is there once, until all of them are gone', () => {
  const both = () => way(5, PRIMARY, [[0, 0], [0, 400]]), roads = new Roads();
  roads.put('n_1', ready(both(), way(6, STREET, [[0, 0], [100, 0]])));
  roads.put('w_1', ready(both(), way(7, MOTORWAY, [[200, 0], [200, 400]])));
  deepEqual(ids(roads.all()).sort(), [5, 6, 7]);
  deepEqual(ids(roads.pick([0, 0], 1000, {})), [6, 5, 7]);
  const match = roads.match([0, 50], N, null);
  roads.drop('n_1');
  deepEqual(ids(roads.all()).sort(), [5, 7]);
  equal(roads.match([0, 60], N, match).road, match.road);
  roads.put('n_1', ready(both()));
  roads.drop('w_1');
  deepEqual(ids(roads.all()), [5]);
  // three squares of which two go, and one comes back
  roads.put('n_2', ready(both()));
  roads.put('n_3', ready(both()));
  roads.drop('n_1');
  roads.drop('n_2');
  roads.put('n_1', ready(both()));
  deepEqual(ids(roads.all()), [5]);
  roads.drop('n_1');
  roads.drop('n_3');
  deepEqual(roads.all(), []);
  equal(roads.known.size, 0, 'nothing is kept of them');
});

test('a way that was changed on the map between two squares, and roads without a number', () => {
  const roads = new Roads();
  roads.put('n_1', ready(way(5, PRIMARY, [[0, 0], [0, 400]])));
  roads.put('w_1', ready(way(5, PRIMARY, [[0, 0], [0, 200], [60, 400]])));
  roads.put('w_2', ready(way(5, PRIMARY, [[0, 0], [5, 50], [0, 100], [0, 400]])));
  equal(roads.all().length, 3);
  ['n_1', 'w_1', 'w_2'].forEach(key => roads.drop(key));
  equal(roads.known.size, 0);
  roads.put('n_1', ready(way(0, STREET, [[0, 0], [0, 50]]), way(0, STREET, [[9, 0], [9, 50]])));
  equal(roads.all().length, 2);
});

test('a road that has another name or line since takes over square by square', () => {
  const roads = new Roads(), line = [[0, 0], [0, 200], [0, 400]], moved = [[0, 0], [9, 200], [0, 400]];
  const old = () => ready(way(5, PRIMARY, line, { name: 'Old Rd' })), now = pts => ready(way(5, PRIMARY, pts || line, { name: 'New Rd' }));
  const names = () => roads.all().map(r => r.name).sort();
  ['n_1', 'n_2', 'w_1'].forEach(k => roads.put(k, old()));
  roads.put('n_1', now());
  deepEqual(names(), ['New Rd', 'Old Rd'], 'the others still have the old one');
  roads.put('w_1', now());
  deepEqual(names(), ['New Rd', 'Old Rd']);
  roads.put('n_2', now());
  deepEqual(names(), ['New Rd']);
  equal(roads.all()[0].held, 3);
  // Only a point in between was moved: as many points and the same ends.
  roads.put('w_1', now(moved));
  equal(roads.all().length, 2);
  // Any order of going leaves nothing behind.
  roads.put('n_3', old());
  roads.drop('n_1'); roads.drop('n_3'); roads.drop('n_2');
  deepEqual(roads.all().map(r => r.pts.some(p => Math.abs(p[0] - 9) < 0.05)), [true]);
  roads.put('n_1', now(moved));
  equal(roads.all().length, 1);
  roads.drop('w_1'); roads.drop('n_1');
  equal(roads.known.size, 0);
});

/* ---------- pick ---------- */

test('drawn last is what matters most', () => {
  const roads = make(...osm.ROADS.map((name, rank) => way(100 + rank, rank, [[rank * 5, 0], [rank * 5, 50]])));
  deepEqual(roads.pick([0, 0], 500, { minor: 500, most: 1e6 }).map(r => r.rank), ORDER);
});

test('small streets only near by, main roads as far as was asked for', () => {
  const at = (id, rank, n) => way(id, rank, [[0, n], [50, n]]);
  const roads = make(at(1, STREET, 300), at(2, STREET, 600), at(3, LIVING, 700), at(4, PRIMARY, 900),
    at(5, MOTORWAY, 2100), at(6, TERTIARY_LINK, 650));
  const pick = (reach, minor) => ids(roads.pick([0, 0], reach, { minor, most: 1e6 }));
  deepEqual(pick(2000, 500), [1, 4]);
  deepEqual(pick(2500, 660), [1, 2, 6, 4, 5]);
  deepEqual(pick(200, 500), []);
  equal(roads.pick([0, 0], 3000).length, 6);                // without limits: all of it
  // a long road counts by where it passes, not by its ends
  const long = make(way(1, MOTORWAY, [[-9000, 100], [9000, 100]]));
  equal(long.pick([0, 0], 300, { minor: 100, most: 1000 }).length, 1);
});

test('too many points: small streets go first and from the outside in, what is near stays', () => {
  // A town of blocks of 100 m, every fifth street a main road, and a motorway along its northern edge.
  const list = [way(900001, MOTORWAY, [[-2000, 1990], [2000, 1990]])], reach = 2900;
  for (let i = -20; i <= 20; i++) {
    for (let j = -20; j < 20; j++) {
      const n = (i + 20) * 40 + j + 21, u = i * 100, v = j * 100;
      list.push(way(n, STREET, [[u, v], [u, v + 100]]));
      list.push(way(10000 + n, i % 5 ? STREET : SECONDARY, [[v, u], [v + 100, u]]));
    }
  }
  const roads = make(...list), all = roads.pick([0, 0], reach, { minor: reach });
  equal(all.length, list.length);
  const off = r => Math.hypot(Math.max(r.box[0], 0, -r.box[2]), Math.max(r.box[1], 0, -r.box[3]));
  [3000, 1000, 300, 60].forEach((most) => {
    const some = roads.pick([0, 0], reach, { minor: reach, most }), kept = new Set(some);
    ok(points(some) <= most && points(some) > most * 0.6, points(some) + ' of ' + most);
    deepEqual(ids(some), ids(all.filter(r => kept.has(r))), 'in the same order');
    const far = rank => Math.max(...some.filter(r => r.rank === rank).map(off));
    const gone = Math.min(...all.filter(r => r.rank === STREET && !kept.has(r)).map(off));
    ok(gone > far(STREET) - 12, 'no hole near by: ' + gone + ', ' + far(STREET));
    if (most < 300) return;
    ok(some.some(r => r.id === 900001), 'the motorway far off is still there');
    ok(far(SECONDARY) > far(STREET) * 1.5, far(SECONDARY) + ', ' + far(STREET));
  });
  deepEqual(roads.pick([0, 0], reach, { minor: reach, most: 0 }), []);
});

test('pick with odd questions', () => {
  const roads = make(way(1, STREET, [[0, 0], [0, 100]])), some = { minor: 100, most: 100 };
  [null, undefined, [], [NaN, 0], [0, Infinity]].forEach(at => deepEqual(roads.pick(at, 100, some), []));
  [0, -5, NaN, undefined].forEach(reach => deepEqual(roads.pick([0, 0], reach, some), []));
  const loose = [null, undefined, {}, { minor: NaN, most: NaN }, { minor: 1e9 }];
  loose.forEach(o => equal(roads.pick([0, 0], 100, o).length, 1));
});

/* ---------- match ---------- */

test('the road under the car: where on it, how far beside, and which way along it', () => {
  const roads = make(way(1, STREET, [[0, 0], [0, 100], [100, 100]])), m = roads.match([6, 40], N, null);
  deepEqual([m.road.id, m.i, m.forward], [1, 0, true]);
  about(m.t, 0.4, 0.002);
  about(m.apart, 6, 0.1);
  about(m.place[0], 0, 0.1);
  about(m.place[1], 40, 0.1);
  equal(roads.match([6, 40], S, null).forward, false);
  const west = roads.match([70, 98], [-1, 0.1], null);
  deepEqual([west.i, west.forward], [1, false]);
  // across the road, as while it turns round: still on this piece, though the next one runs that way, and still
  // the way it drove
  const across = roads.match([4, 42], [1, -0.2], m);
  deepEqual([across.i, across.forward], [0, true]);
  about(across.apart, 4, 0.1);
});

test('a car that drives north is not on the crossing street, even right on top of it', () => {
  const roads = make(street(1, 'North', [[0, -300], [0, 300]]), way(2, PRIMARY, [[-300, 0], [300, 0]], { name: 'East' }));
  equal(roads.match([9, 1], N, null).road.id, 1);
  equal(roads.match([9, 1], E, null).road.id, 2);
  drive(roads, [[0, -250], [0, 250]], { aside: 3, noise: noise(6) }).forEach(m => equal(m.id, 1, 'at ' + m.s));
});

test('of two one-way sides the one that runs the way of the car, also when it is the farther one', () => {
  const one = { oneway: 1, ref: 'I 9', lanes: 2 };
  const roads = make(way(1, MOTORWAY, [[0, -500], [0, 500]], one), way(2, MOTORWAY, [[-14, 500], [-14, -500]], one));
  equal(roads.match([-13, 0], N, null).road.id, 1);
  equal(roads.match([-1, 0], S, null).road.id, 2);
  drive(roads, [[-5, -400], [-5, 400]], { noise: noise(7) }).forEach(m => deepEqual([m.id, m.match.forward], [1, true]));
  drive(roads, [[-9, 400], [-9, -400]], { noise: noise(7) }).forEach(m => deepEqual([m.id, m.match.forward], [2, true]));
  // drawn from north to south, and one-way against that
  const against = make(way(1, MOTORWAY, [[0, 500], [0, -500]], { oneway: -1 }));
  equal(against.match([3, 0], N, null).forward, false);
  equal(against.match([3, 0], null, null).forward, false);
});

test('a link beside the motorway does not make it flutter, and the car that takes it is on it', () => {
  // The link leaves at 0, runs 13 m to the right for 600 m and then turns away.
  const wide = { oneway: 1, ref: 'I 9', lanes: 3 }, link = [[0, 0], [13, 120], [13, 700], [200, 900], [400, 900]];
  const roads = make(way(1, MOTORWAY, [[0, -900], [0, 0]], wide), way(2, MOTORWAY, [[0, 0], [0, 1500]], wide),
    way(3, LINK, link, { oneway: 1, lanes: 1 }));
  const stays = drive(roads, [[4, -600], [4, 1400]], { speed: 27, noise: noise(6) });
  deepEqual(Array.from(new Set(stays.map(m => m.id))), [1, 2]);
  const leaves = drive(roads, [[4, -600], [4, 0]].concat(link.slice(1)), { speed: 20, noise: noise(5) });
  const first = leaves.filter(m => m.id === 3)[0].s;
  ok(first > 560 && first < 850, 'on the link after ' + (first - 600));
  ok(leaves.filter(m => m.s >= first).every(m => m.id === 3), 'and it stays there');
});

test('beside an exit positions that are wrong for two seconds do not put the car on it', () => {
  const wide = { oneway: 1, ref: 'I 9', lanes: 3 };
  const roads = make(way(1, MOTORWAY, [[0, -900], [0, 0]], wide), way(2, MOTORWAY, [[0, 0], [0, 1500]], wide),
    way(3, LINK, [[0, 0], [13, 120], [13, 700]], { oneway: 1, lanes: 1 }));
  // 10 m to the right from 40 to 100 m after the link has left
  const off = k => [k * 6.75 > 640 && k * 6.75 < 700 ? 10 : 0, 0];
  const all = drive(roads, [[0, -600], [0, 600]], { speed: 27, noise: off });
  deepEqual(Array.from(new Set(all.map(m => m.id))), [1, 2]);
});

test('beside a slip road that joins the car is not on it: nobody drives into the end of a one-way road', () => {
  const roads = make(way(1, MOTORWAY, [[0, -900], [0, 0], [0, 900]], { oneway: 1, ref: 'I 9', lanes: 1 }),
    way(2, LINK, [[60, -300], [9, -150], [9, -12], [0, 0]], { oneway: 1, lanes: 1 }));
  // 15 m to the right from 40 m before the place where they join to 30 m after it
  const off = k => [k * 6.75 > 560 && k * 6.75 < 630 ? 15 : 0, 0];
  const all = drive(roads, [[0, -600], [0, 600]], { speed: 27, noise: off });
  all.forEach(m => equal(m.id, 1, 'at ' + (m.s - 600)));
});

test('in the outer lane of a wide road the car is on that road, not on the narrow one beside it', () => {
  const roads = make(way(1, MOTORWAY, [[0, -500], [0, 500]], { oneway: 1, lanes: 5 }),
    way(2, LINK, [[13, -500], [13, 500]], { oneway: 1, lanes: 1 }));
  equal(roads.match([7.2, 0], N, null).road.id, 1);         // the line of the narrow one is nearer
  equal(roads.match([9.5, 0], N, null).road.id, 2);
});

test('the first position after a tunnel does not decide alone, however far it is from the last', () => {
  const roads = make(way(1, MOTORWAY, [[0, -900], [0, 900]], { oneway: 1, lanes: 1 }),
    way(2, PRIMARY, [[13, -900], [13, 900]], { name: 'Beside' }));
  const last = drive(roads, [[0, -900], [0, -500]]).pop().match;
  const out = roads.match([11, 500], N, last);
  equal(out.road.id, 1);
  equal(roads.match([1, 507], N, out).road.id, 1);
});

test('where a street ends the car is not on it any more', () => {
  const ends = street(1, 'First', [[0, -300], [0, 0]]), beside = street(2, 'Second', [[14, -300], [14, 300]]);
  equal(make(ends, beside).match([0, -10], N, null).road.id, 1);
  equal(make(ends, beside).match([0, 10], N, null).road.id, 2);
});

test('where a street goes on under another name the new one comes at once', () => {
  const roads = make(street(1, 'First', [[0, -300], [0, 0]]), street(2, 'Second', [[0, 0], [0, 300]]));
  const first = drive(roads, [[0, -200], [0, 200]], { speed: 8, aside: 5 }).filter(m => m.id === 2)[0].s;
  ok(first > 200 && first < 207, 'at ' + (first - 200));
});

test('after a turn the new street comes within a few metres, also where the map shows no common point', () => {
  // With the corner as a point of the main road, and without it: osm.js leaves out places on a straight line.
  [[[0, -300], [0, 0], [0, 280]], [[0, -300], [0, 280]]].forEach((main) => {
    const roads = make(way(1, PRIMARY, main, { name: 'Main' }), street(2, 'Side', [[0, 0], [300, 0]]));
    equal(roads.all()[1].pts.some(p => Math.abs(p[1]) < 1), main.length > 2);
    [[[0, -200], [0, 0], [200, 0]], [[200, 0], [0, 0], [0, 200]]].forEach((turn, k) => [0, 4].forEach((size) => {
      const all = drive(roads, turn, { speed: 8, noise: noise(size) }), first = all.filter(m => m.id === 2 - k)[0].s;
      ok(first >= 194 && first < 207, 'at ' + (first - 200));
      ok(all.every(m => m.id === (m.s < first ? 1 + k : 2 - k)));
    }));
  });
});

test('one street in many pieces: it changes from one to the next where they meet', () => {
  const ways = [];
  for (let i = 0; i < 12; i++) ways.push(street(10 + i, 'Long Street', [[0, i * 60], [0, i * 60 + 60]]));
  drive(make(...ways), [[0, 5], [0, 700]], { noise: noise(5) }).forEach((m) => {
    const s = m.s + 5, by = m.id - 10 - Math.floor(s / 60), rest = s % 60;
    ok(by === 0 || (rest < 14 && by === -1) || (rest > 50 && by === 1), 'at ' + s + ' on ' + m.id);
  });
});

test('a road that leads over the motorway is not the one the car is on', () => {
  const roads = make(way(1, MOTORWAY, [[0, -800], [0, 800]], { oneway: 1, ref: 'I 9' }),
    way(2, PRIMARY, [[-300, -60], [300, 60]], { name: 'Bridge' }), street(3, 'Slant', [[-60, -300], [60, 300]]));
  drive(roads, [[0, -700], [0, 700]], { speed: 27, noise: noise(7) }).forEach(m => equal(m.id, 1, 'at ' + m.s));
});

test('a car that stands: without a direction, positions that wander, and it stays on its road', () => {
  const roads = make(way(1, PRIMARY, [[0, -300], [0, 0], [0, 300]], { name: 'Main' }),
    street(2, 'Side', [[0, 0], [300, 0]]));
  let last = drive(roads, [[0, -200], [0, -6]]).pop().match;
  for (let k = 0; k < 400; k++) {
    const w = noise(6)(k);
    last = roads.match([2 + w[0], -6 + w[1]], null, last);
    deepEqual([last.road.id, last.forward], [1, true], 'look ' + k);
  }
  // it had driven south: that is remembered as well
  last = drive(roads, [[0, 200], [0, 60]]).pop().match;
  equal(roads.match([1, 59], null, last).forward, false);
  // the first look of all, without a direction: just the nearest
  equal(roads.match([40, 5], null, null).road.id, 2);
  equal(roads.match([5, 40], undefined, null).road.id, 1);
});

test('nothing within 35 m is no road, and from there on it starts anew', () => {
  const roads = make(way(1, STREET, [[0, 0], [0, 500]])), last = roads.match([0, 100], N, null);
  ok(roads.match([34, 100], N, null));
  equal(roads.match([36, 100], N, null), null);
  equal(roads.match([0, 540], N, null), null);
  equal(roads.match([50, 100], N, last), null);
  equal(roads.match([3, 100], N, null).road.id, 1);
  equal(new Roads().match([0, 0], N, null), null);
  // the last road is too far now, another one is not
  const two = make(way(1, STREET, [[0, 0], [0, 500]]), way(2, STREET, [[60, 0], [60, 500]]));
  equal(two.match([36, 102], N, two.match([0, 100], N, null)).road.id, 2);
});

test('the last road may be gone or read anew', () => {
  const ways = [way(1, STREET, [[0, 0], [0, 500]]), way(2, STREET, [[12, 0], [12, 500]])], roads = make(...ways);
  const last = drive(roads, [[0, 0], [0, 200]]).pop().match;
  roads.put('n_1', ready(...ways));
  const again = roads.match([5.9, 210], N, last);
  equal(again.road.id, 1);
  notEqual(again.road, last.road);
  roads.put('n_1', ready(ways[1]));
  equal(roads.match([5, 220], N, again).road.id, 2);
});

test('match with odd questions', () => {
  const roads = make(way(1, STREET, [[0, 0], [0, 100]])), good = roads.match([0, 10], N, null);
  [null, undefined, [], [NaN, 0], [0, Infinity]].forEach(at => equal(roads.match(at, N, good), null));
  [null, undefined, [0, 0], [NaN, 1], []].forEach(dir => equal(roads.match([0, 10], dir, good).road.id, 1));
  // `last` as another part of the app might keep it: only some of its fields, or none
  [{}, { road: null }, { road: {} }, { road: good.road }, { road: good.road, i: 0, t: 0 }].forEach((last) => {
    const m = roads.match([0, 12], N, last);
    equal(m.road.id, 1);
    about(m.place[1], 12, 0.1);
  });
});

/* ---------- flow ---------- */

test('which way the traffic runs at a place: that of the nearest road within 25 m, where it is one-way', () => {
  const roads = make(way(1, MOTORWAY, [[0, 0], [0, 1000]], { oneway: 1 }), way(2, MOTORWAY, [[-20, 1000], [-20, 0]], { oneway: 1 }),
    way(3, MOTORWAY, [[100, 0], [400, 0]], { oneway: -1 }), street(4, 'Both', [[600, 0], [600, 1000]]), way(5, PRIMARY, [[610, 0], [610, 1000]], { oneway: 1 }));
  const flow = (e, n) => { const f = roads.flow([e, n]); return f && [Math.round(f[0] * 10) / 10 + 0, Math.round(f[1] * 10) / 10 + 0, Math.round(f[2])]; };
  deepEqual(flow(3, 500), [0, 1, 3]);
  deepEqual(flow(-9, 500), [0, 1, 9]);
  deepEqual(flow(-11, 500), [0, -1, 9]);
  deepEqual(flow(-44, 500), [0, -1, 24]);
  equal(flow(-46, 500), null, 'too far from any road');
  deepEqual(flow(200, 5), [-1, 0, 5], 'drawn against its traffic');
  equal(flow(603, 500), null, 'the nearest one runs both ways');
  deepEqual(flow(607, 500), [0, 1, 3]);
  deepEqual(flow(0, 1020), [0, 1, 20], 'past its end');
  [null, undefined, [], [NaN, 1], 'x'].forEach(at => equal(roads.flow(at), null));
  equal(new Roads().flow([0, 0]), null);
});

/* ---------- ahead ---------- */

// What lies ahead of a car there: 'Main 120 | Side 80', the roads with their metres.
const told = a => a.parts.map(p => (p.road.name || p.road.id) + ' ' + Math.round(p.to - p.from)).join(' | ');
const from = (roads, at, dir, metres) => roads.ahead(roads.match(at, dir, null), metres || 5000);
const MAIN = street(1, 'Main', [[0, 0], [0, 200]]);
// And for a car in the middle of MAIN that drives north, with other roads there.
const beyond = (...ways) => told(from(make(MAIN, ...ways), [0, 100], N));

test('from the car on along the road, exactly so many metres', () => {
  const roads = make(street(1, 'Main', [[0, 0], [0, 1000]])), a = from(roads, [4, 200], N, 300);
  about(a.line.length, 300, 1e-6);
  about(a.line.pts[0][1], 200, 0.1);
  about(a.line.pts[a.line.pts.length - 1][1], 500, 0.1);
  equal(told(a), 'Main 300');
  equal(told(from(roads, [4, 200], N)), 'Main 800');
  equal(told(from(roads, [4, 200], S)), 'Main 200');
  equal(roads.all()[0].pts.length, 10, 'the road itself is as it was');
});

test('parts follow each other without a gap and cover the line', () => {
  const ways = [];
  for (let i = 0; i < 9; i++) {
    const ends = [[0, i * 70], [0, i * 70 + 70]];
    ways.push(street(1 + i, 'S' + i, i % 2 ? ends.reverse() : ends));
  }
  const a = from(make(...ways), [0, 10], N, 500);
  equal(a.parts.length, 8);
  equal(a.parts[0].from, 0);
  a.parts.forEach((p, i) => { if (i) equal(p.from, a.parts[i - 1].to); });
  about(a.parts[7].to, a.line.length, 1e-6);
});

test('at a fork: the same name first, then the same number, then straight on', () => {
  const fork = (main, straight, bend) => told(from(make(way(1, STREET, [[0, 0], [0, 200]], main),
    way(2, STREET, [[0, 200], [0, 600]], straight), way(3, STREET, [[0, 200], [150, 330]], bend)), [0, 100], N));
  const names = (name, ref) => ({ name, ref: ref || '' });
  equal(fork(names('A'), names('B'), names('A')), 'A 100 | A 198');
  equal(fork(names('A', 'US 5;IL 7'), names('B'), names('C', 'IL 7')), 'A 100 | C 198');
  equal(fork(names('A', 'US 5'), names('B'), names('C', 'US 51')), 'A 100 | B 400');
  equal(fork(names('A', 'US 5'), names('B', 'US 5'), names('A')), 'A 100 | A 198');
  equal(fork({}, {}, {}), '1 100 | 2 400');
});

test('never into a one-way road against it, nor round a sharp corner unless the name goes on', () => {
  equal(beyond(street(2, 'Against', [[0, 500], [0, 200]], { oneway: 1 })), 'Main 100');
  equal(beyond(street(2, 'With', [[0, 500], [0, 200]], { oneway: -1 })), 'Main 100 | With 300');
  equal(beyond(street(2, 'Main', [[0, 200], [0, 500]], { oneway: -1 })), 'Main 100');
  const turn = (name, degrees) => {
    const w = degrees * Math.PI / 180;
    return beyond(street(2, name, [[0, 200], [200 * Math.sin(w), 200 + 200 * Math.cos(w)]]));
  };
  equal(turn('Bend', 57), 'Main 100 | Bend 200');
  equal(turn('Bend', 63), 'Main 100');
  equal(turn('Main', 90), 'Main 100 | Main 200');
  equal(turn('Main', 150), 'Main 100');
  // a crumb at the corner that points elsewhere does not mislead it
  equal(beyond(street(2, 'Crumb', [[0, 200], [1.5, 200.2], [1.5, 500]])), 'Main 100 | Crumb 301');
  // nor does the long straight piece before it hide that a road bends at its end: 88 degrees from there, not 52
  const bent = street(1, 'Bent', [[0, 0], [0, 190], [7, 196]]);
  equal(told(from(make(bent, street(2, 'Off', [[7, 196], [-70, 260]])), [0, 100], N)), 'Bent 99');
  // nor does a crumb between two roads: the corner is 84 degrees, not 55
  equal(beyond(street(2, 'Crumb', [[0, 200], [3, 203]]), street(3, 'Off', [[3, 203], [200, 168]])), 'Main 100 | Crumb 4');
});

test('where the two sides of a divided road meet, it does not turn back on the other side', () => {
  // North on one side for 1000 m; there the other side begins across the road and runs back south.
  const north = more => street(1, 'Main', [[0, 0], [0, 1000]], Object.assign({ oneway: 1 }, more));
  const south = more => street(2, 'Main', [[0, 1000], [-12, 1003], [-14, 990], [-14, 0]], Object.assign({ oneway: 1 }, more));
  const goes = (...ways) => told(from(make(...ways), [0, 100], N));
  equal(goes(north(), south()), 'Main 900');
  equal(goes(north(), south({ oneway: 0 })), 'Main 900', 'nor where the map does not say that it is one-way');
  equal(goes(north(), south(), street(3, 'Other', [[0, 1000], [40, 1300]])), 'Main 900 | Other 303', 'another name that goes on is the better way');
  // A corner is a corner, and so is a wide bend that leads back: 100 m across.
  equal(goes(north(), street(2, 'Main', [[0, 1000], [-300, 1000]])), 'Main 900 | Main 300');
  equal(goes(north(), street(2, 'Main', [[0, 1000], [50, 1030], [100, 1000], [100, 700]])), 'Main 900 | Main 417');
  // Just after the car has come onto the road, nobody knows yet the way back over 60 m: as before, by its first metres.
  equal(told(from(make(north(), south()), [0, 950], N)), 'Main 50 | Main 1016');
});

test('it ends where the road ends, and where it comes back on itself', () => {
  equal(beyond(), 'Main 100');
  equal(from(make(MAIN), [0, 203], N), null, 'at the very end: nothing ahead');
  // round a block of one name: each street once
  const block = [[[0, 200], [200, 200]], [[200, 200], [200, 0]], [[200, 0], [0, 0]]];
  equal(beyond(...block.map((pts, i) => street(2 + i, 'Main', pts))), 'Main 100 | Main 200 | Main 200 | Main 200');
  // the same as one line
  const ring = make(street(1, 'Main', [[0, 0], [0, 200], [200, 200], [200, 0], [0, 0]]));
  about(from(ring, [0, 100], N).line.length, 700, 1);
});

test('through a piece without a name back to the road of before', () => {
  equal(beyond(street(2, '', [[0, 200], [0, 230]]), street(3, 'Other', [[0, 230], [0, 600]]),
    street(4, 'Main', [[0, 230], [100, 400]])), 'Main 100 | 2 30 | Main 197');
});

test('onto the middle of another road, with the common point on the map or without it', () => {
  const bend = [[-60, -300], [-20, 150], [0, 200], [20, 250], [300, 400]];
  [bend, bend.filter(p => p[1] !== 200)].forEach((pts) => {
    equal(beyond(way(2, PRIMARY, pts, { name: 'Big' })), 'Main 100 | Big 372');
    equal(beyond(way(2, PRIMARY, pts.slice().reverse(), { name: 'Big' })), 'Main 100 | Big 372', 'drawn the other way');
    equal(beyond(way(2, PRIMARY, pts, { name: 'Big', oneway: -1 })), 'Main 100', 'one-way against it');
  });
  equal(beyond(way(2, PRIMARY, [[-300, 200], [300, 200]], { name: 'Big' })), 'Main 100', 'a right angle');
  equal(beyond(way(2, PRIMARY, [[-90, 100], [90, 170]], { name: 'Over' })), 'Main 100', 'it only leads over this one');
  // where a piece of the other road cuts through the corner of a cell of the index, with no point of it there
  const corner = [[84, 336], [168, 252], [252, 168], [336, 84]];
  const side = make(street(1, 'Side', [[0, 210], [210, 210]]), way(2, PRIMARY, corner, { name: 'Big' }));
  equal(told(from(side, [100, 210], E)), 'Side 110 | Big 178');
});

test('over a roundabout to the road that goes on, drawn as one ring or in pieces', () => {
  const at = a => [20 * Math.sin(a * Math.PI / 180), 220 + 20 * Math.cos(a * Math.PI / 180)];
  const arc = (id, a, b, step) => {
    const pts = [];
    for (let k = a; k > b; k -= step) pts.push(at(k));
    return way(id, STREET, pts.concat([at(b)]), { oneway: 1, round: true });
  };
  // Against the clock, as where one drives on the right. MAIN comes from the south.
  const arms = [street(2, 'Main', [[0, 240], [0, 500]]), street(3, 'East', [[20, 220], [300, 220]]),
    street(4, 'West', [[-20, 220], [-300, 220]])];
  const rings = {
    'begun where the car comes in': [arc(9, 180, -180, 15)],
    'begun elsewhere': [arc(9, 60, -300, 15)],
    'without points where the streets end on it, as osm.js may leave it': [arc(9, 85, -275, 18)],
    'in four pieces': [arc(6, 180, 90, 15), arc(7, 90, 0, 15), arc(8, 0, -90, 15), arc(9, -90, -180, 15)],
  };
  Object.keys(rings).forEach((what) => {
    const a = from(make(MAIN, ...arms, ...rings[what]), [0, 100], N);
    const names = a.parts.map(p => p.road.round ? 'ring' : p.road.name).filter((n, i, list) => n !== list[i - 1]);
    deepEqual(names, ['Main', 'ring', 'Main'], what);
    about(a.line.length, 100 + Math.PI * 20 + 260, 2, what);
    ok(a.line.pts.some(p => p[0] > 15) && a.line.pts.every(p => p[0] > -1), 'round by the right hand side: ' + what);
    // no street goes on from the one it came on: it ends before the roundabout
    equal(beyond(arms[1], ...rings[what]), 'Main 100', what);
    // the street itself leads through the middle: straight on, not round
    const middle = street(5, 'Main', [[0, 200], [0, 240]]);
    equal(beyond(middle, ...arms, ...rings[what]), 'Main 100 | Main 40 | Main 260', what);
  });
});

test('ahead with odd questions', () => {
  const roads = make(way(1, STREET, [[0, 0], [0, 100]])), m = roads.match([0, 10], N, null), road = m.road;
  const none = [null, undefined, {}, { road: null }, { road: {} }, { road }, { road, place: [NaN, 0] }];
  none.forEach(x => equal(roads.ahead(x, 100), null));
  [0, -5, NaN, undefined, null].forEach(metres => equal(roads.ahead(m, metres), null));
  about(roads.ahead(m, Infinity).line.length, 90, 0.2);
  about(roads.ahead(roads.match([0, 30], null, null), 1000).line.length, 70, 0.2);
  equal(told(new Roads().ahead(m, 50)), '1 50', 'the squares were cleared since');
});

/* ---------- a real city ---------- */

const SAVED = path.join(__dirname, '..', '.cache', 'osm');
const KEYS = ['n_837_-1754', 'n_837_-1753', 'n_838_-1754', 'w_209_-439'];
const answers = KEYS.map((key) => {
  try { return JSON.parse(fs.readFileSync(path.join(SAVED, key + '.json'), 'utf8')); } catch (e) { return null; }
});
const skip = answers.every(Boolean) ? false : 'the squares are not saved here';
const CITY = geo.flat([-87.65, 41.88]), city = new Roads(), streets = [];
// The app holds what osm.js makes of an answer. The drives are made on the answer itself, with every place in it.
if (!skip) {
  const seen = new Set();
  answers.forEach((reply, i) => {
    city.put(KEYS[i], prepare(osm.open(osm.slim(reply, KEYS[i], 1)).ways, CITY));
    reply.elements.forEach((e) => {
      const t = e.tags, rank = osm.ROADS.indexOf(t.highway), line = e.geometry;
      if (rank < 0 || seen.has(e.id) || line.type !== 'LineString' || line.coordinates.length < 2) return;
      seen.add(e.id);
      const round = t.junction === 'roundabout' || t.junction === 'circular';
      const oneway = t.oneway === 'yes' || (!t.oneway && (rank === 0 || round)) ? 1 : t.oneway === '-1' ? -1 : 0;
      streets.push({ id: e.id, rank, name: t.name || t.ref || '', oneway, pts: line.coordinates.map(CITY) });
    });
  });
}
// The same numbers in every run.
function dice(seed) {
  let s = seed;
  return () => { s = (s * 48271) % 2147483647; return s / 2147483647; };
}
// Trips through the city in pieces { road, a, b, d, len }: along the street mostly, now and then a turn, never one
// sharper than 120 degrees.
function trips(count, metres, roll, start) {
  const key = p => Math.round(p[0] * 50) + ':' + Math.round(p[1] * 50), leave = new Map(), first = [], out = [];
  streets.forEach((road) => {
    const add = (a, b) => {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]), k = key(a);
      if (!len) return;
      const piece = { road, a, b, len, d: [(b[0] - a[0]) / len, (b[1] - a[1]) / len] };
      if (leave.has(k)) leave.get(k).push(piece); else leave.set(k, [piece]);
      if (start(road, a)) first.push(piece);
    };
    for (let i = 1; i < road.pts.length; i++) {
      if (road.oneway >= 0) add(road.pts[i - 1], road.pts[i]);
      if (road.oneway <= 0) add(road.pts[i], road.pts[i - 1]);
    }
  });
  while (out.length < count) {
    const trip = [first[Math.floor(roll() * first.length)]];
    let far = trip[0].len;
    while (far < metres) {
      const now = trip[trip.length - 1], cos = p => p.d[0] * now.d[0] + p.d[1] * now.d[1];
      const next = (leave.get(key(now.b)) || []).filter(p => cos(p) > -0.5).sort((p, q) => cos(q) - cos(p));
      if (!next.length) break;
      const same = next.filter(p => p.road.name && p.road.name === now.road.name);
      trip.push(roll() < 0.12 ? next[Math.floor(roll() * next.length)] : same[0] || next[0]);
      far += trip[trip.length - 1].len;
    }
    if (far >= metres) out.push(trip);
  }
  return out;
}
// Drives them with every position 4 to 8 m off in some direction, and counts how often the road was right. Within
// 12 m of the place where two ways meet, both are.
function judge(list, roll) {
  const sum = { looks: 0, road: 0, name: 0, forward: 0, none: 0, changes: 0, turns: 0 };
  list.forEach((trip) => {
    const at = [0];
    trip.forEach((p, i) => at.push(at[i] + p.len));
    let last = null, k = 0, said = null, was = null;
    for (let s = 0; s < at[trip.length]; s += trip[k].road.rank === MOTORWAY ? 6.5 : 3) {
      while (at[k + 1] <= s) k++;
      const p = trip[k], t = s - at[k], turn = roll() * 2 * Math.PI, off = 4 + 4 * roll();
      const e = p.a[0] + p.d[0] * t + off * Math.sin(turn), n = p.a[1] + p.d[1] * t + off * Math.cos(turn);
      last = city.match([e, n], p.d, last);
      sum.looks++;
      if (!last) { sum.none++; continue; }
      const near = trip.filter((q, i) => at[i] < s + 12 && at[i + 1] > s - 12), name = last.road.name || last.road.ref;
      const a = last.road.pts[last.i], b = last.road.pts[last.i + 1];
      if (near.some(q => q.road.id === last.road.id)) sum.road++;
      if (near.some(q => q.road.name === name)) sum.name++;
      if (last.forward === ((b[0] - a[0]) * p.d[0] + (b[1] - a[1]) * p.d[1] > 0)) sum.forward++;
      if (said !== null && said !== name) sum.changes++;
      if (was !== null && was !== p.road.name) sum.turns++;
      said = name;
      was = p.road.name;
    }
  });
  return sum;
}

test('real streets with positions 4 to 8 m off: the right road, the right name, no flutter', { skip }, () => {
  const roll = dice(7), near = p => Math.abs(p[0]) < 3900 && Math.abs(p[1]) < 3000;
  [(r, p) => near(p), (r, p) => near(p) && r.rank === MOTORWAY].forEach((start, i) => {
    const sum = judge(trips(40, 2500, roll, start), roll), text = (i ? 'motorway ' : 'town ') + JSON.stringify(sum);
    ok(sum.looks > 10000, text);
    ok(sum.road > sum.looks * 0.98, text);
    ok(sum.name > sum.looks * 0.99, text);
    ok(sum.forward > sum.looks * 0.99, text);
    equal(sum.none, 0, text);
    ok(sum.changes < sum.turns * 1.6 + 10, text);
  });
});

test('real roads ahead: a motorway for 12 km, a street of the city to its end', { skip }, () => {
  const go = (lon, lat, dir) => from(city, CITY([lon, lat]), dir, 14000);
  const ryan = go(-87.6445, 41.859, N);                     // the Dan Ryan north, which becomes the Kennedy
  ok(ryan.line.length > 12000 && ryan.parts.every(p => /I 90/.test(p.road.ref) && p.road.rank === MOTORWAY), told(ryan));
  const chicago = go(-87.65, 41.8963, W);                   // Chicago Avenue west
  ok(chicago.line.length > 8000 && chicago.parts.every(p => /Chicago Avenue$/.test(p.road.name)), told(chicago));
  const lake = go(-87.6172, 41.88, S);                      // Lake Shore Drive south
  ok(lake.line.length > 5000 && lake.parts.every(p => /Lake Shore Drive/.test(p.road.name)), told(lake));
});

test('real roads to draw: no more than was asked for, each once, in order, and the motorways far off', { skip }, () => {
  // The last number: how much of the motorways must be left.
  const asked = [[2600, 1700, 9000, 0.99], [6500, 1000, 9000, 0.99], [6500, 700, 2500, 0.4], [14000, 700, 2500, 0.2]];
  asked.forEach(([reach, minor, most, share]) => {
    const at = [300, -200], list = city.pick(at, reach, { minor, most }), kept = new Set(list);
    ok(points(list) <= most && points(list) > most * 0.9, points(list) + ' of ' + most);
    equal(new Set(ids(list)).size, list.length);
    list.forEach((r, i) => { if (i) ok(ORDER.indexOf(r.rank) >= ORDER.indexOf(list[i - 1].rank)); });
    const all = city.pick(at, reach, { minor: 0, most: 1e9 }).filter(r => r.rank === MOTORWAY);
    const left = all.filter(r => kept.has(r)).length;
    ok(left >= all.length * share, reach + ' ' + most + ': ' + left + ' of ' + all.length);
  });
});
