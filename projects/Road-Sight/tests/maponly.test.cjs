'use strict';
// The map only (0.9.4, a setting): every lane, line and bend of the road is the downloaded map's, and the camera only
// says which lane the car is in, where in it the car stands, and where the road users are. And the distance marks on
// the road ahead, which give the drive view its own scale. Every road here is invented (a made-up place at 10
// degrees north, 20 east).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const osm = require('../apps/road_sight/osm');
const { Maps } = require('../apps/road_sight/maps');
const ahead = require('../apps/road_sight/ahead');
const view = require('../apps/road_sight/view');
const drive = require('../apps/road_sight/drive');
const { Steady, LANE } = require('../apps/road_sight/steady');
const { stubCanvas } = require('../tools/stub-canvas.cjs');
const spec = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'apps', 'road_sight', 'app.json'), 'utf8'));
const texts = cv => cv.texts.map(t => t.text);

const STEP = 66;
const cameraLine = (slot, y0, type, colour, more) => Object.assign({ slot: slot, y0: y0, a: 0, c: 0, k1: 0, end: 60, type: type, colour: colour || 'WHITE' }, more);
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
const kinds = v => v.road.lanes.filter(l => l.alpha > 0).map(l => [Math.round(l.y * 10) / 10, l.kind + (l.map ? '*' : '')]);
const edges = v => v.road.edges.map(e => [Math.round(e.y * 100) / 100, e.type, e.colour]);
const said = (sure, kind) => ({ sure: sure, exists: sure !== null && sure >= 0.5, kind: kind || '' });
const none = said(null);
const map = more => Object.assign({ n: 1, against: 1, middle: 0, guess: false, how: '', oneway: false, len: 200 }, more);
const dashed = [cameraLine(0, 1.75, 'DASHED'), cameraLine(1, -1.75, 'DASHED')];
const last = (frames, make, steady) => run(steady || new Steady(), 1000, frames, make).pop();
const car = (id, x, y, more) => Object.assign({ id: id, kind: 'car', x: x, y: y, dist: x, yaw: 0, len: 4.5, wid: 1.85, hgt: 1.5, tube: '', state: 'moving',
    oncoming: false, crossing: false, speed: 12, brake: 0, flash: '', sure: null }, more);

