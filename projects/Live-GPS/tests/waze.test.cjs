'use strict';
// The questions to the Waze API, how they are sent, and what is made of the answers. Nothing here touches the network:
// the answers are made up from the API's documentation, and from everything that could be wrong with them.
const test = require('node:test');
const assert = require('node:assert');
const util = require('util');
const zlib = require('zlib');
const { Duplex } = require('stream');
const { URL } = require('url');
const geo = require('../apps/live_gps/geo');
const { measure } = require('../apps/live_gps/line');
const net = require('../apps/live_gps/net');
const waze = require('../apps/live_gps/waze');

const KEY = 'ak_TESTONLY-0123456789.abcXYZ';    // made up
const HOME = [20.0234, 50.0278];                // an invented town
const NOW = Date.UTC(2026, 5, 1, 12), HOUR = 3600000, DAY = 24 * HOUR;
const iso = ms => new Date(ms).toISOString();
const alert = more => Object.assign({ alert_id: 'x1', type: 'POLICE', subtype: 'POLICE_VISIBLE', latitude: 50.1,
  longitude: 20.1, publish_datetime_utc: iso(NOW - 60000),
  street: 'North Road', city: 'Town', num_thumbs_up: 3, alert_reliability: 7 }, more);
const ok = data => ({ status: 'OK', request_id: 'r', parameters: {}, data });
const one = more => waze.readAlerts(ok([alert(more)]), NOW)[0];
const close = (a, b, by) => assert.ok(Math.abs(a - b) <= by, a + ' is not within ' + by + ' of ' + b);

// Everything a field could hold instead of what it should.
const ODD = [undefined, null, '', ' ', 'x', '12', '-3', 'NaN', 0, -1, 1.5, 1e300, -1e300, NaN, Infinity, true, false,
  [], {}, [1, 2], [[null]], { lat: 1 }, { latitude: '1', longitude: {} },
  '\u0000\ud800', '{"a":1}', ['a', { b: [] }], { data: [] }, { length: 5 }, new Array(3)];

// ---- the questions ----

test('the box lies ahead of the car, and its edges on a grid of 0.01 degree', () => {
  const reach = 8000, sides = { north: [0, 1], east: [1, 0], south: [0, -1], west: [-1, 0], askew: [0.6, 0.8],
    back: [-0.28, -0.96] };
  Object.keys(sides).forEach((name) => {
    const dir = sides[name], box = waze.boxAround(HOME, dir, reach), side = [dir[1], -dir[0]];
    const at = (ahead, right) => geo.moved(geo.moved(HOME, dir, ahead), side, right);
    const corners = [at(reach, 0.6 * reach), at(reach, -0.6 * reach), at(-reach / 4, 0.6 * reach),
      at(-reach / 4, -0.6 * reach)];
    const lon = corners.map(c => c[0]), lat = corners.map(c => c[1]);
    // Outward by less than one step of the grid, never inward.
    [[Math.min(...lat) - box.south, 'south'], [box.north - Math.max(...lat), 'north'],
      [Math.min(...lon) - box.west, 'west'], [box.east - Math.max(...lon), 'east']]
      .forEach(d => assert.ok(d[0] > -1e-9 && d[0] < 0.0101, name + ', ' + d[1] + ': ' + d[0]));
    Object.keys(box).forEach(k => close(box[k] * 100, Math.round(box[k] * 100), 1e-6));
  });
  assert.deepStrictEqual(Object.keys(waze.boxAround(HOME, null, 8000)).sort(), ['east', 'north', 'south', 'west']);
});

test('without a direction the box reaches as far to every side', () => {
  const box = waze.boxAround(HOME, null, 10000), low = geo.moved(geo.moved(HOME, [0, -1], 7000), [-1, 0], 7000),
    high = geo.moved(geo.moved(HOME, [0, 1], 7000), [1, 0], 7000);
  close(box.south, low[1], 0.0101); close(box.west, low[0], 0.0101); close(box.north, high[1], 0.0101);
  close(box.east, high[0], 0.0101);
  assert.deepStrictEqual(waze.boxAround(HOME, [0, 0], 10000), box, 'a direction of no length is none');
});

test('a box at the end of the world stays in it', () => {
  [[179.99, 89.99], [-179.99, -89.99], [0, 90], [180, 0]].forEach((place) => {
    const b = waze.boxAround(place, [0.6, 0.8], 15000);
    assert.ok(b.south >= -90 && b.north <= 90 && b.west >= -180 && b.east <= 180 && b.south < b.north
      && b.west < b.east, JSON.stringify(b));
  });
  [NaN, -5, 0, undefined, 'x'].forEach((reach) => {
    const b = waze.boxAround(HOME, [0, 1], reach);
    assert.ok(b.north > b.south && b.east > b.west);
  });
});

test('the addresses are the documented ones', () => {
  const box = { south: 49.95, west: -20.1, north: 50.1, east: 20 };
  assert.strictEqual(waze.HOST, 'api.openwebninja.com');
  assert.strictEqual(waze.alertsUrl(box, 200),
    'https://api.openwebninja.com/waze/alerts?bottom_left=49.95%2C-20.1&top_right=50.1%2C20&max_alerts=200');
  assert.strictEqual(waze.jamsUrl(box, 300),
    'https://api.openwebninja.com/waze/jams?bottom_left=49.95%2C-20.1&top_right=50.1%2C20&max_jams=300');
  assert.strictEqual(waze.routeUrl([20.123456, 50.654321], [-1.5, 0.00001]),
    'https://api.openwebninja.com/waze/driving-directions?source_coordinates=50.65432%2C20.12346'
    + '&destination_coordinates=0.00001%2C-1.5&return_route_coordinates=true');
  assert.strictEqual(waze.searchUrl('Main St & 5th', [20.123456, 50.654321]),
    'https://api.openwebninja.com/waze/autocomplete?q=Main%20St%20%26%205th&coordinates=50.65%2C20.12&language=en');
  assert.strictEqual(waze.searchUrl('Library', null),
    'https://api.openwebninja.com/waze/autocomplete?q=Library&language=en');
});

test('numbers in an address stay within what the API takes', () => {
  const box = waze.boxAround(HOME, null, 5000), most = (u, name) => new URL(u).searchParams.get(name);
  [[500, '200'], [1, '1'], [0, '200'], [-4, '1'], [undefined, '200'], ['x', '200'], [12.7, '12']].forEach(p =>
    assert.strictEqual(most(waze.alertsUrl(box, p[0]), 'max_alerts'), p[1], String(p[0])));
  assert.strictEqual(most(waze.jamsUrl(box, 5000), 'max_jams'), '800');
  [waze.alertsUrl(box, 5), waze.jamsUrl(box, 5)].forEach((u) => {
    ['bottom_left', 'top_right'].forEach(n => assert.ok(/^-?\d+(\.\d{1,2})?,-?\d+(\.\d{1,2})?$/.test(most(u, n)),
      most(u, n)));
  });
});

test('whatever is typed makes a sound address', () => {
  ['', '   ', null, undefined, 'a\u0000b\nc', 'x'.repeat(5000), '\ud83d', 'a\udc00b', '\ud83d\ude00', 'Stra\u00dfe 5',
    '&max=9#?', '%zz', {}, []].forEach((text) => {
    const u = new URL(waze.searchUrl(text, HOME)), q = u.searchParams.get('q');
    assert.strictEqual(u.hostname, waze.HOST);
    assert.strictEqual(u.pathname, '/waze/autocomplete');
    assert.deepStrictEqual(Array.from(u.searchParams.keys()), ['q', 'coordinates', 'language']);
    assert.ok(q.length <= 120 && q === q.trim() && !/[\u0000-\u001f]/.test(q));
  });
  assert.strictEqual(new URL(waze.searchUrl(' Stra\u00dfe\n5 ', null)).searchParams.get('q'), 'Stra\u00dfe 5',
    'an accent is part of the question');
});

// ---- alerts ----

