'use strict';
// The road ahead from the navigation's map: reading the answers, the place on the path, what the
// map adds to the picture (a divider and the road's line beyond the camera), and the Map page.
// And the lanes themselves, which come from the car: two on each side of its own.
const test = require('node:test');
const assert = require('node:assert/strict');
const ahead = require('../apps/road_sight/ahead');
const { Book, Place, read, roadText, attributes, lineOf, headingAt, pointAt, speedOf, numberOf, travelOf, streetOf, pointsOf, plain, ATTRIBUTE, ID } = ahead;
const { Steady, pathAt, slopeAt, measureLanes, FARS, TIME } = require('../apps/road_sight/steady');
const scene = require('../apps/road_sight/scene');
const view = require('../apps/road_sight/view');
const services = require('../apps/road_sight/services');
const { simulatedDrive } = require('../tools/preview.cjs');
const { stubCanvas } = require('../tools/stub-canvas.cjs');
const texts = cv => cv.texts.map(t => t.text);

const descriptor = id => ({ tileDescriptor: { productId: 1, tileId: 99, updateRegionId: 2 }, linkId: id });
const link = (id, length, positive) => ({ linkDescriptor: descriptor(id), nextLinks: [], isPositiveDirection: positive !== false, length: length });
const value = (mark, v, scope, at) => ({ scope: scope || 'LINK_SCOPE', direction: mark, range: { start: at || 0, end: at || 0 }, source: 'CORE_MAP', value: v });
const street = name => [value('DIRECTION_BOTH', { adasStreetTypeValue: name })];
const travel = name => [value('DIRECTION_BOTH', { travelDirectionValue: name })];
const limit = n => [value('DIRECTION_POSITIVE', { intValue: n })];
// Shape points for a list of [east, north] metres from an invented point.
const coords = pts => pts.map(p => ({ coordinatesValid: true, longitude: 0.02 + p[0] / (111320 * Math.cos(0.02 * Math.PI / 180)), latitude: 0.02 + p[1] / 110540 }));
const shape = pts => [value('DIRECTION_BOTH', { coordinateListValue: coords(pts) })];

test('the nine things an app can ask the map for: no lane count among them', () => {
    // read off the map program's own table (firmware 21-07) and confirmed by the test car's answer: 1 2 3 4 5 6 7 9 for one stretch
    assert.deepEqual(ATTRIBUTE, { 1: 'StreetType', 2: 'FunctionalRoadClass', 3: 'TravelDirection', 4: 'AverageSpeedMap', 5: 'AverageSpeedWithTraffic', 6: 'SpeedLimit',
        7: 'ShapePoints', 8: 'DangerousCurve', 9: 'TrafficLight' });
    assert.deepEqual([ID.street, ID.travel, ID.limit, ID.shape, ID.light], [1, 3, 6, 7, 9]);
    assert.ok(!Object.keys(ATTRIBUTE).some(n => /Lane/.test(ATTRIBUTE[n])));
});

test('an answer is read whatever form it arrives in: the map of numbers, the marks, the kinds of value', () => {
    const entry = map => attributes({ linkDescriptor: descriptor(1), attributeMap: map });
    const one = [{ direction: 1, scope: 3, range: { start: 100, end: 900 }, value: { intValue: 2 } }];
    const expected = { 6: [{ mark: 'positive', scope: 'range', start: 100, end: 900, value: { intValue: 2 } }] };
    assert.deepEqual(entry({ 6: one }), expected, 'an object');
    assert.deepEqual(entry([[6, one]]), expected, 'a list of pairs');
    assert.deepEqual(entry([{ key: 6, value: one }]), expected, 'a list of key and value');
    assert.deepEqual(entry(new Map([[6, one]])), expected, 'a Map');
    assert.deepEqual(entry({ 6: one[0] }), expected, 'a single value in place of a list');
    assert.deepEqual(entry(null), {}); assert.deepEqual(attributes(undefined), {});
    assert.deepEqual(entry({ 6: [{ direction: 'DIRECTION_NEGATIVE', scope: 'LINK_SCOPE', value: 3 }] })[6][0], { mark: 'negative', scope: 'link', start: null, end: null, value: 3 });
    assert.equal(entry({ 6: [{ direction: 'DIRECTION_BOTH', value: 1 }] })[6][0].mark, 'both'); assert.equal(entry({ 6: [{ value: 1 }] })[6][0].mark, '');
    // the kinds of value
    assert.deepEqual([numberOf({ intValue: 45 }), numberOf(50), numberOf({ floatValue: 13.5 }), numberOf({ intValue: 0, doubleValue: 27.5 }), numberOf({ boolValue: true }), numberOf({ intValue: 0 }), numberOf(null)],
        [45, 50, 13.5, 27.5, null, null, null]);
    assert.deepEqual([travelOf({ travelDirectionValue: 'BOTH_DIRECTIONS' }), travelOf({ travelDirectionValue: 2 }), travelOf(3), travelOf({ travelDirectionValue: 1 }), travelOf({ intValue: 4 })], ['both', 'positive', 'negative', 'none', '']);
    assert.deepEqual([streetOf({ adasStreetTypeValue: 18 }), streetOf({ adasStreetTypeValue: 'URBAN_ONEWAY' }), streetOf({ adasStreetTypeValue: 99 }), streetOf({})], ['MOTORWAY', 'URBAN_ONEWAY', '', '']);
    assert.deepEqual(pointsOf({ coordinateListValue: [{ longitude: 1, latitude: 2 }, { longitude: 1, latitude: 200 }, { coordinatesValid: false, longitude: 1, latitude: 2 }, { longitude: 'x', latitude: 2 }] }), [[1, 2]],
        'points marked not valid, out of the world or not numbers are left out');
    assert.equal(speedOf({ scene: { egoVehicle: { absoluteVelocityX: 13.4 } } }), 13.4); assert.equal(speedOf({ value: { scene: { egoVehicle: { absoluteVelocityX: 7 } } } }), 7); assert.equal(speedOf({}), null);
    // a value in words for the Map page: what is filled in, and coordinates only counted
    assert.equal(plain({ intValue: 3, boolValue: false, floatValue: 0, coordinateListValue: [] }), 'int:3');
    assert.equal(plain({ coordinateListValue: coords([[0, 0], [0, 50]]) }), '2 points');
    assert.equal(plain({ byteBufferValue: Buffer.from([1, 2, 255]) }), 'byteBuffer:hex:0102ff'); assert.equal(plain({ intValue: 0 }), '0'); assert.equal(plain(undefined), '--');
});

