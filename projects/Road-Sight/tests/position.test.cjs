'use strict';
// The car's own position: which source is used, when the next takes over, and what is never told.
// Every place here is invented (10 degrees north, 20 east).
const test = require('node:test');
const assert = require('node:assert/strict');
const position = require('../apps/road_sight/position');
const { Position, FORMATS, SOURCES, fromCompass } = position;

const LAT0 = 10.02, LON0 = 20.02;
const place = (x, y) => ({ lat: LAT0 + y / 110540, lon: LON0 + x / (111320 * Math.cos(LAT0 * Math.PI / 180)) });
// Sources made for these tests: each takes { x, y, compass, speed } in metres east and north of the town's middle,
// or a word for a message that holds no position.
const made = (id, more) => Object.assign({ id: id, service: id.toUpperCase(), member: 'place', held: false, name: id, long: 'source ' + id,
    format: { proved: true, compass: false, read(v) { if (typeof v === 'string') return v; const p = place(v.x, v.y); return { at: [p.lon, p.lat], compass: v.compass === undefined ? null : v.compass, speed: v.speed === undefined ? null : v.speed }; } } }, more);
const metres = (best, x, y) => { const p = place(x, y); return Math.hypot((best.lon - p.lon) * 111320 * Math.cos(LAT0 * Math.PI / 180), (best.lat - p.lat) * 110540); };

test('the first source that holds a position is the car\'s, and the next takes over when it stops', () => {
    const offered = { A: true };
    const where = new Position({ offered: name => (name in offered ? offered[name] : null), sources: [made('a', { held: true }), made('b'), made('c')] });
    assert.equal(where.best(1000), null); assert.equal(where.status(1000).known, false);
    assert.deepEqual(where.status(1000).sources, [{ name: 'a', text: 'silent' }, { name: 'b', text: 'waiting' }, { name: 'c', text: 'waiting' }]);
    assert.ok(where.reads('B', 'place') && !where.reads('B', 'other') && !where.reads('Lanes', 'place'));
    // the last in the order sends first: it is used, for want of a better one
    where.note('C', 'place', { x: 100, y: 0 }, 1000);
    assert.equal(where.best(1100).source, 'c'); assert.ok(metres(where.best(1100), 100, 0) < 0.01);
    // then an earlier one: it takes over at once, and the later one stands by and is seen to agree
    where.note('B', 'place', { x: 104, y: 0 }, 1500); where.note('C', 'place', { x: 105, y: 0 }, 1600);
    assert.equal(where.best(1700).source, 'b');
    assert.deepEqual(where.status(1700).sources.map(s => s.text), ['silent', 'in use', 'stands by, agrees']);
    // and the first: a value that is held, good for as long as its service is there
    where.note('A', 'place', { x: 106, y: 1 }, 2000);
    assert.equal(where.best(60000).source, 'a', 'a held value does not age');
    assert.deepEqual([where.status(60000).source, where.status(60000).held, where.status(60000).age], ['source a', true, 58000]);
    // a message every now and then is no longer the car's place after five seconds
    assert.deepEqual(where.status(60000).sources.map(s => s.text), ['in use', 'stopped', 'stopped']);
    // the first one's service goes away: the next that still sends is used
    offered.A = false;
    assert.equal(where.best(60000), null, 'the others have been silent for too long');
    where.note('C', 'place', { x: 300, y: 0 }, 60500);
    assert.equal(where.best(60600).source, 'c'); assert.equal(where.best(65400).source, 'c'); assert.equal(where.best(65600), null);
    // a message that holds no position is counted, and is none
    where.note('B', 'place', 'marked not valid', 66000);
    assert.equal(where.best(66000), null); assert.equal(where.status(66000).sources[1].text, 'sends no position (marked not valid)');
    // nothing the app does not read is taken
    assert.equal(where.note('Lanes', 'place', { x: 0, y: 0 }, 66000), false);
});