test('an alert as documented', () => {
  assert.deepStrictEqual(waze.readAlerts(ok([alert()]), NOW), [
    { id: 'x1', kind: 'police', title: 'Police', place: [20.1, 50.1], street: 'North Road', city: 'Town',
      way: null, at: NOW - 60000, up: 3, trust: 7 }]);
  assert.deepStrictEqual(waze.readAlerts({ status: 'OK', data: { alerts: [alert()] } }, NOW),
    waze.readAlerts(ok([alert()]), NOW), 'the older form');
});

test('an alert as the service really sends it', () => {
  // The form of an answer of 25 December 2026, with invented values.
  const real = { alert_id: 'alert-1/aa', type: 'POLICE', subtype: null, reported_by: 'anonymous', description: null,
    image: null, publish_datetime_utc: iso(NOW - 60000), country: 'US', city: 'Town, ', street: 'I-5 N', latitude: 50.1,
    longitude: 20.1, heading: 30, direction: 'NE', num_thumbs_up: 0, alert_reliability: 0, alert_confidence: 0,
    report_mood: null, near_by: null, comments: [], num_comments: 0 };
  const a = waze.readAlerts(ok([real]), NOW)[0];
  close(a.way[0], 0.5, 1e-9);
  close(a.way[1], Math.sqrt(3) / 2, 1e-9);
  delete a.way;
  assert.deepStrictEqual(a, { id: 'alert-1/aa', kind: 'police', title: 'Police', place: [20.1, 50.1], street: 'I-5 N',
    city: 'Town', at: NOW - 60000, up: 0, trust: 0 });
});

test('the way of travel a report is for, east and north, where the answer says it', () => {
  const way = (heading) => { const w = one({ heading }).way; return w && w.map(v => Math.round(v * 100) / 100 + 0); };
  assert.deepStrictEqual([90, 180, 270, 359, 360, '45'].map(way), [[1, 0], [0, -1], [-1, 0], [-0.02, 1], [0, 1], [0.71, 0.71]]);
  // 0 is what an empty field may hold: north comes as 360 or 1.
  [undefined, null, 0, '', 'N', -5, 361, NaN, Infinity, true, {}, []].forEach(v => assert.strictEqual(way(v), null, String(v)));
});

test('every subtype has its kind and title', () => {
  const list = [
    ['POLICE', null, 'police', 'Police'], ['POLICE', 'NO_SUBTYPE', 'police', 'Police'],
    ['POLICE', 'POLICE_VISIBLE', 'police', 'Police'], ['POLICE', 'POLICE_HIDING', 'police', 'Hidden police'],
    ['POLICE', 'POLICE_WITH_MOBILE_CAMERA', 'camera', 'Mobile camera'], ['ACCIDENT', '', 'accident', 'Accident'],
    ['ACCIDENT', 'ACCIDENT_MINOR', 'accident', 'Minor accident'],
    ['ACCIDENT', 'ACCIDENT_MAJOR', 'accident', 'Major accident'], ['JAM', null, 'jam', 'Traffic jam'],
    ['JAM', 'JAM_LIGHT_TRAFFIC', 'jam', 'Light traffic'], ['JAM', 'JAM_MODERATE_TRAFFIC', 'jam', 'Moderate traffic'],
    ['JAM', 'JAM_HEAVY_TRAFFIC', 'jam', 'Heavy traffic'],
    ['JAM', 'JAM_STAND_STILL_TRAFFIC', 'jam', 'Standstill traffic'], ['HAZARD', null, 'hazard', 'Hazard'],
    ['WEATHERHAZARD', null, 'hazard', 'Hazard'], ['TURN_CLOSED', null, 'closed', 'Turn closed'], ['HAZARD', 'HAZARD_ON_ROAD', 'hazard', 'Hazard on the road'],
    ['HAZARD', 'HAZARD_ON_ROAD_CONSTRUCTION', 'works', 'Road work'],
    ['HAZARD', 'HAZARD_ON_ROAD_OBJECT', 'hazard', 'Object on the road'],
    ['HAZARD', 'HAZARD_ON_ROAD_POT_HOLE', 'hazard', 'Pothole'],
    ['HAZARD', 'HAZARD_ON_ROAD_ROAD_KILL', 'hazard', 'Roadkill'],
    ['HAZARD', 'HAZARD_ON_ROAD_CAR_STOPPED', 'hazard', 'Stopped car on road'],
    ['HAZARD', 'HAZARD_ON_ROAD_ICE', 'hazard', 'Ice on the road'],
    ['HAZARD', 'HAZARD_ON_ROAD_LANE_CLOSED', 'hazard', 'Lane closed'],
    ['HAZARD', 'HAZARD_ON_ROAD_TRAFFIC_LIGHT_FAULT', 'hazard', 'Broken traffic light'],
    ['HAZARD', 'HAZARD_ON_ROAD_EMERGENCY_VEHICLE', 'hazard', 'Emergency vehicle'],
    ['HAZARD', 'HAZARD_ON_SHOULDER', 'hazard', 'Hazard on the shoulder'],
    ['HAZARD', 'HAZARD_ON_SHOULDER_CAR_STOPPED', 'hazard', 'Car on the shoulder'],
    ['HAZARD', 'HAZARD_ON_SHOULDER_ANIMALS', 'hazard', 'Animals on the shoulder'],
    ['HAZARD', 'HAZARD_WEATHER', 'weather', 'Bad weather'], ['HAZARD', 'HAZARD_WEATHER_FOG', 'weather', 'Fog'],
    ['HAZARD', 'HAZARD_WEATHER_FLOOD', 'weather', 'Flooded road'],
    ['HAZARD', 'HAZARD_WEATHER_HAIL', 'weather', 'Hail'],
    ['HAZARD', 'HAZARD_WEATHER_HEAVY_RAIN', 'weather', 'Heavy rain'],
    ['WEATHERHAZARD', 'HAZARD_WEATHER_HEAVY_SNOW', 'weather', 'Heavy snow'],
    ['ROAD_CLOSED', null, 'closed', 'Road closed'],
    ['ROAD_CLOSED', 'ROAD_CLOSED_CONSTRUCTION', 'closed', 'Road closed, road work'],
    ['ROAD_CLOSED', 'ROAD_CLOSED_EVENT', 'closed', 'Road closed, event'],
    ['ROAD_CLOSED', 'ROAD_CLOSED_HAZARD', 'closed', 'Road closed, hazard'],
    ['CONSTRUCTION', null, 'works', 'Road work'],
    // Not known: the type's own title, and the kind that the name says.
    ['POLICE', 'POLICE_ON_HORSEBACK', 'police', 'Police'], ['POLICE', 'POLICE_NEW_CAMERA_VAN', 'camera', 'Police'],
    ['HAZARD', 'HAZARD_WEATHER_SANDSTORM', 'weather', 'Hazard'],
    ['ACCIDENT', 'ACCIDENT_WITH_SHEEP', 'accident', 'Accident'], ['HAZARD', 'NO_SUBTYPE', 'hazard', 'Hazard'],
    ['JAM', 7, 'jam', 'Traffic jam'], ['FIXED_CAMERA', null, 'camera', 'Camera'],
    ['WEATHER_ALERT', null, 'weather', 'Bad weather'], ['CAR_CRASH', '', 'accident', 'Accident'],
    ['CHIT_CHAT', null, 'other', 'Waze report'], [null, null, 'other', 'Waze report'],
    [undefined, 'POLICE_HIDING', 'police', 'Hidden police'], [{}, [], 'other', 'Waze report'],
    ['police', 'police hiding', 'police', 'Hidden police'],
  ];
  list.forEach((l) => {
    const a = one({ type: l[0], subtype: l[1] });
    assert.deepStrictEqual([a.kind, a.title], [l[2], l[3]], l[0] + ' ' + l[1]);
  });
  const kinds = ['police', 'accident', 'hazard', 'works', 'closed', 'jam', 'weather', 'camera', 'other'];
  list.forEach((l) => {
    assert.ok(kinds.indexOf(l[2]) >= 0);
    assert.ok(l[3].split(' ').length <= 4 && /^[ -~]+$/.test(l[3]));
  });
});