test('the kind of road: one way or both, with a divider or not; the answers are kept, added to and forgotten', () => {
    const book = new Book(), id = ahead.idOf(descriptor(1));
    assert.equal(book.answered(), 0);
    book.put(id, true, attributes({ attributeMap: { 1: street('URBAN_BOTH_DIRECTIONS'), 3: travel('BOTH_DIRECTIONS'), 6: limit(45) } }), 0);
    let here = read(book, null, [link(1, 80000)], 0).here;
    assert.deepEqual([here.known, here.oneway, here.divided, here.street, here.travel, here.limit], [true, false, false, 'URBAN_BOTH_DIRECTIONS', 'both', 45]);
    assert.equal(roadText(here), 'traffic both ways');
    // a later answer with fewer numbers does not wipe an earlier, fuller one; the numbers the map has sent are remembered
    book.put(id, true, attributes({ attributeMap: { 9: [value('DIRECTION_POSITIVE', { trafficLightValue: { trafficLightType: 'INTERSECTION' } }, 'POINT_SCOPE', 7000)] } }), 5);
    assert.deepEqual(Object.keys(book.get(id).pos.attrs), ['1', '3', '6', '9']); assert.deepEqual(book.numbers, [1, 3, 6, 9]);
    assert.equal(book.get(id).neg, null, 'only the direction asked about');
    // a motorway: one way by its kind, with a divider. A one-way street: one way, no divider. Travel direction alone decides too.
    const kinds = [['MOTORWAY', 'POSITIVE_DIRECTION', true, true, 'one way, with a divider'], ['URBAN_ONEWAY', 'POSITIVE_DIRECTION', true, false, 'one way'],
        ['URBAN_WITH_DIVIDING', 'BOTH_DIRECTIONS', true, true, 'one way, with a divider'], ['HIGHWAY', 'NEGATIVE_DIRECTION', true, false, 'one way'], ['HIGHWAY', 'BOTH_DIRECTIONS', false, false, 'traffic both ways']];
    kinds.forEach((k, i) => {
        const b = new Book();
        b.put(ahead.idOf(descriptor(20 + i)), true, attributes({ attributeMap: { 1: street(k[0]), 3: travel(k[1]) } }), 0);
        const h = read(b, null, [link(20 + i, 80000)], 0).here;
        assert.deepEqual([h.oneway, h.divided, roadText(h)], [k[2], k[3], k[4]], k[0] + ' ' + k[1]);
    });
    assert.equal(roadText({ known: false }), 'not asked yet'); assert.equal(roadText(null), 'not asked yet');
    assert.equal(roadText({ known: true, oneway: false, travel: '' }), 'direction of travel not sent');
    // a link that brought nothing is known as tried, not as answered
    const other = ahead.idOf(descriptor(2));
    book.miss(other, true, 7); assert.equal(book.has(other, true), false); assert.equal(book.tried(other, true), 7); assert.equal(book.answered(), 1); assert.equal(book.size(), 2);
    // what is neither on the path nor recent is forgotten
    book.keep([id], 11 * 60000); assert.equal(book.size(), 1); assert.ok(book.get(id));
});

test('the unit of the lengths is read off the shape, the links\' lines are joined whatever order their points come in, and links of one kind are one stretch', () => {
    const book = new Book();
    const put = (id, positive, map) => book.put(ahead.idOf(descriptor(id)), positive, attributes({ attributeMap: map }), 0);
    // three links northwards: 0 to 200 m, 200 to 500 m (its points stored from north to south), 500 to 900 m
    const north = (from, to) => { const pts = []; for (let y = from; y <= to; y += 50) pts.push([0, y]); return pts; };
    const urban = { 1: street('URBAN_BOTH_DIRECTIONS'), 3: travel('BOTH_DIRECTIONS'), 6: limit(45) };
    put(1, true, Object.assign({ 7: shape(north(0, 200)) }, urban));
    put(2, true, Object.assign({ 7: shape(north(200, 500).reverse()) }, urban));
    put(3, true, { 1: street('URBAN_WITH_DIVIDING'), 3: travel('POSITIVE_DIRECTION'), 6: limit(55), 7: shape(north(500, 900)),
        9: [value('DIRECTION_POSITIVE', { trafficLightValue: { trafficLightType: 'INTERSECTION' } }, 'POINT_SCOPE', 31200)] });
    const path = [link(1, 20000), link(2, 30000), link(3, 40000), link(4, 250000)];
    const place = new Place();
    place.path(path); place.current({ valid: true, link: descriptor(1), offset: 0.25, vehicleOrientation: true }); place.move(10, 1000); place.move(10, 1100);
    const r = read(book, place, path, 1100);
    assert.deepEqual([r.state, r.links, r.unit, r.byShape, Math.round(r.total)], ['answered', 4, 'cm', true, 3400]);
    assert.equal(r.line.links, 3); assert.ok(Math.abs(r.line.len - 900) < 1, 'the three lines joined: ' + r.line.len);
    assert.deepEqual(r.line.starts.map(Math.round), [0, 200, 500]);
    assert.ok(Math.abs(pointAt(r.line, 350)[1] - 350) < 1 && Math.abs(pointAt(r.line, 350)[0]) < 1, 'the turned link runs northwards like the others');
    assert.ok(Math.abs(headingAt(r.line, 400) - Math.PI / 2) < 0.01, 'north is a quarter turn to the left of east');
    // the car is a quarter into the first link, plus the metre driven since
    assert.ok(Math.abs(r.place.into - 51) < 0.01, String(r.place.into)); assert.match(r.place.how, /offset/); assert.ok(Math.abs(r.s - 51) < 0.5);
    assert.deepEqual([r.here.oneway, r.here.divided, r.here.limit], [false, false, 45]);
    assert.ok(Math.abs(r.here.to - 449) < 0.5, 'this kind of road holds for the rest of this link and the next: ' + r.here.to);
    assert.deepEqual(r.stretches.map(s => [Math.round(s.from), Math.round(s.len), s.oneway, s.divided, s.limit, s.known, s.lights, s.shape]),
        [[0, 449, false, false, 45, true, 0, true], [449, 400, true, true, 55, true, 1, true], [849, 2500, false, false, null, false, 0, false]]);
    // everything that was sent about the current stretch, number by number
    assert.deepEqual(r.sent.map(row => row[0]), ['1 StreetType', '2 FunctionalRoadClass', '3 TravelDirection', '4 AverageSpeedMap', '5 AverageSpeedWithTraffic', '6 SpeedLimit', '7 ShapePoints', '8 DangerousCurve', '9 TrafficLight']);
    assert.deepEqual([r.sent[0][1], r.sent[1][1], r.sent[5][1], r.sent[6][1]], ['adasStreetType:URBAN_BOTH_DIRECTIONS (marked both)', 'nothing', 'int:45 (marked positive)', '5 points (marked both)']);
    assert.deepEqual(r.numbers, [1, 3, 6, 7, 9]);
    // a point on the stretch is named as sent
    const third = read(book, null, path.slice(2), 0);
    assert.match(third.sent[8][1], /^trafficLight:.*INTERSECTION.* \(marked positive, point 31200\)$/);
    // a link whose line does not join the one before ends the line; one without points too
    const apart = [{ pts: [[0, 0], [0, 100]], positive: true }, { pts: [[500, 100], [500, 300]], positive: true }];
    assert.equal(lineOf(apart).links, 1); assert.equal(lineOf([{ pts: null, positive: true }]), null);
    assert.equal(lineOf([{ pts: [[0, 0], [0, 100]], positive: true }, { pts: null }, { pts: [[0, 100], [0, 200]] }]).links, 1);
    // one link alone: its points are taken as stored along its positive direction
    assert.deepEqual(lineOf([{ pts: [[0, 0], [0, 100]], positive: false }]).pts[0], [0, 100]);
    // without shape points the unit is judged by the path's total, which the service keeps at 3 km or more
    const bare = new Book();
    assert.equal(read(bare, null, [link(1, 300000)], 0).unit, 'cm'); assert.equal(read(bare, null, [link(1, 3000)], 0).unit, 'm'); assert.equal(read(bare, null, [link(1, 3000000)], 0).unit, 'mm');
    assert.deepEqual([read(bare, null, [link(1, 300000)], 0).state, read(bare, null, [], 0).state, read(bare, null, [], 0).here], ['not asked yet', 'no path', null]);
});

