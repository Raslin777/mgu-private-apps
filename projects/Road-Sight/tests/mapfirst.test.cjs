'use strict';
// The map first (0.9.3): the downloaded map's lanes are the road that is drawn, and the camera overrides them
// only where it is sure that it sees something else. Every road here is invented (a made-up place at 10 degrees
// north, 20 east).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const osm = require('../apps/road_sight/osm');
const mm = require('../apps/road_sight/mapmatch');
const { Maps } = require('../apps/road_sight/maps');
const ahead = require('../apps/road_sight/ahead');
const view = require('../apps/road_sight/view');
const { Steady, TIME, LANE } = require('../apps/road_sight/steady');
const { stubCanvas } = require('../tools/stub-canvas.cjs');
const spec = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'apps', 'road_sight', 'app.json'), 'utf8'));
const texts = cv => cv.texts.map(t => t.text);

const STEP = 66;
const cameraLine = (slot, y0, type, colour) => ({ slot: slot, y0: y0, a: 0, c: 0, k1: 0, end: 60, type: type, colour: colour || 'WHITE' });
function run(steady, from, frames, make) {
    const out = [];
    for (let i = 0; i < frames; i++) {
        const stamp = (steady._stamp || 0) + 1;
        steady._stamp = stamp;
        out.push(steady.update(Object.assign({ lanes: [], camera: [], bmw: null, warned: [], lead: null, light: null, nav: null, beside: null, laneWidth: 3.5 },
            make(i), { stamps: { camera: stamp, scene: stamp, lanes: stamp } }), from + i * STEP));
    }
    return out;
}
// the lanes drawn, from the left: where each lies, its kind, and a star where the camera does not measure it
const kinds = v => v.road.lanes.filter(l => l.alpha > 0).map(l => [Math.round(l.y * 10) / 10, l.kind + (l.map ? '*' : '')]);
const edges = v => v.road.edges.map(e => [Math.round(e.y * 100) / 100, e.type]);
const said = (sure, kind) => ({ sure: sure, exists: sure !== null && sure >= 0.5, kind: kind || '' });
const none = said(null);
// what the map says of the road here (mapmatch.view().road)
const map = more => Object.assign({ n: 1, against: 1, middle: 0, guess: false, how: '', oneway: false, len: 200 }, more);
const own = [cameraLine(0, 1.75, 'DASHED'), cameraLine(1, -1.75, 'SOLID')], dashed = [cameraLine(0, 1.75, 'DASHED'), cameraLine(1, -1.75, 'DASHED')];
const last = (frames, make, steady) => run(steady || new Steady(), 1000, frames, make).pop();

test('the whole road from a road\'s tags: the lanes your way, the lanes against, the lanes between; and the usual where the map gives no count', () => {
    const way = more => Object.assign({ id: 1, cls: 'secondary', rank: 3, one: 0, lanes: 0, f: 0, b: 0, middle: 0, turn: '', tf: '', tb: '' }, more);
    const of = (more, forward) => { const r = osm.layoutFor(way(more), forward !== false); return r && [r.n, r.against, r.middle, r.guess, r.oneway]; };
    assert.deepEqual(of({}), [1, 1, 0, true, false], 'no count on the map: one lane each way, marked as the usual');
    assert.deepEqual(of({ lanes: 2 }), [1, 1, 0, false, false]);
    assert.deepEqual(of({ lanes: 4 }), [2, 2, 0, false, false]);
    assert.deepEqual(of({ lanes: 3 }), [1, 1, 1, false, false], 'an odd total: one lane in the middle, as the count your way assumes');
    assert.deepEqual(of({ lanes: 5, middle: 1 }), [2, 2, 1, false, false], 'a lane mapped for both ways lies between');
    assert.deepEqual(of({ lanes: 1 }), [1, 0, 0, false, false], 'one lane for both ways: no lane against');
    assert.deepEqual([of({ f: 3, b: 2 }), of({ f: 3, b: 2 }, false)], [[3, 2, 0, false, false], [2, 3, 0, false, false]], 'each direction as mapped');
    assert.deepEqual(of({ f: 2, lanes: 3 }), [2, 1, 0, false, false], 'the rest of the total is the other direction');
    assert.deepEqual(of({ one: 1, lanes: 3 }), [3, 0, 0, false, true]);
    assert.deepEqual(of({ one: 1 }), [1, 0, 0, true, true]);
    assert.deepEqual(of({ one: 1, cls: 'motorway', rank: 0 }), [2, 0, 0, true, true], 'a motorway without a count: two');
    assert.deepEqual(of({ one: -1, lanes: 2 }, false), [2, 0, 0, false, true], 'a one-way road mapped the other way round, driven the right way');
    assert.equal(osm.layoutFor(way({ one: 1, lanes: 2 }), false), null, 'against a one-way road: not the car\'s road');
    assert.equal(osm.layoutFor(way({ tf: 'left|through' }), true).n, 2, 'arrows give the count where nothing else does');
});

