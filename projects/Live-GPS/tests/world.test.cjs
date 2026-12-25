'use strict';
// The app's state between the pictures, driven through hours of a made-up drive (fake-world.cjs).
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const app = path.join(__dirname, '..', 'apps', 'live_gps');
const { around } = require(path.join(app, 'world'));
const osm = require(path.join(app, 'osm'));
const geo = require(path.join(app, 'geo'));
const { Camera } = require(path.join(app, 'camera'));
const { make, beside, HOME, KEY } = require('./fake-world.cjs');

test('squares round a place', () => {
  const near = around('n', HOME, 1800);
  assert.strictEqual(near[0], osm.keyOf('n', HOME));
  assert.ok(near.length >= 1 && near.length <= 4);
  assert.strictEqual(new Set(near).size, near.length);
});

test('the squares ahead of the car come before those behind it', async () => {
  // Round the car: the small square 1000/400, 3.3 km to its north edge, and the large one 250/100, 2.2 km to its south edge.
  for (const [dir, ahead, behind] of [[[0, 1], 'n_1001_400', 'w_249_100'], [[0, -1], 'w_249_100', 'n_1000_399'], [[-1, 0], 'n_1000_399', 'w_249_100']]) {
    const w = make();
    w.car.dir = dir;
    w.car.kmh = 50;
    await w.run(3000);
    const list = w.world.wanted, at = k => { const i = list.indexOf(k); assert.ok(i >= 0, k + ' is not in ' + list); return i; };
    assert.deepStrictEqual(list.slice(0, 2), ['n_1000_400', 'w_250_100'], 'its own first');
    assert.ok(at(ahead) < at(behind), 'heading ' + dir + ': ' + list);
    assert.strictEqual(new Set(list).size, list.length);
  }
});

test('without a key the map works and nothing goes to the Waze API', async () => {
  const w = make();
  await w.run(15000);
  assert.strictEqual(w.waze().length, 0);
  assert.ok(w.world.roads.keys().length >= 2, 'the roads round the car are in use');
  assert.strictEqual(w.world.hud(w.t.now).waze.state, 'nokey');
  assert.strictEqual(w.world.hud(w.t.now).note, null);
  assert.strictEqual(w.world.street.name, 'North Road');
  assert.ok(w.last.scene.car && w.last.scene.roads.length > 0);
});

test('an hour of driving is about sixty requests, alerts and jams in turn', async () => {
  const w = make();
  w.useKey();
  w.car.kmh = 60;
  await w.run(3600000);
  const list = w.waze();
  assert.ok(list.length >= 58 && list.length <= 61, list.length + ' requests');
  for (let i = 1; i < list.length; i++) assert.ok(list[i].at - list[i - 1].at >= 59000, 'a gap of ' + (list[i].at - list[i - 1].at));
  const alerts = list.filter(a => /alerts/.test(a.path)).length, jams = list.filter(a => /jams/.test(a.path)).length;
  assert.ok(Math.abs(alerts - jams) <= 1, alerts + ' and ' + jams);
  list.forEach((a) => { assert.strictEqual(a.headers['x-api-key'], KEY); assert.ok(a.url.indexOf(KEY) < 0); });
  assert.strictEqual(w.world.keyInfo(w.t.now).use.month, list.length);
  // the box is on a grid: the car's place itself is not in it
  const corners = [].concat(...list.map(a => (a.q.get('bottom_left') + ',' + a.q.get('top_right')).split(',')));
  corners.forEach(c => assert.ok(/^-?\d+(\.\d{1,2})?$/.test(c), c));
  assert.ok(w.world.roads.keys().length <= 15);
});

test('nothing is asked for while the app is not on the screen', async () => {
  let hidden = false;
  const w = make({ hidden: () => hidden });
  w.useKey();
  await w.run(5000);
  const before = w.asked.length;
  assert.ok(before > 0);
  hidden = true;
  await w.run(600000);
  assert.ok(w.asked.length - before <= 1, 'asked ' + (w.asked.length - before) + ' more');
});

