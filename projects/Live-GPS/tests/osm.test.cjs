'use strict';
// The map's squares, the question for one, and the small form its roads are saved in. Roads and places are invented,
// but for the last test: that one reads real answers from .cache/osm and is left out where they are not there.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const app = path.join(__dirname, '..', 'apps', 'live_gps'), saved = path.join(__dirname, '..', '.cache', 'osm');
const osm = require(path.join(app, 'osm'));
const geo = require(path.join(app, 'geo'));

const HOME = [20.02, 50.02], NEAR = osm.keyOf('n', HOME), WIDE = osm.keyOf('w', HOME);
const COLUMNS = ['id', 'kind', 'name', 'ref', 'size', 'steps'];
const TIMED_OUT = 'runtime error: Query timed out in "query" at line 1 after 26 seconds.';
const at = geo.unflat(HOME);           // metres east and north of there, as a place
const again = v => JSON.parse(JSON.stringify(v));
// A road as the server sends it: tags that are not set come as ''. drawn: with a line of its own.
const EMPTY = { highway: 'residential', lanes: '', area: '', name: '', ref: '', oneway: '', junction: '' };
const drawn = (id, tags, geometry) => ({ type: 'w', id, geometry, tags: Object.assign({}, EMPTY, tags) });
const line = coordinates => ({ type: 'LineString', coordinates });
const way = (id, tags, pts) => drawn(id, tags, line((pts || [[0, 0], [100, 0]]).map(at)));
const roads = (list, key) => osm.open(again(osm.slim({ elements: list }, key || NEAR, 7))).ways;
const same = (a, b) => Math.abs(a[0] - b[0]) < 6e-7 && Math.abs(a[1] - b[1]) < 6e-7;
const refused = (f, why, what) => assert.throws(f, e => !why || e.message === why, what);
// How far a flat point is from a line, in metres.
function off(p, pts) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], dx = pts[i][0] - a[0], dy = pts[i][1] - a[1], long = dx * dx + dy * dy;
    const t = long ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / long)) : 0;
    best = Math.min(best, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy));
  }
  return best;
}
// The server's own way of writing an answer: roads apart by a line "},", places one to a line.
function written(list, remark) {
  const one = e => '{\n' + JSON.stringify(e, null, 2).split('\n').slice(1, -1).join('\n') + '\n}';
  return '{\n  "version": 0.6,\n  "generator": "x",\n  "osm3s": {\n    "copyright": "y"\n  },\n  "elements": [\n\n' +
    list.map(one).join(',\n') + '\n\n  ]' + (remark ? ',\n"remark": ' + JSON.stringify(remark) + '\n' : '\n') + '}\n';
}
function readIn(text, key) {
  const answer = new osm.Answer(Buffer.from(text), key || NEAR, 7);
  let steps = 1;
  while (!answer.step()) {
    steps++;
    assert.strictEqual(answer.tile, null);
    if (steps > 5000) throw new Error('never done');
  }
  return { tile: answer.tile, steps };
}

test('a place is in one square of each size', () => {
  assert.strictEqual(osm.keyOf('n', [-87.66, 41.86]), 'n_837_-1754');
  assert.strictEqual(osm.keyOf('w', [-87.66, 41.86]), 'w_209_-439');
  assert.deepStrictEqual(osm.boxOf('n_837_-1754'), [41.85, -87.7, 41.9, -87.65]);
  assert.deepStrictEqual(osm.boxOf('w_209_-439'), [41.8, -87.8, 42, -87.6]);
  assert.deepStrictEqual(osm.boxOf('n_0_-1'), [0, -0.05, 0.05, 0]);
  for (const tier of ['n', 'w']) {
    for (let i = 0; i < 2000; i++) {
      const p = [(i * 77.7131) % 360 - 180, (i * 31.3373) % 180 - 90], key = osm.keyOf(tier, p), box = osm.boxOf(key);
      assert.ok(osm.isKey(key) && osm.tierOf(key) === tier, key);
      const inside = box[0] <= p[1] + 1e-7 && p[1] < box[2] && box[1] <= p[0] + 1e-7 && p[0] < box[3];
      assert.ok(inside, p + ' is not in ' + box);
      // A square's own corner is in it, whatever the numbers lose on the way: its neighbour begins at the other one.
      assert.strictEqual(osm.keyOf(tier, [box[1], box[0]]), key);
    }
  }
});

