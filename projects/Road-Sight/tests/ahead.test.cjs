'use strict';
// The road ahead from the navigation's map: reading the answers, the place on the path, the lanes
// the map adds to the picture, the road's line beyond the camera, and the Map page.
const test = require('node:test');
const assert = require('node:assert/strict');
const ahead = require('../apps/road_sight/ahead');
const { Book, Place, read, lanesOf, lanesText, attributes, lineOf, headingAt, pointAt, speedOf, countOf, travelOf, streetOf, pointsOf, plain } = ahead;
const { Steady, pathAt, slopeAt, FARS, TIME } = require('../apps/road_sight/steady');
const scene = require('../apps/road_sight/scene');
const view = require('../apps/road_sight/view');
const services = require('../apps/road_sight/services');
const { simulatedDrive } = require('../tools/preview.cjs');
const { stubCanvas } = require('../tools/stub-canvas.cjs');
const texts = cv => cv.texts.map(t => t.text);

const descriptor = id => ({ tileDescriptor: { productId: 1, tileId: 99, updateRegionId: 2 }, linkId: id });
const link = (id, length, positive) => ({ linkDescriptor: descriptor(id), nextLinks: [], isPositiveDirection: positive !== false, length: length });
const value = (mark, v) => ({ scope: 'LINK_SCOPE', direction: mark, range: { start: 0, end: 0 }, source: 'CORE_MAP', value: v });
const lanes = (mark, n) => [value(mark, { intValue: n })];
// Shape points for a list of [east, north] metres from an invented point.
const coords = pts => pts.map(p => ({ coordinatesValid: true, longitude: 0.02 + p[0] / (111320 * Math.cos(0.02 * Math.PI / 180)), latitude: 0.02 + p[1] / 110540 }));
const shape = pts => [value('DIRECTION_BOTH', { coordinateListValue: coords(pts) })];