test('the reports are sorted by the road ahead', async () => {
  const w = make();
  w.useKey();
  w.car.kmh = 40;
  await w.run(12000);
  const hud = w.world.hud(w.t.now);
  assert.strictEqual(hud.waze.state, 'ok');
  assert.strictEqual(hud.next.id, 'a1');
  assert.strictEqual(hud.next.on, 'road');
  assert.ok(hud.next.metres > 500 && hud.next.metres < 1000);
  assert.ok(Math.abs(hud.next.age - 300) < 20, 'age ' + hud.next.age);
  assert.ok(hud.items.length === 3 && hud.items.filter(i => i.id === 'a2')[0].on !== 'road');
  w.world.choose('a3');
  assert.strictEqual(w.world.hud(w.t.now).chosen.id, 'a3');
  await w.run(30000);
  assert.strictEqual(w.world.hud(w.t.now).chosen, null);
});

test('on a route a report on the same road past its end is not on the way', async () => {
  const past = beside(HOME, 3400, 0), on = beside(HOME, 2000, 0);
  const w = make({ answer: e => (/alerts$/.test(e.path) ? [
    { alert_id: 'past', type: 'POLICE', street: 'North Road', latitude: past[1], longitude: past[0] },
    { alert_id: 'on', type: 'ACCIDENT', street: 'North Road', latitude: on[1], longitude: on[0] }] : null) });
  const where = id => w.world.items.filter(i => i.id === id)[0].on;
  w.useKey();
  w.car.kmh = 30;
  await w.run(12000);
  assert.deepStrictEqual([where('on'), where('past')], ['road', 'road'], 'without a route both are');
  w.world.go({ name: 'Library', address: '', place: beside(HOME, 3000, 0) });
  await w.run(6000);
  assert.strictEqual(w.world.trip.state, 'on');
  assert.deepStrictEqual([where('on'), where('past')], ['route', 'far']);
  assert.strictEqual(w.world.hud(w.t.now).next.id, 'on');
  w.world.endTrip();
  await w.run(2000);
  assert.deepStrictEqual([where('on'), where('past')], ['road', 'road']);
});

test('how far the way ahead is known to be free of reports: within the area asked about, as far as the way goes', async () => {
  const w = make({ answer: a => (/alerts$/.test(a.path) ? [] : null) }), clear = () => w.world.hud(w.t.now).clear;
  // (an answer without any report comes as an empty list)
  await w.run(8000);
  assert.strictEqual(clear(), 0, 'nobody was asked');
  w.useKey();
  w.car.kmh = 60;
  await w.run(6000);
  const box = w.waze()[0].q.get('top_right').split(',').map(Number), edge = (box[0] - w.car.place[1]) * geo.NORTH;
  assert.ok(clear() > 3000 && clear() <= edge, clear() + ' m, the area ends after ' + Math.round(edge));
  // It falls at once and rises in steps: a number that changes all the time draws the eye.
  const seen = [];
  await w.run(600000, (now) => { w.world.scene(now, 250, new Camera(), { x: 0, y: 38, w: 1600, h: 482 }, true); const c = clear(); if (c !== seen[seen.length - 1]) seen.push(c); });
  seen.forEach((c, i) => { if (i && c > seen[i - 1]) assert.ok(c - seen[i - 1] > 2500, seen.join(' ')); });
  // Without the key nothing is known, and a full answer may have left some out.
  w.world.removeKey();
  await w.run(1500);
  assert.strictEqual(clear(), 0);
  const full = make({ answer: a => (/alerts$/.test(a.path) ? Array.from({ length: 200 }, (_, i) => ({ alert_id: 'c' + i, type: 'HAZARD', latitude: HOME[1] - 0.02, longitude: HOME[0] + i / 1e5 })) : null) });
  full.useKey();
  full.car.kmh = 60;
  await full.run(8000);
  assert.strictEqual(full.world.items.length, 200);
  assert.strictEqual(full.world.hud(full.t.now).clear, 0);
});