test('a source that lies far from the one in use is set aside; a held value left behind is taken as stuck', () => {
    const where = new Position({ offered: () => true, sources: [made('a'), made('b')] });
    // the second lies 2 km off, three times running: set aside, and not used even when the first stops
    for (let i = 0; i < 3; i++) { where.note('A', 'place', { x: 10 * i, y: 0 }, 1000 + 1000 * i); where.note('B', 'place', { x: 10 * i, y: 2000 }, 1100 + 1000 * i); }
    assert.equal(where.status(3200).sources[1].text, 'set aside: 2 km from the one in use');
    assert.equal(where.best(3200).source, 'a'); assert.equal(where.best(9000), null, 'the first has stopped, and the second is not believed');
    // once it agrees again it stands by again, and takes over
    where.note('A', 'place', { x: 100, y: 0 }, 10000); where.note('B', 'place', { x: 101, y: 0 }, 10100);
    assert.equal(where.status(10200).sources[1].text, 'stands by, agrees');
    where.note('B', 'place', { x: 150, y: 0 }, 16000);
    assert.equal(where.best(16100).source, 'b');
    // a held value that a fresher source has left far behind is stuck: the fresher one is used
    const held = new Position({ offered: () => true, sources: [made('a', { held: true }), made('b')] });
    held.note('A', 'place', { x: 0, y: 0 }, 1000); held.note('B', 'place', { x: 5, y: 0 }, 1100);
    assert.equal(held.best(1200).source, 'a');
    // the car drives on at 20 m a second and the held value does not follow: after 150 m the source that does is used
    for (let t = 2000; t <= 8000; t += 1000) held.note('B', 'place', { x: (t - 1000) / 50, y: 0 }, t);
    assert.equal(held.best(8100).source, 'a', '140 m: the two may differ by that');
    held.note('B', 'place', { x: 160, y: 0 }, 9000);
    assert.equal(held.best(9100).source, 'b'); assert.equal(held.status(9100).sources[0].text, 'left behind: unchanged while the car moved on');
    // a new value of the held one, and it is the car's place again
    held.note('A', 'place', { x: 170, y: 0 }, 9500);
    assert.equal(held.best(9600).source, 'a');
    // a satellite fix that wanders 9 m in a minute while the car stands is no direction
    const still = new Position({ offered: () => true, sources: [made('a')] });
    for (let i = 0; i <= 60; i++) still.note('A', 'place', { x: i * 0.15, y: 0 }, 1000 + 1000 * i);
    assert.equal(still.best(61000).heading, null);
});

test('the direction the car drives in: from how its position moves, or as sent where that is known to be a compass direction', () => {
    // a source without a direction: none until the car has moved 8 m, then the direction of the movement
    const where = new Position({ offered: () => true, sources: [made('a')] });
    where.note('A', 'place', { x: 0, y: 0 }, 1000);
    assert.deepEqual([where.best(1000).heading, where.best(1000).how, where.status(1000).heading], [null, '', 'not known until the car moves']);
    where.note('A', 'place', { x: 3, y: 0 }, 1500);
    assert.equal(where.best(1500).heading, null, 'three metres are no direction');
    where.note('A', 'place', { x: 10, y: 10 }, 2000);
    assert.ok(Math.abs(where.best(2000).heading - Math.PI / 4) < 0.01 && where.best(2000).how === 'movement', 'north-east');
    assert.equal(where.status(2000).heading, 'from how the car moves');
    // its speed too, where the source sends none: 14.1 m in half a second, eased in
    assert.ok(where.best(2000).speed > 5 && where.best(2000).speed < 30, String(where.best(2000).speed));
    // standing afterwards, the direction is kept (the car still points that way) and the speed is not
    where.note('A', 'place', { x: 10, y: 10 }, 9000);
    assert.ok(Math.abs(where.best(9000).heading - Math.PI / 4) < 0.01); assert.equal(where.best(9000).speed, null);
    // compass directions: north 0, east 90, turning right counted up; the app's angles: east 0, turning left counted up
    assert.ok(Math.abs(fromCompass(90)) < 1e-9 && Math.abs(fromCompass(0) - Math.PI / 2) < 1e-9 && Math.abs(Math.abs(fromCompass(270)) - Math.PI) < 1e-9 && Math.abs(fromCompass(180) + Math.PI / 2) < 1e-9);
    // a source known to send a compass direction: used from the first message, before the car has moved
    const sent = new Position({ offered: () => true, sources: [made('a', { format: Object.assign({}, made('a').format, { compass: true }) })] });
    sent.note('A', 'place', { x: 0, y: 0, compass: 90, speed: 12 }, 1000);
    assert.deepEqual([Math.round(sent.best(1000).heading * 100), sent.best(1000).how, sent.best(1000).speed, sent.status(1000).heading], [0, 'sent', 12, 'as that source sends it']);
    // while the car moves, what is sent is held against the movement: three times against it, and the movement is believed
    for (let i = 1; i <= 3; i++) sent.note('A', 'place', { x: 12 * i, y: 0, compass: 270 }, 1000 + 1000 * i);
    assert.deepEqual([Math.round(sent.best(4000).heading * 100), sent.best(4000).how, sent.status(4000).sentOff], [0, 'movement', true]);
    // and believed again once it fits
    sent.note('A', 'place', { x: 50, y: 0, compass: 88 }, 5000);
    assert.deepEqual([sent.best(5000).how, sent.status(5000).sentOff], ['sent', false]);
    // a source that sends no direction worth the name (its form says so): what it sends as one is never used
    const none = new Position({ offered: () => true, sources: [made('a')] });
    none.note('A', 'place', { x: 0, y: 0, compass: 90 }, 1000);
    assert.equal(none.best(1000).heading, null);
    // two sources lie 30 m apart: the step from one to the other, when the first stops, is not the car moving
    const two = new Position({ offered: () => true, sources: [made('a'), made('b')] });
    two.note('A', 'place', { x: 0, y: 0 }, 1000); two.note('B', 'place', { x: 30, y: 0 }, 1100); two.note('B', 'place', { x: 30, y: 0 }, 7000);
    assert.deepEqual([two.best(7100).source, two.best(7100).heading, two.best(7100).speed], ['b', null, null]);
});