test('only squares on the globe are squares', () => {
  const good = ['n_0_0', 'n_837_-1754', 'n_1799_3599', 'n_-1800_-3600', 'w_449_899', 'w_-450_-900'];
  for (const key of good) assert.strictEqual(osm.isKey(key), true, key);
  const bad = [undefined, null, 5, {}, ['n_1_2'], '', 'n', 'n_1', 'n_1_2_3', 'x_1_2', 'N_1_2', 'n_01_2', 'n_-0_5', 'n_1_-0',
    'n_1.5_2', 'n_1_2\n', ' n_1_2', 'n_1800_0', 'n_-1801_0', 'n_0_3600', 'n_0_-3601', 'w_450_0', 'w_0_900', 'n_99999_1',
    '../n_1_2', 'constructor', '__proto__'];
  for (const key of bad) {
    assert.strictEqual(osm.isKey(key), false, String(key));
    assert.strictEqual(osm.tierOf(key), '');
    refused(() => osm.boxOf(key), 'not a square');
    refused(() => osm.query(key), 'not a square');
    refused(() => osm.slim({ elements: [] }, key, 1), 'not a square');
    refused(() => new osm.Answer(Buffer.from('{}'), key, 1), 'not a square');
  }
});

test('the question is the one that was tried, for both sizes', () => {
  const tail = 'convert w ::id=id(),::geom=geom(),highway=t["highway"],lanes=t["lanes"],area=t["area"],name=t["name"],' +
    'ref=t["ref"],oneway=t["oneway"],junction=t["junction"];out geom;';
  const main = 'motorway|trunk|primary|secondary', links = 'motorway_link|trunk_link|primary_link|secondary_link';
  const near = main + '|tertiary|unclassified|residential|living_street|' + links + '|tertiary_link', wide = main + '|' + links;
  const parts = (key) => {
    const m = /^\[out:json\]\[timeout:25\]\[maxsize:(\d+)\];(.*)$/.exec(osm.query(key));
    assert.ok(m, 'its head');
    return m;
  };
  assert.strictEqual(parts('n_837_-1754')[2], 'way["highway"~"^(' + near + ')$"](41.85,-87.7,41.9,-87.65);' + tail);
  assert.strictEqual(parts('w_209_-439')[2], 'way["highway"~"^(' + wide + ')$"](41.8,-87.8,42,-87.6);' + tail);
  // Less memory than a server gives when nothing is said (512 MB), or it would let others in first.
  const memory = Number(parts('w_209_-439')[1]);
  assert.ok(memory >= 64 * 1048576 && memory <= 256 * 1048576);
  const script = path.join(saved, 'fetch.sh');
  if (!fs.existsSync(script)) return;
  const text = fs.readFileSync(script, 'utf8'), said = name => new RegExp('^' + name + '=\'(.*)\'$', 'm').exec(text)[1];
  assert.deepStrictEqual([near, wide, tail], [said('near'), said('wide'), said('conv')]);
});

test('the question for what is new: how many roads there are, and those that were changed or moved', () => {
  const full = osm.query(NEAR), cut = full.indexOf('convert'), news = osm.newsQuery(NEAR, '2026-03-01T00:30:00Z');
  const newer = '(newer:"2026-02-28T23:30:00Z")';
  assert.strictEqual(news, full.slice(0, cut - 1) + '->.a;.a out count;node(w.a)' + newer + '->.n;(way.a' + newer + ';way.a(bn.n););' + full.slice(cut));
  ['', null, undefined, '2026-03-01', '2026-03-01T00:30:00Z");out;', 5, '2026-99-01T00:30:00Z'].forEach(t => assert.throws(() => osm.newsQuery(NEAR, t), String(t)));
  assert.throws(() => osm.newsQuery('n_1', '2026-03-01T00:30:00Z'));
});