test('an old report is dropped, by the server\'s clock, but for closures and roadworks', () => {
  const old = iso(NOW - 25 * HOUR);
  assert.strictEqual(one({ publish_datetime_utc: old }), undefined);
  assert.ok(one({ publish_datetime_utc: iso(NOW - 23 * HOUR) }));
  [['ROAD_CLOSED', null], ['ROAD_CLOSED', 'ROAD_CLOSED_EVENT'], ['HAZARD', 'HAZARD_ON_ROAD_CONSTRUCTION'],
    ['CONSTRUCTION', null], ['HAZARD', 'HAZARD_ON_ROAD_LANE_CLOSED']]
    .forEach(t => assert.ok(one({ type: t[0], subtype: t[1], publish_datetime_utc: iso(NOW - 90 * DAY) }), t.join()));
  // No date, one that cannot be read, or one still to come: kept.
  [undefined, null, '', 'yesterday', {}, 0, -5, '2026-13-45T99:99:99Z'].forEach((v) => {
    const a = one({ publish_datetime_utc: v });
    assert.ok(a && a.at === null, String(v));
  });
  assert.strictEqual(one({ publish_datetime_utc: iso(NOW + 5 * DAY) }).at, NOW + 5 * DAY);
  // The head unit's clock is six years off, the server's counts. Without the server's, the head unit's does.
  const list = ok([alert({ publish_datetime_utc: old })]);
  assert.strictEqual(waze.readAlerts(list, NOW, NOW - 6 * 365 * DAY).length, 0);
  assert.strictEqual(waze.readAlerts(list, null, NOW - 6 * 365 * DAY).length, 1);
  assert.strictEqual(waze.readAlerts(list, null, NOW).length, 0);
});

test('a time is read in every form it may come in, and is UTC where it names no zone', () => {
  const at = Date.UTC(2026, 5, 1, 11, 30, 15);
  const forms = ['2026-06-01T11:30:15.000Z', '2026-06-01T11:30:15Z', '2026-06-01T11:30:15', '2026-06-01 11:30:15',
    '2026-06-01 11:30:15 UTC', '2026-06-01T13:30:15+02:00', '2026-06-01T06:30:15-0500', '2026-06-01T11:30:15.000000',
    at, at / 1000, String(at), String(at / 1000)];
  forms.forEach(v => assert.strictEqual(one({ publish_datetime_utc: v }).at, at, String(v)));
  assert.strictEqual(one({ publish_datetime_utc: '2026-06-01T11:30' }).at, at - 15000);
});

test('what cannot be on the map is left out, and the rest of the answer stays', () => {
  const bad = [{ latitude: null }, { latitude: 'x' }, { latitude: 91 }, { longitude: -181 }, { latitude: NaN },
    { latitude: 0, longitude: 0 }, { latitude: '0', longitude: '0.0' }, { latitude: undefined, longitude: undefined },
    { latitude: Infinity }, { latitude: {} }, { latitude: [50] }, { latitude: '' }, { latitude: true }];
  const list = bad.map((b, i) => alert(Object.assign({ alert_id: 'b' + i }, b))).concat(
    [null, 5, 'x', [], {}, undefined], alert({ alert_id: 'good' }),
    alert({ alert_id: 'text', latitude: '50.25', longitude: ' 20.5 ' }));
  const out = waze.readAlerts(ok(list), NOW);
  assert.deepStrictEqual(out.map(a => a.id), ['good', 'text']);
  assert.deepStrictEqual(out[1].place, [20.5, 50.25]);
  assert.ok(waze.readAlerts(ok([alert({ latitude: 0, longitude: 20 })]), NOW).length === 1,
    'on the equator there are roads');
});

test('names are cut to 80 characters and hold nothing that is no letter', () => {
  const a = one({ street: ' Main\u0000 St\t\n\u202eevil\u200b ', city: 'y'.repeat(500) });
  assert.strictEqual(a.street, 'Main St evil');
  assert.strictEqual(a.city, 'y'.repeat(80));
  assert.strictEqual(one({ city: 'Pe\u00f1a \u0141\u00f3d\u017a' }).city, 'Pe\u00f1a \u0141\u00f3d\u017a',
    'accents are for the pages to deal with');
  assert.strictEqual(one({ city: 'x'.repeat(79) + '\ud83d\ude00' }).city, 'x'.repeat(79), 'no half of a character');
  [null, undefined, {}, [], true, ['a']].forEach((v) => {
    const b = one({ street: v, city: v });
    assert.deepStrictEqual([b.street, b.city], ['', '']);
  });
  assert.strictEqual(one({ street: 7 }).street, '7');
});

test('thumbs and trust are numbers or nothing', () => {
  const read = (up, trust) => {
    const a = one({ num_thumbs_up: up, alert_reliability: trust });
    return [a.up, a.trust];
  };
  assert.deepStrictEqual(read('12', '6'), [12, 6]);
  assert.deepStrictEqual(read(-3, -1), [0, null]);
  assert.deepStrictEqual(read(null, null), [0, null]);
  assert.deepStrictEqual(read(2.6, 0), [3, 0]);
  assert.deepStrictEqual(read({}, 'x'), [0, null]);
});

test('ids tell alerts apart, also where the answer has none', () => {
  const none = { alert_id: null }, list = [alert({ alert_id: 'a' }), alert({ alert_id: 'a', latitude: 51 }),
    alert({ alert_id: 7 }), alert(none), alert(none), alert(Object.assign({ latitude: 50.2 }, none)),
    alert(Object.assign({ type: 'ACCIDENT', subtype: null }, none))];
  const read = () => waze.readAlerts(ok(list), NOW).map(a => a.id);
  assert.strictEqual(read().length, 5);
  assert.deepStrictEqual(read().slice(0, 2), ['a', '7']);
  assert.strictEqual(new Set(read()).size, 5);
  assert.deepStrictEqual(read(), read(), 'the same from one answer to the next');
});

test('a thousand entries: at most 300 alerts and 300 jams', () => {
  const many = n => Array.from({ length: n }, (_, i) => i);
  assert.strictEqual(waze.readAlerts(ok(many(1000).map(i => alert({ alert_id: 'n' + i }))), NOW).length, 300);
  const jam = i => ({ jam_id: i, level: 3, line_coordinates: [{ lat: 50 + i / 1000, lon: 20 },
    { lat: 50 + i / 1000, lon: 20.01 }] });
  assert.strictEqual(waze.readJams(ok(many(1000).map(jam))).length, 300);
  // A long run of entries that cannot be used does not hide the good ones behind it.
  assert.strictEqual(waze.readAlerts(ok(many(1000).map(() => null).concat(alert())), NOW).length, 1);
});

// ---- jams ----

const line = (n, step) => Array.from({ length: n }, (_, i) => ({ lat: 50 + i * (step || 0.001), lon: 20 }));
const jam = more => Object.assign({ jam_id: 'j1', type: 'NONE', level: 3, severity: 4, line_coordinates: line(3),
  speed_kmh: 12.5, length_meters: 400, delay_seconds: 60, street: 'North Road', city: 'Town',
  block_alert_type: null }, more);
const oneJam = more => waze.readJams(ok([jam(more)]))[0];

test('a jam as documented', () => {
  assert.deepStrictEqual(waze.readJams(ok([jam()])), [
    { id: 'j1', level: 3, closed: false, kmh: 12.5, delay: 60, metres: 400, street: 'North Road', city: 'Town',
      pts: [[20, 50], [20, 50.001], [20, 50.002]] }]);
  assert.deepStrictEqual(waze.readJams({ data: { jams: [jam()] } }), waze.readJams(ok([jam()])), 'the older form');
});

test('a jam as the service really sends it', () => {
  const real = { jam_id: '567', type: null, level: 4, severity: null, line_coordinates: [{ lat: 50, lon: 20 }, { lat: 50.001, lon: 20 }],
    start_location: 'Mill Street', end_location: null, speed_kmh: 5.35, length_meters: 111, delay_seconds: null,
    driving_time_seconds: 75, block_alert_id: null, block_alert_type: null, block_alert_description: null,
    block_alert_update_datetime_utc: null, block_start_datetime_utc: null, publish_datetime_utc: null,
    update_datetime_utc: iso(NOW), country: 'US', city: 'Town, ', street: 'I-5' };
  assert.deepStrictEqual(waze.readJams(ok([real])), [{ id: '567', level: 4, closed: false, kmh: 5.35, delay: null,
    metres: 111, street: 'I-5', city: 'Town', pts: [[20, 50], [20, 50.001]] }]);
});