test('the map only: every lane is the map\'s, at the usual width; the camera says which of them the car is in, and where in it', () => {
    const two = map({ n: 2, against: 2 });
    // the camera: its own lane 3.9 m wide, the car 0.3 m right of its middle; a lane its way on the left; a lane against beyond, by a yellow line
    const beside = { left: said(0.97, 'same way'), leftNext: said(0.9, 'oncoming'), right: said(0.05), rightNext: none };
    const lanes = [cameraLine(0, 2.25, 'DASHED'), cameraLine(1, -1.65, 'SOLID'), cameraLine(2, 6, 'SOLID', 'YELLOW')];
    const seen = { lanes: lanes, laneWidth: 3.9, beside: beside, laid: two };
    // the map first (0.9.3): the camera's lanes stand where it measures them, at its widths
    const first = last(12, () => seen);
    assert.deepEqual(kinds(first).map(k => k[1]), ['oncoming*', 'oncoming', 'same', 'same']); assert.equal(first.road.lanes[3].wide, 3.9);
    // the map only: all four are the map's, 3.5 m each, laid out from the car's lane; that lane keeps the camera's middle
    const only = last(12, () => Object.assign({ mapOnly: true }, seen));
    assert.deepEqual(kinds(only), [[10.8, 'oncoming*'], [7.3, 'oncoming*'], [3.8, 'same*'], [0.3, 'same*']]);
    assert.deepEqual(only.road.lanes.map(l => l.wide), [3.5, 3.5, 3.5, 3.5]); assert.equal(LANE.usual, 3.5);
    assert.equal(only.road.lanes.filter(l => l.own).length, 1);
    // which lane: the camera's word, as with the map first
    assert.deepEqual([only.laid.used, only.laid.only, only.laid.car, only.laid.how, only.laid.added, only.laid.blind, only.laid.doubt],
        [true, true, 1, 'by the road\'s end on the left', 4, false, '']);
    assert.equal(first.laid.only, false);
    // the lines are those such a road usually has, not the camera's: solid edges, dashed between two lanes the same way, solid between the directions
    assert.deepEqual(edges(only), [[12.55, 'SOLID', 'WHITE'], [9.05, 'DASHED', 'WHITE'], [5.55, 'SOLID', 'WHITE'], [2.05, 'DASHED', 'WHITE'], [-1.45, 'SOLID', 'WHITE']]);
    assert.equal(first.road.edges.some(e => e.colour === 'YELLOW'), true, 'with the map first the camera\'s yellow line is drawn');
    // where the car counts in miles and drives on the right: a double yellow line between the directions
    const miles = last(12, () => Object.assign({ mapOnly: true, unit: 'mph' }, seen));
    assert.deepEqual(edges(miles)[2], [5.55, 'DOUBLE_LINE_UNCROSSABLE', 'YELLOW']); assert.deepEqual(edges(miles)[3], [2.05, 'DASHED', 'WHITE']);
    // ... a one-way road's left edge is yellow there, and a lane between the directions has a yellow line on each side
    const oneWay = last(12, () => ({ mapOnly: true, unit: 'mph', lanes: dashed, laid: map({ n: 2, against: 0, oneway: true }) }));
    assert.deepEqual(edges(oneWay).map(e => e.slice(1)), [['SOLID', 'YELLOW'], ['DASHED', 'WHITE'], ['SOLID', 'WHITE']]);
    const middle = last(12, () => ({ mapOnly: true, unit: 'mph', lanes: dashed, laid: map({ n: 1, against: 1, middle: 1 }) }));
    assert.deepEqual(kinds(middle).map(k => k[1]), ['oncoming*', 'middle*', 'same*']);
    assert.deepEqual(edges(middle).map(e => e.slice(1)), [['SOLID', 'WHITE'], ['SOLID', 'YELLOW'], ['SOLID', 'YELLOW'], ['SOLID', 'WHITE']]);
    // a road the map gives no count for: one lane each way, no painted line, the road's two edges; whatever the camera sees beside the car
    const small = last(12, () => ({ mapOnly: true, lanes: dashed, beside: { left: none, leftNext: none, right: said(0.95, 'same way'), rightNext: none }, laid: map({ guess: true }) }));
    assert.deepEqual(kinds(small), [[3.5, 'oncoming*'], [0, 'same*']]);
    assert.deepEqual(edges(small).map(e => e[1]), ['ROAD_EDGE', 'NONE', 'ROAD_EDGE']);
    assert.deepEqual([small.laid.n, small.laid.doubt], [1, 'the camera sees 2 lanes your way, the map gives no count']);
    // with the map first the camera's second lane is drawn there at once
    assert.equal(kinds(last(12, () => ({ lanes: dashed, beside: { left: none, leftNext: none, right: said(0.95, 'same way'), rightNext: none }, laid: map({ guess: true }) }))).length, 3);
    // no line seen at all: the car in the middle of its lane
    const blind = last(12, () => ({ mapOnly: true, laid: two }));
    assert.deepEqual([kinds(blind)[3], blind.laid.blind], [[0, 'same*'], true]);
});