// A saved square, and what the server says is new in it.
const T1 = '2026-03-01T06:00:00Z', T2 = '2026-03-08T06:00:00Z';
const whole = (list, base) => ({ osm3s: { timestamp_osm_base: base }, elements: list });
const told = (total, list, base) => Buffer.from(JSON.stringify(whole([{ type: 'count', id: 0, tags: { ways: String(total), total: String(total) } }].concat(list), base === undefined ? T2 : base)));
function hear(tile, body) {
  const n = new osm.News(tile, body, 8);
  for (let i = 0; !n.step(); i++) if (i > 9) throw new Error('never done');
  return n;
}
const sorted = tile => osm.open(again(tile)).ways.sort((a, b) => a.id - b.id);

test('a saved square takes in what is new, and is then the same as one that was fetched whole', () => {
  const old = [way(5, { name: 'A St' }), way(9, { name: 'B St', ref: 'US 5' }, [[0, 0], [50, 40], [100, 0]]), way(2, { highway: 'motorway', oneway: 'yes' }), way(7, { area: 'yes' })];
  const tile = again(osm.slim(whole(old, T1), NEAR, 7));
  assert.deepStrictEqual([tile.base, tile.count], [T1, 4], 'also the road that is left out here is counted');
  // nothing new
  let n = hear(tile, told(4, []));
  assert.deepStrictEqual([n.tile, n.same, n.whole], [null, true, false]);
  // one renamed, one moved, one more
  const now = [old[0], way(9, { name: 'B St', ref: 'US 5' }, [[0, 0], [50, 90], [100, 0]]), way(2, { highway: 'motorway', oneway: 'yes', name: 'Toll Way' }), old[3], way(11, { name: 'New St' })];
  n = hear(tile, told(5, [now[1], now[2], now[4]]));
  assert.deepStrictEqual([n.same, n.whole, n.tile.base, n.tile.count, n.tile.day], [false, false, T2, 5, 8]);
  assert.deepStrictEqual(sorted(n.tile), sorted(osm.slim(whole(now, T2), NEAR, 8)));
  // and it goes on from there
  const next = hear(again(n.tile), told(5, [way(11, { name: 'Newer St' })], '2026-03-09T06:00:00Z'));
  assert.deepStrictEqual([sorted(next.tile).map(w => w.name), next.same], [['Toll Way', 'A St', 'B St', 'Newer St'], false]);
  // changed in a way that does not show here: other tags, or a place that lies on the line anyway
  n = hear(tile, told(4, [way(5, { name: 'A St' }, [[0, 0], [50, 0.05], [100, 0]]), old[1]]));
  assert.deepStrictEqual([n.same, n.whole, sorted(n.tile)], [true, false, sorted(tile)]);
  // no road any more, but still there
  n = hear(tile, told(4, [way(5, { area: 'yes' })]));
  assert.deepStrictEqual([n.same, n.whole, sorted(n.tile).map(w => w.id)], [false, false, [2, 9]]);
});

test('what is gone cannot be told from the news: then the whole square is needed', () => {
  const old = [way(5), way(9), way(2), way(7, { area: 'yes' })], tile = again(osm.slim(whole(old, T1), NEAR, 7));
  const need = (total, list) => { const n = hear(tile, told(total, list)); assert.strictEqual(n.whole && n.tile, null, total + ' of ' + list.length); };
  need(3, []); need(5, []);
  need(4, [way(12)]);                 // one gone, one more
  need(3, [way(5)]);
  need(4, [way(7, { area: 'yes' })]); // one that is left out here looks like one more
});

test('news from a server that is behind, or no news at all, are refused', () => {
  const tile = again(osm.slim(whole([way(5)], T1), NEAR, 7)), bad = (body, why) => refused(() => hear(tile, Buffer.from(body)), why, String(body).slice(0, 60));
  bad(told(1, [], '2026-03-01T05:59:59Z'), 'older than what is saved');
  assert.strictEqual(hear(tile, told(1, [], T1)).tile, null, 'the same time is good');
  bad(told(1, [], ''), 'not a map answer'); bad(told('x', []), 'not a map answer');
  bad(JSON.stringify(whole([], T2)), 'not a map answer'); bad(JSON.stringify(whole([way(5)], T2)), 'not a map answer'); bad(JSON.stringify(whole([null], T2)), 'not a map answer');
  ['', '[]', 'null', '<html>', '{}', '{"elements":5}'].forEach(t => bad(t, 'not a map answer'));
  bad(JSON.stringify(Object.assign(whole([], T2), { remark: TIMED_OUT })), 'not finished');
  // odd things among the changed roads are left out as they are from a whole square; then the numbers do not add up
  assert.strictEqual(hear(tile, told(1, [null, 5, {}, { type: 'w', id: 77 }])).whole, true);
  refused(() => hear(Object.assign({}, tile, { size: 'x' }), told(1, [way(5)])), 'not a saved square');
});

