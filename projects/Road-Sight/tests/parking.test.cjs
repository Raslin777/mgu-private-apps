'use strict';
// 0.9.8: car parks from the downloaded map. A layer of its own: asked for a square at a time and only near the car,
// kept beside the squares' roads, laid out round the car and drawn where the car is in one. The data is invented
// throughout, and no test reaches the network: every question to the server is answered by the test itself.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const osm = require('../apps/road_sight/osm');
const mm = require('../apps/road_sight/mapmatch');
const lots = require('../apps/road_sight/lots');
const { Store, RESERVE } = require('../apps/road_sight/mapstore');
const { Maps, LOT_AROUND } = require('../apps/road_sight/maps');
const drive = require('../apps/road_sight/drive');
const scene = require('../apps/road_sight/scene');
const view = require('../apps/road_sight/view');
const { Steady } = require('../apps/road_sight/steady');
const { stubCanvas } = require('../tools/stub-canvas.cjs');
const texts = cv => cv.texts.map(t => t.text);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'road-sight-parking-'));
// an invented place: squares of 0.05 degrees, the car in square 200_400. Everything is set out in metres east and
// north of the car.
const KEY = '200_400', LAT = 10.02, LON = 20.02, K = Math.cos(LAT * Math.PI / 180), DAY = 20500;
const at = (east, north) => ({ lat: LAT + north / mm.NORTH, lon: LON + east / (mm.EAST * K) });
const car = (east, north, heading, stamp) => Object.assign(at(east, north), { at: stamp || 1 }, heading === undefined ? {} : { heading: heading });
const HERE = car(0, 0, 0);
const ring = pts => pts.concat([pts[0]]).map(p => at(p[0], p[1]));
const way = (id, tags, geometry) => ({ type: 'way', id: id, tags: tags, geometry: geometry });
// a car park of 100 m by 60 m with the car 10 m inside its west edge, one aisle along its middle; a small one 60 m
// east of it; and one in two parts 500 m off
const LOT = [[-10, -30], [90, -30], [90, 30], [-10, 30]], SMALL = [[150, -15], [180, -15], [180, 15], [150, 15]];
const OUTER = [[500, 500], [540, 500], [540, 540], [500, 540]], HOLE = [[510, 510], [520, 510], [520, 520], [510, 520]];
const reply = () => ({ elements: [
    way(1, { amenity: 'parking', parking: 'multi-storey', access: 'customers', capacity: '240', fee: 'yes', name: 'Invented Garage', operator: 'Nobody' }, ring(LOT)),
    way(2, { amenity: 'parking' }, ring(SMALL)),
    way(3, { amenity: 'parking', parking: 'street_side', capacity: '6' }, ring([[0, 40], [30, 40], [30, 43], [0, 43]])),   // along a street
    way(4, { amenity: 'parking', parking: 'surface' }, LOT.map(p => at(p[0], p[1] + 200))),                                  // does not come back to where it began
    way(5, { highway: 'service', service: 'parking_aisle', oneway: 'yes' }, [at(-5, 0), at(40, 0), at(85, 0)]),
    way(6, { highway: 'service', service: 'driveway' }, [at(0, 0), at(0, 50)]),
    way(7, { highway: 'service', service: 'parking_aisle' }, [at(3, 3)]),                                                    // one place: no line
    { type: 'node', id: 8, lat: LAT, lon: LON, tags: { amenity: 'parking_entrance' } },
    { type: 'relation', id: 9, tags: { amenity: 'parking', fee: 'no', capacity: '12' }, members: [
        { type: 'way', role: 'outer', geometry: ring(OUTER) }, { type: 'way', role: 'inner', geometry: ring(HOLE) }, { type: 'node', role: '', lat: 1, lon: 2 }] },
    null, 7, { type: 'way', id: 10 }] });
const roads = key => osm.slim({ elements: [] }, key, DAY);

test('the question for a square\'s car parks names the square\'s box and nothing within it', () => {
    const q = osm.lotQuery(KEY), box = osm.boxOf(KEY).join(',');
    assert.equal(q.split('(' + box + ')').length - 1, 3, 'outlines, outlines in several parts and aisles: each within the square');
    assert.match(q, /^\[out:json\]\[timeout:25\];/); assert.match(q, /out tags geom qt;$/);
    assert.ok(q.indexOf('"amenity"="parking"') > 0 && q.indexOf('"service"="parking_aisle"') > 0);
    assert.ok(!/parking_space|driveway|10\.02|20\.02/.test(q), 'no single spaces, no driveways, and no place within the square');
});

