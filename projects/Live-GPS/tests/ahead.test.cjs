'use strict';
// Which alerts lie on the driver's way: on the route, on the road ahead, near, far; never what is behind the car.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const app = path.join(__dirname, '..', 'apps', 'live_gps');
const { order, next } = require(path.join(app, 'ahead'));
const { measure, pointAt } = require(path.join(app, 'line'));

const NORTH = [0, 1];
const alert = (id, e, n) => ({ id, at2: [e, n] });
const road = pts => ({ line: measure(pts), parts: [] });
const route = (pts, s) => ({ line: measure(pts), s: s || 0 });
// One alert: where it lies and how far, as 'road 900'.
function say(a, o) {
  const list = order([a], Object.assign({ at: [0, 0], dir: NORTH, road: null, route: null }, o));
  return list.length ? list[0].on + ' ' + Math.round(list[0].metres) : 'left out';
}

test('on the road ahead: metres along the road, up to 45 m beside it', () => {
  const o = { road: road([[0, 0], [0, 1000], [2000, 1000]]) };
  assert.strictEqual(say(alert('a', 3, 900), o), 'road 900');
  assert.strictEqual(say(alert('a', 500, 1010), o), 'road 1500');       // round the corner: not as the crow flies
  assert.strictEqual(say(alert('a', 45, 600), o), 'road 600');
  assert.strictEqual(say(alert('a', -45, 600), o), 'road 600');
  assert.strictEqual(say(alert('a', 46, 600), o), 'near 602');
  assert.strictEqual(say(alert('a', 2030, 1000), o), 'road 3000');      // just past the end of the line
  assert.strictEqual(say(alert('a', 2050, 1000), o), 'far 2281');
});

test('a long line of long pieces: an alert beside any of them is found', () => {
  // Up in steps of 300 m, a little further east each time.
  const pts = [];
  for (let i = 0; i <= 90; i++) pts.push([i * 20, i * 300]);
  const o = { road: road(pts) }, line = o.road.line;
  for (let i = 0; i < 90; i++) {
    const s = line.at[i] + 150, p = pointAt(line, s);
    assert.strictEqual(say(alert('a', p[0] + 40, p[1]), o), 'road ' + Math.round(s + 40 * 20 / Math.hypot(20, 300)));
    assert.strictEqual(say(alert('a', p[0] - 60, p[1]), o).slice(0, 4), s < 1500 ? 'near' : 'far ', 'at ' + s);
  }
});

test('what lies behind the car is not on its way, however near to the line', () => {
  const o = { road: road([[0, 0], [0, 1000]]), route: route([[0, -500], [0, 1000]], 500) };
  assert.strictEqual(say(alert('a', 0, -10), o), 'back 10');
  assert.strictEqual(say(alert('a', 0, -400), o), 'back 400');
  assert.strictEqual(say(alert('a', 20, -1), o), 'back 20');
  assert.strictEqual(say(alert('a', 5, 12), o), 'route 12');
  // the car has passed it: the line starts at the car
  const passed = { at: [0, 700], road: road([[0, 700], [0, 1000]]), route: route([[0, -500], [0, 1000]], 1200) };
  assert.strictEqual(say(alert('a', 4, 680), passed), 'back 20');
  assert.strictEqual(say(alert('a', 4, 760), passed), 'route 60');
});

test('the route wins over the road, and its metres count from the car', () => {
  const o = { at: [0, 200], road: road([[0, 200], [0, 3000]]), route: route([[0, 0], [0, 1000], [5000, 1000]], 200) };
  assert.strictEqual(say(alert('a', 0, 900), o), 'route 700');
  assert.strictEqual(say(alert('a', 4000, 1000), o), 'route 4800');
  assert.strictEqual(say(alert('a', 0, 2000), o), 'road 1800');
  assert.strictEqual(say(alert('a', 0, 2000), Object.assign({}, o, { road: null })), 'far 1800');
  assert.strictEqual(say(alert('a', 0, 1300), Object.assign({}, o, { road: null })), 'near 1100');
});

test('a line that passes an alert twice: the first time counts, and later ones when the first is behind', () => {
  // North for 2000 m, over to the right and back south, 40 m beside the way out.
  const pts = [[0, 0], [0, 2000], [40, 2000], [40, 0]];
  assert.strictEqual(say(alert('a', 40, 500), { route: route(pts, 0) }), 'route 500');
  assert.strictEqual(say(alert('a', 40, 500), { at: [0, 600], route: route(pts, 600) }), 'route 2940');
  // The same street out and back: an alert just passed comes again.
  const back = [[0, 0], [0, 2000], [0, 0]];
  assert.strictEqual(say(alert('a', 0, 500), { at: [0, 520], route: route(back, 520) }), 'route 2980');
  assert.strictEqual(say(alert('a', 0, 500), { at: [0, 480], route: route(back, 480) }), 'route 20');
});