test('the level, and a closed road', () => {
  const read = (level, severity, block) => {
    const j = oneJam({ level, severity, block_alert_type: block });
    return [j.level, j.closed];
  };
  assert.deepStrictEqual([1, 2, 3, 4].map(l => read(l)), [[1, false], [2, false], [3, false], [4, false]]);
  assert.deepStrictEqual(read(5), [5, true]);
  assert.deepStrictEqual(read('5'), [5, true]);
  assert.deepStrictEqual(read(2, 1, 'ROAD_CLOSED_CONSTRUCTION'), [5, true]);
  assert.deepStrictEqual(read(2, 1, 'road_closed'), [5, true]);
  assert.deepStrictEqual(read(null, 4), [4, false]);
  assert.deepStrictEqual(read('x', {}), [3, false]);
  assert.deepStrictEqual(read(0), [1, false]);
  assert.deepStrictEqual(read(99), [5, true]);
  assert.deepStrictEqual(read(4.7), [4, false], 'only a five is a closed road');
});

test('numbers a jam does not say', () => {
  const j = oneJam({ speed_kmh: null, delay_seconds: -1, length_meters: undefined, street: null });
  assert.deepStrictEqual([j.kmh, j.delay, j.street], [null, null, '']);
  close(j.metres, 221, 1);
  assert.strictEqual(oneJam({ speed_kmh: '0', delay_seconds: '90' }).kmh, 0);
  assert.strictEqual(oneJam({ delay_seconds: '90' }).delay, 90);
});

// How far the points of a line lie from another line, at most, in metres.
function strays(pts, line) {
  const flat = geo.flat(pts[0]), l = measure(line.map(flat));
  let most = 0, i = 0;
  pts.map(flat).forEach((p) => {
    // The lines run side by side: the place is looked for from the last one on.
    let best = Infinity, at = i;
    for (let k = i; k < l.pts.length - 1 && k < i + 40; k++) {
      const a = l.pts[k], b = l.pts[k + 1], e = b[0] - a[0], n = b[1] - a[1], len = e * e + n * n;
      const t = len > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * e + (p[1] - a[1]) * n) / len)) : 0;
      const d = Math.hypot(a[0] + e * t - p[0], a[1] + n * t - p[1]);
      if (d < best - 1e-9) { best = d; at = k; }
    }
    i = at;
    most = Math.max(most, best);
  });
  return most;
}
// A road that bends now this way, now that, with a point every `step` metres.
function winding(count, step, bend) {
  const pts = [[20, 50]];
  let dir = 0.4, by = 0, seed = 7;
  const chance = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 1; i < count; i++) {
    if (i % 25 === 0) by = (chance() - 0.5) * bend;
    dir += by; dir += (0.4 - dir) * 0.01;
    pts.push(geo.moved(pts[i - 1], [Math.cos(dir), Math.sin(dir)], step));
  }
  return pts;
}

test('a long line keeps its shape with fewer points, and its ends', () => {
  const asked = pts => pts.map(p => ({ lat: p[1], lon: p[0] })), jam = pts => oneJam({ line_coordinates: asked(pts) }).pts;
  // a straight one needs no more than its ends
  const straight = oneJam({ line_coordinates: line(1000) }).pts;
  assert.ok(straight.length < 10, straight.length + ' points');
  assert.deepStrictEqual(straight[0], [20, 50]);
  close(straight[straight.length - 1][1], 50.999, 1e-9);
  // one with few enough is left as it is
  assert.strictEqual(oneJam({ line_coordinates: line(60) }).pts.length, 60);
  // a round one: no part of it is cut off
  const round = [];
  for (let i = 0; i <= 720; i++) round.push(geo.moved([20, 50], [Math.sin(i / 720 * 6), Math.cos(i / 720 * 6)], 400));
  const ring = jam(round);
  assert.ok(ring.length <= 60 && ring.length > 20, ring.length + ' points');
  assert.ok(strays(round, ring) < 6, strays(round, ring) + ' m off');
  // there and back along the same street: the far end stays
  const back = [];
  for (let i = 0; i <= 100; i++) back.push(geo.moved([20, 50], [0, 1], 10 * (i <= 60 ? i : 120 - i)));
  const bent = jam(back);
  assert.ok(bent.some(p => geo.apart(p, back[60]) < 3), 'the turning point is gone');
  assert.ok(bent.length <= 60);
  // Its length is that of the whole line, not of what is drawn of it.
  close(oneJam({ line_coordinates: line(1000), length_meters: null }).metres, 0.999 * geo.NORTH, 1);
});

test('a route across a continent stays on its road', () => {
  const pts = winding(42000, 30, 0.08);              // 1260 km
  const got = waze.readRoutes({ status: 'OK', data: [{ route_name: 'x', length_meters: 1260000, duration_seconds: 43000, is_fastest: true,
    route_coordinates: pts.map(p => ({ lat: p[1], lon: p[0] })) }] }, pts[0], pts[pts.length - 1])[0].pts;
  assert.ok(got.length <= 12000 && got.length > 1000, got.length + ' points');
  assert.deepStrictEqual([got[0], got[got.length - 1]], [pts[0], pts[pts.length - 1]]);
  const off = strays(pts, got);
  assert.ok(off < 15, off + ' m off: the car would be taken to have left the route at 60');
});

test('a jam needs a line', () => {
  [null, undefined, [], 'x', {}, [{ lat: 50, lon: 20 }], [{ lat: 50, lon: 20 }, { lat: 50, lon: 20 }],
    [null, {}, { lat: 0, lon: 0 }], [{ lat: 95, lon: 20 }, { lat: 50, lon: 20 }]]
    .forEach(v => assert.strictEqual(oneJam({ line_coordinates: v }), undefined, JSON.stringify(v)));
  const mixed = [{ lat: 50, lon: 20 }, null, { lat: 0, lon: 0 }, { latitude: '50.001', longitude: '20' },
    { lat: 50.001, lon: 20 }, 'x', { lat: 50.002, lon: 20 }];
  assert.deepStrictEqual(oneJam({ line_coordinates: mixed }).pts, [[20, 50], [20, 50.001], [20, 50.002]]);
  const ids = waze.readJams(ok([jam({ jam_id: null }), jam({ jam_id: null, line_coordinates: line(4) }),
    jam({ jam_id: null })])).map(j => j.id);
  assert.strictEqual(ids.length, 2);
});

// ---- routes ----

const FROM = [20.02, 50.02], TO = [20.08, 50.11];
// From one place to another in n steps, a little bent.
const way = (n, a, b) => Array.from({ length: n + 1 }, (_, i) => {
  const t = i / n, p = a || FROM, q = b || TO;
  return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t + Math.sin(t * 3.14159) * 0.004];
});
const route = more => Object.assign({ route_name: 'North Road', length_meters: 11000, duration_seconds: 900,
  is_toll: false, is_hov: false, is_fastest: false, traffic_label: 'Light',
  route_coordinates: way(20).map(p => ({ lat: p[1], lon: p[0] })) }, more);
const routes = (list, from, to) => waze.readRoutes(ok(list), from === undefined ? FROM : from,
  to === undefined ? TO : to);

test('a route as documented', () => {
  const r = routes([route()])[0];
  assert.deepStrictEqual(Object.keys(r), ['name', 'metres', 'seconds', 'toll', 'fastest', 'traffic', 'pts']);
  assert.deepStrictEqual([r.name, r.metres, r.seconds, r.toll, r.fastest, r.traffic, r.pts.length],
    ['North Road', 11000, 900, false, false, 'Light', 21]);
  assert.deepStrictEqual(r.pts[0], FROM);
});