test('an answer is read whatever form it arrives in: the map of numbers, the marks, the kinds of value', () => {
    const entry = map => attributes({ linkDescriptor: descriptor(1), attributeMap: map });
    const one = [{ direction: 1, scope: 3, range: { start: 100, end: 900 }, value: { intValue: 2 } }];
    const expected = { 17: [{ mark: 'positive', scope: 'range', start: 100, end: 900, value: { intValue: 2 } }] };
    assert.deepEqual(entry({ 17: one }), expected, 'an object');
    assert.deepEqual(entry([[17, one]]), expected, 'a list of pairs');
    assert.deepEqual(entry([{ key: 17, value: one }]), expected, 'a list of key and value');
    assert.deepEqual(entry(new Map([[17, one]])), expected, 'a Map');
    assert.deepEqual(entry({ 17: one[0] }), expected, 'a single value in place of a list');
    assert.deepEqual(entry(null), {}); assert.deepEqual(attributes(undefined), {});
    assert.deepEqual(entry({ 17: [{ direction: 'DIRECTION_NEGATIVE', scope: 'LINK_SCOPE', value: 3 }] })[17][0], { mark: 'negative', scope: 'link', start: null, end: null, value: 3 });
    assert.equal(entry({ 17: [{ direction: 'DIRECTION_BOTH', value: 1 }] })[17][0].mark, 'both'); assert.equal(entry({ 17: [{ value: 1 }] })[17][0].mark, '');
    // the kinds of value
    assert.deepEqual([countOf({ intValue: 3 }), countOf(2), countOf({ intValue: 2.5 }), countOf({ intValue: 40 }), countOf({ boolValue: true }), countOf(null)], [3, 2, null, null, null, null]);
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

test('lane counts: marked per direction, answered differently each way, read as each way, unclear, and one way', () => {
    const book = new Book(), id = ahead.idOf(descriptor(1));
    // marked for one direction each: certain, whichever question brought them
    book.put(id, true, attributes({ attributeMap: { 17: lanes('DIRECTION_POSITIVE', 2).concat(lanes('DIRECTION_NEGATIVE', 1)) } }), 0);
    assert.deepEqual(lanesOf(book.get(id), true, false), { mine: 2, against: 1, how: 'marked', own: 2, other: 1 });
    assert.deepEqual(lanesOf(book.get(id), false, false), { mine: 1, against: 2, how: 'marked', own: 1, other: 2 });
    assert.equal(book.proven, false, 'marks prove nothing about counts without one');
    // marked for both directions and the same each way: it could mean each way or in all
    const other = ahead.idOf(descriptor(2));
    book.put(other, true, attributes({ attributeMap: { 17: lanes('DIRECTION_BOTH', 2) } }), 0);
    assert.deepEqual(lanesOf(book.get(other), true, false), { mine: null, against: null, how: 'unclear', own: 2, other: null }, 'one answer alone says nothing');
    book.put(other, false, attributes({ attributeMap: { 17: lanes('DIRECTION_BOTH', 2) } }), 0);
    assert.equal(lanesOf(book.get(other), true, false).how, 'unclear'); assert.equal(book.proven, false);
    assert.deepEqual(lanesOf(book.get(other), true, true), { mine: 2, against: 2, how: 'each way', own: 2, other: 2 });
    // the same mark but different counts each way: the counts are per direction, and that is now known for every link
    const third = ahead.idOf(descriptor(3));
    book.put(third, true, attributes({ attributeMap: { 17: lanes('DIRECTION_BOTH', 2) } }), 0);
    book.put(third, false, attributes({ attributeMap: { 17: lanes('DIRECTION_BOTH', 1) } }), 0);
    assert.deepEqual(lanesOf(book.get(third), true, false), { mine: 2, against: 1, how: 'differ', own: 2, other: 1 }); assert.equal(book.proven, true);
    // several counts on one link are not guessed at
    const fourth = ahead.idOf(descriptor(4));
    book.put(fourth, true, attributes({ attributeMap: { 17: lanes('DIRECTION_POSITIVE', 2).concat(lanes('DIRECTION_POSITIVE', 3)) } }), 0);
    assert.deepEqual(lanesOf(book.get(fourth), true, false), { mine: null, against: null, how: 'marked', own: -1, other: null });
    assert.deepEqual(lanesOf(null, true, false), { mine: null, against: null, how: '', own: null, other: null });
    // a later answer with fewer numbers does not wipe an earlier, fuller one
    book.put(id, true, attributes({ attributeMap: { 31: [value('DIRECTION_BOTH', { travelDirectionValue: 'BOTH_DIRECTIONS' })] } }), 5);
    assert.deepEqual(Object.keys(book.get(id).pos.attrs), ['17', '31']);
    // a one-way road: every lane is the car's way, however the count is marked; a divider is known from the road type
    const way = new Book(), w = ahead.idOf(descriptor(9));
    way.put(w, true, attributes({ attributeMap: { 17: lanes('DIRECTION_BOTH', 4), 28: [value('DIRECTION_BOTH', { adasStreetTypeValue: 'MOTORWAY' })], 31: [value('DIRECTION_BOTH', { travelDirectionValue: 'POSITIVE_DIRECTION' })] } }), 0);
    const here = read(way, null, [link(9, 80000)], 0).here;
    assert.deepEqual([here.mine, here.against, here.how, here.oneway, here.divided, here.street], [4, 0, 'one way', true, true, 'MOTORWAY']);
    assert.equal(lanesText(here), '4 lanes, one way with a divider');
    assert.equal(lanesText({ known: true, mine: 2, against: 1, how: 'marked' }), '2 lanes your way, 1 against (marked per direction)');
    assert.equal(lanesText({ known: true, mine: null, against: null, how: 'unclear', own: 2, other: 2 }), 'lane count 2 and 2, marked for both directions: not clear yet whether each way or in all');
    assert.equal(lanesText({ known: false }), 'not asked yet'); assert.equal(lanesText({ known: true, mine: null, own: null, how: '' }), 'no lane count');
    // what is neither on the path nor recent is forgotten
    way.put(ahead.idOf(descriptor(10)), true, {}, 0);
    way.keep([w], 11 * 60000); assert.equal(way.size(), 1); assert.ok(way.get(w));
});

test('the unit of the lengths is read off the shape, the links\' lines are joined whatever order their points come in, and equal links are one stretch', () => {
    const book = new Book();
    const put = (id, positive, map) => book.put(ahead.idOf(descriptor(id)), positive, attributes({ attributeMap: map }), 0);
    // three links northwards: 0 to 200 m, 200 to 500 m (its points stored from north to south), 500 to 900 m
    const north = (from, to) => { const pts = []; for (let y = from; y <= to; y += 50) pts.push([0, y]); return pts; };
    put(1, true, { 17: lanes('DIRECTION_POSITIVE', 2).concat(lanes('DIRECTION_NEGATIVE', 1)), 22: shape(north(0, 200)) });
    put(2, true, { 17: lanes('DIRECTION_POSITIVE', 2).concat(lanes('DIRECTION_NEGATIVE', 1)), 22: shape(north(200, 500).reverse()) });
    put(3, true, { 17: lanes('DIRECTION_POSITIVE', 3).concat(lanes('DIRECTION_NEGATIVE', 1)), 22: shape(north(500, 900)), 30: [value('DIRECTION_POSITIVE', { trafficLightValue: { trafficLightType: 'INTERSECTION' } })] });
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
    assert.deepEqual([r.here.mine, r.here.against, r.here.how, r.here.oneway], [2, 1, 'marked', false]);
    assert.ok(Math.abs(r.here.to - 449) < 0.5, 'the two lanes hold for the rest of this link and the next: ' + r.here.to);
    assert.deepEqual(r.stretches.map(s => [Math.round(s.from), Math.round(s.len), s.mine, s.against, s.known, s.light]),
        [[0, 449, 2, 1, true, false], [449, 400, 3, 1, true, true], [849, 2500, null, null, false, false]]);
    assert.match(r.sent[0][0], /^17 NumberOfLanes$/); assert.match(r.sent[0][1], /^your way: int:2 \(marked positive\), int:1 \(marked negative\)  \|  against: nothing$/);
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

test('the place on the path: from the navigation\'s offset at first, counted from each link change after, and given up when it cannot be right', () => {
    const place = new Place(), a = link(1, 20000), b = link(2, 30000), c = link(3, 40000, false), key = l => ahead.keyOf(l);
    assert.equal(place.where(0, key(a)).into, null);
    place.path([a, b, c]);
    place.move(10, 1000);
    assert.deepEqual([place.where(1000, key(a)).into, place.where(1000, key(a)).how], [null, 'not known yet'], 'the first link was not seen from its start');
    // the navigation's offset: a share of the link, along its positive direction
    place.current({ valid: true, link: descriptor(1), offset: 0.5, vehicleOrientation: true });
    assert.equal(place.where(1000, key(a)).into, 100);
    place.move(10, 2000);
    assert.equal(place.where(2000, key(a)).into, 110, 'and the metres driven since');
    assert.equal(place.where(2500, key(a)).into, 115, 'carried on between speed messages');
    place.current({ valid: true, link: descriptor(1), offset: 0.75 });
    assert.equal(place.where(2000, key(a)).into, 150, 'a new offset starts the count again');
    place.current({ valid: true, link: descriptor(7), offset: 0.1 }); assert.equal(place.where(2000, key(a)).into, 150, 'an offset for another link is not used');
    place.current({ valid: true, link: descriptor(1), offset: 37 }); assert.equal(place.where(2000, key(a)).into, 150, 'nor one that is not a share');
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
    // a link driven on the negative way: the offset counts from its other end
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
});

/* ---------- the picture's memory with the map ---------- */
const STEP = 66;
const cameraLine = (slot, y0, type, colour) => ({ slot: slot, y0: y0, a: 0, c: 0, k1: 0, end: 60, type: type, colour: colour || 'WHITE' });
const car = (id, x, y, more) => Object.assign({ id: id, kind: 'car', x: x, y: y, dist: x, yaw: 0, len: 4.5, wid: 1.85, hgt: 1.5, tube: '', state: 'moving',
    oncoming: false, crossing: false, speed: 12, brake: 0, flash: '', sure: null }, more);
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
const kinds = v => v.road.lanes.filter(l => l.alpha > 0).map(l => [Math.round(l.y * 10) / 10, l.kind, l.map]);
const here = more => ({ here: Object.assign({ mine: 1, against: 1, how: 'marked', oneway: false, divided: false, known: true, to: 300 }, more), line: null, s: null });

test('the map adds the lanes against, and the lanes the car\'s way that the car does not report, where the road is still open', () => {
    // one lane each way: a yellow centre line on the left of the own lane, the road's edge on the right
    const twoLane = { lanes: [cameraLine(0, 1.75, 'DOUBLE_LINE_UNCROSSABLE', 'YELLOW'), cameraLine(1, -1.75, 'SOLID')] };
    const s = new Steady(), a = run(s, 1000, 12, () => Object.assign({ ahead: here() }, twoLane)).pop();
    assert.deepEqual(kinds(a), [[3.5, 'oncoming', true], [0, 'same', false]]);
    assert.deepEqual(a.mapped, { mine: 0, against: 1, divider: false, line: false, why: '', lineWhy: 'no line from the map yet' });
    assert.deepEqual(a.road.lanes.map(l => l.to), [300, null], 'a lane from the map ends where the map\'s count changes');
    assert.deepEqual(a.road.edges.map(e => [Math.round(e.y * 100) / 100, e.type, e.colour, e.to]), [[5.25, 'SOLID', 'WHITE', 300], [1.75, 'DOUBLE_LINE_UNCROSSABLE', 'YELLOW', null], [-1.75, 'SOLID', 'WHITE', null]]);
    // without the map the same road has no lane against
    assert.deepEqual(kinds(run(new Steady(), 1000, 12, () => twoLane).pop()), [[0, 'same', false]]);
    // two lanes each way, the car in the right one, which ends at the road's edge: the left lane its way, then two against
    const edge = { lanes: [cameraLine(0, 1.75, 'DASHED'), cameraLine(1, -1.75, 'ROAD_EDGE')] };
    const b = run(new Steady(), 1000, 12, () => Object.assign({ ahead: here({ mine: 2, against: 2 }) }, edge)).pop();
    assert.deepEqual(kinds(b), [[10.5, 'oncoming', true], [7, 'oncoming', true], [3.5, 'same', true], [0, 'same', false]]);
    assert.deepEqual(b.road.edges.map(e => e.type), ['SOLID', 'DASHED', 'SOLID', 'DASHED', 'ROAD_EDGE'], 'solid at the road\'s edge and between the two directions');
    // the same road with nothing that says where it ends: nothing is added
    const open = { lanes: [cameraLine(0, 1.75, 'DASHED'), cameraLine(1, -1.75, 'DASHED')] };
    const c = run(new Steady(), 1000, 12, () => Object.assign({ ahead: here({ mine: 2, against: 2 }) }, open)).pop();
    assert.deepEqual(kinds(c), [[0, 'same', false]]); assert.equal(c.mapped.why, 'the car\'s lanes do not say where the road ends');
    // ... but what was added stays for a moment when the sign of the road's edge goes
    const held = new Steady();
    run(held, 1000, 12, () => Object.assign({ ahead: here({ mine: 2, against: 2 }) }, edge));
    assert.equal(kinds(run(held, 1000 + 12 * STEP, 10, () => Object.assign({ ahead: here({ mine: 2, against: 2 }) }, open)).pop()).length, 4, 'kept for two seconds');
    assert.equal(kinds(run(held, 1000 + 22 * STEP, 60, () => Object.assign({ ahead: here({ mine: 2, against: 2 }) }, open)).pop()).length, 1, 'then gone');
    // the car sees a lane against on its left: the map's second one comes beyond it
    const seen = { lanes: [cameraLine(0, 1.75, 'DASHED', 'YELLOW'), cameraLine(1, -1.75, 'SOLID')],
        beside: { left: { exists: true, kind: 'oncoming' }, right: { exists: false, kind: '' } } };
    assert.deepEqual(kinds(run(new Steady(), 1000, 12, () => Object.assign({ ahead: here({ mine: 1, against: 2 }) }, seen)).pop()), [[7, 'oncoming', true], [3.5, 'oncoming', false], [0, 'same', false]]);
    // the car sees more lanes its way than the map has: the car is believed, and the lanes against come beyond what it sees
    const more = { lanes: [cameraLine(0, 1.75, 'DASHED'), cameraLine(1, -1.75, 'SOLID')], beside: { left: { exists: true, kind: 'same way' }, right: { exists: false, kind: '' } } };
    assert.deepEqual(kinds(run(new Steady(), 1000, 12, () => Object.assign({ ahead: here({ mine: 1, against: 1 }) }, more)).pop()), [[7, 'oncoming', true], [3.5, 'same', false], [0, 'same', false]]);
    // a count that is not understood, or none, adds nothing and says why
    const unclear = run(new Steady(), 1000, 12, () => Object.assign({ ahead: here({ mine: null, against: null, how: 'unclear' }) }, twoLane)).pop();
    assert.deepEqual(kinds(unclear), [[0, 'same', false]]); assert.equal(unclear.mapped.why, 'the map\'s lane count is not understood yet');
    assert.equal(run(new Steady(), 1000, 12, () => Object.assign({ ahead: here({ mine: 40 }) }, twoLane)).pop().mapped.against, 0, 'a count that cannot be');
});

test('a one-way road gets its missing lanes and a divider, and traffic that contradicts the map\'s lanes takes them away', () => {
    // three lanes one way with a divider: the car in the left lane (a yellow line on its left), one lane seen on its right
    const m = { lanes: [cameraLine(0, 1.75, 'SOLID', 'YELLOW'), cameraLine(1, -1.75, 'DASHED')], beside: { left: { exists: false, kind: '' }, right: { exists: true, kind: 'same way' } } };
    const a = run(new Steady(), 1000, 12, () => Object.assign({ ahead: here({ mine: 3, against: 0, how: 'one way', oneway: true, divided: true }) }, m)).pop();
    assert.deepEqual(kinds(a), [[3, 'median', true], [0, 'same', false], [-3.5, 'same', false], [-7, 'same', true]]);
    assert.deepEqual(a.mapped, { mine: 1, against: 0, divider: true, line: false, why: '', lineWhy: 'no line from the map yet' });
    assert.deepEqual(a.road.lanes.map(l => l.guess), [true, false, false, false], 'a divider has no lane lines and nothing is put on it');
    // one lane each way by the map, but a car drives the same way in the lane the map calls against: after a second the map's lanes go
    const twoLane = { lanes: [cameraLine(0, 1.75, 'DOUBLE_LINE_UNCROSSABLE', 'YELLOW'), cameraLine(1, -1.75, 'SOLID')] };
    const s = new Steady(), frames = run(s, 1000, 40, i => Object.assign({ ahead: here(), camera: [car(1, 30 + i * 0.1, 3.5)] }, twoLane));
    assert.ok(frames[8].road.lanes.some(l => l.map && l.kind === 'oncoming' && l.alpha > 0), 'there at first');
    const late = frames[39];
    assert.equal(late.mapped.why, 'traffic contradicted the map\'s lanes: left out for a moment');
    assert.ok(!late.road.lanes.some(l => l.map && l.alpha > 0), 'gone: ' + JSON.stringify(kinds(late)));
    assert.ok(late.road.lanes.some(l => l.guess && l.kind === 'same'), 'the car still has road under it, as a guess');
    // an oncoming car in that lane contradicts nothing
    const fine = run(new Steady(), 1000, 40, i => Object.assign({ ahead: here(), camera: [car(1, 60 - i * 0.5, 3.5, { oncoming: true, yaw: Math.PI })] }, twoLane)).pop();
    assert.ok(fine.road.lanes.some(l => l.map && l.kind === 'oncoming' && l.alpha === 1)); assert.equal(fine.mapped.why, '');
    assert.ok(TIME.mapRest >= 5000);
});

test('beyond the camera\'s reach the road follows the map\'s line, once the line has agreed with what the camera sees', () => {
    // a road that runs straight for 150 m and then bends to the left
    const bend = (from, turn) => { const pts = [[0, 0]]; let x = 0, y = 0, h = Math.PI / 2; for (let d = 0; d < 600; d += 5) { if (d >= from) h += turn * 5; x += 5 * Math.cos(h); y += 5 * Math.sin(h); pts.push([x, y]); } return lineOf([{ pts: pts, positive: true }]); };
    const straightThenLeft = bend(150, 0.004), lines = [cameraLine(0, 1.75, 'DASHED'), cameraLine(1, -1.75, 'DASHED')];
    const s = new Steady(), frames = run(s, 1000, 60, () => ({ lanes: lines, ahead: { here: null, line: straightThenLeft, s: 20 } }));
    assert.equal(frames[3].road.far, null, 'not at once'); assert.match(frames[3].mapped.lineWhy, /being checked/); assert.equal(frames[3].depth, FARS.least);
    const view = frames[59], road = view.road;
    assert.ok(road.far && view.mapped.line, 'after it has agreed for a moment');
    assert.equal(road.far.from, road.reach); assert.equal(road.far.to, FARS.most);
    assert.ok(Math.abs(pathAt(road, 100)) < 0.01, 'straight where the map is straight');
    // the bend starts 130 m ahead of the car: 60 m further on, half a turn of 0.004 a metre over 60 m is 7.2 m to the left
    assert.ok(Math.abs(pathAt(road, 190) - 7.2) < 0.6, 'to the left where the map bends left: ' + pathAt(road, 190));
    assert.ok(Math.abs(slopeAt(road, 190) - Math.tan(0.24)) < 0.03); assert.ok(pathAt(road, 240) > pathAt(road, 190));
    assert.ok(pathAt(road, 300) > pathAt(road, 240), 'carried on straight beyond the last point');
    assert.equal(pathAt(road, 30), 0, 'the camera keeps the road near the car');
    assert.ok(view.depth > 200 && view.depth <= FARS.most, 'the road is drawn further: ' + view.depth);
    assert.ok(frames[20].depth > FARS.least && frames[20].depth < view.depth, 'and grows into the distance instead of jumping');
    // a line that bends where the camera sees a straight road is not believed
    const wrong = run(new Steady(), 1000, 60, () => ({ lanes: lines, ahead: { here: null, line: bend(0, 0.01), s: 20 } })).pop();
    assert.equal(wrong.road.far, null); assert.match(wrong.mapped.lineWhy, /does not turn as the camera/); assert.equal(wrong.depth, FARS.least);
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

test('the drive view with the map: lanes against and more road; the Map page says it in words; switched off, the picture is as before', async () => {
    const data = await simulatedDrive();
    assert.deepEqual([data.ahead.state, data.ahead.here.mine, data.ahead.here.against, data.ahead.here.how, data.ahead.unit], ['answered', 3, 2, 'marked', 'cm']);
    assert.deepEqual(data.ahead.asked, { asked: 3, answered: 3, failed: 0, state: 'answered', note: '3 links, numbers 17 31', links: 3 }, 'three questions: everything of this link, the links ahead, and all of them the other way');
    const warm = withMap => {
        const steady = new Steady();
        for (let at = 3482, i = 1; at < 5000; at += 66, i++) steady.update(Object.assign(scene.build(data.snapshot), { ahead: withMap ? data.ahead : null, stamps: { camera: -i, scene: -i, lanes: -i } }), at);
        return steady;
    };
    const shot = (page, more) => { const cv = stubCanvas(); view.draw(cv, Object.assign({ snapshot: data.snapshot, liveOnly: false, page: page, scroll: 0, now: 5000, trail: data.trail, details: false, ahead: data.ahead }, more)); return cv; };
    const quads = cv => cv.calls.filter(c => c[0] === 'quad').length;
    const withMap = shot(0, { steady: warm(true) }), without = shot(0, { steady: warm(false), ahead: null }), off = shot(0, { steady: warm(false), mapRoad: false });
    assert.ok(quads(withMap) > quads(without) + 40, 'two more lanes, their lines and more road: ' + quads(withMap) + ' against ' + quads(without));
    assert.equal(quads(off), quads(without), 'switched off in the settings: drawn as without the map');
    assert.deepEqual(texts(withMap), texts(without), 'nothing is written on the drive view about it');
    // the details view names what the map says and what is drawn from it
    const details = texts(shot(0, { steady: warm(true), details: true }));
    assert.ok(details.indexOf('map lanes: 3 lanes your way, 2 against (marked per direction) | for 631 m | 74 m into the stretch') >= 0, JSON.stringify(details.filter(t => /^map/.test(t))));
    assert.ok(details.indexOf('drawn from the map: 2 against, the line of the road') >= 0, JSON.stringify(details.filter(t => /^drawn/.test(t))));
    assert.ok(texts(shot(0, { steady: warm(false), details: true, mapRoad: false })).indexOf('drawn from the map: nothing') >= 0);
    // the Map page
    const page = view.pages(data.snapshot, false).findIndex(p => p.kind === 'map'), map = shot(page, {}), shown = texts(map);
    assert.equal(page, 1);
    ['MAP', 'The map answers.', 'asked 3, answered 3, failed 0, 3 stretches kept', '3 stretches, 3.1 km   (lengths read as cm, checked against the road\'s shape)',
        '74 m into a stretch of 184 m, from the navigation\'s offset, taken as a share of the stretch   |   offset as sent: 0.4',
        '3 lanes your way, 2 against (marked per direction)   |   urban both directions   |   holds for 631 m', 'now', 'in 631 m', '2.4 km', 'traffic light', 'both ways', 'marked',
        '17 NumberOfLanes', 'your way: int:3 (marked positive)  |  against: int:2 (marked negative)', 'numbers the first question brought back: 12 17 22 28 31']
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
    assert.equal(say(data.ahead, { mapAsk: false }), 'Asking the map is switched off in the settings.');
    assert.ok(services.find(s => s.name === 'MapData').private, 'the map service stays marked as location data');
});