test('near is up to 1500 m away and at most 60 degrees off the way the car goes, else it is far, or behind', () => {
  const by = (degrees, metres, dir) => {
    const w = degrees * Math.PI / 180;
    return say(alert('a', metres * Math.sin(w), metres * Math.cos(w)), dir === undefined ? {} : { dir });
  };
  assert.strictEqual(by(0, 1499), 'near 1499');
  assert.strictEqual(by(0, 1502), 'far 1502');
  assert.strictEqual(by(59, 800), 'near 800');
  assert.strictEqual(by(-59, 800), 'near 800');
  assert.strictEqual(by(61, 800), 'far 800');
  assert.strictEqual(by(-61, 800), 'far 800');
  assert.strictEqual(by(89, 800), 'far 800');
  assert.strictEqual(by(91, 800), 'back 800');
  assert.strictEqual(by(180, 30), 'back 30');
  assert.strictEqual(by(90, 800, [2, 0]), 'near 800');                  // the length of the direction says nothing
  // a car that has not moved yet has no direction: all round
  [null, [0, 0], [NaN, 1], []].forEach(dir => assert.strictEqual(by(180, 800, dir), 'near 800'));
  assert.strictEqual(by(180, 1600, null), 'far 1600');
});

test('the other side of a divided road is not on the way, as far as the map can tell the two apart', () => {
  // North on the car's side. flow: which way the traffic runs at the alert, and how far that road is from it.
  const o = { road: road([[0, 0], [0, 3000]]) }, at = (e, n, flow) => Object.assign(alert('a', e, n), { flow });
  assert.strictEqual(say(at(-14, 900, [0, -1, 2]), o), 'other 900');
  assert.strictEqual(say(at(-14, 900, [0, 1, 2]), o), 'road 900', 'a second road the same way');
  assert.strictEqual(say(at(-14, 900, [1, 0, 2]), o), 'road 900', 'a road across');
  [null, undefined, 'x', {}, 5, []].forEach(flow => assert.strictEqual(say(at(-14, 900, flow), o), 'road 900', 'nothing is known: ' + flow));
  // It has to lie clearly nearer to the other side.
  assert.strictEqual(say(at(-9, 900, [0, -1, 5]), o), 'road 900');
  assert.strictEqual(say(at(-9.1, 900, [0, -1, 5]), o), 'other 900');
  // Nothing but the map says so: not further away than any other alert on the road.
  assert.strictEqual(say(at(-44, 900, [0, -1, 2]), o), 'other 900');
  assert.strictEqual(say(at(-46, 900, [0, -1, 2]), o), 'far 901');
  // There on one side and back on the other: the car comes past it on its way back.
  const both = { route: route([[0, 0], [0, 2000], [-14, 2000], [-14, 0]]) };
  assert.strictEqual(say(at(-13, 500, null), both), 'route 500');
  assert.strictEqual(say(at(-13, 500, [0, -1, 1]), both), 'route 3514');
  assert.strictEqual(say(at(-13, 500, [0, 1, 13]), both), 'route 500');
  // Where no line is known the car's own direction has to do.
  assert.strictEqual(say(at(-14, 900, [0, -1, 2])), 'other 900');
  assert.strictEqual(say(at(-46, 900, [0, -1, 2])), 'far 901', 'another road, for all that is known');
  assert.strictEqual(say(at(-14, 1501, [0, -1, 2])), 'far 1501');
  assert.strictEqual(say(at(-14, 900, [0, 1, 2])), 'near 900');
  assert.strictEqual(say(at(-14, 900, [0, -1, 2]), { dir: null }), 'near 900', 'a car without a direction');
  assert.strictEqual(say(at(-14, -900, [0, -1, 2])), 'back 900');
});