test('the points of a route are read in every form, whichever number comes first and whichever way they run', () => {
  const forms = {
    'x and y, as the service really sends them': p => ({ x: p[0], y: p[1] }),
    'lat and lon, as its description says': p => ({ lat: p[1], lon: p[0] }),
    'latitude and longitude': p => ({ latitude: p[1], longitude: p[0] }),
    'lat and lng as text': p => ({ lat: String(p[1]), lng: String(p[0]) }),
    'latitude first': p => [p[1], p[0]],
    'longitude first': p => [p[0], p[1]],
    'text, latitude first': p => p[1] + ',' + p[0],
    'text, longitude first': p => p[0] + ', ' + p[1],
  };
  Object.keys(forms).forEach((name) => {
    [false, true].forEach((reverse) => {
      const pts = way(20).map(forms[name]), list = reverse ? pts.slice().reverse() : pts;
      const got = routes([route({ route_coordinates: list })])[0];
      assert.ok(got, name);
      got.pts.forEach((p, i) => {
        const want = way(20)[i];
        assert.ok(geo.apart(p, want) < 1, name + (reverse ? ' reversed' : '') + ', point ' + i);
      });
    });
  });
  assert.ok(routes([route({ route_coordinates: { type: 'LineString', coordinates: way(20) } })])[0],
    'as a drawing of a map has it');
});

test('where the two numbers could be either, the ends decide', () => {
  // A route in the west of Africa: latitude and longitude are both small, so that neither order is out of range.
  const a = [-1.6, 6.7], b = [-1.2, 7.1], pts = way(30, a, b);
  [p => [p[1], p[0]], p => [p[0], p[1]]].forEach((form) => {
    const got = routes([route({ route_coordinates: pts.map(form) })], a, b)[0];
    assert.ok(geo.apart(got.pts[0], a) < 1 && geo.apart(got.pts[30], b) < 1000);
  });
  // Without ends to go by, the order the API uses elsewhere counts, unless only the other can be a place.
  assert.deepStrictEqual(routes([route({ route_coordinates: [[50, 20], [51, 21]] })], null, null)[0].pts,
    [[20, 50], [21, 51]]);
  assert.deepStrictEqual(routes([route({ route_coordinates: [[-120, 50], [-121, 51]] })], null, null)[0].pts,
    [[-120, 50], [-121, 51]]);
});

test('a round trip is not turned about for a few metres', () => {
  const home = FROM, loop = Array.from({ length: 41 },
    (_, i) => geo.moved(home, [Math.sin(i * 0.157), 1 - Math.cos(i * 0.157)], 2000));
  const got = routes([route({ route_coordinates: loop.map(p => ({ lat: p[1], lon: p[0] })) })], home,
    geo.moved(home, [1, 0], 30))[0];
  assert.ok(geo.apart(got.pts[10], loop[10]) < 1);
  // The car stands a little nearer to the end of the loop than to its start.
  const at = m => geo.moved(home, [1, 0], m), open = loop.slice(0, 40).concat([at(40)]),
    other = routes([route({ route_coordinates: open.map(p => ({ lat: p[1], lon: p[0] })) })], at(25), at(22))[0];
  assert.ok(geo.apart(other.pts[10], open[10]) < 1);
});

test('a route that starts somewhere else is none, and one without points neither', () => {
  assert.strictEqual(routes([route()], [25, 55], [26, 56]).length, 0);
  const none = [null, undefined, [], 'x', {}, [1, 2, 3], [null, null], ['', 'a,b'], [{ lat: 50, lon: 20 }],
    [[50.02, 20.02], [50.02, 20.02]]];
  none.forEach(v => assert.strictEqual(routes([route({ route_coordinates: v })]).length, 0, JSON.stringify(v)));
  // Some metres off is what a road is from a car park.
  assert.strictEqual(routes([route()], geo.moved(FROM, [1, 0], 400), TO).length, 1);
});

test('the best route comes first, and one for full cars last', () => {
  const got = routes([
    route({ route_name: 'slow', duration_seconds: 1500 }),
    route({ route_name: 'full car', is_hov: true, is_fastest: true, duration_seconds: 500 }),
    route({ route_name: 'quick', duration_seconds: 800 }),
    route({ route_name: 'fastest', is_fastest: true, duration_seconds: 830, is_toll: 'true' }),
    route({ route_name: 'no points', route_coordinates: [] }),
  ]);
  assert.deepStrictEqual(got.map(r => r.name), ['fastest', 'quick', 'slow', 'full car']);
  assert.deepStrictEqual([got[0].fastest, got[0].toll, got[1].fastest, got[1].toll], [true, true, false, false]);
  assert.strictEqual(routes(Array.from({ length: 50 }, () => route())).length, 5);
});

test('the route called the fastest is not first where another one is clearly quicker', () => {
  const names = (called, other, more) => routes([
    route({ route_name: 'called', is_fastest: true, duration_seconds: called }),
    route(Object.assign({ route_name: 'other', duration_seconds: other }, more)),
  ]).map(r => r.name).join();
  assert.strictEqual(names(3336, 2947), 'other,called');
  assert.strictEqual(names(12523, 12399), 'called,other');
  assert.strictEqual(names(1000, 950), 'called,other');
  assert.strictEqual(names(1000, 949), 'other,called');
  assert.strictEqual(names(3336, 2947, { is_hov: true }), 'called,other');
  assert.strictEqual(names(1000, 1200), 'called,other');
  assert.strictEqual(names(1000, 800, { is_toll: true }), 'called,other');
});

test('a route always has a length and a time', () => {
  [undefined, null, 'x', 0, -5, {}].forEach((v) => {
    const r = routes([route({ length_meters: v, duration_seconds: v })])[0];
    const long = way(20).reduce((m, p, i, all) => (i ? m + geo.apart(all[i - 1], p) : 0), 0);
    close(r.metres, long, 1);
    close(r.seconds, long / (50 / 3.6), 1);
  });
  // The place next door.
  const near = geo.moved(FROM, [1, 0], 5), short = route({ length_meters: null, duration_seconds: null,
    route_coordinates: [{ lat: FROM[1], lon: FROM[0] }, { lat: near[1], lon: near[0] }] });
  assert.strictEqual(routes([short], FROM, near)[0].seconds, 1);
  assert.strictEqual(routes([route({ duration_seconds: '640' })])[0].seconds, 640);
});

test('a route that bends at every point keeps at most 12000 of them, and its ends', () => {
  const pts = [];
  for (let i = 0; i <= 50000; i++) pts.push([20 + i * 0.0003, 50 + (i % 2) * 0.0003]);
  const got = waze.readRoutes(ok([route({ route_coordinates: pts.map(p => [p[1], p[0]]) })]), pts[0], pts[50000])[0].pts;
  assert.ok(got.length > 1 && got.length <= 12000, got.length + ' points');
  assert.deepStrictEqual([got[0], got[got.length - 1]], [pts[0], pts[50000]]);
});

// ---- places ----

test('places found', () => {
  const lib = { name: 'Library', address: '1 North Road', latitude: 50.1, longitude: 20.1 };
  const many = Array.from({ length: 1000 }, (_, i) => Object.assign({}, lib, { name: 'Shop ' + i }));
  const read = list => waze.readPlaces(ok(list));
  assert.deepStrictEqual(read([lib]), [{ name: 'Library', address: '1 North Road', place: [20.1, 50.1] }]);
  assert.deepStrictEqual(read([{ address: '2 North Road', latitude: 50, longitude: 20 }]),
    [{ name: '2 North Road', address: '', place: [20, 50] }], 'an address alone is said once');
  assert.deepStrictEqual(read([lib, lib, Object.assign({}, lib, { address: '9 South Road' })]).length, 2);
  assert.deepStrictEqual(read([null, {}, { name: 'no place' }, { latitude: 50, longitude: 20 },
    { name: 'nowhere', latitude: 0, longitude: 0 }, 'x']), []);
  assert.strictEqual(read(many).length, 20);
  assert.strictEqual(waze.readPlaces({ data: { places: [lib] } }).length, 1);
  assert.strictEqual(waze.readPlaces({ data: { some_new_name: [lib] } }).length, 1);
});