test('what is kept of a road', () => {
  const list = osm.ROADS.map((highway, i) => way(i + 1, {
    highway, name: 'Road ' + i, ref: i === 0 ? 'I 90;I 94' : '', lanes: String(i % 5 + 1),
  }));
  const got = roads(list.concat([way(90, { highway: 'footway' }), way(91, { highway: 'service' }), way(92, { area: 'yes' }),
    way(93, { highway: 'constructor' })]));
  assert.strictEqual(got.length, osm.ROADS.length);
  got.forEach((w, i) => {
    const ref = i === 0 ? 'I 90;I 94' : '';
    assert.deepStrictEqual([w.id, w.rank, w.lanes, w.name, w.ref, w.pts.length], [i + 1, i, i % 5 + 1, 'Road ' + i, ref, 2]);
  });
  assert.deepStrictEqual(Object.keys(got[0]), ['id', 'rank', 'lanes', 'name', 'ref', 'oneway', 'round', 'pts']);
  const lanes = [['3', 3], [' 4 ', 4], [5, 5], ['12', 12], ['13', 0], ['', 0], ['0', 0], ['-2', 0], ['2;3', 0], ['2.5', 0],
    ['two', 0], [null, 0], [undefined, 0], [{}, 0]];
  lanes.forEach(one => assert.strictEqual(roads([way(1, { lanes: one[0] })])[0].lanes, one[1], String(one[0])));
  const tile = osm.open(osm.slim({ elements: [] }, WIDE, 20812));
  assert.deepStrictEqual(tile, { key: WIDE, day: 20812, ways: [] });
});

test('one way as drawn, against it, or both ways', () => {
  const said = [['yes', 1], ['true', 1], ['1', 1], ['-1', -1], ['reverse', -1], ['no', 0], ['false', 0], ['0', 0],
    ['alternating', 0], ['reversible', 0], ['', 0], [undefined, 0], [null, 0]];
  for (const highway of ['motorway', 'primary', 'motorway_link']) {
    for (const junction of ['', 'roundabout', 'circular', 'jughandle']) {
      for (const one of said) {
        const w = roads([way(1, { highway, junction, oneway: one[0] })])[0];
        const round = junction === 'roundabout' || junction === 'circular';
        // Where nothing is said, a motorway and a roundabout are one way. Where it says no, they are not.
        const want = !one[0] && (highway === 'motorway' || round) ? 1 : one[1];
        assert.deepStrictEqual([w.oneway, w.round], [want, round], [highway, junction, one[0]].join(' '));
      }
    }
  }
});

test('names are saved once, tidy and not longer than 80 characters', () => {
  const long = 'Very Long Name '.repeat(9), short = long.slice(0, 80).trim(), edge = 'x'.repeat(79);
  const odd = 'Stra\u00dfe des 17. Juni "K\u00f6nig" \\ \u6771\u4eac', list = [];
  for (let i = 0; i < 300; i++) list.push(way(i + 1, { name: 'Same Street', ref: i % 2 ? 'US 5' : 'Same Street' }));
  // A character that takes two would be cut in half at 80.
  for (const name of [long, edge + '\ud83d\ude97 and more', odd, ' Two\n\u0007 \t parts  ', 5, { a: 1 }, '   ']) list.push(way(400, { name }));
  list.push(way(401, { name: '__proto__', ref: 'constructor' }));
  const tile = osm.slim({ elements: list }, NEAR, 1), got = osm.open(again(tile)).ways;
  assert.deepStrictEqual(tile.names, ['', 'Same Street', 'US 5', short, edge, odd, 'Two parts', '__proto__', 'constructor']);
  assert.ok(got.slice(0, 300).every((w, i) => w.name === 'Same Street' && w.ref === (i % 2 ? 'US 5' : 'Same Street')));
  assert.deepStrictEqual(got.slice(300).map(w => w.name), [short, edge, odd, 'Two parts', '', '', '', '__proto__']);
  assert.strictEqual(got[got.length - 1].ref, 'constructor');
});