test('a road without paint: the camera sees nothing, and the road is drawn from the map', () => {
    // up to 0.9.2 nothing was drawn here: the lanes came from the camera, and the camera needs lines
    assert.deepEqual(kinds(last(12, () => ({}))), [], 'without the map: no road');
    // the map has the road and no lane count for it (most small roads): one lane each way, the car in the middle of its own
    const bare = last(12, () => ({ laid: map({ guess: true }) }));
    assert.deepEqual(kinds(bare), [[3.5, 'oncoming*'], [0, 'same*']]);
    assert.equal(bare.road.lanes.filter(l => l.own).length, 1, 'the car\'s lane is its own');
    assert.deepEqual(edges(bare), [[5.25, 'ROAD_EDGE'], [1.75, 'NONE'], [-1.75, 'ROAD_EDGE']], 'no line is painted where the map counts no lanes and the camera sees none; the road has its edges');
    assert.deepEqual([bare.laid.used, bare.laid.n, bare.laid.against, bare.laid.car, bare.laid.blind, bare.laid.guess, bare.laid.how], [true, 1, 1, 0, true, true, 'the only lane your way']);
    // the map counts the lanes: they have their lines, as lanes that are counted do
    assert.deepEqual(edges(last(12, () => ({ laid: map() }))), [[5.25, 'SOLID'], [1.75, 'SOLID'], [-1.75, 'SOLID']]);
    // a one-way road: no lane against
    assert.deepEqual(kinds(last(12, () => ({ laid: map({ n: 2, against: 0, oneway: true }) }))), [[3.5, 'same*'], [0, 'same*']]);
    // the camera finds the lines of the car's lane: that lane is where the camera measures it, with the camera's lines
    const found = last(12, () => ({ lanes: [cameraLine(0, 2.25, 'DASHED', 'YELLOW'), cameraLine(1, -1.25, 'SOLID')], laid: map({ guess: true }) }));
    assert.deepEqual(kinds(found), [[4, 'oncoming*'], [0.5, 'same']]);
    assert.deepEqual(edges(found), [[5.75, 'ROAD_EDGE'], [2.25, 'DASHED'], [-1.25, 'SOLID']]); assert.equal(found.laid.blind, false);
    assert.equal(found.road.edges[1].colour, 'YELLOW');
});