test('a direction whose way round the software does not show is used once the car\'s movement has shown it', () => {
    const check = () => new Position({ offered: () => true, sources: [made('a', { format: Object.assign({}, made('a').format, { compass: 'check' }) })] });
    // counted turning right, as a compass: driving east it says 90. Not used before the car has shown that, three times
    const right = check();
    right.note('A', 'place', { x: 0, y: 0, compass: 90 }, 1000);
    assert.deepEqual([right.best(1000).heading, right.status(1000).sentWait, right.status(1000).sentOff], [null, true, false]);
    for (let i = 1; i <= 2; i++) right.note('A', 'place', { x: 12 * i, y: 0, compass: 90 }, 1000 + 1000 * i);
    assert.deepEqual([right.best(3000).how, right.status(3000).sentWait], ['movement', true]);
    right.note('A', 'place', { x: 36, y: 0, compass: 90 }, 4000);
    assert.deepEqual([right.best(4000).how, Math.round(right.best(4000).heading * 100), right.status(4000).heading, right.status(4000).sentWait], ['sent', 0, 'as that source sends it', false]);
    // then it is the direction at once, also standing and turning on the spot: 180 is south
    right.note('A', 'place', { x: 36, y: 0, compass: 180 }, 30000);
    assert.equal(Math.round(right.best(30000).heading * 100), -157);
    // counted turning left: driving east it says 270. The car shows that too, and it is read the other way round
    const left = check();
    for (let i = 0; i <= 3; i++) left.note('A', 'place', { x: 12 * i, y: 0, compass: 270 }, 1000 + 1000 * i);
    assert.deepEqual([left.best(4000).how, Math.round(left.best(4000).heading * 100), left.status(4000).heading], ['sent', 0, 'as that source sends it, counted the other way round']);
    left.note('A', 'place', { x: 36, y: 0, compass: 0 }, 30000);
    assert.equal(Math.round(left.best(30000).heading * 100), 157, 'north is north either way');
    // driving north or south shows nothing: both ways round say the same there
    const north = check();
    for (let i = 0; i <= 6; i++) north.note('A', 'place', { x: 0, y: 12 * i, compass: 0 }, 1000 + 1000 * i);
    assert.deepEqual([north.best(7000).how, north.status(7000).sentWait], ['movement', true]);
    // and a direction that fits neither way is never used
    const off = check();
    for (let i = 0; i <= 6; i++) off.note('A', 'place', { x: 12 * i, y: 0, compass: 180 }, 1000 + 1000 * i);
    assert.equal(off.best(7000).how, 'movement');
});

const near = (got, want) => typeof got === 'object' && Math.abs(got.at[0] - want[0]) < 1e-6 && Math.abs(got.at[1] - want[1]) < 1e-6;