// ---- everything that could be wrong ----

test('no answer, however odd, makes a reader throw', () => {
  const read = [j => waze.readAlerts(j, NOW), j => waze.readJams(j), j => waze.readRoutes(j, FROM, TO),
    j => waze.readRoutes(j), j => waze.readPlaces(j)];
  ODD.concat(ODD.map(v => ({ data: v })), ODD.map(v => [v]), ODD.map(v => ({ data: [v, v] })),
    ODD.map(v => ({ data: { alerts: v, jams: v, routes: v, places: v } })))
    .forEach(j => read.forEach((r) => { const out = r(j); assert.ok(Array.isArray(out)); }));
  // Each field in turn holds each odd thing.
  const found = { name: 'a', address: 'b', latitude: 1, longitude: 2 };
  [[alert(), read[0]], [jam(), read[1]], [route(), read[2]], [found, read[4]]].forEach((p) => {
    Object.keys(p[0]).forEach(k => ODD.forEach((v) => {
      const out = p[1](ok([Object.assign({}, p[0], { [k]: v })]));
      assert.ok(out.length <= 1);
    }));
  });
});

test('ten thousand answers put together by chance: what comes out can always be drawn', () => {
  let seed = 12345;
  const chance = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const pick = list => list[Math.floor(chance() * list.length)];
  const lat = () => pick([50 + chance(), String(50 + chance()), chance() * 200 - 100, pick(ODD)]);
  const lon = () => pick([20 + chance(), String(20 + chance()), chance() * 400 - 200, pick(ODD)]);
  const place = () => pick([{ lat: lat(), lon: lon() }, { latitude: lat(), longitude: lon() }, [lat(), lon()],
    lat() + ',' + lon(), pick(ODD)]);
  const places = () => pick([Array.from({ length: Math.floor(chance() * 8) }, place), pick(ODD)]);
  const any = o => Object.assign({}, o, chance() < 0.5 ? { [pick(Object.keys(o))]: pick(ODD) } : null);
  const good = p => Array.isArray(p) && p.length === 2 && p.every(isFinite)
    && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;
  const text = s => typeof s === 'string' && s.length <= 80 && !/[\u0000-\u001f\u007f-\u009f]/.test(s);
  for (let i = 0; i < 10000; i++) {
    waze.readAlerts(ok([any(alert({ latitude: lat(), longitude: lon() })), any(alert({ alert_id: i }))]),
      pick([NOW, null, NaN, 'x']), pick([NOW, undefined])).forEach((a) => {
      assert.ok(good(a.place) && text(a.street) && text(a.city) && text(a.title) && text(a.id) && a.title && a.id);
      assert.ok((a.at === null || isFinite(a.at)) && a.up >= 0 && isFinite(a.up) && (a.trust === null || a.trust >= 0));
    });
    waze.readJams(ok([any(jam({ line_coordinates: places() }))])).forEach((j) => {
      assert.ok(j.pts.length >= 2 && j.pts.every(good) && j.metres > 0 && text(j.id));
      assert.ok([1, 2, 3, 4, 5].indexOf(j.level) >= 0 && j.closed === (j.level === 5));
      assert.ok((j.kmh === null || j.kmh >= 0) && (j.delay === null || j.delay >= 0));
    });
    waze.readRoutes(ok([any(route({ route_coordinates: places() }))]), pick([FROM, undefined, null]),
      pick([TO, undefined])).forEach((r) => {
      assert.ok(r.pts.length >= 2 && r.pts.every(good) && text(r.name));
      assert.ok(r.metres > 0 && r.seconds > 0 && isFinite(r.metres + r.seconds));
    });
  }
});

// ---- sending ----

const BOX = waze.boxAround(HOME, [0, 1], 8000), ALERTS = waze.alertsUrl(BOX, 200);
const DATE = 'Mon, 01 Jun 2026 12:00:00 GMT';
const later = () => new Promise(done => setImmediate(() => setImmediate(done)));
// A Waze with a stand-in for net.js. o.answer(url, opts, cb) is the server, w.got what the callback was told.
function make(o) {
  const w = { calls: [], aborts: 0, got: [], key: KEY, lease: { dns: ['192.0.2.1'], interface: 'usb0' } };
  const get = (url, opts, cb) => {
    w.calls.push({ url, opts, cb });
    if (o && o.answer) o.answer(url, opts, cb); else if (!o || !o.silent) setImmediate(() => w.reply({ data: [] }));
    return { abort() { w.aborts++; } };
  };
  w.reply = (json, headers) => {
    const body = Buffer.from(typeof json === 'string' ? json : JSON.stringify(json));
    w.calls[w.calls.length - 1].cb(null, body, { status: 200, headers: headers || { date: DATE }, wire: 9 });
  };
  w.fail = (error) => {
    const e = Object.assign(new Error(error.message || 'HTTP ' + error.status), error);
    w.calls[w.calls.length - 1].cb(e, undefined, { status: error.status, headers: error.headers || {}, wire: 0 });
  };
  w.waze = new waze.Waze(Object.assign({ get, readLease: () => w.lease, key: () => w.key, now: () => NOW,
    version: '1.2.3' }, o && o.deps));
  w.ask = (kind, url) => w.waze.ask(kind || 'alerts', url || ALERTS,
    (error, json, info) => w.got.push({ error, json, info }));
  return w;
}
async function refused(error, deps) {
  const w = make({ silent: true, deps });
  w.ask();
  w.fail(error);
  await later();
  assert.strictEqual(w.got.length, 1);
  assert.strictEqual(w.got[0].json, null);
  assert.deepStrictEqual(Object.keys(w.got[0].error).sort(), ['sent', 'status', 'text', 'wait', 'why']);
  assert.ok(/^[A-Z][ -~]{5,70}\.$/.test(w.got[0].error.text), w.got[0].error.text);
  return w.got[0].error;
}

test('a request goes to the one host, with the key in its header and nowhere else', async () => {
  const w = make();
  w.ask('alerts');
  await later();
  w.ask('jams', waze.jamsUrl(BOX, 300));
  await later();
  w.ask('route', waze.routeUrl(HOME, [20.3, 50.3]));
  await later();
  assert.strictEqual(w.calls.length, 3);
  const o = w.calls[0].opts;
  assert.deepStrictEqual(o, { hosts: ['api.openwebninja.com'], headers: { 'x-api-key': KEY }, gzip: true,
    maxBytes: 1048576, dns: ['192.0.2.1'], userAgent: 'LiveGPS/1.2.3 (iDrive app)' });
  // Three ways of 1000 km, with a point every 30 m, take 4 MB. The app has 192 MB in all.
  assert.deepStrictEqual(w.calls.slice(1).map(c => c.opts.maxBytes), [3 * 1048576, 5 * 1048576]);
  w.calls.forEach(c => assert.ok(c.url.indexOf(KEY) < 0));
  assert.deepStrictEqual(w.got[0], { error: null, json: { status: 'OK', data: [] },
    info: { server: Date.parse(DATE) } });
});

test('without a key nothing leaves, nor without an uplink, nor to another address', async () => {
  const cases = [
    ['nokey', (w) => { w.key = ''; }],
    ['nokey', (w) => { w.key = null; }],
    ['nokey', (w) => { w.key = 'a b'; }],
    ['nokey', (w) => { w.key = 'a\r\nHost: x'; }],
    ['offline', (w) => { w.lease = null; }],
    ['request', null, 'https://example.com/waze/alerts'],
    ['request', null, 'http://api.openwebninja.com/waze/alerts'],
    ['request', null, 'https://api.openwebninja.com.example.com/waze/'],
    ['request', null, undefined],
  ];
  for (let i = 0; i < cases.length; i++) {
    const w = make(), c = cases[i];
    if (c[1]) c[1](w);
    w.waze.ask('alerts', c[1] ? ALERTS : c[2], (error, json, info) => w.got.push({ error, json, info }));
    assert.strictEqual(w.got.length, 0, 'never before ask() has returned');
    await later();
    assert.strictEqual(w.calls.length, 0);
    assert.strictEqual(w.got.length, 1);
    assert.deepStrictEqual([w.got[0].error.why, w.got[0].error.sent, w.got[0].json, w.got[0].info.server],
      [c[0], false, null, null]);
    assert.strictEqual(w.waze.busy, false);
  }
  const broken = make({ deps: { key: () => { throw new Error('disk ' + KEY); } } });
  broken.ask();
  await later();
  assert.deepStrictEqual([broken.calls.length, broken.got[0].error.why], [0, 'nokey']);
});