test('the map has the count, the camera has the places: its lanes are drawn where it measures them, the others beside them', () => {
    const two = map({ n: 2, against: 2 });
    // the camera sees its own lane, the lane on its left and a lane against beyond, 3.8 m wide by its far line
    const beside = { left: said(0.97, 'same way'), leftNext: said(0.9, 'oncoming'), right: said(0.05), rightNext: none };
    const a = last(12, () => ({ lanes: own.concat([cameraLine(2, 5.55, 'SOLID', 'YELLOW')]), beside: beside, laid: two }));
    assert.deepEqual(kinds(a), [[10.8, 'oncoming*'], [7.3, 'oncoming'], [3.7, 'same'], [0, 'same']], 'one lane is the map\'s alone: the second one against');
    assert.deepEqual([a.laid.car, a.laid.how, a.laid.added, a.laid.doubt], [1, 'by the road\'s end on the left', 1, '']);
    // the camera sees only its own lane: fewer lanes than the map has, and no word on where the road ends. That contradicts nothing
    const b = run(new Steady(), 1000, 60, () => ({ lanes: dashed, laid: two })), end = b[59];
    assert.deepEqual(kinds(end), [[10.5, 'oncoming*'], [7, 'oncoming*'], [3.5, 'same*'], [0, 'same']]);
    assert.deepEqual([end.laid.used, end.laid.car, end.laid.doubt], [true, 1, '']);
    assert.match(end.laid.how, /^taken to be the lane furthest from the traffic against/, 'which lane the car is in is not known: it says so');
    // the car is sure that no lane lies on its left: it is in the left lane
    const c = last(12, () => ({ lanes: dashed, beside: { left: said(0.05), leftNext: none, right: none, rightNext: none }, laid: map({ n: 3, against: 0, oneway: true }) }));
    assert.deepEqual(kinds(c), [[0, 'same'], [-3.5, 'same*'], [-7, 'same*']]); assert.deepEqual([c.laid.car, c.laid.how], [0, 'the car sees no lane further left']);
    // ... and no lane on either side, where the map has two lanes: seeing no lane is not seeing the road end, and the map stays
    const d = last(60, () => ({ lanes: dashed, beside: { left: said(0.05), leftNext: none, right: said(0.05), rightNext: none }, laid: map({ n: 2, against: 0, oneway: true }) }));
    assert.deepEqual([d.laid.used, kinds(d).length], [true, 2]);
    // a lane on each side leaves one place only in a road of three
    const e = last(12, () => ({ lanes: dashed, beside: { left: said(0.9, 'same way'), leftNext: none, right: said(0.9, 'same way'), rightNext: none }, laid: map({ n: 3, against: 0, oneway: true }) }));
    assert.deepEqual([kinds(e), e.laid.car, e.laid.how], [[[3.5, 'same'], [0, 'same'], [-3.5, 'same']], 1, 'by the lanes the camera sees beside it']);
    // the road's edge on the right: the right lane; and a hard shoulder the camera reports stays, the map says nothing of shoulders
    const f = last(12, () => ({ lanes: [cameraLine(0, 1.75, 'DASHED'), cameraLine(1, -1.75, 'ROAD_EDGE')], laid: two }));
    assert.deepEqual([f.laid.car, f.laid.how], [1, 'by the road\'s end on the right']);
    const g = last(12, () => ({ lanes: dashed, beside: { left: none, leftNext: none, right: said(0.9, 'hard shoulder'), rightNext: none }, laid: map({ n: 2, against: 0, oneway: true }) }));
    assert.deepEqual(kinds(g), [[3.5, 'same*'], [0, 'same'], [-3.5, 'shoulder']]); assert.equal(g.laid.car, 1);
    // a lane between the two directions (a middle lane for turning): drawn between, with a solid line on each side
    const h = last(12, () => ({ lanes: [cameraLine(0, 1.75, 'DASHED'), cameraLine(1, -1.75, 'ROAD_EDGE')], laid: map({ n: 2, against: 2, middle: 1 }) }));
    assert.deepEqual(kinds(h), [[14, 'oncoming*'], [10.5, 'oncoming*'], [7, 'middle*'], [3.5, 'same*'], [0, 'same']]);
    assert.deepEqual(edges(h).slice(2, 4), [[8.75, 'SOLID'], [5.25, 'SOLID']]);
    // ... unless the camera reports the lane against right beside the car's side of the road
    const i = last(12, () => ({ lanes: own, beside: { left: said(0.9, 'oncoming'), leftNext: none, right: none, rightNext: none }, laid: map({ n: 1, against: 1, middle: 1 }) }));
    assert.deepEqual(kinds(i), [[3.5, 'oncoming'], [0, 'same']]);
});