test('a report on the other side of a divided road is shown as that, and never in place of the driver\'s own', async () => {
  // North Road is one-way here, and 16 m to its left the traffic comes the other way.
  const place = (n, e) => { const p = beside(HOME, n, e); return { latitude: p[1], longitude: p[0] }; };
  const w = make({ answer: a => (/alerts$/.test(a.path) ? [Object.assign({ alert_id: 'mine', type: 'POLICE' }, place(1500, 3)), Object.assign({ alert_id: 'theirs', type: 'POLICE' }, place(900, -15)),
    Object.assign({ alert_id: 'passed', type: 'HAZARD' }, place(-400, 0))] : null) });
  const side = (id, e, from, to) => ({ id, rank: 0, lanes: 2, name: 'Tollway', ref: 'I 90', oneway: 1, round: false, pts: [from, to].map(n => beside(HOME, n, e)) });
  w.useKey();
  await w.run(1000);
  w.world.fetch.stop();
  w.world.roads.keys().forEach(k => w.world.roads.drop(k));
  w.world.wanted = [];
  w.world.roads.put('test', require(path.join(app, 'roads')).prepare([side(1, 0, -3000, 6000), side(2, -16, 6000, -3000)], w.world.local));
  w.car.kmh = 50;
  await w.run(8000);
  assert.deepStrictEqual(w.world.items.map(i => i.id + ' ' + i.on), ['theirs other', 'mine road', 'passed back']);
  assert.strictEqual(w.world.hud(w.t.now).next.id, 'mine');
  // The map draws it as such.
  assert.deepStrictEqual(w.last.scene.alerts.map(a => a.id + ' ' + a.other).sort(), ['mine false', 'passed false', 'theirs true']);
});

test('ages are right when the head unit\'s clock is wrong by years', async () => {
  const w = make({ skew: -6 * 365 * 86400000 });
  w.useKey();
  await w.run(6000);
  const next = w.world.hud(w.t.now).items.filter(i => i.id === 'a1')[0];
  assert.ok(next && Math.abs(next.age - 300) < 20, 'age ' + (next && next.age));
});

test('a refused key stops the requests, but for a try after ten minutes, until another is typed', async () => {
  let good = false;
  const w = make({ answer: () => { if (good) return null; const e = new Error('HTTP 401'); e.status = 401; e.headers = {}; e.body = '{"message":"Unauthorized"}'; return e; } });
  assert.notStrictEqual(w.world.saveKey('x'), '');
  assert.strictEqual(w.world.saveKey(KEY), '');
  await w.run(3000);
  assert.strictEqual(w.world.keyInfo(w.t.now).state, 'refused');
  assert.strictEqual(w.world.hud(w.t.now).waze.state, 'badkey');
  await w.run(570000);
  assert.strictEqual(w.waze().length, 1);
  await w.run(630000);
  assert.strictEqual(w.waze().length, 2);
  assert.deepStrictEqual([w.world.keyInfo(w.t.now).state, w.world.hud(w.t.now).waze.state], ['refused', 'badkey']);
  good = true;
  assert.strictEqual(w.world.saveKey(KEY + '2'), '');
  await w.run(5000);
  assert.strictEqual(w.world.keyInfo(w.t.now).state, 'works');
  assert.strictEqual(w.world.hud(w.t.now).waze.state, 'ok');
  assert.ok(w.world.items.length, 'the key test brings the first reports');
});

test('the key test works before the car\'s place is known', async () => {
  const w = make({ lost: () => true });
  assert.strictEqual(w.world.saveKey(KEY), '');
  await w.run(3000);
  assert.strictEqual(w.world.keyInfo(w.t.now).state, 'works');
  assert.strictEqual(w.waze().length, 1);
  assert.strictEqual(w.world.hud(w.t.now).note.title, 'Waiting for the car\'s position');
});

test('a search, a route, leaving it, coming back and arriving', async () => {
  const w = make();
  w.useKey();
  await w.run(5000);
  w.world.search('library');
  assert.strictEqual(w.world.goInfo(w.t.now).state, 'asking');
  await w.run(5000);
  const found = w.world.goInfo(w.t.now);
  assert.strictEqual(found.state, 'found');
  assert.ok(Math.abs(found.results[0].metres - 3000) < 30);
  w.world.go(found.results[0]);
  await w.run(5000);
  let trip = w.world.hud(w.t.now).trip;
  assert.strictEqual(trip.state, 'on');
  assert.ok(Math.abs(trip.metres - 3000) < 40 && Math.abs(trip.seconds - 300) < 10);
  assert.strictEqual(w.world.places.list()[0].name, 'Library');
  assert.ok(w.last.scene.route && w.last.scene.target);
  // the car turns off the route: another is asked for, at the next turn
  const routes = () => w.waze().filter(a => /driving/.test(a.path)).length;
  assert.strictEqual(routes(), 1);
  w.car.dir = [1, 0]; w.car.kmh = 50;
  await w.run(90000);
  assert.ok(routes() >= 2, 'asked again');
  const list = w.waze();
  assert.ok(list.length <= 7, list.length + ' requests in all');
  w.world.endTrip();
  assert.strictEqual(w.world.hud(w.t.now).trip, null);
});