test('a server answer made slim: outlines and aisles kept to about a metre with what the map says of each, and the rest left out', () => {
    const slim = osm.lotSlim(reply(), KEY, DAY), text = JSON.stringify(slim);
    assert.deepEqual([slim.v, slim.key, slim.day, slim.lots.length, slim.aisles.length], [1, KEY, DAY, 3, 1]);
    assert.deepEqual(Object.keys(slim.lots[0]).sort(), ['a', 'c', 'f', 'k', 'p']);
    assert.deepEqual([slim.lots[0].k, slim.lots[0].a, slim.lots[0].c, slim.lots[0].f], [osm.PARKS.indexOf('multi-storey'), 2, 240, 1]);
    assert.deepEqual(Object.keys(slim.lots[1]), ['p'], 'nothing said of it: only its outline');
    assert.deepEqual([slim.lots[2].c, slim.lots[2].f, slim.lots[2].k], [12, 2, undefined], 'the outer outline of one mapped in parts');
    assert.deepEqual([slim.aisles[0].o, slim.aisles[0].p.length], [1, 6]);
    assert.ok(!/Invented|Nobody|street_side|driveway|entrance/.test(text), 'no names, no operators, and none of what was not asked for');
    // whole numbers: the first place whole, every further one as its step from the one before
    slim.lots.concat(slim.aisles).forEach(l => {
        assert.ok(l.p.every(Number.isInteger));
        assert.ok(Math.abs(l.p[0] - LAT * 1e5) < 1000 && Math.abs(l.p[1] - LON * 1e5) < 1000);
        assert.ok(l.p.slice(2).every(v => Math.abs(v) < 200), 'steps, not places');
    });
    assert.equal(slim.lots[0].p.length, 8, 'an outline is kept without the place it ends on again');
    // opened again: within about a metre of what the server sent
    const open = osm.lotOpen(JSON.parse(text)), near = (pt, want) => { const w = at(want[0], want[1]); return Math.abs(pt[0] - w.lon) * mm.EAST * K < 1.2 && Math.abs(pt[1] - w.lat) * mm.NORTH < 1.2; };
    assert.deepEqual([open.key, open.day, open.lots.length, open.aisles.length], [KEY, DAY, 3, 1]);
    assert.deepEqual([open.lots[0].kind, open.lots[0].access, open.lots[0].spaces, open.lots[0].fee], ['multi-storey', 'customers', 240, 'yes']);
    assert.deepEqual([open.lots[1].kind, open.lots[1].access, open.lots[1].spaces, open.lots[1].fee], ['', '', 0, '']);
    assert.deepEqual([open.lots[2].spaces, open.lots[2].fee], [12, 'no']);
    assert.ok(open.lots[0].pts.length === 4 && open.lots[0].pts.every((p, i) => near(p, LOT[i])));
    assert.ok(open.lots[2].pts.every((p, i) => near(p, OUTER[i])), 'the outer part, not the hole');
    assert.deepEqual([open.aisles[0].one, open.aisles[0].pts.length], [1, 3]); assert.ok(near(open.aisles[0].pts[2], [85, 0]));
    // an outline of more corners than are kept is left out; what is no answer is refused; what is no such square opens as nothing
    const round = []; for (let i = 0; i < 450; i++) round.push([200 * Math.cos(i * Math.PI / 225), 200 * Math.sin(i * Math.PI / 225)]);
    assert.equal(osm.lotSlim({ elements: [way(1, { amenity: 'parking' }, ring(round))] }, KEY, DAY).lots.length, 0);
    [null, {}, { elements: 5 }, 'text'].forEach(bad => assert.throws(() => osm.lotSlim(bad, KEY, DAY), /not a map answer/));
    [null, { v: 2, lots: [], aisles: [] }, { v: 1, lots: [] }, roads(KEY)].forEach(bad => assert.equal(osm.lotOpen(bad), null));
    assert.deepEqual(osm.lotOpen({ v: 1, key: KEY, day: DAY, lots: [{ p: [1, 2, 3] }, { p: 'x' }, null, { p: [1, 2, 3, 4] }], aisles: [{ p: [1] }, null] }), { key: KEY, day: DAY, lots: [], aisles: [] });
});