test('the camera overrides the map only when it is sure, and only after it has been for a while', () => {
    const oneWay = map({ n: 2, against: 0, oneway: true }), first = Math.ceil((TIME.doubt - 1) / STEP);
    // the car is sure of a lane its way on each side: three lanes, where the map has two
    const three = sure => ({ left: said(sure, 'same way'), leftNext: said(0.1), right: said(sure, 'same way'), rightNext: said(0.1) });
    const s = new Steady(), a = run(s, 1000, 40, () => ({ lanes: dashed, beside: three(0.95), laid: oneWay }));
    assert.deepEqual(kinds(a[9]), [[3.5, 'same'], [0, 'same']], 'for the first moments the map\'s two lanes stay');
    assert.equal(a[9].laid.doubt, 'the camera sees 3 lanes your way, the map has 2', 'and the small print says that the camera disagrees');
    assert.equal(a.findIndex(f => !f.laid.used), first, 'the camera takes over after ' + TIME.doubt + ' ms');
    assert.deepEqual(kinds(a[39]), [[3.5, 'same'], [0, 'same'], [-3.5, 'same']]);
    assert.deepEqual([a[39].laid.used, a[39].laid.why, a[39].laid.past, a[39].laid.n], [false, 'the camera sees 3 lanes your way, the map has 2', false, 2]);
    // the two agree again (the road has narrowed to what the map has): the map's lanes return after a moment
    const b = run(s, 1000 + 40 * STEP, 30, () => ({ lanes: dashed, beside: { left: said(0.95, 'same way'), leftNext: said(0.1), right: said(0.05), rightNext: none }, laid: oneWay }));
    assert.deepEqual([b[3].laid.used, b[3].laid.past, b[3].laid.why], [false, true, 'the camera sees 3 lanes your way, the map has 2'], 'still the camera\'s lanes, and it says that the two agree again');
    assert.equal(b.findIndex(f => f.laid.used), Math.ceil(TIME.trust / STEP) - 1, 'after ' + TIME.trust + ' ms');
    assert.deepEqual(kinds(b[29]), [[3.5, 'same'], [0, 'same']]);
    // the car is not sure of the lanes it reports (below LANE.sure): the map stays, however long
    const unsure = last(120, () => ({ lanes: dashed, beside: three(LANE.sure - 0.05), laid: oneWay }));
    assert.deepEqual([unsure.laid.used, kinds(unsure).length, unsure.laid.unsure, unsure.laid.doubt], [true, 2, true, 'the camera sees 3 lanes your way, the map has 2']);
    // the road's end seen on both sides of one lane (a yellow line, the road's edge), where the map has three: the camera's
    const narrow = { lanes: [cameraLine(0, 1.75, 'SOLID', 'YELLOW'), cameraLine(1, -1.75, 'ROAD_EDGE')], laid: map({ n: 3, against: 0, oneway: true }) };
    const c = run(new Steady(), 1000, 40, () => narrow);
    assert.equal(c[first - 1].laid.used, true); assert.equal(kinds(c[first - 1]).length, 3);
    assert.deepEqual([c[39].laid.used, c[39].laid.why, kinds(c[39])], [false, 'the camera sees 1 lane between two road ends, the map has 3', [[0, 'same']]]);
    // a lane against where the map has a one-way road
    const against = last(40, () => ({ lanes: own, beside: { left: said(0.9, 'oncoming'), leftNext: none, right: none, rightNext: none }, laid: map({ n: 1, against: 0, oneway: true }) }));
    assert.deepEqual([against.laid.used, against.laid.why, kinds(against)], [false, 'the camera sees a lane against, the map has a one-way road', [[3.5, 'oncoming'], [0, 'same']]]);
    // the map gives no count: there is nothing on it to contradict, and what the camera reports beyond the usual is drawn at once
    const usual = run(new Steady(), 1000, 6, () => ({ lanes: dashed, beside: three(0.95), laid: map({ guess: true }) }))[5];
    assert.deepEqual(kinds(usual), [[7, 'oncoming*'], [3.5, 'same'], [0, 'same'], [-3.5, 'same']]); assert.deepEqual([usual.laid.used, usual.laid.n, usual.laid.doubt], [true, 3, '']);
    // no map for this stretch: the camera's lanes, as before
    const off = last(12, () => ({ lanes: dashed, beside: three(0.95) }));
    assert.deepEqual(kinds(off), [[3.5, 'same'], [0, 'same'], [-3.5, 'same']]); assert.equal(off.laid, null);
});

test('which of the map\'s lanes the car is in: kept from a moment ago, and moved by a lane change the camera sees', () => {
    const road = map({ n: 3, against: 0, oneway: true }), s = new Steady();
    // nothing says which lane: the right one, and it says that this is taken
    let v = last(6, () => ({ lanes: dashed, laid: road }), s);
    assert.equal(v.laid.car, 2); assert.match(v.laid.how, /^taken to be/);
    // the car moves left across a line: the camera's own lane jumps by a lane's width, and the car is one lane further left
    v = run(s, 1000 + 6 * STEP, 1, () => ({ lanes: [cameraLine(0, 0.2, 'DASHED'), cameraLine(1, -3.3, 'DASHED')], laid: road }))[0]; assert.equal(v.laid.car, 2);
    v = run(s, 1000 + 7 * STEP, 1, () => ({ lanes: [cameraLine(0, 3.3, 'DASHED'), cameraLine(1, -0.2, 'DASHED')], laid: road }))[0]; assert.equal(v.laid.car, 1);
    // the camera then sees the yellow line on its left: that is where the car is, whatever was taken before
    v = run(s, 1000 + 8 * STEP, 6, () => ({ lanes: [cameraLine(0, 1.75, 'SOLID', 'YELLOW'), cameraLine(1, -1.75, 'DASHED')], laid: road }))[5];
    assert.deepEqual([v.laid.car, v.laid.how], [0, 'by the road\'s end on the left']);
    // the line is lost again: the car stays where it was last placed, and the small print says where that is from
    v = run(s, 1000 + 14 * STEP, 6, () => ({ lanes: dashed, laid: road }))[5];
    assert.deepEqual([v.laid.car, v.laid.how], [0, 'as last placed (by the road\'s end on the left)']);
});