test('arriving: the card stays while the car stands there, and goes when it drives on', async () => {
  const w = make(), state = () => { const t = w.world.hud(w.t.now).trip; return t ? t.state : 'none'; };
  w.useKey();
  await w.run(5000);
  w.world.go({ name: 'Library', address: '1 North Road', place: beside(HOME, 3000, 0) });
  await w.run(5000);
  assert.strictEqual(state(), 'on');
  w.car.kmh = 60;
  let seconds = 0;
  while (state() === 'on' && seconds++ < 240) await w.run(1000);
  assert.strictEqual(state(), 'done');
  assert.ok(geo.apart(w.car.place, beside(HOME, 3000, 0)) < 80, 'it is there');
  await w.run(250);
  assert.strictEqual(w.last.scene.route, null, 'the line is gone from the next picture');
  const asked = () => w.waze().filter(a => /driving/.test(a.path)).length, before = asked();
  w.car.kmh = 0;
  await w.run(700000);
  assert.strictEqual(state(), 'done', 'it stands there: the card stays');
  assert.strictEqual(asked(), before, 'and no route is asked for any more');
  w.car.kmh = 40;
  await w.run(30000);
  assert.strictEqual(state(), 'done', 'round the block for a parking space');
  await w.run(30000);
  assert.strictEqual(state(), 'none');
  assert.strictEqual(w.last.scene.target, null);
});

test('the month\'s limit holds, for presses too', async () => {
  const w = make({ settings: { limit: 100, gap: 30 } });
  w.useKey();
  w.car.kmh = 50;
  await w.run(3600000);
  assert.strictEqual(w.waze().length, 100);
  assert.strictEqual(w.world.hud(w.t.now).waze.state, 'limit');
  w.world.search('anything');
  await w.run(3000);
  assert.strictEqual(w.waze().length, 100);
  assert.strictEqual(w.world.goInfo(w.t.now).state, 'failed');
});

test('no internet, then internet again', async () => {
  let off = true;
  const w = make({ offline: () => off });
  w.useKey();
  await w.run(20000);
  assert.strictEqual(w.asked.length, 0);
  assert.strictEqual(w.world.hud(w.t.now).waze.state, 'offline');
  assert.ok(/internet/.test(w.world.hud(w.t.now).note.text));
  off = false;
  await w.run(90000);
  assert.strictEqual(w.world.hud(w.t.now).waze.state, 'ok');
  assert.strictEqual(w.world.hud(w.t.now).note, null);
});

test('typing is locked while the car drives, unless a passenger may', async () => {
  const w = make();
  await w.run(3000);
  assert.strictEqual(w.world.keyInfo(w.t.now).typing, true);
  w.car.kmh = 40;
  await w.run(3000);
  assert.strictEqual(w.world.keyInfo(w.t.now).typing, false);
  w.settings.typing = true;
  assert.strictEqual(w.world.goInfo(w.t.now).typing, true);
});

test('the position comes and goes', async () => {
  let lost = false;
  const w = make({ lost: () => lost });
  await w.run(6000);
  assert.ok(w.last.scene.car);
  // The navigation's own position is a held value: a car that stands sends nothing new.
  lost = true;
  await w.run(120000);
  assert.ok(w.last.scene.car);
});

test('nothing private is in the log', async () => {
  const w = make();
  w.useKey();
  w.car.kmh = 50;
  await w.run(130000);
  w.world.search('library'); await w.run(5000);
  w.world.go(w.world.goInfo(w.t.now).results[0]); await w.run(5000);
  const all = w.log.join('\n');
  assert.ok(all.length > 20);
  assert.ok(all.indexOf(KEY) < 0 && all.indexOf(KEY.slice(-6)) < 0);
  assert.ok(!/\d{1,3}\.\d{3,}/.test(all), all);
  assert.ok(!/library|north road|n_\d+_\d+|w_\d+_\d+|http/i.test(all), all);
});