test('a square\'s car parks are a file of their own beside its roads: counted with them, and removed with them', () => {
    const dir = tmp(), map = path.join(dir, 'map'), store = new Store(dir), size = name => fs.statSync(path.join(map, name)).size;
    assert.equal(store.saveLots(KEY, osm.lotSlim(reply(), KEY, DAY)), '');
    assert.deepEqual([store.has(KEY), store.hasLots(KEY), store.count(), store.lotCount()], [false, true, 0, 1]);
    assert.deepEqual(fs.readdirSync(map), [KEY + '.p.json.gz']);
    assert.equal(store.save(KEY, roads(KEY)), ''); assert.equal(store.save('201_400', roads('201_400')), '');
    assert.deepEqual(fs.readdirSync(map).sort(), ['200_400.json.gz', '200_400.p.json.gz', '201_400.json.gz']);
    assert.equal(store.lotSize(), size(KEY + '.p.json.gz'));
    assert.equal(store.size(), size(KEY + '.p.json.gz') + size(KEY + '.json.gz') + size('201_400.json.gz'), 'roads and car parks together');
    assert.equal(store.loadLots(KEY).lots.length, 3); assert.equal(store.loadLots('201_400'), null); assert.ok(store.load(KEY));
    // an app that starts finds both, and takes away what an app that was stopped left half written
    fs.writeFileSync(path.join(map, '300_300.json.gz.tmp'), 'half'); fs.writeFileSync(path.join(map, '300_300.p.json.gz.tmp'), 'half'); fs.writeFileSync(path.join(map, 'notes.txt'), 'kept');
    const again = new Store(dir);
    assert.deepEqual([again.count(), again.lotCount(), again.size(), again.has('300_300')], [2, 1, store.size(), false]);
    assert.deepEqual(fs.readdirSync(map).sort(), ['200_400.json.gz', '200_400.p.json.gz', '201_400.json.gz', 'notes.txt']);
    assert.equal(again.loadLots(KEY).aisles.length, 1);
    again.drop(KEY);
    assert.deepEqual([again.has(KEY), again.hasLots(KEY), again.count(), again.lotCount(), again.lotSize(), again.size()], [false, false, 1, 0, 0, size('201_400.json.gz')]);
    assert.equal(again.saveLots('201_400', osm.lotSlim(reply(), '201_400', DAY)), ''); assert.equal(again.clear(), 1);
    assert.deepEqual(fs.readdirSync(map), ['notes.txt']); assert.deepEqual([again.count(), again.lotCount(), again.size()], [0, 0, 0]);
});

/* ---------- laid out round the car ---------- */
test('an outline cut into triangles: all of it and no more, whichever way round it was drawn', () => {
    const area = (pts, tris) => tris.reduce((sum, t) => { const a = pts[t[0]], b = pts[t[1]], c = pts[t[2]]; return sum + Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2; }, 0);
    const square = [[0, 0], [10, 0], [10, 10], [0, 10]], ell = [[0, 0], [20, 0], [20, 10], [10, 10], [10, 30], [0, 30]];
    assert.equal(lots.ears(square).length, 2); assert.equal(area(square, lots.ears(square)), 100);
    assert.equal(lots.ears(ell).length, 4); assert.equal(area(ell, lots.ears(ell)), 400);
    const back = ell.slice().reverse();
    assert.equal(lots.ears(back).length, 4); assert.equal(area(back, lots.ears(back)), 400);
    // every triangle lies inside the outline: its middle does
    lots.ears(ell).forEach(t => assert.ok(lots.inside([(ell[t[0]][0] + ell[t[1]][0] + ell[t[2]][0]) / 3, (ell[t[0]][1] + ell[t[1]][1] + ell[t[2]][1]) / 3], ell)));
    assert.deepEqual(lots.ears([[0, 0], [1, 1]]), []);
    const long = []; for (let i = 0; i < 130; i++) long.push([50 * Math.cos(i * Math.PI / 65), 50 * Math.sin(i * Math.PI / 65)]);
    assert.deepEqual(lots.ears(long), [], 'one of very many corners is drawn as its edge only');
    assert.ok(lots.inside([5, 20], ell) && !lots.inside([15, 20], ell) && !lots.inside([-1, 5], ell));
    assert.equal(lots.gap([5, 5], [0, 0], [10, 0]), 5); assert.equal(lots.gap([13, 4], [0, 0], [10, 0]), 5); assert.equal(lots.gap([3, 4], [0, 0], [0, 0]), 5);
});