test('the place on the path: counted from each link change, set right by how the count has compared with the map, and given up when it cannot be right', () => {
    const place = new Place(), a = link(1, 20000), b = link(2, 30000), c = link(3, 40000, false), key = l => ahead.keyOf(l);
    assert.equal(place.where(0, key(a)).into, null);
    place.path([a, b, c]);
    place.move(10, 1000);
    assert.deepEqual([place.where(1000, key(a)).into, place.where(1000, key(a)).how], [null, 'not known until the next stretch begins'], 'the first link was not seen from its start');
    // the navigation's offset as the test car sent it (163.894 on a stretch of 164 m, with the car 75 m into it) is not a place: shown, not used
    place.current({ valid: true, link: descriptor(1), offset: 163.894, vehicleOrientation: true });
    assert.deepEqual([place.where(1000, key(a)).into, place.where(1000, key(a)).offset], [null, 163.894]);
    // were it a share of the link, along its positive direction, it would be used until the first link change
    place.current({ valid: true, link: descriptor(1), offset: 0.5, vehicleOrientation: true });
    assert.equal(place.where(1000, key(a)).into, 100);
    place.move(10, 2000);
    assert.equal(place.where(2000, key(a)).into, 110, 'and the metres driven since');
    assert.equal(place.where(2500, key(a)).into, 115, 'carried on between speed messages');
    place.current({ valid: true, link: descriptor(1), offset: 0.75 });
    assert.equal(place.where(2000, key(a)).into, 150, 'a new offset starts the count again');
    place.current({ valid: true, link: descriptor(7), offset: 0.1 }); assert.equal(place.where(2000, key(a)).into, 150, 'an offset for another link is not used');
    assert.equal(place.where(2000, key(b)).into, null, 'asked about another link than the one the car is on');
    // the path's first link changes: the car has just entered it
    place.path([b, c]);
    assert.deepEqual([place.where(2000, key(b)).into, place.where(2000, key(b)).how], [0, 'counted since this stretch began']);
    for (let t = 2100; t <= 12000; t += 100) place.move(10, t);
    assert.ok(Math.abs(place.where(12000, key(b)).into - 100) < 0.01);
    // no speed for a while: not counted on
    assert.equal(place.where(12000 + 3001, key(b)).into, null); assert.match(place.where(12000 + 3001, key(b)).how, /speed is missing/);
    // counted well past the link's end without a new path: lost
    for (let t = 12100; t <= 50000; t += 100) place.move(10, t);
    assert.equal(place.where(50000, key(b)).into, null); assert.match(place.where(50000, key(b)).how, /^lost/);
    // a link driven on the negative way: a share counts from its other end
    const back = new Place();
    back.path([c]); back.current({ valid: true, link: descriptor(3), offset: 0.25 }); back.move(0, 0);
    assert.equal(back.where(0, key(c)).into, 300);
    // links driven from start to end show how the count compares with the map; a speed in km/h is noticed and allowed for
    const fast = new Place(), links = [1, 2, 3, 4, 5].map(i => link(i, 36000));
    fast.path(links); let t = 0;
    for (let i = 1; i < 5; i++) { for (let k = 0; k < 360; k++) { t += 100; fast.move(36, t); } fast.path(links.slice(i)); }   // 360 m at "36": ten metres a second sent as km/h
    assert.ok(Math.abs(fast.where(t, key(links[4])).ratio - 3.6) < 0.05, 'counted 3.6 times the map\'s length'); assert.equal(fast.scale, 3.6);
    for (let k = 0; k < 100; k++) { t += 100; fast.move(36, t); }
    assert.ok(Math.abs(fast.where(t, key(links[4])).into - 100) < 1, 'ten seconds at 36 km/h are 100 m: ' + fast.where(t, key(links[4])).into);
    // as on the test car: the count comes to 0.93 of the map's lengths. After three links it is set right by that much.
    const near = new Place(), six = [1, 2, 3, 4, 5, 6].map(i => link(i, 20000));
    near.path(six); t = 0;
    for (let i = 1; i < 5; i++) { for (let k = 0; k < 186; k++) { t += 100; near.move(10, t); } near.path(six.slice(i)); }   // 186 m counted on each 200 m link
    assert.ok(Math.abs(near.where(t, key(six[4])).ratio - 0.93) < 0.005); assert.ok(Math.abs(near.scale - 0.93) < 0.005);
    for (let k = 0; k < 93; k++) { t += 100; near.move(10, t); }
    assert.ok(Math.abs(near.where(t, key(six[4])).into - 100) < 0.5, '93 m counted are 100 m of the map: ' + near.where(t, key(six[4])).into);
});