test('a drive of two hundred kilometres takes a new fixed point and keeps the map', async () => {
  const w = make();
  w.useKey();
  w.car.kmh = 230;
  await w.run(3300000);
  assert.ok(Math.hypot(w.world.at[0], w.world.at[1]) < 80001);
  assert.ok(w.last.scene.car && w.world.roads.keys().length > 1);
  assert.strictEqual(w.world.street && w.world.street.name, 'North Road');
  assert.ok(w.world.roads.keys().length <= 15);
});

test('a new fixed point: reports, traffic and the route stay where they are, and nothing is missing meanwhile', async () => {
  const w = make(), told = () => w.world.items.map(i => i.id + ' ' + i.on).sort().join(', ');
  w.useKey();
  w.car.kmh = 30;
  w.world.go({ name: 'Library', address: '', place: beside(HOME, 3000, 0) });
  await w.run(130000);
  const s = w.world, before = told(), place = a => geo.unflat(s.origin)(a);
  assert.ok(s.alerts.length === 3 && s.jams.length === 1 && s.trip.route, before);
  const was = { origin: s.origin, alerts: s.alerts.map(a => place(a.at2)), jam: s.jams[0].pts.map(place), end: place(s.trip.route.line.pts[s.trip.route.line.pts.length - 1]), items: s.items };
  s._settle(s.here.place);
  assert.notDeepStrictEqual(s.origin, was.origin);
  const near = (a, b, what) => assert.ok(geo.apart(a, b) < 0.5, what + ' moved by ' + geo.apart(a, b));
  s.alerts.forEach((a, i) => near(place(a.at2), was.alerts[i], a.id));
  s.jams[0].pts.forEach((p, i) => near(place(p), was.jam[i], 'the traffic'));
  assert.ok(s.jams[0].box[0] <= s.jams[0].pts[0][0] && s.jams[0].box[3] >= s.jams[0].pts[1][1]);
  near(place(s.trip.route.line.pts[s.trip.route.line.pts.length - 1]), was.end, 'the route\'s end');
  assert.strictEqual(s.items, was.items, 'the list stands until the next is made');
  const asked = w.waze().length;
  await w.run(3000);
  assert.strictEqual(told(), before);
  assert.strictEqual(w.waze().length, asked, 'no request for it');
  assert.strictEqual(s.street.name, 'North Road');
});

test('where one answer cannot hold all reports, a smaller area is asked about, and a larger one again later', async () => {
  let crowd = 200;
  const w = make({ settings: { traffic: false }, answer: (a) => {
    if (!/alerts$/.test(a.path)) return null;
    return Array.from({ length: crowd }, (_, i) => ({ alert_id: 'c' + i, type: 'HAZARD', latitude: HOME[1] + i / 1e5, longitude: HOME[0] }));
  } });
  w.useKey();
  const high = (a) => { const s = a.q.get('bottom_left').split(',').map(Number), n = a.q.get('top_right').split(',').map(Number); return n[0] - s[0]; };
  await w.run(6 * 60000);
  const full = w.waze().filter(a => /alerts$/.test(a.path)).map(high);
  assert.ok(full.length >= 5);
  for (let i = 1; i < full.length; i++) assert.ok(full[i] <= full[i - 1] + 1e-9, full.join(' '));
  assert.ok(full[full.length - 1] < full[0] * 0.5, full.join(' '));
  assert.ok(full[full.length - 1] >= 0.03, 'never less than the streets round the car: ' + full.join(' '));
  crowd = 30;
  await w.run(35 * 60000);           // the car has not moved: one request in five minutes by now
  const after = w.waze().filter(a => /alerts$/.test(a.path)).map(high);
  assert.ok(Math.abs(after[after.length - 1] - full[0]) < 0.011, after.join(' '));
});