test('the car parks round the car in the car\'s own frame: the one it is in, and nothing of where that is', () => {
    const tile = osm.lotOpen(osm.lotSlim(reply(), KEY, DAY)), laid = lots.lay([tile, null, tile], [LON, LAT]);
    assert.deepEqual([laid.lots.length, laid.aisles.length], [3, 1], 'a car park that lies in two squares is there once');
    assert.ok(Math.abs(laid.lots[0].size - 6000) < 250 && Math.abs(laid.lots[0].box[0] + 10) < 1.2 && Math.abs(laid.lots[0].box[2] - 90) < 1.2, 'in metres');
    // pointing east, 10 m inside the west edge
    const east = lots.view(laid, [0, 0], 0);
    assert.deepEqual([east.on, east.inside, east.near], [true, { kind: 'multi-storey', access: 'customers', spaces: 240, fee: 'yes' }, { lots: 2, aisles: 1 }]);
    assert.deepEqual([east.lots.length, east.lots[0].mine, east.lots[1].mine, east.aisles.length, east.aisles[0].one], [2, true, false, 1, 1]);
    const xs = east.lots[0].pts.map(p => p[0]), ys = east.lots[0].pts.map(p => p[1]);
    assert.ok(Math.abs(Math.min.apply(null, xs) + 10) < 1.2 && Math.abs(Math.max.apply(null, xs) - 90) < 1.2 && Math.abs(Math.max.apply(null, ys) - 30) < 1.2, '90 m of it ahead, 10 m behind, 30 m to each side');
    assert.equal(east.lots[0].tris.length, 2);
    // pointing north: what was ahead is to the right, what was to the left is ahead
    const north = lots.view(laid, [0, 0], Math.PI / 2), nx = north.lots[0].pts.map(p => p[0]), ny = north.lots[0].pts.map(p => p[1]);
    assert.ok(Math.abs(Math.max.apply(null, nx) - 30) < 1.2 && Math.abs(Math.min.apply(null, ny) + 90) < 1.2 && Math.abs(Math.max.apply(null, ny) - 10) < 1.2);
    // no place in what goes to the picture: only metres round the car
    assert.ok(!/1002|2002|10\.0|20\.0/.test(JSON.stringify(east.lots.map(l => l.pts)).replace(/\.\d+/g, '')));
    // the direction the car points in not known: it is said that the car is in one, and nothing is laid out
    const blind = lots.view(laid, [0, 0], null);
    assert.deepEqual([blind.on, blind.inside.spaces, blind.lots, blind.aisles], [true, 240, [], []]);
    // beside the outline but on an aisle that leaves it; in none; and the smallest where one lies in another
    const hand = { lots: [{ kind: '', access: '', spaces: 0, fee: '', pts: [[0, 0], [100, 0], [100, 100], [0, 100]], box: [0, 0, 100, 100], size: 10000, tris: null },
        { kind: 'underground', access: 'permit', spaces: 20, fee: '', pts: [[40, 40], [60, 40], [60, 60], [40, 60]], box: [40, 40, 60, 60], size: 400, tris: null }],
    aisles: [{ one: 0, pts: [[50, 100], [50, 140]], box: [50, 100, 50, 140] }] };
    assert.deepEqual(lots.view(hand, [50, 50], 0).inside, { kind: 'underground', access: 'permit', spaces: 20, fee: '' });
    assert.equal(lots.view(hand, [50, 50], 0).lots.filter(l => l.mine).length, 1);
    const onAisle = lots.view(hand, [53, 120], 0);
    assert.deepEqual([onAisle.on, onAisle.inside, onAisle.lots.length], [true, null, 2]);
    assert.deepEqual([lots.view(hand, [57, 120], 0).on, lots.view(hand, [-20, 50], 0).on, lots.view(hand, [-20, 50], 0).near.lots, lots.view(hand, [900, 900], 0).near.lots], [false, false, 2, 0]);
    // in a few words
    assert.equal(lots.words(east.inside), 'Car park, multi-storey, 240 spaces, for customers, a fee');
    assert.equal(lots.words({ kind: 'surface', access: 'yes', spaces: 1, fee: 'no' }), 'Car park, 1 space');
    assert.equal(lots.words({ kind: '', access: 'private', spaces: 0, fee: '' }), 'Car park, private'); assert.equal(lots.words(null), '');
});