test('a big square takes the main roads only', () => {
  const got = roads(osm.ROADS.map((highway, i) => way(i + 1, { highway })), WIDE).map(w => w.rank);
  assert.deepStrictEqual(got, osm.TIERS.w.ranks);
  assert.deepStrictEqual(got.map(r => osm.ROADS[r]).join(),
    'motorway,trunk,primary,secondary,motorway_link,trunk_link,primary_link,secondary_link');
  assert.strictEqual(osm.TIERS.n.ranks.length, 13);
});

test('both forms of a server\'s answer give the same roads', () => {
  const lean = [way(1, { highway: 'motorway', lanes: '3', oneway: 'yes', ref: 'A 1' }, [[0, -4000], [0, 4000]]),
    way(2, { name: 'Ring' }, [[0, 0], [90, 0], [90, 90], [0, 0]])];
  const plain = lean.map(e => ({
    type: 'way', id: e.id, bounds: {}, nodes: [1, 2], tags: again(e.tags),
    geometry: e.geometry.coordinates.map(p => ({ lat: p[1], lon: p[0] })),
  }));
  // A closed road comes as a ring in the lean form.
  lean[1].geometry = { type: 'Polygon', coordinates: [lean[1].geometry.coordinates] };
  assert.deepStrictEqual(osm.slim({ elements: lean }, NEAR, 1), osm.slim({ elements: plain }, NEAR, 1));
  assert.strictEqual(roads(plain).length, 2);
});

test('a line keeps its ends and its shape with fewer places', () => {
  const flat = geo.flat(HOME), shapes = [];
  for (let n = 0; n < 60; n++) {
    const pts = [[n * 5, 0]];
    for (let i = 1; i < 60; i++) {
      const turn = Math.sin(i * (n + 1) * 0.013) * 2 + Math.cos(n + i * 0.3) * (n % 5) * 0.4, step = 0.5 + (i * n) % 17;
      pts.push([pts[i - 1][0] + Math.cos(turn) * step, pts[i - 1][1] + Math.sin(turn) * step]);
    }
    shapes.push(pts);
  }
  assert.ok(osm.SLACK <= 0.3, 'less than a pixel at the closest view');
  let after = 0;
  roads(shapes.map((pts, i) => way(i + 1, {}, pts))).forEach((w, i) => {
    const pts = w.pts.map(flat);
    assert.ok(same(w.pts[0], at(shapes[i][0])) && same(w.pts[w.pts.length - 1], at(shapes[i][59])), 'both ends stay');
    // the slack, and what a millionth of a degree is
    shapes[i].forEach(p => assert.ok(off(p, pts) <= osm.SLACK + 0.12, off(p, pts) + ' m off'));
    after += pts.length;
  });
  assert.ok(after < 60 * 60, after + ' places');
  const count = (pts) => { const got = roads([way(1, {}, pts)]); return got.length ? got[0].pts.length : 0; };
  const straight = [], huge = [], ring = [];
  for (let i = 0; i <= 200; i++) straight.push([i * 10, i * 5]);
  assert.strictEqual(count(straight), 2);
  assert.strictEqual(count([[0, 0], [50, 0], [50, 50]]), 3, 'a corner stays');
  assert.strictEqual(count([[0, 0], [80, 0], [0, 0]]), 3, 'there and back');
  for (const none of [[[0, 0], [0, 0]], [[0, 0], [0.05, 0], [0, 0]], [[0, 0]], []]) assert.strictEqual(count(none), 0);
  for (let i = 0; i <= 36; i++) ring.push([Math.cos(i * Math.PI / 18) * 20, Math.sin(i * Math.PI / 18) * 20]);
  const round = roads([way(1, { junction: 'roundabout' }, ring)])[0].pts;
  assert.ok(round.length > 8 && same(round[0], round[round.length - 1]), 'a ring stays closed and round');
  // Many thousand places on one road: no trouble for the way they are thinned out.
  for (let i = 0; i < 20000; i++) huge.push([i, i % 2 * 5]);
  assert.strictEqual(count(huge), 20000);
});