test('a report for those who come the other way is on the other side of the road, whatever side it lies on', () => {
  // North on the car's side. way: which way the traffic goes that the report is for.
  const o = { road: road([[0, 0], [0, 3000]]) }, turn = d => [Math.sin(d * Math.PI / 180), Math.cos(d * Math.PI / 180)];
  const at = (e, n, way, flow) => Object.assign(alert('a', e, n), { way, flow: flow || null });
  assert.strictEqual(say(at(0, 900, turn(0)), o), 'road 900');
  assert.strictEqual(say(at(0, 900, turn(180)), o), 'other 900', 'on the driver\'s own line, but for the other side');
  [121, -121].forEach(d => assert.strictEqual(say(at(0, 900, turn(d)), o), 'other 900', d + ' degrees'));
  // The two sides of a motorway lie up to 70 m apart, and it is as far as the road goes, not as the crow flies.
  assert.strictEqual(say(at(-69, 900, turn(180)), o), 'other 900');
  assert.strictEqual(say(at(-71, 900, turn(180)), o), 'far 903');
  assert.strictEqual(say(at(-69, 900, turn(0)), o), 'near 903', 'for the driver\'s way: another road');
  assert.strictEqual(say(at(-14, -900, turn(180)), o), 'back 900');
  [59, -59].forEach(d => assert.strictEqual(say(at(0, 900, turn(d)), o), 'road 900', d + ' degrees'));
  [61, -61, 90].forEach(d => assert.strictEqual(say(at(0, 900, turn(d)), o), 'near 900', d + ' degrees: another road'));
  // It counts for more than the side of the road that the place is nearer to.
  assert.strictEqual(say(at(-14, 900, turn(0), [0, -1, 2]), o), 'road 900');
  assert.strictEqual(say(at(-14, 900, turn(180), [0, 1, 2]), o), 'other 900');
  // Round a corner the line's direction there counts, not the car's.
  const bend = { road: road([[0, 0], [0, 1000], [2000, 1000]]) };
  assert.strictEqual(say(at(500, 1000, turn(90)), bend), 'road 1500');
  assert.strictEqual(say(at(500, 1000, turn(270)), bend), 'other 1500', 'for those who come the other way there');
  assert.strictEqual(say(at(500, 1000, turn(180)), bend), 'far 1118', 'against the car, but across the road there');
  // There and back along one street: it is for the way back.
  const both = { route: route([[0, 0], [0, 2000], [0, 0]]) };
  assert.strictEqual(say(at(0, 500, turn(0)), both), 'route 500');
  assert.strictEqual(say(at(0, 500, turn(180)), both), 'route 3500');
  assert.strictEqual(say(at(0, 500, turn(180)), { route: route([[0, 0], [0, 2000]]) }), 'other 500');
  assert.strictEqual(say(at(0, 500, turn(180)), { route: route([[0, 0], [0, 2000]], 600) }), 'far 500', 'the car is past it');
  // Where no line is known the car's own direction has to do.
  assert.strictEqual(say(at(0, 900, turn(180))), 'other 900');
  assert.strictEqual(say(at(0, 900, turn(121))), 'other 900');
  assert.strictEqual(say(at(300, 900, turn(180))), 'far 949');
  assert.strictEqual(say(at(0, 900, turn(119))), 'near 900');
  assert.strictEqual(say(at(0, 900, turn(180)), { dir: null }), 'near 900', 'a car without a direction');
  [undefined, 'x', {}, 5, [], [NaN, 1], [0, 0]].forEach(way => assert.strictEqual(say(at(0, 900, way), o), 'road 900', 'nothing is known: ' + way));
});

test('more than 40 km away it is left out, also on the route', () => {
  assert.strictEqual(say(alert('a', 0, 39900)), 'far 39900');
  assert.strictEqual(say(alert('a', 0, 40100)), 'left out');
  assert.strictEqual(say(alert('a', 0, 40100), { route: route([[0, 0], [0, 90000]]) }), 'left out');
});

test('what the car comes to first, then the rest, each the nearest first; the list that was given stays as it is', () => {
  const list = [alert('far', 0, -3000), alert('b', 0, 700), alert('c', 0, 250), alert('d', 900, 900), alert('left', 0, -60), alert('side', -3000, 100)];
  const before = JSON.stringify(list);
  const out = order(list, { at: [0, 0], dir: NORTH, road: road([[0, 0], [0, 1000]]), route: null });
  assert.deepStrictEqual(out.map(o => o.alert.id + ' ' + o.on), ['c road', 'b road', 'd near', 'left back', 'far back', 'side far']);
  // the other side of the road among those on the way: the car comes past it
  const facing = Object.assign(alert('e', -10, 400), { way: [0, -1] });
  assert.deepStrictEqual(order(list.concat(facing), { at: [0, 0], dir: NORTH, road: road([[0, 0], [0, 1000]]) }).slice(0, 3).map(o => o.alert.id + ' ' + o.on),
    ['c road', 'e other', 'b road']);
  assert.strictEqual(out[0].alert, list[2]);
  assert.strictEqual(JSON.stringify(list), before);
  // several in one place: the same order every time
  const same = ['x', 'c', 'm', 'a', 'z', 'k', 'b', 'y', 'd', 'p', 'e', 'q'].map(id => alert(id, 0, 500));
  const names = l => order(l, { at: [0, 0], dir: NORTH }).map(o => o.alert.id).join('');
  assert.strictEqual(names(same), 'abcdekmpqxyz');
  assert.strictEqual(names(same.slice().reverse()), 'abcdekmpqxyz');
});