/* ---------- the map in the running app ---------- */
// The car stands in square 200_400. An answer takes two seconds to come, so that two questions could overlap.
function app(more) {
    const t = { clock: 86400000 * DAY + 3600000, tickNo: 0, settings: { mapOnline: true }, roads: [], parks: [], out: [], most: 0, fail: null, replyFor: () => ({ elements: [] }) };
    const ask = (list, key, done, make) => {
        list.push(key); t.out.push({ due: t.tickNo + 2, land: () => (t.fail ? done(t.fail) : done(null, make(), { wire: 9000, ms: 700 })) });
        t.most = Math.max(t.most, t.out.length);
        return { destroy() {} };
    };
    t.maps = new Maps(Object.assign({ dir: tmp(), get: k => t.settings[k], now: () => t.clock, uplink: () => 'uplink ready', allowance: 100 * 1048576,
        fetch: (key, day, opts, done) => ask(t.roads, key, done, () => osm.slim({ elements: [] }, key, day)),
        fetchBlock: () => { throw new Error('no block is asked for here'); },
        fetchLots: (key, day, opts, done) => { assert.ok(t.maps.store.has(key), 'a square\'s car parks only once its roads are here'); return ask(t.parks, key, done, () => osm.lotSlim(t.replyFor(key), key, day)); } }, more));
    t.run = (seconds, pos) => {
        for (let i = 0; i < seconds; i++) {
            t.clock += 1000; t.tickNo++; t.maps.tick(null, pos === undefined ? HERE : pos);
            const due = t.out.filter(o => o.due <= t.tickNo); t.out = t.out.filter(o => o.due > t.tickNo); due.forEach(o => o.land());
        }
    };
    t.st = pos => t.maps.status(null, pos === undefined ? HERE : pos);
    t.page = pos => { const cv = stubCanvas(); view.drawOsm(cv, t.st(pos), null, null); return texts(cv).join('\n'); };
    return t;
}
const mine = key => (key === KEY ? reply() : { elements: [] });

test('"Get map" fetches the car parks of the car\'s square and the ring round it: each once its roads are here, and never with another question out', () => {
    const t = app(); t.replyFor = mine;
    t.run(20); assert.deepEqual([t.roads.length, t.parks.length], [0, 0], 'nothing by itself');
    t.maps.press(null, HERE); t.run(4);
    assert.match(t.page(), /Fetching the map: \d+ of 12 squares\./);
    t.run(296);
    assert.equal(t.most, 1, 'one question at a time: the two downloads take turns');
    assert.equal(t.roads.length, 12);
    assert.deepEqual(t.parks.slice().sort(), osm.around(KEY, LOT_AROUND).sort(), 'the car\'s square and the eight round it, each once');
    const st = t.st();
    assert.deepEqual([st.squares, st.parks.on, st.parks.squares, st.parks.waiting, st.parks.down.state, st.parks.down.done, st.parks.down.failed], [12, true, 9, 0, 'idle', 9, 0]);
    assert.ok(st.parks.bytes > 0 && st.bytes > st.parks.bytes);
    const page = t.page();
    assert.match(page, /12 squares, \d+ KB of the 64 MB the map may take {3}\| {3}car parks for 9 squares \(\d+ KB\)/);
    assert.ok(!/car parks: /.test(page), 'the Download row says nothing of car parks once they are here');
    assert.ok(!/\d{3}_\d{3}|\d{1,3}\.\d{4,}/.test(page), 'no square\'s name and no place on the page');
    // and the car park the car is in reaches the picture
    const seen = t.maps.lot(HERE, t.clock, 0);
    assert.deepEqual([seen.on, seen.inside.spaces, seen.lots.length, t.maps.lotWhy], [true, 240, 2, '']);
    // while they are fetched after the roads are all there, the page says so, and the button is "Stop"
    const u = app(); osm.around(KEY, 121).forEach(k => u.maps.store.save(k, roads(k)));
    u.maps.press(null, HERE);
    assert.equal(u.st().note, 'The roads round here are on the head unit already. The car parks of the nearest squares are fetched now.');
    u.run(2);
    assert.match(u.page(), /Fetching the car parks of the squares near the car\./); assert.match(u.page(), /car parks: asking the server for a square/);
    assert.equal(view.buttonNames('osm', u.st()).BTN_MORE, 'Stop');
    u.maps.press(null, HERE); u.run(30);
    assert.deepEqual([u.parks.length, u.st().parks.down.state, view.buttonNames('osm', u.st()).BTN_MORE], [1, 'stopped', 'Get map'], 'and "Stop" stops them');
    assert.equal(u.roads.length, 0);
});