test('traffic that one answer cannot hold: a smaller area for the traffic, and the reports keep theirs', async () => {
  const line = i => ({ jam_id: i, level: 3, line_coordinates: [0, 1].map(k => ({ lat: HOME[1] + (i + k) / 1e5, lon: HOME[0] })) });
  const w = make({ answer: a => (/jams$/.test(a.path) ? Array.from({ length: 200 }, (_, i) => line(i)) : null) });
  w.useKey();
  const high = (a) => { const s = a.q.get('bottom_left').split(',').map(Number), n = a.q.get('top_right').split(',').map(Number); return n[0] - s[0]; };
  w.car.kmh = 60;                    // a car that stands is asked for more seldom
  await w.run(14 * 60000);
  const of = kind => w.waze().filter(a => a.path.indexOf(kind) > 0).map(high), jams = of('/jams'), alerts = of('/alerts');
  assert.ok(jams.length >= 5 && alerts.length >= 5);
  assert.ok(jams[jams.length - 1] < jams[0] * 0.5, jams.join(' '));
  assert.ok(Math.abs(alerts[alerts.length - 1] - alerts[0]) < 0.011, alerts.join(' '));
  assert.ok(w.waze().every(a => /jams$/.test(a.path) ? a.q.get('max_jams') === '200' : a.q.get('max_alerts') === '200'), 'no more is given');
});

test('a report for the other side of the road is on the card where there is none for the driver, and says so', async () => {
  let heading = 180;
  const w = make({ settings: { traffic: false }, answer: a => (!/alerts$/.test(a.path) ? null
    : [{ alert_id: 'p', type: 'POLICE', heading, latitude: beside(HOME, 2500, 0)[1], longitude: HOME[0] }]) });
  w.useKey();
  w.car.kmh = 50;
  await w.run(20000);
  assert.strictEqual(w.world.alerts.length, 1);
  assert.deepStrictEqual(w.world.items.map(i => i.on), ['other']);
  assert.deepStrictEqual([w.world.next.id, w.world.next.on, w.world.alerts[0].other], ['p', 'other', true]);
  heading = 2;
  await w.run(60000);
  assert.deepStrictEqual(w.world.items.map(i => i.on), ['road']);
  assert.deepStrictEqual([w.world.next.id, w.world.next.on, w.world.alerts[0].other], ['p', 'road', false]);
});

test('the map stays over a start, also where no server answers, and takes over what has changed since', async () => {
  const maps = w => w.asked.filter(a => a.host !== 'api.openwebninja.com'), text = a => decodeURIComponent(a.url), DAY = 86400000;
  const a = make();
  await a.run(60000);
  const held = a.world.roads.keys().length;
  assert.ok(held >= 4 && maps(a).length === held, held + ' squares');
  a.world.stop();
  // Two days on, and both servers are down: every road is there within a moment.
  let down = true, roads = l => l;
  const b = make({ dir: a.dir, now: a.t.now + 2 * DAY, fail: () => down, edit: l => roads(l) });
  await b.run(5000);
  assert.deepStrictEqual([b.world.roads.keys().length, b.world.street.name, maps(b).length], [held, 'North Road', 0]);
  await b.run(60000);
  assert.ok(maps(b).length >= 1 && maps(b).every(q => /out count/.test(text(q))));
  assert.deepStrictEqual([b.world.roads.keys().length, b.world.street.name, b.world.hud(b.t.now).roads, b.world._note()], [held, 'North Road', '', null], 'nobody is told of it');
  // They are back, and the road the car is on has another name.
  down = false;
  roads = l => l.map(e => (e.tags.name === 'North Road' ? Object.assign({}, e, { tags: Object.assign({}, e.tags, { name: 'Renamed Road' }) }) : e));
  const before = b.world.roads.version;
  await b.run(4 * 60000);
  assert.deepStrictEqual([b.world.street.name, b.world.roads.keys().length], ['Renamed Road', held]);
  assert.ok(b.world.roads.version > before && b.world.fetch.renewed >= 2, b.world.fetch.renewed + ' renewed');
  assert.ok(maps(b).every(q => /out count/.test(text(q))), 'no square was fetched whole');
  assert.ok(b.log.some(l => /saved map: \d+ squares the same, \d+ renewed/.test(l)));
  const done = maps(b).length;
  await b.run(10 * 60000);
  assert.strictEqual(maps(b).length, done, 'once is enough');
  b.world.stop();
  // A start an hour later asks nothing at all.
  const c = make({ dir: a.dir, now: b.t.now + 3600000 });
  await c.run(5 * 60000);
  assert.deepStrictEqual([maps(c).length, c.world.street.name], [0, 'Renamed Road']);
});