test('the map only: nothing the camera sees overrides the map, and where the map has no road, no road is drawn', () => {
    const oneWay = map({ n: 2, against: 0, oneway: true });
    // the car is sure of a lane its way on each side: three lanes, where the map has two. With the map first the camera takes over
    const three = { left: said(0.95, 'same way'), leftNext: said(0.1), right: said(0.95, 'same way'), rightNext: said(0.1) };
    assert.equal(last(60, () => ({ lanes: dashed, beside: three, laid: oneWay })).laid.used, false);
    // with the map only it never does: the map's two lanes stay, and the small print names what the camera sees
    const s = new Steady(), frames = run(s, 1000, 120, () => ({ mapOnly: true, lanes: dashed, beside: three, laid: oneWay }));
    assert.equal(frames.every(f => f.laid.used && f.laid.only), true);
    assert.deepEqual(kinds(frames[119]).map(k => k[1]), ['same*', 'same*']);
    assert.deepEqual([frames[119].laid.doubt, frames[119].laid.unsure], ['the camera sees 3 lanes your way, the map has 2', false]);
    // a hard shoulder the camera reports is not drawn: the map says nothing of shoulders
    const g = last(12, () => ({ mapOnly: true, lanes: dashed, beside: { left: none, leftNext: none, right: said(0.9, 'hard shoulder'), rightNext: none }, laid: oneWay }));
    assert.equal(kinds(g).some(k => /shoulder/.test(k[1])), false);
    // the navigation's map says the road is divided: with the map first a divider is drawn; with the map only it is not (it is not the downloaded map's)
    const divided = { here: { known: true, oneway: true, divided: true, street: 'MOTORWAY', travel: 'positive', limit: null, to: 300 }, line: null, s: null };
    assert.equal(kinds(last(12, () => ({ lanes: dashed, ahead: divided, laid: oneWay }))).some(k => /median/.test(k[1])), true);
    assert.equal(kinds(last(12, () => ({ mapOnly: true, lanes: dashed, ahead: divided, laid: oneWay }))).some(k => /median/.test(k[1])), false);
    // no road of the map for the car's place: no road at all, though the camera sees its lane, a lane beside it and a car driving beyond them
    const beside = { left: said(0.95, 'same way'), leftNext: none, right: none, rightNext: none }, far = [car(7, 30, 9)];
    const camera = last(60, () => ({ lanes: dashed, beside: beside, camera: far }));
    assert.ok(kinds(camera).length >= 2, 'without the setting the camera\'s lanes are the road');
    const nothing = last(60, () => ({ mapOnly: true, lanes: dashed, beside: beside, camera: far }));
    assert.deepEqual(kinds(nothing), []); assert.deepEqual(nothing.road.edges, []);
    assert.deepEqual(nothing.laid, { used: false, only: true, none: true, why: 'the downloaded map has no road for this place' });
    assert.equal(nothing.users.length, 1, 'the road users are still the camera\'s');
    // the setting switched on while driving: the camera's lanes go, the map's come
    const t = new Steady();
    run(t, 1000, 30, () => ({ lanes: dashed, beside: three, laid: null }));
    const after = run(t, 1000 + 30 * STEP, 30, () => ({ mapOnly: true, lanes: dashed, beside: three, laid: oneWay })).pop();
    assert.deepEqual(kinds(after).map(k => k[1]), ['same*', 'same*']);
});

test('the map only: the road\'s bend is the map\'s from the car on, whatever the camera\'s lines say', () => {
    // the map's line: straight for 80 m, then a steady bend to the left
    const pts = [[0, 0]], at = [0];
    let h = 0;
    for (let i = 1; i <= 60; i++) { if (i > 16) h += 0.02; const p = pts[i - 1]; pts.push([p[0] + 5 * Math.cos(h), p[1] + 5 * Math.sin(h)]); at.push(i * 5); }
    const line = { pts: pts, at: at, len: 300 }, road = { line: line, s: 0, here: null };
    // the camera's lines say the road bends to the right, and reach 60 m
    const bent = [cameraLine(0, 1.75, 'DASHED', 'WHITE', { c: -0.004 }), cameraLine(1, -1.75, 'DASHED', 'WHITE', { c: -0.004 })];
    const first = last(12, () => ({ lanes: bent, ahead: road, laid: map() }));
    assert.ok(first.road.c < -0.003, 'with the map first the camera\'s lines are the road as far as they reach');
    assert.ok(first.road.far && first.road.far.from > 50, 'and the map\'s course goes on from there: ' + (first.road.far && first.road.far.from));
    const only = last(12, () => ({ mapOnly: true, lanes: bent, ahead: road, laid: map() }));
    assert.deepEqual([only.road.c, only.road.k], [0, 0], 'nothing of the camera\'s bend');
    assert.equal(only.road.far.from, 0, 'the map\'s course from the car itself');
    // straight where the map is straight, and to the left where the map bends: the camera's right bend is not in it
    const path = require('../apps/road_sight/steady').pathAt;
    assert.ok(Math.abs(path(only.road, 60)) < 0.2, 'straight for the first 80 m: ' + path(only.road, 60));
    assert.ok(path(only.road, 150) > 3, 'then to the left, as the map has it: ' + path(only.road, 150));
    assert.ok(path(first.road, 60) < -3, 'the camera\'s bend, with the map first: ' + path(first.road, 60));
    // and it is never given up: the camera sees the road turn otherwise for five seconds
    const long = run(new Steady(), 1000, 76, () => ({ mapOnly: true, lanes: bent, ahead: road, laid: map() }));
    assert.equal(long.every(f => f.mapped.line), true);
    assert.equal(run(new Steady(), 1000, 76, () => ({ lanes: bent, ahead: road, laid: map() })).pop().mapped.line, false, 'with the map first the camera takes the course over');
    // the angle the car stands at in its lane is still the camera's
    const turned = last(12, () => ({ mapOnly: true, lanes: [cameraLine(0, 1.75, 'DASHED', 'WHITE', { a: 0.05 }), cameraLine(1, -1.75, 'DASHED', 'WHITE', { a: 0.05 })], ahead: road, laid: map() }));
    assert.ok(Math.abs(turned.road.a - 0.05) < 0.001);
});