test('the navigation\'s own position: degrees as they are, with its flag, its direction and its word on the map', () => {
    const p = place(1234, 567);
    // as the head unit's own software fills it, and as BMW's own app code reads it: flat, in degrees
    const value = { coordinatesValid: true, heightValid: false, longitude: p.lon, latitude: p.lat, height: { unit: 'METER', displayLength: 0, rawLengthMeter: 0 }, textDescription: { languageID: 0, textDescriptorList: {} },
        entrancePointList: [{ coordinatesValid: true, longitude: 1, latitude: 2 }], naviLocation: { presentationArea: [{ coordinatesValid: true, longitude: 3, latitude: 4 }] }, onlineId: '', heading: 91.5, status: 'ON_ROAD' };
    assert.deepEqual(FORMATS.nav.read(value), { at: [p.lon, p.lat], compass: 91.5, speed: null, offMap: false });
    assert.ok(FORMATS.nav.proved && FORMATS.nav.compass === 'check' && FORMATS.fix.proved && FORMATS.fix.compass === 'check');
    // wrapped by the binding, numbers for names, off the map
    const wrapped = FORMATS.nav.read({ currentLocation: { base: { coordinatesValid: 1, longitude: p.lon, latitude: p.lat }, heading: { value: 0 }, status: 4 } });
    assert.deepEqual([wrapped.at, wrapped.offMap, wrapped.compass], [[p.lon, p.lat], true, null]);
    // a heading outside the range it is brought into is brought into it
    assert.equal(FORMATS.nav.read({ coordinatesValid: true, longitude: p.lon, latitude: p.lat, heading: -90, status: 1 }).compass, 270);
    // before the navigation has a position: the flag is false and both numbers are 0
    assert.equal(FORMATS.nav.read({ coordinatesValid: false, longitude: 0, latitude: 0, heading: 0, status: 0 }), 'marked not valid');
    assert.equal(FORMATS.nav.read({ coordinatesValid: true, longitude: 0, latitude: 0 }), 'empty (zero, zero)');
    assert.equal(FORMATS.nav.read({ coordinatesValid: true, longitude: 200, latitude: 10 }), 'out of the world');
    assert.equal(FORMATS.nav.read({ coordinatesValid: true, longitude: 'x', latitude: 10 }), 'no numbers in it');
    assert.equal(FORMATS.nav.read({ heading: 3 }), 'no coordinate in it'); assert.equal(FORMATS.nav.read(null), 'no coordinate in it');
    // the satellite fix it passes on: only with a fix in two dimensions or three
    const raw = fix => ({ fixType: fix, utcDateTime: { year: 2026 }, heading: 359.5, position: { coordinatesValid: true, heightValid: true, longitude: p.lon, latitude: p.lat, height: { rawLengthMeter: 12 } } });
    assert.deepEqual(FORMATS.fix.read(raw('FIX_3D')), { at: [p.lon, p.lat], compass: 359.5, speed: null }); assert.deepEqual(FORMATS.fix.read(raw(2)).at, [p.lon, p.lat]);
    for (const none of ['NO_FIX', 'FIX_1D', 0, 1, 'other']) assert.equal(FORMATS.fix.read(raw(none)), 'no satellite fix');
    assert.equal(FORMATS.fix.read({ heading: 1 }), 'no fix in it');
    assert.equal(FORMATS.fix.read({ fixType: 3, position: { coordinatesValid: false, longitude: 0, latitude: 0 } }), 'marked not valid');
});