test('only one request runs at a time', async () => {
  const w = make({ silent: true });
  assert.strictEqual(w.waze.busy, false);
  w.ask();
  assert.strictEqual(w.waze.busy, true);
  w.ask('jams');
  await later();
  assert.strictEqual(w.calls.length, 1);
  assert.deepStrictEqual([w.got.length, w.got[0].error.why, w.got[0].error.sent], [1, 'busy', false]);
  assert.strictEqual(w.waze.busy, true, 'the first still runs');
  w.reply({ data: [] });
  assert.strictEqual(w.got.length, 2);
  assert.strictEqual(w.got[1].error, null);
  assert.strictEqual(w.waze.busy, false);
  // The next may go out from within the answer.
  const chain = make({ silent: true });
  chain.waze.ask('alerts', ALERTS, () => chain.ask('jams'));
  chain.reply({ data: [] });
  assert.strictEqual(chain.calls.length, 2);
});

test('every status has its reason', async () => {
  const want = { 401: 'key', 403: 'key', 402: 'limit', 429: 'limit', 500: 'busy', 502: 'busy', 503: 'busy', 504: 'busy',
    599: 'busy', 408: 'busy', 400: 'request', 404: 'request', 422: 'request', 418: 'request',
    301: 'answer', 204: 'answer' };
  const list = Object.keys(want).map(Number);
  for (let i = 0; i < list.length; i++) {
    const e = await refused({ status: list[i], headers: {}, body: '{"message":"no ' + KEY + '"}' });
    assert.deepStrictEqual([e.why, e.status, e.wait, e.sent], [want[list[i]], list[i], 0, true], String(list[i]));
  }
});

test('how long the server wants to be left alone', async () => {
  const wait = async (value, more) =>
    (await refused({ status: 429, headers: Object.assign({ 'retry-after': value }, more) })).wait;
  assert.strictEqual(await wait('120'), 120000);
  assert.strictEqual(await wait('0.5'), 500);
  assert.strictEqual(await wait('999999999'), DAY, 'a day at most');
  // As a time it is by the server's clock, whatever the head unit's says.
  assert.strictEqual(await wait('Mon, 01 Jun 2020 12:10:00 GMT', { date: 'Mon, 01 Jun 2020 12:00:00 GMT' }), 600000);
  assert.strictEqual(await wait(new Date(NOW + 90000).toUTCString()), 90000);
  const none = [undefined, '', '-5', 'soon', 'Mon, 01 Jun 1999 12:00:00 GMT', '0'];
  for (let i = 0; i < none.length; i++) assert.strictEqual(await wait(none[i]), 0, String(none[i]));
  assert.strictEqual((await refused({ status: 503, headers: { 'Retry-After': 30 } })).wait, 30000,
    'its name in any letters');
});

test('the server\'s time comes with every answer that has one, refusals too', async () => {
  const w = make({ silent: true });
  const heard = async (headers) => {
    w.ask();
    w.reply({ data: [] }, headers);
    await later();
    return w.got.pop().info.server;
  };
  assert.strictEqual(await heard({ date: DATE }), Date.parse(DATE));
  assert.strictEqual(await heard({ Date: 'Mon, 01 Jun 2020 12:00:00 GMT' }), Date.UTC(2020, 5, 1, 12),
    'any time it says');
  assert.strictEqual(await heard({}), null);
  assert.strictEqual(await heard({ date: 'x' }), null);
  assert.strictEqual(await heard(undefined), Date.parse(DATE));
  w.ask();
  w.fail({ status: 401, headers: { date: DATE } });
  await later();
  assert.strictEqual(w.got.pop().info.server, Date.parse(DATE));
  const bare = make({ answer: (url, opts, cb) => setImmediate(() => cb(null, Buffer.from('{"data":[]}'))) });
  bare.ask();
  await later();
  assert.deepStrictEqual([bare.got[0].error, bare.got[0].info.server], [null, null]);
});

test('an answer that is none', async () => {
  const w = make({ silent: true });
  const read = async (body, kind) => { w.ask(kind); w.reply(body); await later(); return w.got.pop(); };
  const bad = ['', 'x', '<html>', '[', 'null', '5', '"x"', '{}', '[]', '{"message":"hello"}',
    '{"status":"ERROR","request_id":"r"}', '{"status":"ERROR","errors":["a"]}', '{"data":5}', '{"data":{"a":1}}'];
  for (let i = 0; i < bad.length; i++) {
    const got = await read(bad[i]);
    assert.ok(got.error && got.error.why === 'answer' && got.error.sent === true && got.json === null, bad[i]);
  }
  // It says itself that it failed, though it came as a good one.
  const said = { 401: 'key', 429: 'limit', 500: 'busy', 400: 'request' }, codes = Object.keys(said);
  for (let i = 0; i < codes.length; i++) {
    assert.strictEqual((await read({ status: 'ERROR', error: { message: 'x', code: Number(codes[i]) } })).error.why,
      said[codes[i]]);
    assert.strictEqual((await read({ status: 'ERROR', data: [], error: { code: codes[i] } })).error.why,
      said[codes[i]]);
  }
  assert.strictEqual((await read({ status: 'ERROR', error: { code: 'E_X' } })).error.why, 'answer');
});

test('only the entries of a good answer go on, always as one list', async () => {
  const w = make({ silent: true });
  const read = async (body, kind) => {
    w.ask(kind);
    w.reply(body);
    await later();
    const got = w.got.pop();
    assert.strictEqual(got.error, null, JSON.stringify(body));
    return got.json;
  };
  const a = alert(), want = { status: 'OK', data: [a] };
  assert.deepStrictEqual(await read({ status: 'OK', request_id: 'secret', parameters: { q: 'x' }, data: [a] }), want);
  assert.deepStrictEqual(await read({ status: 'OK', data: { alerts: [a], jams: [] } }), want);
  assert.deepStrictEqual(await read({ data: { jams: [a], alerts: [] } }, 'jams'), want);
  assert.deepStrictEqual(await read({ alerts: [a] }), want);
  assert.deepStrictEqual(await read('\ufeff' + JSON.stringify({ data: [a] })), want);
  const empty = [{ status: 'OK' }, { status: 'OK', data: null }, { status: 'ok', data: {} },
    { status: 'OK', data: { alerts: null } }, { data: [] }];
  for (let i = 0; i < empty.length; i++) assert.deepStrictEqual(await read(empty[i]), { status: 'OK', data: [] });
});

test('a lost connection was sent, one that never came about was not', async () => {
  const lost = await refused({ message: 'connection lost' });
  assert.deepStrictEqual([lost.why, lost.sent, lost.status], ['net', true, 0]);
  const never = await refused({ message: 'connection failed (ENOTFOUND)', code: 'ENOTFOUND', unreached: true });
  assert.deepStrictEqual([never.why, never.sent], ['net', false]);
  assert.deepStrictEqual((await refused({ message: 'no connection in 15 s', unreached: true })).sent, false);
  const fake = await refused({ message: 'certificate refused: SELF_SIGNED_CERT_IN_CHAIN', unreached: true });
  assert.deepStrictEqual([fake.why, fake.sent], ['net', false]);
  assert.ok(/prove/.test(fake.text));
  assert.ok(/too long/.test((await refused({ message: 'no data for 30 s' })).text));
  assert.strictEqual((await refused({ message: 'too large' })).why, 'answer');
  assert.strictEqual((await refused({ message: 'broken answer' })).why, 'answer');
});