test('a lane row gives the map\'s lanes its arrows; it adds no lane to them; and a divider goes beyond the map\'s last lane', () => {
    const lane = (take, on) => ({ take: take, other: [], on: !!on, info: 'NONE' });
    const row = (lanes, more) => ({ row: Object.assign({ lanes: lanes, markers: [], car: null, best: null, moreLeft: false, moreRight: false }, more) });
    // the map's own row (no route): its arrows on the lanes drawn
    const a = last(12, () => ({ lanes: own, nav: row([lane(['LEFT']), lane(['STRAIGHT_ON'])], { source: 'map' }), laid: map({ n: 2, against: 1 }) }));
    assert.deepEqual(kinds(a), [[7, 'oncoming*'], [3.5, 'same*'], [0, 'same']]);
    assert.deepEqual(a.guide.map(g => [Math.round(g.y * 10) / 10, g.take]), [[3.5, ['LEFT']], [0, ['STRAIGHT_ON']]]);
    assert.deepEqual([a.guided.used, a.guided.added, a.guided.car], [true, 0, 1]);
    // the navigation's row with as many lanes as the map has: its word on the car's lane, and its arrows
    const b = last(12, () => ({ lanes: dashed, nav: row([lane(['STRAIGHT_ON']), lane(['STRAIGHT_ON']), lane(['SLIGHT_RIGHT'], true)], { car: 0 }), laid: map({ n: 3, against: 0, oneway: true }) }));
    assert.deepEqual([b.laid.car, b.laid.how], [0, 'as the navigation says']);
    assert.deepEqual(b.guide.map(g => [Math.round(g.y * 10) / 10, g.take[0]]), [[0, 'STRAIGHT_ON'], [-3.5, 'STRAIGHT_ON'], [-7, 'SLIGHT_RIGHT']]);
    // the navigation's row with more lanes than the map has here (it shows the junction ahead): no lane is added, no arrow drawn
    const c = last(12, () => ({ lanes: dashed, nav: row([lane(['LEFT']), lane(['STRAIGHT_ON']), lane(['STRAIGHT_ON']), lane(['RIGHT'])], { car: 1 }), laid: map({ n: 2, against: 0, oneway: true }) }));
    assert.equal(kinds(c).length, 2); assert.deepEqual(c.guide, []);
    assert.deepEqual([c.guided.used, c.guided.why], [false, 'the row has 4 lanes, the map 2 here: the row is for the road further on']);
    // a divided road (the navigation's map) with the downloaded map's two lanes: the divider stands beyond the left one,
    // though the camera sees nothing that shows where the road ends
    const divided = { here: { known: true, oneway: true, divided: true, street: 'MOTORWAY', travel: 'positive', limit: null, to: 300 }, line: null, s: null };
    const d = last(12, () => ({ lanes: dashed, ahead: divided, laid: map({ n: 2, against: 0, oneway: true }) }));
    assert.deepEqual(kinds(d), [[6.5, 'median*'], [3.5, 'same*'], [0, 'same']]); assert.equal(d.mapped.divider, true);
});

// ---- the whole page, with an invented downloaded map ----
const LAT0 = 10.02, LON0 = 20.02, KEY = '200_400';
const place = (x, y) => ({ lat: LAT0 + y / 110540, lon: LON0 + x / (111320 * Math.cos(LAT0 * Math.PI / 180)) });
const wayOf = (id, tags, pts) => ({ type: 'way', id: id, geometry: pts.map(p => place(p[0], p[1])), tags: tags });
// a small road with no lane count, then the same road with four lanes in all
const reply = () => ({ elements: [wayOf(1, { highway: 'residential' }, [[0, 0], [150, 0], [300, 0]]), wayOf(2, { highway: 'secondary', lanes: '4' }, [[300, 0], [450, 0], [600, 0]])] });
function roadOf(s) {
    const places = []; for (let x = 20; x <= 580; x += 20) { const p = place(x, -3); places.push([p.lon, p.lat]); }
    const origin = places[0], pts = ahead.local(places, origin), at = [0];
    for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    return { line: { pts: pts, at: at, len: at[at.length - 1] }, origin: origin, key: 'path-1', s: s };
}