test('the position as the car\'s networks carry it: thousandths of an arc second counted from 2^31, a direction that counts turning left', () => {
    // the sums of BMW's own programs: 10 degrees north is 2147483648 + 36000000, 20 east 2147483648 + 72000000
    assert.deepEqual(FORMATS.can.read({ statusGPSLongitudeCAN: 2219483648, statusGPSLatitudeCAN: 2183483648 }), { at: [20, 10], compass: null, speed: null });
    assert.deepEqual(FORMATS.own.read({ statusGpsPosition: { statusGPSLongitudeMOST: 2219483648, statusGPSLatitudeMOST: 2183483648 } }).at, [20, 10]);
    // south and west lie below 2^31; a binding that hands the 32 bits over as a signed number is understood too
    assert.deepEqual(FORMATS.can.read({ statusGPSLongitudeCAN: 2147483648 - 72000000, statusGPSLatitudeCAN: 2147483648 - 36000000 }).at, [-20, -10]);
    assert.deepEqual(FORMATS.can.read({ statusGPSLongitudeCAN: 2219483648 - 4294967296, statusGPSLatitudeCAN: 2183483648 - 4294967296 }).at, [20, 10]);
    // the limits BMW's programs hold a value to: 90 degrees and 180 degrees, to the unit
    assert.deepEqual(FORMATS.can.read({ statusGPSLongitudeCAN: 2795483648, statusGPSLatitudeCAN: 2471483648 }).at, [180, 90]);
    assert.equal(FORMATS.can.read({ statusGPSLongitudeCAN: 2795483649, statusGPSLatitudeCAN: 2183483648 }), 'no satellite fix');
    assert.equal(FORMATS.can.read({ statusGPSLongitudeCAN: 2219483648, statusGPSLatitudeCAN: 1823483647 }), 'no satellite fix');
    // what the receiver writes without a fix, and what stands there before anything was written
    assert.equal(FORMATS.own.read({ statusGPSLongitudeMOST: 4294967295, statusGPSLatitudeMOST: 4294967295 }), 'no satellite fix');
    assert.equal(FORMATS.can.read({ statusGPSLongitudeCAN: 2147483647, statusGPSLatitudeCAN: 2147483647 }), 'not set');
    assert.equal(FORMATS.can.read({ statusGPSLongitudeCAN: 2147483648, statusGPSLatitudeCAN: 2147483648 }), 'empty (zero, zero)');
    assert.equal(FORMATS.can.read({ other: 1 }), 'no position in it'); assert.equal(FORMATS.can.read({ statusGPSLongitudeCAN: 'x', statusGPSLatitudeCAN: 1 }), 'no numbers in it');
    // beside it: the direction in steps of 360/256 degrees, turning left counted up (64 is west, 192 east), and the speed in cm a second from 32768
    const side = (h, v) => FORMATS.can.side({ statusHeadingGPSCAN: h, statusHeightGPSCAN: 32768, statusQualityPositionGPSCAN: 384, speedGPSCAN: v });
    assert.deepEqual(side(0, 32768), { compass: 0, speed: 0 }); assert.deepEqual(side(64, 34108), { compass: 270, speed: 13.4 }); assert.equal(side(192, 32768).compass, 90);
    assert.deepEqual(side(255, 65535), { compass: null, speed: null }); assert.deepEqual(side(128, 100), { compass: 180, speed: null });
    assert.deepEqual(FORMATS.own.side({ statusHeadingGPSMOST: 64, speedGPSMOST: 32868 }), { compass: 270, speed: 1 }); assert.equal(FORMATS.can.side({ none: 1 }), null);
    assert.ok(FORMATS.can.proved && FORMATS.can.compass === true && FORMATS.own.proved && FORMATS.own.compass === true);
    // in the app: the position from one member, the direction and the speed from the other; a compass direction known as such is used at once
    const where = new Position({ offered: () => true });
    assert.ok(where.reads('GPSData', 'GPSPositionCAN') && where.reads('GPSData', 'GPSPositionExtendedCAN') && where.reads('PositioningCAN', 'statusGpsPositionExtension') && !where.reads('GPSData', 'gpsRawData'));
    where.note('GPSData', 'GPSPositionExtendedCAN', { statusHeadingGPSCAN: 192, speedGPSCAN: 34108 }, 900);
    assert.equal(where.best(950), null, 'a direction alone is no position');
    where.note('GPSData', 'GPSPositionCAN', { statusGPSLongitudeCAN: 2219483648, statusGPSLatitudeCAN: 2183483648 }, 1000);
    const best = where.best(1100);
    assert.deepEqual([best.lon, best.lat, best.source, best.how, Math.round(best.heading * 100), best.speed], [20, 10, 'can', 'sent', 0, 13.4]);
    assert.deepEqual([where.status(1100).source, where.status(1100).heading, where.status(1100).held], ['the position on the car\'s network', 'as that source sends it', true]);
    // the receiver's own comes before it in the order, and the navigation's two before both
    where.note('PositioningCAN', 'statusGpsPosition', { statusGPSLongitudeMOST: 2219483648 + 36, statusGPSLatitudeMOST: 2183483648 }, 1200);
    assert.equal(where.best(1300).source, 'own');
    where.note('Positioning', 'rawPositionData', { fixType: 3, heading: 0, position: { coordinatesValid: true, longitude: 20.00001, latitude: 10 } }, 1400);
    assert.equal(where.best(1500).source, 'fix');
    where.note('Positioning', 'currentLocation', { coordinatesValid: true, longitude: 20.00002, latitude: 10, heading: 90, status: 1 }, 1600);
    assert.equal(where.best(1700).source, 'nav');
    // a source is held against the one in use when its own next value arrives
    where.note('GPSData', 'GPSPositionCAN', { statusGPSLongitudeCAN: 2219483648 + 72, statusGPSLatitudeCAN: 2183483648 }, 1650);
    assert.deepEqual(where.status(1700).sources.map(s => s.name + ': ' + s.text), ['navigation: in use', 'satellite fix: stands by', 'receiver: stands by', 'car network: stands by, agrees',
        'assistance (reckoned): silent', 'assistance (satellite): silent', 'satellite unit: silent']);
    // the navigation's direction is not used before the car has shown which way round it counts; the network's is, when that is the source
    assert.deepEqual([where.best(1700).how, where.status(1700).sentWait], ['', true]);
});