// ---- the whole page, with an invented downloaded map ----
const LAT0 = 10.02, LON0 = 20.02, KEY = '200_400';
const place = (x, y) => ({ lat: LAT0 + y / 110540, lon: LON0 + x / (111320 * Math.cos(LAT0 * Math.PI / 180)) });
const wayOf = (id, tags, pts) => ({ type: 'way', id: id, geometry: pts.map(p => place(p[0], p[1])), tags: tags });
const reply = () => ({ elements: [wayOf(1, { highway: 'residential' }, [[0, 0], [150, 0], [300, 0]]), wayOf(2, { highway: 'secondary', lanes: '4' }, [[300, 0], [450, 0], [600, 0]])] });
function roadOf(s) {
    const places = []; for (let x = 20; x <= 580; x += 20) { const p = place(x, -3); places.push([p.lon, p.lat]); }
    const origin = places[0], pts = ahead.local(places, origin), at = [0];
    for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    return { line: { pts: pts, at: at, len: at[at.length - 1] }, origin: origin, key: 'path-1', s: s };
}

test('the map only on the page: the setting, what it takes with it, the small print, and the note where the map has no road', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'road-sight-only-')), settings = { mapOnline: false, mapFetch: false, osmDraw: true, mapParking: false };
    const maps = new Maps({ dir: dir, get: k => settings[k], now: () => 9000, uplink: () => 'no uplink' });
    maps.store.save(KEY, osm.slim(reply(), KEY, 1));
    const big = maps.look(roadOf(400));
    const shot = more => { const cv = stubCanvas(), memory = new Steady(); view.draw(cv, Object.assign({ snapshot: [], liveOnly: false, page: 0, scroll: 0, now: 5000, trail: [], details: false, steady: memory }, more)); return { cv: cv, steady: memory }; };
    const drawn = s => s.steady.lanes.map(l => l.kind + (l.map ? '*' : ''));
    // the setting brings the map's road, also where drawing from the map, or the map first, is switched off
    assert.deepEqual(drawn(shot({ osm: big, mapOnly: true })), ['oncoming*', 'oncoming*', 'same*', 'same*']);
    assert.deepEqual(drawn(shot({ osm: big, osmDraw: false })), []); assert.deepEqual(drawn(shot({ osm: big, mapFirst: false })), []);
    assert.deepEqual(drawn(shot({ osm: big, mapOnly: true, osmDraw: false, mapFirst: false, mapRoad: false })), ['oncoming*', 'oncoming*', 'same*', 'same*']);
    // the details view says so
    const print = more => texts(shot(Object.assign({ details: true }, more)).cv);
    const about = more => print(more).filter(t => /^(road from|map only|car in lane|no lines seen|not used|the map (has|stays))/.test(t));
    assert.deepEqual(about({ osm: big, mapOnly: true }), ['map only (a setting): 2 lanes your way, 2 against',
        'car in lane 2 of 2 from the left, taken to be the lane furthest from the traffic against', 'no lines seen: the car is taken to be in the middle of its lane']);
    assert.deepEqual(about({ osm: big }).slice(0, 1), ['road from the map: 2 lanes your way, 2 against']);
    // no map for the place: the details view and the drive view both say why there is no road
    assert.deepEqual(about({ mapOnly: true }), ['map only (a setting): no road is drawn, the downloaded map has no road for this place']);
    assert.deepEqual(about({}), []);
    const pill = 'Map only: the downloaded map has no road for this place';
    // (with nothing from the car the picture says that it waits, and only that)
    assert.equal(texts(shot({ mapOnly: true }).cv).indexOf(pill), -1);
    const flat = { a: 0, c: 0, k: 0, reach: 40, far: null, lanes: [], edges: [] };
    const live = laid => { const cv = stubCanvas(); drive.drawDrive(cv, { signs: [], live: true }, { road: flat, users: [], lead: null, light: null, travel: 0, depth: 115, guide: [], laid: laid }, 0, false); return texts(cv); };
    assert.ok(live({ used: false, only: true, none: true, why: 'the downloaded map has no road for this place' }).indexOf(pill) >= 0);
    assert.deepEqual(live(null), []); assert.deepEqual(live({ used: true, only: true, n: 2 }), []);
    // the Map data page
    const page = st => { const cv = stubCanvas(); view.drawOsm(cv, st, roadOf(400)); return texts(cv).join('\n'); };
    settings.mapOnly = true;
    assert.ok(page(maps.status(roadOf(400))).indexOf('the map only (a setting): the camera only finds the car\'s lane and the road users') >= 0);
    settings.osmDraw = false;
    assert.ok(page(maps.status(roadOf(400))).indexOf('the map only (a setting)') >= 0, 'the setting takes drawing from the map with it');
    settings.mapOnly = false;
    assert.ok(page(maps.status(roadOf(400))).indexOf('drawing from the map is switched off in the settings') >= 0);
    // the settings: two switches; the map only is off until switched on, the marks are on
    const only = spec.settings.filter(s => s.key === 'mapOnly')[0], marks = spec.settings.filter(s => s.key === 'marks')[0];
    assert.deepEqual([only.type, only.default, !only.hidden], ['bool', false, true]); assert.match(only.label, /downloaded map only/);
    assert.deepEqual([marks.type, marks.default, !marks.hidden], ['bool', true, true]); assert.match(marks.label, /Distance marks/);
    // a label fits the settings screen as the others do
    const longest = Math.max.apply(null, spec.settings.filter(s => s.key !== 'mapOnly' && s.key !== 'marks').map(s => s.label.length));
    assert.ok(only.label.length <= longest + 4 && marks.label.length <= longest, only.label.length + ' against ' + longest);
});