test('car parks are not fetched with their setting off, nor without "Allow map downloads"', () => {
    const t = app(); t.settings.mapParking = false;
    t.maps.press(null, HERE); t.run(120);
    assert.deepEqual([t.roads.length, t.parks.length, t.st().parks.on], [12, 0, false]);
    assert.equal(t.maps.lot(HERE, t.clock, 0), null); assert.equal(t.maps.lotWhy, 'switched off in the settings');
    assert.match(t.page(), /car parks are not fetched \(a setting\)/);
    // switched on: nothing by itself (fetching by itself is off); the next press fetches them
    t.settings.mapParking = true; t.run(30); assert.equal(t.parks.length, 0);
    t.maps.press(null, HERE); t.run(200); assert.equal(t.parks.length, 9);
    const u = app(); u.settings.mapOnline = false; u.maps.press(null, HERE); u.run(60);
    assert.deepEqual([u.roads.length, u.parks.length], [0, 0]); assert.match(u.st().note, /^Map downloads are switched off\./);
    // switched off while they are fetched: the question that is out is dropped, and no more follow
    const v = app(); osm.around(KEY, 121).forEach(k => v.maps.store.save(k, roads(k)));
    v.maps.press(null, HERE); v.run(2); assert.equal(v.parks.length, 1);
    v.settings.mapOnline = false; v.run(60);
    assert.deepEqual([v.parks.length, v.maps.store.lotCount(), v.st().parks.waiting], [1, 0, 0]);
});

test('with fetching by itself switched on, the car parks of the squares the car is in or beside come by themselves, each asked for once', () => {
    const t = app(); t.settings.mapFetch = true; t.replyFor = mine;
    t.run(60);
    assert.deepEqual([t.roads, t.parks], [[KEY], [KEY]]);
    // 170 m from the next square north: that one's too, once its roads are here; the app fetches no roads for it by itself
    const edge = car(0, (10.0485 - LAT) * mm.NORTH, 0, 2);
    t.run(30, edge); assert.deepEqual(t.parks, [KEY]);
    t.maps.store.save('201_400', roads('201_400')); t.run(30, edge);
    assert.deepEqual(t.parks, [KEY, '201_400']);
    t.run(120, edge); assert.equal(t.parks.length, 2);
    // the same with the map for 100 miles switched on; and with neither, nothing by itself
    const w = app(); w.maps.store.save(KEY, roads(KEY)); w.run(60); assert.equal(w.parks.length, 0);
    // a square whose car parks the server will not give is tried twice and then let be, until "Get map" is pressed
    const f = app(); f.settings.mapFetch = true; f.maps.store.save(KEY, roads(KEY)); f.fail = new Error('the server answered 400');
    f.run(180); assert.equal(f.parks.length, 2);
    assert.deepEqual([f.st().parks.down.failed, f.st().parks.waiting], [2, 0]);
    f.fail = null; f.maps.press(null, HERE); f.run(120);
    assert.ok(f.maps.store.hasLots(KEY)); assert.equal(f.parks.filter(k => k === KEY).length, 3);
});