test('a source whose form the software does not show is used only after a reading of it has agreed five times with one of known form', () => {
    const where = new Position({ offered: () => true });
    const nds = deg => Math.round(deg * 4294967296 / 360);
    const nav = (x, t) => { const p = place(x, 0); where.note('Positioning', 'currentLocation', { coordinatesValid: true, longitude: p.lon, latitude: p.lat, heading: 90, status: 1 }, t); };
    const feed = (x, t) => { const p = place(x, 0); where.note('AssistPositioning', 'deadReckoningPosition', { timestamp: { seconds: 1 }, position: { longitude: nds(p.lon), latitude: nds(p.lat) }, heading: 90, drivingBackwards: false, speed: 13 }, t); };
    const word = t => where.status(t).sources[4].text;
    // alone, it is counted and not used: nothing says how its numbers are to be read
    feed(0, 1000);
    assert.equal(where.best(1100), null);
    assert.equal(word(1100), 'sends; not used: its form is not known, and no source of known form has sent beside it');
    // beside the navigation's position, driving: read in the map's measure it lies within 50 m, time after time
    for (let i = 1; i <= 4; i++) { nav(15 * i, 1000 + 1000 * i); feed(15 * i + 6, 1100 + 1000 * i); }
    assert.equal(word(5200), 'sends; fits as the map\'s measure (checked 4 of 5 times)');
    nav(200, 9000); assert.equal(where.best(15000).source, 'nav');
    where.offered = name => name !== 'Positioning';
    assert.equal(where.best(15000), null, 'four times is not five: it is not used yet');
    where.offered = () => true;
    nav(215, 16000); feed(221, 16100);
    assert.equal(word(16200), 'stands by, agrees (read as the map\'s measure)');
    // from then on it is a source like the others: it takes over when those before it stop
    where.offered = name => name !== 'Positioning';
    feed(260, 17000);
    const best = where.best(17100);
    assert.equal(best.source, 'dr'); assert.ok(metres(best, 260, 0) < 0.05, 'the map\'s measure is good to a centimetre');
    assert.equal(where.status(17100).sources[4].text, 'in use (read as the map\'s measure)');
    // one reading that misses, and the count starts again: five times running is the rule
    const broken = new Position({ offered: () => true });
    const both = (x, off, t) => { const p = place(x, 0), q = place(x + off, 0);
        broken.note('Positioning', 'currentLocation', { coordinatesValid: true, longitude: p.lon, latitude: p.lat, heading: 90, status: 1 }, t);
        broken.note('AssistPositioning', 'gPSPosition', { position: { longitude: nds(q.lon), latitude: nds(q.lat) } }, t + 100); };
    for (let i = 1; i <= 4; i++) both(15 * i, 5, 1000 * i);
    both(75, 400, 5000);
    for (let i = 6; i <= 9; i++) both(15 * i, 5, 1000 * i);
    assert.equal(broken.status(9200).sources[5].text, 'sends; fits as the map\'s measure (checked 4 of 5 times)');
    both(150, 5, 10000);
    assert.equal(broken.status(10200).sources[5].text, 'stands by, agrees (read as the map\'s measure)');
    // a feed whose numbers fit no reading is never used
    const other = new Position({ offered: () => true });
    for (let i = 1; i <= 8; i++) {
        const p = place(15 * i, 0);
        other.note('Positioning', 'currentLocation', { coordinatesValid: true, longitude: p.lon, latitude: p.lat, heading: 90, status: 1 }, 1000 * i);
        other.note('AssistPositioning', 'gPSPosition', { position: { coord: { longitude: Math.round(p.lon * 1e6), latitude: Math.round(p.lat * 1e6) }, altitude: 500 }, heading: 90, speed: 13 }, 1000 * i + 100);
    }
    assert.equal(other.status(8200).sources[5].text, 'sends; not used: fits no form tried');
    other.offered = name => name !== 'Positioning';
    assert.equal(other.best(8300), null);
    for (const id of ['dr', 'gps', 'gnss']) assert.equal(FORMATS[id].proved, false, id + ' is not established, and says so');
});