test('distance marks on the road ahead: the picture\'s own scale, in the unit of the number over the road user ahead', () => {
    const lane = (y, more) => Object.assign({ y: y, wide: 3.5, kind: 'same', guess: false, map: false, to: null, own: Math.abs(y) < 1.75, alpha: 1 }, more);
    const flat = lanes => ({ a: 0, c: 0, k: 0, reach: 40, far: null, lanes: lanes, edges: [] });
    const draw = (lanes, m, v) => { const cv = stubCanvas(); drive.drawDrive(cv, Object.assign({ signs: [], live: true }, m), Object.assign({ road: flat(lanes), users: [], lead: null, light: null, travel: 0, depth: 115, guide: [] }, v), 0, false); return cv; };
    const numbers = cv => cv.texts.filter(t => /^\d+ (ft|m)$/.test(t.text));
    // where the car counts in miles: every 50 ft; elsewhere every 20 m
    const feet = numbers(draw([lane(0)], { unit: 'mph' })), metres = numbers(draw([lane(0)], {}));
    assert.deepEqual(feet.map(t => t.text).slice(0, 3), ['50 ft', '100 ft', '150 ft']); assert.deepEqual(metres.map(t => t.text).slice(0, 3), ['20 m', '40 m', '60 m']);
    assert.ok(feet.length >= 3 && feet.length <= 6 && metres.length >= 3 && metres.length <= 5, feet.length + ' and ' + metres.length);
    // each stands where that distance from the car's nose lies on the road, beside the lane's right-hand line
    feet.forEach(t => {
        const d = parseInt(t.text, 10) * 0.3048, p = drive.project(drive.EGO_NOSE + d, -1.75 - 0.12, 0.015);
        assert.ok(Math.abs(t.x - 4 - p[0]) < 0.01 && Math.abs(t.y - p[1]) < 8, t.text + ' at ' + t.x + ', ' + t.y + ' against ' + p[0] + ', ' + p[1]);
    });
    // further up the picture the further off, and never touching the one before
    feet.forEach((t, i) => { if (i) assert.ok(feet[i - 1].y - t.y >= t.size + 2, t.text); });
    // the same scale as the number over the road user ahead: one 70 ft off stands between the marks for 50 and 100 ft
    const lead = { key: 'camera:1', x: drive.EGO_NOSE + 70 * 0.3048 + 2.25, y: 0, yaw: 0, len: 4.5, wid: 1.85, hgt: 1.5, kind: 'car', alpha: 1, dist: 70 * 0.3048, brake: 0, flash: '', lead: true };
    const withLead = draw([lane(0)], { unit: 'mph' }, { users: [lead], lead: lead });
    assert.ok(texts(withLead).indexOf('70 ft') >= 0);
    const rear = drive.project(lead.x - 2.25, 0, 0)[1], y50 = drive.project(drive.EGO_NOSE + 50 * 0.3048, 0, 0)[1], y100 = drive.project(drive.EGO_NOSE + 100 * 0.3048, 0, 0)[1];
    assert.ok(rear < y50 && rear > y100, 'its tail lies beyond the 50 ft mark and before the 100 ft one');
    // seen from behind the car the road is much foreshortened, which is why the marks are needed: those 70 ft take up
    // less of the picture's height than twice the car's own length does
    const nose = drive.project(drive.EGO_NOSE, 0, 0)[1], tail = drive.project(drive.EGO_NOSE - 5.26, 0, 0)[1];
    assert.ok((nose - rear) / (tail - nose) < 2, 'a gap of four car lengths is drawn ' + ((nose - rear) / (tail - nose)).toFixed(2) + ' car lengths long');
    // ticks: one on each side of the lane for every mark and for every half step, as strokes
    const lines = cv => cv.calls.filter(c => c[0] === 'line').length;
    assert.ok(lines(draw([lane(0)], { unit: 'mph' })) - lines(draw([lane(0)], { unit: 'mph' }, { marks: false })) >= 2 * 2 * feet.length - 2);
    // none: switched off; no lane of the car's own (no road, or only a lane that is a guess); and they follow the car's lane where it lies
    assert.deepEqual(numbers(draw([lane(0)], { unit: 'mph' }, { marks: false })), []);
    assert.deepEqual(numbers(draw([], { unit: 'mph' })), []); assert.deepEqual(numbers(draw([lane(3.5)], { unit: 'mph' })), []);
    assert.deepEqual(numbers(draw([lane(0, { own: false, guess: true })], { unit: 'mph' })), []);
    const shifted = numbers(draw([lane(0.6), lane(4.1)], { unit: 'mph' }));
    assert.ok(Math.abs(shifted[0].x - 4 - drive.project(drive.EGO_NOSE + 15.24, 0.6 - 1.75 - 0.12, 0.015)[0]) < 0.01);
    // fog: the marks end where the picture does
    const fog = numbers(draw([lane(0)], { unit: 'mph', sky: { kind: 'fog', reach: 40 } }));
    assert.ok(fog.length >= 1 && fog.length < feet.length, 'in fog: ' + fog.map(t => t.text).join(', '));
    assert.deepEqual(drive.MARKS, { feet: [50, 300], metres: [20, 100] });
});