/* ---------- the picture's memory: lanes from the car, a divider and the road's line from the map ---------- */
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
const kinds = v => v.road.lanes.filter(l => l.alpha > 0).map(l => [Math.round(l.y * 10) / 10, l.kind]);
const said = (sure, kind) => ({ sure: sure, exists: sure !== null && sure >= 0.5, kind: kind || '' });
const none = said(null);

test('the lanes come from the car: two on each side of its own, each with its direction', () => {
    const ownLines = [cameraLine(0, 1.75, 'DASHED'), cameraLine(1, -1.75, 'SOLID')];
    const lanesOf = m => measureLanes(Object.assign({ lanes: ownLines, laneWidth: 3.5 }, m), 3.5).map(l => [l.y, l.kind]).sort((a, b) => b[0] - a[0]);
    // the car in the right lane of a road with two lanes each way: a lane its way on the left, a lane against beyond that one
    const fourLane = { left: said(0.97, 'same way'), leftNext: said(0.9, 'oncoming'), right: said(0.05), rightNext: none };
    assert.deepEqual(lanesOf({ beside: fourLane }), [[7, 'oncoming'], [3.5, 'same'], [0, 'same']]);
    // two lanes on each side: five in all, which is as far as the car's own data goes
    assert.deepEqual(lanesOf({ beside: { left: said(0.9, 'same way'), leftNext: said(0.8, 'same way'), right: said(0.9, 'same way'), rightNext: said(0.7, 'hard shoulder') } }),
        [[7, 'same'], [3.5, 'same'], [0, 'same'], [-3.5, 'same'], [-7, 'shoulder']]);
    // nothing lies beyond a hard shoulder, and a lane beyond is not drawn without the one before it
    assert.deepEqual(lanesOf({ beside: { left: said(0.9, 'hard shoulder'), leftNext: said(0.9, 'same way'), right: said(0.1), rightNext: said(0.9, 'same way') } }), [[3.5, 'shoulder'], [0, 'same']]);
    // without the car's word on its lanes only what the camera measures is there
    assert.deepEqual(lanesOf({ beside: null }), [[0, 'same']]);
    // the camera has measured the far line of the left lane: the lane beyond starts at that line
    const wide = lanesOf({ lanes: ownLines.concat([cameraLine(2, 5.55, 'DASHED')]), beside: fourLane });
    assert.deepEqual(wide.map(l => [Math.round(l[0] * 100) / 100, l[1]]), [[7.3, 'oncoming'], [3.65, 'same'], [0, 'same']]);
    // BMW's scene gives the lanes it shows (three at most); the car's lane detection adds what lies beyond, and a neighbour BMW leaves out
    const bmw = ys => ({ lanes: ys.map((y, i) => ({ id: i + 1, y: y, wide: 3.5 })), objects: [] });
    assert.deepEqual(lanesOf({ bmw: bmw([3.5, 0, -3.5]), beside: { left: said(0.9, 'same way'), leftNext: said(0.9, 'oncoming'), right: said(0.9, 'same way'), rightNext: said(0.1) } }),
        [[7, 'oncoming'], [3.5, 'same'], [0, 'same'], [-3.5, 'same']]);
    assert.deepEqual(lanesOf({ bmw: bmw([0]), beside: fourLane }), [[7, 'oncoming'], [3.5, 'same'], [0, 'same']]);
    // in the picture's memory: the lane against gets the tint for oncoming traffic, and a solid line where the two directions meet
    const view = run(new Steady(), 1000, 12, () => ({ lanes: ownLines, beside: fourLane })).pop();
    assert.deepEqual(kinds(view), [[7, 'oncoming'], [3.5, 'same'], [0, 'same']]);
    assert.deepEqual(view.road.edges.map(e => [Math.round(e.y * 100) / 100, e.type]), [[8.75, 'SOLID'], [5.25, 'SOLID'], [1.75, 'DASHED'], [-1.75, 'SOLID']]);
});

test('the map adds a divider where the road has one and the car shows where its side ends; it never adds a lane', () => {
    const divided = more => ({ here: Object.assign({ known: true, oneway: true, divided: true, street: 'MOTORWAY', travel: 'positive', limit: null, to: 300 }, more), line: null, s: null });
    // the car in the left lane of a divided road: a yellow line on its left, one lane seen on its right
    const m = { lanes: [cameraLine(0, 1.75, 'SOLID', 'YELLOW'), cameraLine(1, -1.75, 'DASHED')], beside: { left: said(0.1), leftNext: none, right: said(0.9, 'same way'), rightNext: said(0.1) } };
    const a = run(new Steady(), 1000, 12, () => Object.assign({ ahead: divided() }, m)).pop();
    assert.deepEqual(kinds(a), [[3, 'median'], [0, 'same'], [-3.5, 'same']]);
    assert.deepEqual(a.mapped, { divider: true, line: false, why: '', lineWhy: 'no course of the road from the map yet' });
    const strip = a.road.lanes[0];
    assert.deepEqual([strip.guess, strip.map, strip.to], [true, true, 300], 'a divider has no lane lines, nothing is put on it, and it ends where the kind of road changes');
    // the same without the map, and on a road the map does not call divided: no divider
    assert.deepEqual(kinds(run(new Steady(), 1000, 12, () => m).pop()), [[0, 'same'], [-3.5, 'same']]);
    const twoWay = run(new Steady(), 1000, 12, () => Object.assign({ ahead: divided({ oneway: false, divided: false, street: 'URBAN_BOTH_DIRECTIONS', travel: 'both' }) }, m)).pop();
    assert.deepEqual(kinds(twoWay), [[0, 'same'], [-3.5, 'same']]); assert.equal(twoWay.mapped.why, '');
    // nothing says where the car's side of the road ends (a dashed white line on the left, and the car not sure there is no lane): no divider
    const open = { lanes: [cameraLine(0, 1.75, 'DASHED'), cameraLine(1, -1.75, 'DASHED')], beside: { left: said(0.4), leftNext: none, right: said(0.9, 'same way'), rightNext: none } };
    const b = run(new Steady(), 1000, 12, () => Object.assign({ ahead: divided() }, open)).pop();
    assert.deepEqual(kinds(b), [[0, 'same'], [-3.5, 'same']]); assert.equal(b.mapped.why, 'the car\'s lanes do not say where the road ends');
    // the car is sure that there is no lane beyond the one on its left: the divider comes after that lane
    const sure = { lanes: [cameraLine(0, 1.75, 'DASHED'), cameraLine(1, -1.75, 'SOLID')], beside: { left: said(0.9, 'same way'), leftNext: said(0.05), right: said(0.1), rightNext: none } };
    assert.deepEqual(kinds(run(new Steady(), 1000, 12, () => Object.assign({ ahead: divided() }, sure)).pop()), [[6.5, 'median'], [3.5, 'same'], [0, 'same']]);
    // the car reports a lane against on that side: it is believed, and no divider is drawn between
    const against = { lanes: [cameraLine(0, 1.75, 'DASHED'), cameraLine(1, -1.75, 'SOLID')], beside: { left: said(0.9, 'oncoming'), leftNext: none, right: said(0.1), rightNext: none } };
    const c = run(new Steady(), 1000, 12, () => Object.assign({ ahead: divided() }, against)).pop();
    assert.deepEqual(kinds(c), [[3.5, 'oncoming'], [0, 'same']]); assert.equal(c.mapped.why, 'the car reports a lane against on that side');
    // a stretch the map has not answered for: nothing, and it says so
    assert.equal(run(new Steady(), 1000, 12, () => Object.assign({ ahead: divided({ known: false }) }, m)).pop().mapped.why, 'not asked yet');
});