test('the room for the map used up: the car parks stop there, are not asked for again until "Get map", and it is no failure', () => {
    // very many small car parks: more than fits in the 600 bytes the map may take here
    let seed = 7;
    const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const many = { elements: [] };
    for (let i = 0; i < 150; i++) { const e = rnd() * 2000 - 1000, n = rnd() * 2000 - 1000, w = 8 + rnd() * 30, h = 8 + rnd() * 30; many.elements.push(way(i, { amenity: 'parking' }, ring([[e, n], [e + w, n], [e + w, n + h], [e, n + h]]))); }
    const t = app({ allowance: RESERVE + 600 }); t.settings.mapFetch = true; t.replyFor = () => many;
    assert.equal(t.maps.room(), 600);
    assert.equal(t.maps.store.save(KEY, roads(KEY)), ''); t.maps.tick(null, HERE);
    t.run(90);
    const pk = t.st().parks;
    assert.deepEqual([t.parks.length, pk.squares, pk.down.state, pk.down.failed, pk.down.note, pk.waiting], [1, 0, 'stopped', 0, 'the room for the map is used up (0 MB)', 0]);
    assert.match(t.page(), /car parks: stopped, the room for the map is used up \(0 MB\)/);
    assert.equal(t.maps.store.has(KEY), true, 'the square\'s roads stay');
    // more room, and a press: fetched
    t.maps.allow = RESERVE + 8 * 1048576; t.maps.press(null, HERE); t.run(120);
    assert.ok(t.maps.store.hasLots(KEY)); assert.equal(t.parks.filter(k => k === KEY).length, 2);
    assert.ok(!/car parks: stopped/.test(t.page()));
});

test('the car park for the picture: why there is none, and the car\'s place carried on at its speed between two positions', () => {
    const t = app(), now = t.clock, why = (pos, speed, when) => { const v = t.maps.lot(pos, when === undefined ? now : when, speed || 0); return [v ? v.on : null, t.maps.lotWhy]; };
    assert.deepEqual(why(null), [null, 'the car\'s position is not known']);
    assert.deepEqual(why(HERE), [null, 'the square the car is in is not on the head unit']);
    t.maps.store.save(KEY, roads(KEY));
    assert.deepEqual(why(HERE), [null, 'the car parks of the square the car is in are not on the head unit']);
    t.maps.store.saveLots(KEY, osm.lotSlim(reply(), KEY, DAY));
    assert.deepEqual(why(HERE), [true, '']);
    assert.deepEqual(why(car(0, 0)), [true, 'the direction the car points in is not known yet (it is, once the car moves)']);
    assert.deepEqual(why(car(-100, 0, 0)), [false, 'the car is in no car park of the map']);
    assert.equal(t.maps.lot(car(-100, 0, 0), now, 0).near.lots, 1);
    // 5 m before the west edge and away from the aisle, driving east at 10 m/s: in it a second later, by the car's own speed
    const before = car(-15, 25, 0, 50);
    assert.deepEqual(why(before, 10, now), [false, 'the car is in no car park of the map']);
    assert.deepEqual(why(before, 10, now + 1000), [true, '']);
    assert.deepEqual(why(before, 10, now + 60000), [true, ''], 'carried on for two seconds at most: 20 m, not 600');
    assert.ok(Math.abs(Math.min.apply(null, t.maps.lot(before, now + 60000, 10).lots[0].pts.map(p => p[0])) + 15) < 1.5, 'the west edge 15 m behind: 20 m carried on from 5 m before it');
    assert.deepEqual(why(Object.assign({}, before, { at: 51 }), 10, now + 60000), [false, 'the car is in no car park of the map'], 'a new position is taken as it is');
    assert.deepEqual(why(before, null, now + 61000)[0], false, 'and without a speed nothing is carried on');
    // removing the map removes them
    t.maps.remove(); t.maps.remove();
    assert.deepEqual(why(HERE), [null, 'the square the car is in is not on the head unit']); assert.equal(t.st().parks.squares, 0);
});