test('three hundred alerts round a long winding route: the same as looking at every metre of it', () => {
  const pts = [], alerts = [];
  let e = 0, n = 0, h = 0.4;
  for (let i = 0; i < 1500; i++) {
    pts.push([e, n]);
    h += Math.sin(i / 37) * 0.06;
    e += 9 * Math.sin(h);
    n += 9 * Math.cos(h);
  }
  const r = route(pts, 2345), at = pointAt(r.line, r.s);
  for (let i = 0; i < 300; i++) {
    const p = pointAt(r.line, (i * 7919) % r.line.length);
    alerts.push(alert('a' + i, p[0] + Math.sin(i * 1.3) * 90, p[1] + Math.cos(i * 2.1) * 90));
  }
  // Step by step from the car on: the nearest place of the first stretch within the limit that is not the car's own.
  const slow = (p, limit) => {
    let best = Infinity, where = -1;
    for (let s = r.s; s <= r.line.length; s += 0.5) {
      const q = pointAt(r.line, s), d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (d <= limit) { if (d < best) { best = d; where = s - r.s; } continue; }
      if (where > 1) return where;
      best = Infinity; where = -1;
    }
    return where > 1 ? where : -1;
  };
  let on = 0, not = 0;
  order(alerts, { at, dir: NORTH, road: null, route: r }).forEach((o) => {
    const metres = slow(o.alert.at2, 44.5);
    if (Math.abs(metres - slow(o.alert.at2, 45.5)) > 1) return;         // too close to the limit to tell
    if (metres < 0) { not++; assert.notStrictEqual(o.on, 'route', o.alert.id); return; }
    on++;
    assert.strictEqual(o.on, 'route', o.alert.id);
    assert.ok(Math.abs(o.metres - metres) < 1.5, o.alert.id + ': ' + o.metres + ' is not ' + metres);
  });
  assert.ok(on > 80 && not > 80 && on + not > 280, on + ' on it, ' + not + ' not');
});

test('odd input gives an answer too', () => {
  const good = { at: [0, 0], dir: NORTH, road: null, route: null };
  [null, undefined, 'x', {}, 5].forEach(a => assert.deepStrictEqual(order(a, good), []));
  const one = [alert('a', 0, 5)];
  [undefined, null, {}, { at: null }, { at: [NaN, 0] }].forEach(o => assert.deepStrictEqual(order(one, o), []));
  const strange = [null, undefined, {}, { at2: null }, { at2: [NaN, 1] }, { at2: [1] }, { at2: [0, 100] }];
  assert.deepStrictEqual(order(strange, good), [{ alert: { at2: [0, 100] }, metres: 100, on: 'near' }]);
  [{}, { line: null }, road([]), road([[0, 0]]), { line: {} }].forEach((l) => {
    assert.strictEqual(say(alert('a', 0, 100), { road: l, route: l }), 'near 100');
  });
  // a line whose points repeat, and a route place that is none or past the end
  const twice = [[0, 0], [0, 0], [0, 50], [0, 50], [0, 200], [0, 200]];
  assert.strictEqual(say(alert('a', 0, 100), { road: road(twice) }), 'road 100');
  [undefined, NaN, -5].forEach((s) => {
    assert.strictEqual(say(alert('a', 0, 100), { route: { line: measure(twice), s } }), 'route 100');
  });
  assert.strictEqual(say(alert('a', 0, 100), { route: route(twice, 900) }), 'near 100');
});

test('the next one: on the way within reach, else a near one or one on the other side, else none', () => {
  const list = [
    { alert: alert('n1', 0, 0), metres: 300, on: 'near' }, { alert: alert('f', 0, 0), metres: 400, on: 'far' },
    { alert: alert('r', 0, 0), metres: 900, on: 'road' }, { alert: alert('n2', 0, 0), metres: 950, on: 'near' },
    { alert: alert('t', 0, 0), metres: 5000, on: 'route' },
  ];
  assert.strictEqual(next(list, 4000), list[2]);                        // the object of the list itself
  assert.strictEqual(next(list, 900), list[2]);
  assert.strictEqual(next(list, 899), list[0]);
  assert.strictEqual(next([list[1], list[4]], 6000), list[4]);
  assert.strictEqual(next([list[1], list[4]], 4000), null);
  assert.strictEqual(next([list[1]], 4000), null);
  assert.strictEqual(next([{ alert: alert('b', 0, 0), metres: 20, on: 'back' }], 4000), null, 'behind the car');
  assert.strictEqual(next(list), list[2]);
  // The other side of the road never takes the place of one that is for the driver.
  const other = metres => ({ alert: alert('o', 0, 0), metres, on: 'other' });
  assert.strictEqual(next([other(100)].concat(list), 4000), list[2]);
  const facing = [other(200), list[0]];
  assert.strictEqual(next(facing, 4000), facing[0]);
  assert.strictEqual(next([list[0], other(900)], 4000), list[0]);
  assert.strictEqual(next([other(5000)], 4000), null, 'too far off to speak of');
  [null, undefined, []].forEach(l => assert.strictEqual(next(l, 4000), null));
});