test('the navigation\'s lane row adds the lanes the car does not report, where it fits what the car sees', () => {
    // a row of n lanes, the rightmost one to take for an exit; `car`: which of them the navigation says the car is in
    const row = (n, car, more) => ({ row: Object.assign({ lanes: Array.from({ length: n }, (x, i) => ({ take: i === n - 1 ? ['SLIGHT_RIGHT'] : [], other: i === n - 1 ? [] : ['STRAIGHT_ON'], on: i === n - 1, info: 'NONE' })),
        markers: [], car: car, best: null, moreLeft: false, moreRight: false }, more) });
    const lines = [cameraLine(0, 1.75, 'DASHED'), cameraLine(1, -1.75, 'DASHED')];
    // the car sees one lane on each side of its own; the navigation has five, the car in the fourth from the left
    const seen = { lanes: lines, beside: { left: said(0.9, 'same way'), leftNext: none, right: said(0.9, 'same way'), rightNext: none } };
    const a = run(new Steady(), 1000, 12, () => Object.assign({ nav: row(5, 3) }, seen)).pop();
    assert.deepEqual(kinds(a), [[10.5, 'same'], [7, 'same'], [3.5, 'same'], [0, 'same'], [-3.5, 'same']]);
    assert.deepEqual(a.road.lanes.map(l => l.map), [true, true, false, false, false], 'the two the car does not report are the navigation\'s');
    assert.deepEqual(a.guided, { used: true, added: 2, car: 3, how: 'as the navigation says', why: '' });
    // the arrows: one entry for each lane of the row, at the lane it belongs to
    assert.deepEqual(a.guide.map(g => [Math.round(g.y * 10) / 10, g.take, g.other, g.on]),
        [[10.5, [], ['STRAIGHT_ON'], false], [7, [], ['STRAIGHT_ON'], false], [3.5, [], ['STRAIGHT_ON'], false], [0, [], ['STRAIGHT_ON'], false], [-3.5, ['SLIGHT_RIGHT'], [], true]]);
    // without the row: the car's three lanes, and no arrows
    const bare = run(new Steady(), 1000, 12, () => seen).pop();
    assert.deepEqual(kinds(bare), [[3.5, 'same'], [0, 'same'], [-3.5, 'same']]); assert.equal(bare.guided, null); assert.deepEqual(bare.guide, []);
    // the row has fewer lanes on a side than the car sees there: it does not describe this stretch of road, and nothing is drawn from it
    const b = run(new Steady(), 1000, 12, () => Object.assign({ nav: row(3, 2) }, seen)).pop();
    assert.deepEqual(kinds(b), [[3.5, 'same'], [0, 'same'], [-3.5, 'same']]);
    assert.deepEqual(b.guided, { used: false, added: 0, car: null, how: '', why: 'the row does not fit the lanes the car reports' }); assert.deepEqual(b.guide, []);
    // the row has more lanes on a side where the car sees the road end (a yellow line on its left): not used either
    const yellow = { lanes: [cameraLine(0, 1.75, 'SOLID', 'YELLOW'), cameraLine(1, -1.75, 'DASHED')], beside: { left: said(0.05), leftNext: none, right: said(0.9, 'same way'), rightNext: none } };
    assert.equal(run(new Steady(), 1000, 12, () => Object.assign({ nav: row(4, 2) }, yellow)).pop().guided.why, 'the row does not fit the lanes the car reports');
    // the navigation does not say which lane the car is in: the yellow line on the car's left places it in the leftmost one
    const c = run(new Steady(), 1000, 12, () => Object.assign({ nav: row(4, null) }, yellow)).pop();
    assert.deepEqual(kinds(c), [[0, 'same'], [-3.5, 'same'], [-7, 'same'], [-10.5, 'same']]);
    assert.deepEqual([c.guided.used, c.guided.car, c.guided.added, c.guided.how], [true, 0, 2, 'by the road\'s end on the left']);
    // ... and where nothing shows on which side the road ends, the row is not used
    const d = run(new Steady(), 1000, 12, () => Object.assign({ nav: row(4, null) }, seen)).pop();
    assert.equal(d.guided.why, 'which lane of the row the car is in is not known'); assert.equal(kinds(d).length, 3);
    // the row shows only some of the lanes on the left ("..."): more lanes there than it has are no contradiction
    const e = run(new Steady(), 1000, 12, () => Object.assign({ nav: row(2, 0, { moreLeft: true }) }, seen)).pop();
    assert.deepEqual([e.guided.used, e.guided.added, kinds(e).length], [true, 0, 3]);
    // on a divided road the row's last lane on the inner side is where the divider goes; without the row nothing says where the road ends
    const divided = { here: { known: true, oneway: true, divided: true, street: 'MOTORWAY', travel: 'positive', limit: null, to: 300 }, line: null, s: null };
    const f = run(new Steady(), 1000, 12, () => Object.assign({ nav: row(5, 3), ahead: divided }, seen)).pop();
    assert.ok(f.road.lanes.some(l => l.kind === 'median' && Math.abs(l.y - 13.45) < 0.05), JSON.stringify(kinds(f))); assert.equal(f.mapped.divider, true);
    assert.equal(run(new Steady(), 1000, 12, () => Object.assign({ ahead: divided }, seen)).pop().mapped.divider, false);
});