test('the drive view with a downloaded map and a camera that sees no lines: the road is drawn; the small print says where it is from; a setting turns it back', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'road-sight-first-')), settings = { mapOnline: false, mapFetch: false, osmDraw: true, mapParking: false };
    const maps = new Maps({ dir: dir, get: k => settings[k], now: () => 9000, uplink: () => 'no uplink' });
    maps.store.save(KEY, osm.slim(reply(), KEY, 1));
    const small = maps.look(roadOf(100)), big = maps.look(roadOf(400));
    assert.deepEqual([small.road.n, small.road.against, small.road.guess, small.row], [1, 1, true, null], 'the small road: no count, so no lane row, and still a road to draw');
    assert.deepEqual([big.road.n, big.road.against, big.road.guess, big.row.lanes.length], [2, 2, false, 2]);
    const shot = (more, steady) => { const cv = stubCanvas(), memory = steady || new Steady(); view.draw(cv, Object.assign({ snapshot: [], liveOnly: false, page: 0, scroll: 0, now: 5000, trail: [], details: false, steady: memory }, more)); return { cv: cv, steady: memory }; };
    const quads = s => s.cv.calls.filter(c => c[0] === 'quad').length, drawn = s => s.steady.lanes.map(l => l.kind + (l.map ? '*' : ''));
    const none = shot({}), first = shot({ osm: small }), wide = shot({ osm: big });
    assert.deepEqual(drawn(none), [], 'no camera lines and no map: no road');
    assert.deepEqual(drawn(first), ['oncoming*', 'same*']); assert.ok(quads(first) > quads(none) + 20, 'road surface: ' + quads(first) + ' against ' + quads(none));
    assert.deepEqual(drawn(wide), ['oncoming*', 'oncoming*', 'same*', 'same*']); assert.ok(quads(wide) > quads(first));
    const written = s => texts(s.cv).filter(t => t !== 'Waiting for data from the car' && !/^\d+ (m|ft)$/.test(t));   // but for the distance marks in the car's lane (0.9.4)
    assert.deepEqual(written(first), written(none), 'nothing is written on the drive view about it');
    assert.ok(texts(first.cv).indexOf('20 m') >= 0 && texts(none.cv).indexOf('20 m') < 0, 'the marks stand in the car\'s lane, which the map gives it here');
    // switched off: the camera's lanes are the road, as up to 0.9.2; and with drawing from the map switched off altogether
    assert.deepEqual(drawn(shot({ osm: big, mapFirst: false })), []); assert.deepEqual(drawn(shot({ osm: big, osmDraw: false })), []);
    // the details view says where the road is from
    const print = more => texts(shot(Object.assign({ details: true }, more)).cv);
    const about = more => print(more).filter(t => /^(road from|car in lane|no lines seen|the map (has|stays)|the two agree)/.test(t));
    assert.deepEqual(about({ osm: small }), ['road from the map: 1 lane your way (the usual: the map gives no count), 1 against', 'car in lane 1 of 1 from the left, the only lane your way',
        'no lines seen: the car is taken to be in the middle of its lane']);
    assert.deepEqual(about({ osm: big }), ['road from the map: 2 lanes your way, 2 against', 'car in lane 2 of 2 from the left, taken to be the lane furthest from the traffic against',
        'no lines seen: the car is taken to be in the middle of its lane']);
    assert.deepEqual(about({ osm: big, mapFirst: false }), ['road from the camera: the map first is switched off in the settings', 'the map has 2 lanes your way, 2 against here']);
    assert.ok(!print({ osm: big, osmDraw: false }).some(t => /^road from/.test(t)), 'nothing of the map is drawn or named as drawn');
    // the Map data page says which of the two is drawn first
    const page = st => { const cv = stubCanvas(); view.drawOsm(cv, st, roadOf(400)); return texts(cv).join('\n'); };
    assert.ok(page(maps.status(roadOf(400))).indexOf('the map is drawn first; the camera overrides it only when sure') >= 0);
    settings.mapFirst = false; assert.ok(page(maps.status(roadOf(400))).indexOf('the camera\'s lanes are drawn, the map adds to them (a setting)') >= 0);
    settings.osmDraw = false; assert.ok(page(maps.status(roadOf(400))).indexOf('drawing from the map is switched off in the settings') >= 0);
    // the setting: there, a switch, and on unless switched off
    const setting = spec.settings.filter(s => s.key === 'mapFirst')[0];
    assert.deepEqual([setting.type, setting.default, !setting.hidden], ['bool', true, true]); assert.match(setting.label, /downloaded map first/);
});