/* ---------- drawn ---------- */
test('the car park in the drive view: ground and aisles as four-cornered shapes with whole numbers, a line of words, and a row in the small print', () => {
    const laid = lots.lay([osm.lotOpen(osm.lotSlim(reply(), KEY, DAY))], [LON, LAT]), seen = lots.view(laid, [0, 0], 0), cv = stubCanvas();
    drive.drawLot(cv, seen);   // the canvas refuses anything that is not a finite number or a colour
    assert.ok(cv.calls.length > 40 && cv.calls.every(c => c[0] === 'quad'), cv.calls.length + ' shapes');
    // nothing where the car is in none, where there is none, and for what lies wholly behind or far ahead
    const none = stubCanvas();
    drive.drawLot(none, null); drive.drawLot(none, lots.view(laid, [-200, 0], 0)); drive.drawLot(none, Object.assign({}, seen, { on: false }));
    drive.drawLot(none, { on: true, lots: [{ pts: [[-200, -10], [-150, -10], [-150, 10], [-200, 10]], tris: [[0, 1, 2], [0, 2, 3]], mine: false },
        { pts: [[300, -10], [350, -10], [350, 10], [300, 10]], tris: [[0, 1, 2], [0, 2, 3]], mine: false }], aisles: [{ pts: [[-90, 0], [-40, 0]], one: 0 }] });
    assert.equal(none.calls.length, 0);
    // an outline of too many corners to fill is drawn as its edge
    const edge = stubCanvas();
    drive.drawLot(edge, { on: true, lots: [{ pts: [[5, -10], [40, -10], [40, 10], [5, 10]], tris: [], mine: true }], aisles: [] });
    assert.ok(edge.calls.length >= 8 && edge.calls.every(c => c[0] === 'quad'));
    // a shape cut off at a distance ahead
    const tri = [[0, 0], [10, 0], [10, 10]];
    assert.deepEqual(drive.cutAt(tri, 5, true), [[5, 0], [10, 0], [10, 10], [5, 5]]);
    assert.deepEqual(drive.cutAt(tri, 5, false), [[0, 0], [5, 0], [5, 5]]);
    assert.deepEqual([drive.cutAt(tri, 20, true), drive.cutAt(tri, 20, false), drive.cutAt(tri, -1, true)], [[], tri, tri]);
    // the whole drive view with it: more shapes than without, and the words
    const steady = new Steady().update({ lanes: [], camera: [], bmw: null, warned: [], lead: null, light: null, nav: null, beside: null, laneWidth: null, stamps: { camera: 1, scene: 1, lanes: 1 } }, 1000);
    const still = Object.assign({}, steady, { things: [], marks: false }), moment = { live: true, unit: 'mph', signs: [], car: { len: 5, wid: 1.9 } };
    const whole = stubCanvas(), plain = stubCanvas(), aisle = stubCanvas(), blind = stubCanvas();
    drive.drawDrive(whole, Object.assign({ lot: seen }, moment), still, 5000, false); drive.drawDrive(plain, moment, still, 5000, false);
    assert.equal(whole.calls.filter(c => c[0] === 'quad').length, plain.calls.filter(c => c[0] === 'quad').length + cv.calls.length);
    assert.ok(texts(whole).indexOf('Car park, multi-storey, 240 spaces, for customers, a fee (from the map)') >= 0);
    assert.ok(!texts(plain).some(x => /Car park/.test(x)));
    drive.drawDrive(aisle, Object.assign({ lot: Object.assign({}, seen, { inside: null }) }, moment), still, 5000, false);
    assert.ok(texts(aisle).indexOf('Car park (from the map)') >= 0);
    // the direction not known: the words, and no ground
    drive.drawDrive(blind, Object.assign({ lot: lots.view(laid, [0, 0], null) }, moment), still, 5000, false);
    assert.ok(texts(blind).some(x => /^Car park, multi-storey/.test(x))); assert.equal(blind.calls.filter(c => c[0] === 'quad').length, plain.calls.filter(c => c[0] === 'quad').length);
    // the small print
    assert.ok(scene.navText({ lot: seen, lotWhy: '' }).indexOf('car park (from the map): Car park, multi-storey, 240 spaces, for customers, a fee | 2 outlines and 1 aisle round the car') >= 0);
    assert.ok(scene.navText({ lot: lots.view(laid, [0, 0], null), lotWhy: 'the direction the car points in is not known yet (it is, once the car moves)' })
        .some(r => /^car park \(from the map\): .* \| not drawn: the direction the car points in is not known yet/.test(r)));
    assert.ok(scene.navText({ lot: Object.assign({}, seen, { inside: null }), lotWhy: '' }).some(r => /^car park \(from the map\): on an aisle of one \| /.test(r)));
    assert.ok(scene.navText({ lot: lots.view(laid, [-100, 0], 0), lotWhy: '' }).indexOf('car park: the car is in none of the map (1 outline round the car)') >= 0);
    assert.ok(!scene.navText({ lot: null }).some(r => /car park/.test(r)));
});