test('the drive view with the lane row: one more lane and arrows on the road; switched off, the picture is as before', async () => {
    const data = await simulatedDrive();
    const shot = more => {
        const cv = stubCanvas(), steady = new Steady();
        for (let at = 3482, i = 1; at < 5000; at += 66, i++) {
            const picture = scene.build(data.snapshot);
            if (more.navLanes === false) picture.nav.row = null;
            steady.update(Object.assign(picture, { stamps: { camera: -i, scene: -i, lanes: -i } }), at);
        }
        view.draw(cv, Object.assign({ snapshot: data.snapshot, liveOnly: false, page: 0, scroll: 0, now: 5000, trail: data.trail, details: false, steady: steady }, more));
        return { cv: cv, lanes: steady.lanes.filter(l => l.kind === 'same' && l.alpha > 0).length };
    };
    const quads = cv => cv.calls.filter(c => c[0] === 'quad').length;
    const on = shot({}), off = shot({ navLanes: false });
    assert.deepEqual([on.lanes, off.lanes], [4, 3], 'the fourth lane the car\'s way is the navigation\'s');
    assert.ok(quads(on.cv) > quads(off.cv) + 15, 'a lane, its line and the arrows: ' + quads(on.cv) + ' against ' + quads(off.cv));
    assert.deepEqual(texts(on.cv), texts(off.cv), 'nothing is written on the drive view about it');
    // the details view names the row as sent and what was drawn from it
    const details = texts(shot({ details: true }).cv);
    assert.ok(details.indexOf('navigation lanes: S | [S] | sR+S* | sR* (car 1, best 2 as sent)') >= 0, JSON.stringify(details.filter(t => /^navigation/.test(t))));
    assert.ok(details.indexOf('lane row drawn: +1 lane your way, car in lane 2 of 4 from the left, as the navigation says') >= 0, JSON.stringify(details.filter(t => /^lane row/.test(t))));
    const quiet = texts(shot({ details: true, navLanes: false }).cv);
    assert.ok(quiet.indexOf('lane row not drawn: switched off in the settings') >= 0 && quiet.indexOf('navigation lanes: S | [S] | sR+S* | sR* (car 1, best 2 as sent)') >= 0, JSON.stringify(quiet.filter(t => /lane row|navigation/.test(t))));
});

test('the lane row on the screen: a plate as the cluster shows it, white arrows for the route in every lane of it, and road under a stopped vehicle', async () => {
    const drive = require('../apps/road_sight/drive');
    const flat = { a: 0, c: 0, k: 0, reach: 40, far: null, lanes: [], edges: [] };
    const draw = (guide, more) => { const cv = stubCanvas(); drive.drawDrive(cv, Object.assign({ signs: [], live: true }, more), { road: flat, users: [], lead: null, light: null, travel: 0, depth: 115, guide: guide }, 0, false); return cv; };
    const quadColours = cv => cv.colours.filter((c, i) => cv.calls[i][0] === 'quad');
    // the arrows' own shapes: what is drawn with the arrows and not without them (the own car comes after them)
    const arrows = guide => { const all = quadColours(draw(guide)), base = quadColours(draw([])); return all.slice(0, all.length - base.length); };
    const lane = (y, take, other, on) => ({ y: y, wide: 3.5, alpha: 1, take: take, other: other, on: on, info: 'NONE' });
    // two lanes straight on, one of them marked as recommended: both arrows are the same white (0.8.0 drew the other one faint)
    const both = arrows([lane(3.5, ['STRAIGHT_ON'], [], false), lane(0, ['STRAIGHT_ON'], [], true)]);
    assert.equal(both.length, 4, 'a stem and a head for each'); assert.equal(both.filter((c, i, a) => a.indexOf(c) === i).length, 1, JSON.stringify(both));
    // an arrow that is not the route's is fainter
    const mixed = arrows([lane(3.5, [], ['STRAIGHT_ON'], false), lane(0, ['STRAIGHT_ON'], [], true)]);
    assert.equal(mixed.filter((c, i, a) => a.indexOf(c) === i).length, 2); assert.equal(mixed.indexOf(both[0]) >= 0, true);
    // the plate: there with a lane row, with a box for every lane of every row; not there without one, or with the drawing switched off
    const row = { lanes: [{ take: ['STRAIGHT_ON'], other: [], on: false, info: 'NONE' }, { take: ['STRAIGHT_ON'], other: [], on: true, info: 'NONE' }], markers: ['DASHED'], car: 1, moreLeft: false, moreRight: false,
        next: [{ lanes: [{ take: ['STRAIGHT_ON'], other: [], on: false, info: 'NONE' }, { take: ['STRAIGHT_ON'], other: [], on: false, info: 'NONE' }, { take: [], other: ['RIGHT'], on: false, info: 'NONE' }], markers: ['DASHED', 'SOLID'], moreLeft: false, moreRight: false }] };
    const plates = cv => cv.calls.filter(c => c[0] === 'roundRect').length, shapes = cv => cv.calls.length;
    const none = draw([], {}), shown = draw([], { nav: { row: row } }), off = draw([], { nav: { row: row }, rowShown: false });
    assert.equal(plates(shown), plates(none) + 2, 'a plate and its thin rim'); assert.equal(plates(off), plates(none)); assert.equal(shapes(off), shapes(none));
    assert.ok(shapes(shown) >= shapes(none) + 1 + 5 * 2, 'at least a stem and a head for each of the five lanes: ' + (shapes(shown) - shapes(none)));
    const two = draw([], { nav: { row: Object.assign({}, row, { next: [] }) } });
    assert.ok(shapes(two) < shapes(shown), 'one row is a smaller plate than two');
    assert.deepEqual(texts(shown), texts(none), 'the plate has no words');
    // the app's own page with the invented drive: the plate is on the drive view
    const data = await simulatedDrive(), page = stubCanvas(), quiet = stubCanvas();
    view.draw(page, { snapshot: data.snapshot, liveOnly: false, page: 0, scroll: 0, now: 5000, trail: data.trail, details: false, steady: new Steady() });
    view.draw(quiet, { snapshot: data.snapshot, liveOnly: false, page: 0, scroll: 0, now: 5000, trail: data.trail, details: false, steady: new Steady(), navLanes: false });
    assert.equal(plates(page), plates(quiet) + 2, 'the plate and its thin rim');
    // a vehicle that stands outside every lane the car reports (a queue at a light) has road under it; one the car calls parked has not
    const lines = [cameraLine(0, 1.75, 'DASHED'), cameraLine(1, -1.75, 'SOLID')];
    const beside = state => ({ id: 5, kind: 'car', x: 20, y: 7, dist: 20, yaw: 0, len: 4.5, wid: 1.85, hgt: 1.5, tube: '', state: state, oncoming: false, crossing: false, speed: 0, brake: 0, flash: '', sure: null });
    const guessed = state => run(new Steady(), 1000, 20, () => ({ lanes: lines, camera: [beside(state)] })).pop().road.lanes.filter(l => l.guess && l.alpha > 0).length;
    assert.deepEqual([guessed('moving'), guessed('stopped'), guessed('parked')], [1, 1, 0]);
});