test('large numbers and places at the edge of the globe stay exact', () => {
  const ids = [5, 2147483649, 13500000001, 7, 3999999999999999, 8], none = [9007199254740991, 0, -4, '12', 1.5, undefined];
  const list = ids.concat(none).map(id => way(id, {}));
  assert.deepStrictEqual(roads(list).map(w => w.id), ids.concat(none.map(() => 0)));
  // Each in a square of its own: roads of another part of the globe are none of it.
  const far = [[[179.999999, 0.000001], [179.98, -0.000001]], [[-180, 0.000001], [-179.999999, 0.02]], [[20.000001, 90], [20.01, 89.999999]],
    [[20.01, -89.999999], [20.02, -90]], [[0, 0], [0.000001, 0]], [[-87.6609401, 41.9009505], [-87.659541, 41.8978859]]];
  far.forEach((pts, i) => {
    const got = roads([drawn(i + 50, { highway: 'primary' }, line(pts))], osm.keyOf(i % 2 ? 'w' : 'n', pts[1]));
    assert.strictEqual(got.length, 1, String(pts));
    const w = got[0];
    assert.ok(w.pts.length === 2 && same(w.pts[0], pts[0]) && same(w.pts[1], pts[1]), JSON.stringify(w.pts));
  });
  // The saved text needs no escapes, so that nothing is added to it.
  const tile = osm.slim({ elements: list.concat(way(9, {}, [[0, 0], [120000, 90000], [-100000, -150000]])) }, NEAR, 1);
  for (const c of COLUMNS) assert.ok(/^[#-[\]-c]+$/.test(tile[c]) && JSON.stringify(tile[c]) === '"' + tile[c] + '"', c);
});

test('a place far from the square is an error of the server: it is skipped, the road stays', () => {
  const c = osm.boxOf(NEAR), lat = (c[0] + c[2]) / 2, lon = (c[1] + c[3]) / 2;
  const shifted = (e, n) => { const w = way(1, { name: 'Long' }, [[0, 0], [100, 60], [30, 100]]); w.geometry.coordinates.splice(1, 0, [lon + e, lat + n]); return w; };
  const points = w => (roads([w])[0] || { pts: [] }).pts.length;
  assert.deepStrictEqual([[1.99, 0], [-1.99, 0], [0, 1.99], [0, -1.99]].map(p => points(shifted(...p))), [4, 4, 4, 4], 'a long road may leave its square');
  assert.deepStrictEqual([[2.01, 0], [-2.01, 0], [0, 2.01], [0, -2.01], [150, 30]].map(p => points(shifted(...p))), [3, 3, 3, 3, 3]);
  // Of a road that is there with one place only, or not at all, nothing can be drawn.
  const other = drawn(2, { name: 'Other' }, line([[lon, lat], [lon + 5, lat]])), none = drawn(3, { name: 'None' }, line([[lon + 5, lat], [lon + 6, lat]]));
  assert.deepStrictEqual(roads([other, none, way(4, { name: 'Good' })]).map(w => w.name), ['Good']);
  // Next to the date line a road that goes on over it ends there, instead of running once round the globe.
  const over = roads([drawn(5, {}, line([[179.98, 10.01], [179.999, 10.01], [-179.999, 10.01], [-179.98, 10.01]]))], osm.keyOf('n', [179.98, 10.01]))[0];
  assert.deepStrictEqual(over.pts.map(p => p[0] > 0), [true, true]);
});

test('odd things in an answer are left out, and what is no answer is refused', () => {
  const shapes = [null, undefined, {}, 'x', { type: 'LineString' }, { type: 'Point', coordinates: [1, 2] }, line('x'),
    { type: 'Polygon', coordinates: 5 }, { type: 'Polygon', coordinates: [] },
    line([null, 5, ['x', 1], [1], [NaN, 2], [181, 1], [1, 91]]), [null, {}, { lat: 'a', lon: 2 }]];
  const odd = [null, 5, 'x', [], {}, { type: 'node', id: 5 }, { type: 'w', id: 1 }, { type: 'w', id: 1, tags: 'primary' },
    { type: 'relation', tags: EMPTY }].concat(shapes.map(s => drawn(2, {}, s)));
  assert.deepStrictEqual(roads(odd.concat(way(1, { name: 'Good' }))).map(w => w.name), ['Good']);
  // A place that is none is skipped, the road stays.
  const gap = way(3, {}, [[0, 0], [10, 0], [10, 10]]);
  gap.geometry.coordinates.splice(1, 0, null, [500, 500]);
  assert.strictEqual(roads([gap])[0].pts.length, 3);
  for (const reply of [undefined, null, 0, 'text', [], {}, { elements: null }, { elements: {} }, { elements: 'x' }]) {
    refused(() => osm.slim(reply, NEAR, 1), 'not a map answer');
  }
  for (const remark of [TIMED_OUT, 'runtime error: Query run out of memory using about 129 MB of RAM.']) {
    refused(() => osm.slim({ elements: [way(1, {})], remark }, NEAR, 1), 'not finished');
  }
  assert.strictEqual(osm.open(osm.slim({ elements: [way(1, {})], remark: 'a note' }, NEAR, 1)).ways.length, 1);
});

test('a saved square that is damaged is not opened', () => {
  const tile = osm.slim({ elements: [way(1, { name: 'A' }), way(2, { ref: 'B' }, [[0, 0], [40, 40], [90, 0]])] }, NEAR, 9);
  assert.strictEqual(osm.open(tile).ways.length, 2);
  for (const bad of [undefined, null, 0, '', 'x', [], {}, 5]) assert.strictEqual(osm.open(bad), null);
  const change = (k, v) => osm.open(Object.assign({}, tile, { [k]: v }));
  for (const c of COLUMNS) {
    const t = tile[c];
    for (const v of [undefined, null, 5, [], '', t + '#', t.slice(0, -1), t + t, 'z'.repeat(500)]) assert.strictEqual(change(c, v), null, c + ' ' + v);
  }
  // Roads of 1 and 4 places instead of 2 and 3, of 0 and 5, of -1 and 6.
  assert.strictEqual(tile.size, '\')');
  for (const size of ['%+', '#-', '$/']) assert.strictEqual(change('size', size), null);
  assert.strictEqual(change('v', 2), null);
  assert.strictEqual(change('key', 'n_1'), null);
  assert.strictEqual(change('names', 'x'), null);
  assert.deepStrictEqual(change('names', []).ways.map(w => w.name + w.ref), ['', ''], 'a missing name is none');
});

test('an answer read in parts gives the same as one read at once', () => {
  // Texts that look like the end of a road do not end one.
  const names = ['Plain Street', '},{', '\n},\n{\n', '"elements": [', 'K\u00f6nigsweg \ud83d\ude97', ''], list = [];
  for (let i = 0; i < 1500; i++) {
    const name = names[i % 6] + (i % 7 ? '' : i);
    list.push(way(i + 1, { highway: osm.ROADS[i % 13], name, ref: 'R ' + i % 40 }, [[i, 0], [i + 9, 50 + i % 31], [i, 90]]));
  }
  const whole = osm.slim({ elements: list }, NEAR, 7), text = written(list), parts = readIn(text);
  assert.deepStrictEqual(parts.tile, whole);
  assert.ok(text.length > 400000 && parts.steps > text.length / 70000 && parts.steps < 12, parts.steps + ' steps for ' + text.length);
  assert.deepStrictEqual(readIn(written(list), WIDE).tile, osm.slim({ elements: list }, WIDE, 7));
  assert.deepStrictEqual(readIn(written([])), { tile: osm.slim({ elements: [] }, NEAR, 7), steps: 1 }, 'the sea');
  assert.deepStrictEqual(readIn(JSON.stringify({ elements: list })), { tile: whole, steps: 1 }, 'without line ends: at once');
  assert.deepStrictEqual(readIn(JSON.stringify({ elements: list }, null, 2)).tile, whole, 'written another way');
  // The other form of answer may have such ends inside a road as well.
  const place = p => '{\n"lat":' + p[1] + ',"lon":' + p[0] + '\n}';
  const plain = e => '{\n"type":"way","id":' + e.id + ',"tags":' + JSON.stringify(e.tags) + ',"geometry":[\n' +
    e.geometry.coordinates.map(place).join(',\n') + ']\n}';
  const inside = list.map(plain).join(',\n') + ']}';
  assert.deepStrictEqual(readIn('{"elements": [\n' + inside).tile, whole);
  // The first parts can be read, a later one cannot: no road is in it twice.
  const mixed = text.slice(0, text.lastIndexOf('\n}\n\n  ]')) + '\n},\n' + inside;
  assert.deepStrictEqual(readIn(mixed).tile, osm.slim({ elements: list.concat(list) }, NEAR, 7));
});

test('read in parts, what is no answer is refused as well', () => {
  const list = [];
  for (let i = 0; i < 1500; i++) list.push(way(i + 1, { name: 'Street ' + i }));
  const text = written(list), bad = (t, why) => refused(() => readIn(t), why || 'not a map answer', String(t).slice(0, 40));
  // The server says at the very end that it did not finish.
  bad(written(list, TIMED_OUT), 'not finished');
  assert.strictEqual(osm.open(readIn(written(list, 'a note')).tile).ways.length, 1500);
  for (const n of [text.length - 5, 300000, 100]) bad(text.slice(0, n));
  bad(text + 'x');
  bad(text.replace('"id": 1400,', '"id": 14 00,'));
  bad(zlib.gzipSync(Buffer.from(text)));
  ['', '{', '<html>busy</html>', 'The server is currently overloaded. Please try again later.'].forEach(t => bad(t));
  for (const t of ['[]', 'null', '5', '{}', '{"elements":5}', '{"elements":{}}', '{"elements":null}']) bad(t);
});

test('a real city becomes small', { skip: !fs.existsSync(path.join(saved, 'n_837_-1754.json')) }, () => {
  for (const one of [['n_837_-1754', 40000, 2000], ['w_209_-439', 160000, 8000]]) {
    const file = path.join(saved, one[0] + '.json');
    if (!fs.existsSync(file)) continue;
    const raw = fs.readFileSync(file), reply = JSON.parse(raw.toString('utf8')), tile = osm.slim(reply, one[0], 1);
    assert.strictEqual(readIn(raw, one[0]).tile.steps, tile.steps);
    const text = JSON.stringify(tile), packed = zlib.gzipSync(Buffer.from(text), { level: 9 }).length;
    const ways = osm.open(JSON.parse(text)).ways, byId = new Map(ways.map(w => [w.id, w]));
    assert.ok(packed < one[1], packed + ' bytes from ' + raw.length);
    assert.ok(ways.length > one[2] && ways.length <= reply.elements.length && byId.size === ways.length);
    // Every road is still there, with its number, its name and both its ends.
    reply.elements.forEach((e) => {
      const w = byId.get(e.id), c = e.geometry.coordinates;
      if (!w) return;
      assert.deepStrictEqual([w.name, w.ref, osm.ROADS[w.rank]], [e.tags.name, e.tags.ref, e.tags.highway]);
      if (e.tags.oneway === 'yes') assert.strictEqual(w.oneway, 1);
      if (e.geometry.type !== 'LineString') return;
      assert.ok(same(w.pts[0], c[0]) && same(w.pts[w.pts.length - 1], c[c.length - 1]));
    });
    assert.ok(ways.some(w => w.rank === 0 && w.oneway === 1 && /^I \d+/.test(w.ref)));
    // A hundred roads with other names, ten moved and one more: taken in, it is what the whole square would be.
    const now = reply.elements.map((e, i) => (i % 40 ? e : Object.assign({}, e, i % 400 ? { tags: Object.assign({}, e.tags, { name: 'Name ' + i }) }
      : { geometry: line(e.geometry.type === 'LineString' ? e.geometry.coordinates.map(c => [c[0] + 1e-4, c[1]]) : []) })));
    const list = now.filter((e, i) => i % 40 === 0).concat(Object.assign({}, reply.elements[3], { id: 3e10 }));
    const news = hear(Object.assign(JSON.parse(text), { base: T1 }), told(now.length + 1, list));
    assert.deepStrictEqual([news.same, news.whole], [false, false]);
    assert.deepStrictEqual(sorted(news.tile), sorted(osm.slim(whole(now.concat(list.slice(-1)), T2), one[0], 1)));
  }
});