test('the satellite unit\'s message: its text as NMEA with a matching checksum, or its two numbers under a stated scale', () => {
    const sum = body => { let x = 0; for (let i = 0; i < body.length; i++) x ^= body.charCodeAt(i); return '$' + body + '*' + ('0' + x.toString(16).toUpperCase()).slice(-2); };
    const gga = sum('GPGGA,120000.00,1001.2000,N,02001.2000,E,1,08,0.9,5.0,M,0.0,M,,'), rmc = sum('GNRMC,120000.00,A,1001.2000,S,02001.2000,W,26.05,91.5,011226,,,A');
    const north = position.nmea({ nmeaString: 'noise\r\n' + gga + '\r\n' });
    assert.ok(near(north, [20.02, 10.02]), JSON.stringify(north)); assert.deepEqual([north.compass, north.speed], [null, null]);
    const south = position.nmea({ nmeaString: rmc });
    assert.ok(near(south, [-20.02, -10.02]), JSON.stringify(south)); assert.deepEqual([south.compass, Math.round(south.speed * 10) / 10], [91.5, 13.4]);
    const wrong = gga.slice(0, -2) + (gga.slice(-2) === '00' ? '01' : '00');
    assert.equal(position.nmea({ nmeaString: wrong }), 'its text fails its checksum');
    assert.equal(position.nmea({ nmeaString: sum('GPGGA,120000.00,,,,,0,00,,,M,,M,,') }), 'no satellite fix');
    assert.equal(position.nmea({ nmeaString: sum('GPRMC,120000.00,V,1001.2000,N,02001.2000,E,0,0,011226,,,N') }), 'no satellite fix');
    assert.equal(position.nmea({ nmeaString: sum('GPGGA,120000.00,1061.2000,N,02001.2000,E,1,08,0.9,5.0,M,0.0,M,,') }), 'no numbers in it', 'sixty-one minutes are no latitude');
    assert.equal(position.nmea({ nmeaString: sum('GPGSV,1,1,00') }), 'no position sentence in its text'); assert.equal(position.nmea({ nmeaString: '' }), 'no text in it'); assert.equal(position.nmea({}), 'no text in it');
    const unitMsg = scale => ({ nmeaString: '', position: { latitude: String(Math.round(10.02 / scale)), longitude: String(Math.round(20.02 / scale)), height: 5000 }, solutionStatus: { gnss2dFix: 'TRUE', gnss3dFix: 'TRUE' } });
    assert.deepEqual(FORMATS.gnss.readings.map(r => r.name), ['its text (NMEA)', 'billionths of a degree', 'ten-millionths of a degree', 'thousandths of an arc second']);
    assert.ok(near(FORMATS.gnss.readings[1].read(unitMsg(1e-9)), [20.02, 10.02]) && near(FORMATS.gnss.readings[2].read(unitMsg(1e-7)), [20.02, 10.02]) && near(FORMATS.gnss.readings[3].read(unitMsg(1 / 3600000)), [20.02, 10.02]));
    assert.equal(FORMATS.gnss.readings[1].read({ position: { latitude: 1, longitude: 2 }, solutionStatus: { gnss2dFix: 0, gnss3dFix: 'FALSE' } }), 'no satellite fix');
    assert.equal(FORMATS.gnss.readings[1].read({ nmeaString: '' }), 'no position in it');
    // in the app: the text is tried first, and is the unit's form once it has agreed five times with a source of known form
    const where = new Position({ offered: () => true });
    const line = x => { const lonMin = (1.2 + x / (1852 * Math.cos(10.02 * Math.PI / 180))).toFixed(4), pad = lonMin.length < 7 ? '0' + lonMin : lonMin; return sum('GPGGA,120000.00,1001.2000,N,020' + pad + ',E,1,08,0.9,5.0,M,0.0,M,,'); };
    for (let i = 1; i <= 5; i++) {
        const p = place(20 * i, 0);
        where.note('PositioningCAN', 'statusGpsPosition', { statusGPSLongitudeMOST: 2147483648 + Math.round(p.lon * 3600000), statusGPSLatitudeMOST: 2147483648 + Math.round(p.lat * 3600000) }, 1000 * i);
        where.note('GnssPositioning', 'positioning', { nmeaString: line(20 * i) + '\r\n', position: { latitude: '0', longitude: '0' }, solutionStatus: { gnss2dFix: 'TRUE', gnss3dFix: 'TRUE' } }, 1000 * i + 200);
    }
    assert.equal(where.status(5300).sources[6].text, 'stands by, agrees (read as its text (NMEA))');
});