test('the road follows the map\'s course at once: beyond the camera\'s reach, and from the car itself where the camera sees no lines; the camera overrides it only when sure', () => {
    // a road that runs straight for 150 m and then bends to the left
    const bend = (from, turn) => { const pts = [[0, 0]]; let x = 0, y = 0, h = Math.PI / 2; for (let d = 0; d < 600; d += 5) { if (d >= from) h += turn * 5; x += 5 * Math.cos(h); y += 5 * Math.sin(h); pts.push([x, y]); } return lineOf([{ pts: pts, positive: true }]); };
    const straightThenLeft = bend(150, 0.004), lines = [cameraLine(0, 1.75, 'DASHED'), cameraLine(1, -1.75, 'DASHED')];
    const s = new Steady(), frames = run(s, 1000, 60, () => ({ lanes: lines, ahead: { here: null, line: straightThenLeft, s: 20 } }));
    // from 0.9.3 the map's course is drawn from the first picture on (up to 0.9.2 only after it had agreed with the camera for a while)
    assert.ok(frames[0].road.far && frames[0].mapped.line, 'at once'); assert.equal(frames[0].mapped.lineWhy, ''); assert.ok(frames[3].depth > FARS.least);
    const view = frames[59], road = view.road;
    assert.ok(road.far && view.mapped.line);
    assert.ok(Math.abs(road.far.from - road.reach) < 0.01, 'from the end of the camera\'s reach'); assert.equal(road.far.to, FARS.most);
    assert.ok(Math.abs(pathAt(road, 100)) < 0.01, 'straight where the map is straight');
    // the bend starts 130 m ahead of the car: 60 m further on, half a turn of 0.004 a metre over 60 m is 7.2 m to the left
    assert.ok(Math.abs(pathAt(road, 190) - 7.2) < 0.6, 'to the left where the map bends left: ' + pathAt(road, 190));
    assert.ok(Math.abs(slopeAt(road, 190) - Math.tan(0.24)) < 0.03); assert.ok(pathAt(road, 240) > pathAt(road, 190));
    assert.ok(pathAt(road, 300) > pathAt(road, 240), 'carried on straight beyond the last point');
    assert.equal(pathAt(road, 30), 0, 'the camera keeps the road near the car');
    assert.ok(view.depth > 200 && view.depth <= FARS.most, 'the road is drawn further: ' + view.depth);
    assert.ok(frames[20].depth > FARS.least && frames[20].depth < view.depth, 'and grows into the distance instead of jumping');
    // a course that bends where the camera sees 60 m of straight road: the map stays for a moment, then the camera overrides it
    const doubted = run(new Steady(), 1000, 60, () => ({ lanes: lines, ahead: { here: null, line: bend(0, 0.01), s: 20 } })), wrong = doubted[59];
    assert.ok(doubted[10].road.far, 'not within the first second: the camera must be sure');
    // (the first picture counts as one millisecond, each further one as STEP)
    assert.equal(doubted.findIndex(f => !f.road.far), Math.ceil((TIME.farDoubt - 1) / STEP), 'after it has seen the road turn otherwise for ' + TIME.farDoubt + ' ms');
    assert.equal(wrong.road.far, null); assert.match(wrong.mapped.lineWhy, /the camera sees the road turn otherwise than the map has it/); assert.equal(wrong.depth, FARS.least);
    // ... but not where it sees only a few metres of line: 18 m say too little about how the road turns
    const few = [cameraLine(0, 1.75, 'DASHED'), cameraLine(1, -1.75, 'DASHED')].map(l => Object.assign(l, { end: 18 }));
    const kept = run(new Steady(), 1000, 60, () => ({ lanes: few, ahead: { here: null, line: bend(0, 0.004), s: 20 } })).pop();
    assert.ok(kept.road.reach < FARS.sure && kept.road.far, 'the map\'s course stays');
    // the camera sees no lines at all (a road without paint): the map's course is the road from the car itself
    const blind = run(new Steady(), 1000, 30, () => ({ ahead: { here: null, line: bend(40, 0.004), s: 20 } }));
    assert.equal(blind[0].road.far.from, 0); assert.equal(blind[29].road.far.from, 0);
    // the bend starts 20 m ahead of the car: 60 m further on it has carried the road 7.2 m to the left
    assert.ok(Math.abs(pathAt(blind[29].road, 80) - 7.2) < 0.6, 'the bend is drawn where the map has it: ' + pathAt(blind[29].road, 80));
    assert.equal(pathAt(blind[29].road, 15), 0, 'straight before it');
    // the lines come back: the place where the map takes over slides out to the end of the camera's reach, it does not jump
    const again = run(new Steady(), 1000, 40, i => ({ lanes: i < 20 ? [] : lines, ahead: { here: null, line: straightThenLeft, s: 20 } }));
    assert.equal(again[19].road.far.from, 0); assert.ok(again[22].road.far.from > 0 && again[22].road.far.from < 20, 'sliding: ' + again[22].road.far.from);
    assert.ok(Math.abs(again[39].road.far.from - again[39].road.reach) < 0.01);
    // without the place on the path, or with too little line left, nothing is drawn from it
    assert.match(run(new Steady(), 1000, 20, () => ({ lanes: lines, ahead: { here: null, line: straightThenLeft, s: null } })).pop().mapped.lineWhy, /place on the path/);
    assert.match(run(new Steady(), 1000, 20, () => ({ lanes: lines, ahead: { here: null, line: straightThenLeft, s: 560 } })).pop().mapped.lineWhy, /ends too soon/);
    // the line is dropped again when the place is lost, and the road shrinks back
    const back = run(s, 1000 + 60 * STEP, 40, () => ({ lanes: lines, ahead: { here: null, line: straightThenLeft, s: null } })).pop();
    assert.equal(back.road.far, null); assert.equal(back.depth, FARS.least);
    // a road that turns sharply away ends where it does
    const sharp = run(new Steady(), 1000, 60, () => ({ lanes: lines, ahead: { here: null, line: bend(100, 0.03), s: 0 } })).pop();
    assert.ok(sharp.road.far && sharp.road.far.to < 170, 'ends at the turn: ' + (sharp.road.far && sharp.road.far.to));
});