test('no error says what was asked, where, or with which key', async () => {
  const secret = 'https://api.openwebninja.com/waze/alerts?bottom_left=50.0278 ' + KEY + ' Library', all = [];
  const list = [
    { message: secret }, { message: secret, code: secret }, { message: 'too large ' + secret },
    { message: 'certificate refused: ' + secret, unreached: true },
    { status: 400, message: secret, body: secret, headers: { 'retry-after': secret, date: secret } },
    { status: 401, message: secret, body: secret },
  ];
  for (let i = 0; i < list.length; i++) all.push(await refused(list[i]));
  const w = make({ silent: true }), handle = w.ask();
  all.push(handle, w.waze, util.inspect(w.waze, { depth: 9 }));
  w.reply({ status: 'OK', data: [], parameters: { key: KEY } });
  await later();
  all.push(w.got);
  const text = util.inspect(all, { depth: 12, showHidden: true });
  assert.ok(text.indexOf(KEY) < 0 && text.indexOf(KEY.slice(-6)) < 0 && !/50\.02|Library/.test(text), text);
});

test('stopped by the app: said once, at once, and an answer after that is not heard', async () => {
  const w = make({ silent: true }), handle = w.ask();
  handle.abort();
  assert.deepStrictEqual([w.got.length, w.got[0].error.why, w.aborts, w.waze.busy], [1, 'stopped', 1, false]);
  w.reply({ data: [] });
  handle.abort();
  await later();
  assert.deepStrictEqual([w.got.length, w.aborts], [1, 1]);
  // Before anything could leave: not sent.
  w.lease = null;
  w.ask().abort();
  await later();
  assert.deepStrictEqual([w.got.length, w.got[1].error.why, w.got[1].error.sent], [2, 'stopped', false]);
  // A stopped one does not end the next.
  w.lease = { dns: ['192.0.2.1'] };
  const old = w.ask();
  old.abort();
  w.ask('jams');
  old.abort();
  assert.strictEqual(w.waze.busy, true);
});

test('a net.js that throws, answers at once, or answers twice', async () => {
  const thrown = make({ answer: () => { throw new Error('x ' + KEY); } });
  thrown.ask();
  assert.strictEqual(thrown.got.length, 0);
  await later();
  assert.deepStrictEqual([thrown.got.length, thrown.got[0].error.why, thrown.got[0].error.sent, thrown.waze.busy],
    [1, 'net', false, false]);
  const quick = make({ answer: (url, opts, cb) => {
    cb(null, Buffer.from('{"data":[]}'), { headers: {} });
    cb(null, Buffer.from('{"data":[]}'), { headers: {} });
  } });
  quick.ask();
  assert.strictEqual(quick.got.length, 0, 'never before ask() has returned');
  await later();
  assert.strictEqual(quick.got.length, 1);
  assert.strictEqual(quick.waze.busy, false);
});

test('a server that dribbles does not hold the turn for ever', async () => {
  const w = make({ silent: true }), real = [global.setTimeout, global.clearTimeout];
  let ring = null, after = 0, loose = 0, off = 0;
  const watch = (run) => {
    global.setTimeout = (fn, ms) => { ring = fn; after = ms; return { unref() { loose++; } }; };
    global.clearTimeout = (timer) => { if (timer) off++; };
    try { run(); } finally { global.setTimeout = real[0]; global.clearTimeout = real[1]; }
  };
  // The alarm is taken off with the answer, and does not keep the app from ending.
  watch(() => { w.ask(); w.reply({ data: [] }); });
  assert.deepStrictEqual([w.got.pop().error, loose, off], [null, 1, 1]);
  watch(() => w.ask());
  assert.strictEqual(after, waze.ANSWER_MS);
  ring();
  assert.deepStrictEqual([w.got.length, w.got[0].error.why, w.got[0].error.sent, w.aborts, w.waze.busy],
    [1, 'net', true, 1, false]);
  assert.ok(/too long/.test(w.got[0].error.text));
  w.reply({ data: [] });
  await later();
  assert.strictEqual(w.got.length, 1);
});

// ---- with the real net.js, over a connection that is made up ----

// heard: what came over the connection. answer(text): the bytes that go back.
function wired(answer, refuse) {
  const connect = (target, o, done) => {
    w.target = target;
    setImmediate(() => {
      if (refuse) done(new Error('certificate refused: UNABLE_TO_GET_ISSUER_CERT')); else done(null, sock);
    });
    return { abort() {} };
  };
  const w = make({ deps: { get: (url, opts, cb) => net.get(url, Object.assign({}, opts, { connect }), cb) } });
  w.heard = '';
  const sock = new Duplex({ read() {}, write(chunk, code, done) {
    w.heard += chunk;
    done();
    if (/\r\n\r\n$/.test(w.heard)) setImmediate(() => { sock.push(answer(w.heard)); sock.push(null); });
  } });
  // A real connection says that it is closed. Node 8 does not say it of a stream like this one, a newer Node does, once.
  sock.once('close', () => { w.closed = true; });
  sock.once('end', () => setImmediate(() => {
    sock.destroy();
    setImmediate(() => { if (!w.closed) sock.emit('close'); });
  }));
  w.done = new Promise((good) => {
    w.waze.ask('alerts', ALERTS, (error, json, info) => { w.got.push({ error, json, info }); good(w.got[0]); });
  });
  return w;
}
const http = (status, body, headers) => {
  const head = ['HTTP/1.1 ' + status].concat(headers || [], 'Date: ' + DATE, 'Content-Length: ' + body.length,
    'Connection: close', '', '');
  return Buffer.concat([Buffer.from(head.join('\r\n')), body]);
};

test('what goes over the line: the key once, in its header, and a packed answer is read', async () => {
  const packed = zlib.gzipSync(Buffer.from(JSON.stringify(ok([alert()]))));
  const w = wired(() => http('200 OK', packed, ['Content-Type: application/json', 'Content-Encoding: gzip']));
  const got = await w.done;
  assert.strictEqual(got.error, null);
  assert.strictEqual(waze.readAlerts(got.json, got.info.server)[0].id, 'x1');
  assert.strictEqual(got.info.server, Date.parse(DATE));
  assert.deepStrictEqual(w.target, { host: 'api.openwebninja.com', port: 443 });
  const lines = w.heard.split('\r\n');
  assert.strictEqual(lines[0], 'GET ' + ALERTS.slice('https://api.openwebninja.com'.length) + ' HTTP/1.1');
  assert.strictEqual(w.heard.split(KEY).length, 2);
  assert.ok(lines.indexOf('x-api-key: ' + KEY) > 0);
  assert.ok(/^accept-encoding: gzip$/im.test(w.heard));
  assert.ok(/^user-agent: LiveGPS\/1\.2\.3 \(iDrive app\)$/im.test(w.heard));
  assert.ok(/^host: api\.openwebninja\.com$/im.test(w.heard));
});

test('refusals and broken answers as net.js tells them', async () => {
  const text = s => Buffer.from(s);
  const key = (await wired(() => http('401 Unauthorized', text('{"message":"Unauthorized"}'))).done);
  assert.deepStrictEqual([key.error.why, key.error.status, key.error.sent, key.info.server],
    ['key', 401, true, Date.parse(DATE)]);
  const spent = (await wired(() => http('429 Too Many Requests', text('{}'), ['Retry-After: 75'])).done).error;
  assert.deepStrictEqual([spent.why, spent.wait], ['limit', 75000]);
  assert.strictEqual((await wired(() => http('200 OK', text('{"data":['))).done).error.why, 'answer');
  assert.strictEqual((await wired(() => http('200 OK', text('not packed'), ['Content-Encoding: gzip'])).done).error.why,
    'answer');
  assert.strictEqual((await wired(() => http('200 OK', Buffer.alloc(1048577, 32))).done).error.why, 'answer');
  const cut = (await wired(() => Buffer.from('HTTP/1.1 200 OK\r\nContent-Length: 500\r\n\r\n{"data":[')).done).error;
  assert.deepStrictEqual([cut.why, cut.sent], ['net', true]);
  const never = wired(() => Buffer.alloc(0), true), error = (await never.done).error;
  assert.deepStrictEqual([error.why, error.sent, never.heard], ['net', false, ''],
    'nothing is sent to a server that cannot prove who it is');
});