test('a source whose form is not established is counted, and not used while no reading of it has been confirmed', () => {
    const where = new Position({ offered: () => true, sources: [made('a', { format: { proved: false, compass: false, readings: [{ name: 'a guess', read: v => ({ at: [20, 10], compass: null, speed: null }) }] } }), made('b')] });
    where.note('A', 'place', { any: 1 }, 1000);
    assert.equal(where.best(1000), null); assert.equal(where.status(1000).sources[0].text, 'sends; not used: its form is not known, and no source of known form has sent beside it');
    // and a later source is not held against it
    where.note('B', 'place', { x: 0, y: 0 }, 1100);
    assert.equal(where.best(1200).source, 'b'); assert.equal(where.status(1200).sources[1].text, 'in use');
    // its guess lies 3 km from that source: it stays unused, also when that source stops
    for (let i = 0; i < 8; i++) { where.note('B', 'place', { x: i, y: 0 }, 1300 + 1000 * i); where.note('A', 'place', { any: 1 }, 1400 + 1000 * i); }
    assert.equal(where.status(8500).sources[0].text, 'sends; not used: fits no form tried');
    where.note('A', 'place', { any: 1 }, 20000);
    assert.equal(where.best(20100), null);
});

test('what the page is told says which source, how old and whence the direction, and never the place', () => {
    const where = new Position({ offered: () => true });
    assert.deepEqual(where.status(0).sources.map(s => s.name), SOURCES.map(s => s.name));
    for (const s of SOURCES) {
        const f = FORMATS[s.id];
        assert.ok(f && typeof f.proved === 'boolean' && (f.proved ? typeof f.read === 'function' : f.readings.length > 0 && f.readings.every(r => r.name && typeof r.read === 'function')), s.id);
        assert.ok(s.service && s.member && s.name && s.long); assert.equal(!!s.also, typeof f.side === 'function', s.id);
    }
    assert.deepEqual(SOURCES.map(s => s.id), ['nav', 'fix', 'own', 'can', 'dr', 'gps', 'gnss'], 'the sources of known form first');
    assert.deepEqual(SOURCES.filter(s => FORMATS[s.id].proved).map(s => s.id), ['nav', 'fix', 'own', 'can']);
    const mine = new Position({ offered: () => true, sources: [made('a', { format: Object.assign({}, made('a').format, { compass: true }) }), made('b')] });
    mine.note('A', 'place', { x: 1234, y: 5678, compass: 123, speed: 9 }, 1000); mine.note('B', 'place', { x: 1240, y: 5670 }, 1200);
    const told = JSON.stringify(mine.status(1500)), best = mine.best(1500);
    for (const part of [String(best.lon).slice(0, 7), String(best.lat).slice(0, 7), '20.03', '10.07', '1234', '5678', '123']) assert.ok(told.indexOf(part) < 0, part + ' in ' + told);
    assert.deepEqual(Object.keys(mine.status(1500)).sort(), ['age', 'heading', 'held', 'known', 'offMap', 'sentOff', 'sentWait', 'source', 'sources']);
});