test('the drive view with the map: more road ahead; the Map page says what the map sent; switched off, the picture is as before', async () => {
    const data = await simulatedDrive();
    assert.deepEqual([data.ahead.state, data.ahead.here.oneway, data.ahead.here.street, data.ahead.here.limit, data.ahead.unit], ['answered', false, 'URBAN_BOTH_DIRECTIONS', 45, 'cm']);
    assert.deepEqual(data.ahead.asked, { asked: 1, answered: 1, failed: 0, state: 'answered', note: '3 links, numbers 1 2 3 4 5 6 7, 14 shape points', links: 3 }, 'one question for the three links of the path');
    const warm = withMap => {
        const steady = new Steady();
        for (let at = 3482, i = 1; at < 5000; at += 66, i++) steady.update(Object.assign(scene.build(data.snapshot), { ahead: withMap ? data.ahead : null, stamps: { camera: -i, scene: -i, lanes: -i } }), at);
        return steady;
    };
    const shot = (page, more) => { const cv = stubCanvas(); view.draw(cv, Object.assign({ snapshot: data.snapshot, liveOnly: false, page: page, scroll: 0, now: 5000, trail: data.trail, details: false, ahead: data.ahead }, more)); return cv; };
    const quads = cv => cv.calls.filter(c => c[0] === 'quad').length;
    const withMap = shot(0, { steady: warm(true) }), without = shot(0, { steady: warm(false), ahead: null }), off = shot(0, { steady: warm(false), mapRoad: false });
    assert.ok(quads(withMap) > quads(without), 'more road: ' + quads(withMap) + ' against ' + quads(without));
    assert.equal(quads(off), quads(without), 'switched off in the settings: drawn as without the map');
    assert.deepEqual(texts(withMap), texts(without), 'nothing is written on the drive view about it');
    // the lanes are the same with and without the map: they come from the car
    const lanesOf = steady => steady.lanes.filter(l => l.alpha > 0).map(l => [Math.round(l.y * 10) / 10, l.kind]);
    assert.deepEqual(lanesOf(warm(true)).filter(l => l[1] !== 'median'), lanesOf(warm(false)));
    assert.ok(lanesOf(warm(false)).some(l => l[0] === 7 && l[1] === 'oncoming'), 'the lane against beyond the left lane, from the car\'s lane detection: ' + JSON.stringify(lanesOf(warm(false))));
    // the details view names what the map says and what is drawn from it
    const details = texts(shot(0, { steady: warm(true), details: true }));
    assert.ok(details.indexOf('map road: traffic both ways | urban both directions | for 631 m | 74 m into the stretch') >= 0, JSON.stringify(details.filter(t => /^map/.test(t))));
    assert.ok(details.indexOf('drawn from the map: the course of the road') >= 0, JSON.stringify(details.filter(t => /^drawn/.test(t))));
    assert.ok(texts(shot(0, { steady: warm(false), details: true, mapRoad: false })).indexOf('drawn from the map: nothing') >= 0);
    // the Map page
    const page = view.pages(data.snapshot, false).findIndex(p => p.kind === 'map'), map = shot(page, {}), shown = texts(map);
    assert.equal(page, 1);
    ['MAP', 'The map answers.', 'asked 1, answered 1, failed 0, 3 stretches known', '3 stretches, 3.1 km   (lengths read as cm, checked against the road\'s shape)',
        '74 m into a stretch of 184 m, counted since this stretch began   |   offset as sent: 183.972',
        'traffic both ways   |   urban both directions   |   speed limit as sent: 45   |   holds for 631 m',
        'the map service gives an app no lane count (nine things only, listed below): the lanes are drawn from what the car sees',
        'now', 'in 631 m', '2.4 km', 'both ways', 'one way', 'urban with dividing', '55', 'divider, traffic light',
        '1 StreetType', 'adasStreetType:URBAN_BOTH_DIRECTIONS (marked both)', '6 SpeedLimit', 'int:45 (marked positive)', '7 ShapePoints', '14 points (marked both)', '9 TrafficLight', 'nothing',
        'numbers the map has sent so far: 1 2 3 4 5 6 7 9']
        .forEach(t => assert.ok(shown.indexOf(t) >= 0, t + ' in ' + JSON.stringify(shown)));
    for (const t of map.texts) { assert.ok(t.y - t.size * 0.8 >= 30, '"' + t.text + '" would be cut off at the top'); assert.ok(t.y <= 516, '"' + t.text + '" is below the canvas'); }
    // neither a coordinate nor a link number is on the Map page or in the scene's small print
    assert.ok(!shown.concat(details).some(t => /4711|4712|4719|545554321|0\.01\d\d/.test(t)), 'no position on the page');
    // the states of the Map page in words
    const say = (road, more) => { const cv = stubCanvas(); view.drawMap(cv, road, more || {}); return texts(cv)[1]; };
    assert.equal(say(null), 'Waiting for the navigation\'s map service.');
    assert.equal(say(Object.assign({}, data.ahead, { state: 'no path', offered: false })), 'The navigation\'s map service is not offered on this car.');
    assert.equal(say(Object.assign({}, data.ahead, { state: 'no path', offered: true })), 'The map service is there but has sent no path yet.');
    assert.equal(say(Object.assign({}, data.ahead, { state: 'not asked yet', asked: { asked: 2, answered: 0, failed: 2, state: 'no answer: timeout' } })), 'The path is there. No answer about it yet: no answer: timeout.');
    // as 0.7.0 stood on the test car: every question answered, and nothing in any answer
    assert.equal(say(Object.assign({}, data.ahead, { state: 'not asked yet', asked: { asked: 712, answered: 712, failed: 0, state: 'answered, with nothing in it', links: 0 } })),
        'The path is there. The map has answered, with nothing in it so far.');
    assert.equal(say(data.ahead, { mapAsk: false }), 'Asking the map is switched off in the settings.');
    assert.ok(services.find(s => s.name === 'MapData').private, 'the map service stays marked as location data');
});
