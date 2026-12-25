'use strict';
// A route on its way: what is left, a route that crosses itself or comes back, off it and on it again, arriving.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const app = path.join(__dirname, '..', 'apps', 'live_gps');
const { Route } = require(path.join(app, 'route'));
const { measure, pointAt, dirAt } = require(path.join(app, 'line'));

const about = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, (what || '') + ' ' + a + ' is not ' + b);
// Drives along a line, 4 looks a second at 14 m/s, `aside` metres right of it. each: gets every answer.
function drive(route, line, o) {
  const step = 3.5, aside = o.aside || 0, to = o.to === undefined ? line.length : o.to;
  let now = o.now || 0, last = null;
  for (let s = o.from || 0; s <= to; s += step) {
    const p = pointAt(line, s), d = dirAt(line, s), w = o.noise ? o.noise(now) : [0, 0];
    now += 250;
    last = route.update([p[0] + d[1] * aside + w[0], p[1] - d[0] * aside + w[1]], now);
    if (o.each) o.each(last, s, now);
  }
  return Object.assign({ now }, last);
}
// Noise that is the same in every run: up to `size` metres either way, another value every second.
const noise = size => (now) => {
  const k = Math.floor(now / 1000);
  return [Math.sin(k * 12.9) * size, Math.cos(k * 78.2) * size];
};

test('what is left shrinks with the metres driven', () => {
  const route = new Route({ pts: [[0, 0], [0, 1000], [1000, 1000]], metres: 2200, seconds: 300 });
  assert.strictEqual(route.line.length, 2000);
  let r = route.update([0, 0], 0);
  assert.deepStrictEqual(r, { s: 0, metres: 2200, seconds: 300, apart: 0, off: false, done: false });
  r = route.update([8, 90], 1000);
  assert.strictEqual(r.s, 90);
  assert.strictEqual(r.apart, 8);
  r = drive(route, route.line, { from: 90, to: 1000 });
  about(r.s, 1000, 4);
  about(r.metres, 1100, 5);
  about(r.seconds, 150, 1);
  assert.strictEqual(r.off, false);
});

test('without numbers from the server the metres are those of the line', () => {
  [undefined, 0, null, NaN, -5, Infinity, 'x'].forEach((v) => {
    const r = new Route({ pts: [[0, 0], [0, 500]], metres: v, seconds: v }).update([0, 100], 0);
    assert.strictEqual(r.metres, 400);
    assert.strictEqual(r.seconds, 0);
  });
});

test('a winding road with poor positions: the place stays within the error, and never runs back far', () => {
  const pts = [];
  for (let i = 0; i < 700; i++) pts.push([400 * Math.sin(i / 60), i * 14]);
  const route = new Route({ pts, metres: 11000, seconds: 900 });
  let last = 0;
  const end = drive(route, route.line, { noise: noise(8), each: (r, s) => {
    about(r.s, s, 14, 'at ' + s);
    assert.ok(r.s > last - 20, 'back from ' + last + ' to ' + r.s);
    assert.strictEqual(r.off, false);
    last = r.s;
  } });
  assert.strictEqual(end.done, true);
});

test('a route that crosses itself does not jump at the crossing', () => {
  // North, round to the right and back west across the way north: they cross at metre 500 and at metre 1700.
  const route = new Route({ pts: [[0, 0], [0, 900], [400, 900], [400, 500], [-800, 500]], metres: 2900, seconds: 400 });
  drive(route, route.line, { noise: noise(7), each: (r, s) => about(r.s, s, 25, 'at ' + s) });
});

test('a route that takes the same street twice the same way: first the first time, then the second', () => {
  // Round a block and on, the second time 5 m further right. The car keeps to the right all the way.
  const pts = [[0, 0], [0, 300], [200, 300], [200, 0], [5, 0], [5, 600]];
  const route = new Route({ pts, metres: 1600, seconds: 300 });
  drive(route, route.line, { aside: 5, each: (r, s) => about(r.s, s, 20, 'at ' + s) });
});

test('a car that goes back along the route is found behind its last place', () => {
  const route = new Route({ pts: [[0, 0], [0, 200], [0, 400], [0, 3000], [900, 3000]], metres: 3900, seconds: 300 });
  route.update([3, 430], 0);
  assert.strictEqual(route.update([3, 390], 1000).s, 390);
  assert.strictEqual(route.update([3, 350], 2000).s, 350);
  route.update([500, 3000], 3000);
  assert.strictEqual(route.update([3, 150], 4000).s, 150);          // far behind it: on all of the route
});

test('a route that comes back along the same street: the way the car moves says which part it is on', () => {
  // Out for 1200 m, turn, back for 1100 m: on the same line, and on the other side of a street with a median.
  [[[0, 0], [0, 1200], [0, 100]], [[0, 0], [0, 1200], [-14, 1200], [-14, 100]]].forEach((pts) => {
    const route = new Route({ pts, metres: 2300, seconds: 300 });
    drive(route, route.line, { noise: noise(6), each: (r, s) => {
      about(r.s, s, s > 1170 && s < 1270 ? 130 : 20, 'at ' + s);      // right after the turn it cannot know yet
      assert.strictEqual(r.off, false);
    } });
  });
});

test('a car that turns round early is on the way back, at the latest when it is back where it started', () => {
  // 500 m out, turn, 1500 m back past the start.
  const make = () => new Route({ pts: [[0, 0], [0, 500], [0, -1000]], metres: 2000, seconds: 200 });
  let route = make();
  drive(route, measure([[0, 0], [0, 350]]), {});
  let r = drive(route, measure([[0, 350], [0, 250]]), { now: 100000 });
  about(r.s, 750, 8);
  about(r.seconds, 125, 1);
  route = make();
  drive(route, measure([[0, 0], [0, 100]]), {});
  r = drive(route, measure([[0, 100], [0, -150]]), { now: 100000 });
  about(r.s, 1150, 8);
  assert.strictEqual(r.off, false);
});

test('standing still with positions that wander about does not move the car along the route', () => {
  const route = new Route({ pts: [[0, 0], [0, 1200], [0, 100]], metres: 2300, seconds: 300 });
  drive(route, route.line, { to: 900 });
  for (let i = 0; i < 240; i++) {
    const w = noise(8)(i * 250);
    about(route.update([w[0], 900 + w[1]], 200000 + i * 250).s, 900, 12);
  }
  about(drive(route, route.line, { from: 900, to: 1100, now: 300000 }).s, 1100, 4);
});

test('positions that skip a part of the route: first the part ahead, then all of it', () => {
  const route = new Route({ pts: [[0, 0], [0, 20000]], metres: 20000, seconds: 1000 });
  route.update([0, 0], 0);
  assert.strictEqual(route.update([5, 1200], 1000).s, 1200);        // out of a tunnel
  assert.strictEqual(route.update([5, 15000], 2000).s, 15000);      // much further on
  const back = route.update([5, 300], 3000);                        // and back again
  assert.strictEqual(back.s, 300);
  assert.strictEqual(back.off, false);
});

test('off the route only after 8 s more than 60 m beside it, and not off once the car is back', () => {
  const route = new Route({ pts: [[0, 0], [0, 5000]], metres: 5000, seconds: 500 });
  assert.strictEqual(route.update([0, 1000], 0).off, false);
  assert.strictEqual(route.update([59, 1050], 1000).off, false);
  let r = route.update([61, 1060], 2000);
  assert.strictEqual(r.off, false);
  assert.strictEqual(r.apart, 61);
  assert.strictEqual(r.s, 1050, 'the place on the route stays where it was left');
  assert.strictEqual(route.update([200, 1100], 9999).off, false);
  r = route.update([210, 1100], 10000);
  assert.strictEqual(r.off, true);
  assert.strictEqual(r.apart, 210);
  assert.strictEqual(route.update([400, 1100], 20000).off, true);
  r = route.update([30, 1300], 20250);
  assert.strictEqual(r.off, false);
  assert.strictEqual(r.s, 1300);
  // the next time takes 8 s again
  assert.strictEqual(route.update([90, 1400], 21000).off, false);
  assert.strictEqual(route.update([90, 1500], 28999).off, false);
  assert.strictEqual(route.update([90, 1600], 29000).off, true);
});

test('positions that are wrong for a few seconds do not count', () => {
  const route = new Route({ pts: [[0, 0], [0, 5000]], metres: 5000, seconds: 500 });
  for (let i = 0; i < 40; i++) {
    const wrong = i % 10 > 2;                                       // 7 s of 10
    const r = route.update([wrong ? 90 : 5, 1000 + i * 10], i * 1000);
    assert.strictEqual(r.off, false, 'second ' + i);
  }
});

test('a route asked for in a car park: not off it until the car drives away from it', () => {
  const make = () => new Route({ pts: [[0, 0], [0, 5000]], metres: 5000, seconds: 500 });
  let route = make();
  // 150 m from the street, a minute of standing, then to the street and along it
  for (let i = 0; i < 60; i++) assert.strictEqual(route.update([150, 20], i * 1000).off, false);
  for (let i = 0; i < 15; i++) assert.strictEqual(route.update([150 - i * 10, 20], 60000 + i * 1000).off, false);
  assert.strictEqual(route.update([4, 120], 80000).s, 120);
  // from then on the usual limit holds
  route.update([100, 200], 81000);
  assert.strictEqual(route.update([100, 300], 89000).off, true);
  // out of the car park the other way
  route = make();
  for (let i = 0; i < 6; i++) assert.strictEqual(route.update([150 + i * 10, 20], i * 1000).off, false);
  let r = null;
  for (let i = 0; i < 12; i++) r = route.update([215 + i * 10, 20], 6000 + i * 1000);
  assert.strictEqual(r.off, true);
  assert.strictEqual(r.done, false);
});

test('arrived 40 m before the end, and that stays so while the car looks for a place to park', () => {
  const route = new Route({ pts: [[0, 0], [0, 1000]], metres: 1000, seconds: 100 });
  assert.strictEqual(route.update([0, 900], 0).done, false);
  assert.strictEqual(route.update([0, 955], 1000).done, false);
  assert.strictEqual(route.update([5, 962], 2000).done, true);
  for (let i = 0; i < 60; i++) {
    const r = route.update([i * 10, 1000], 3000 + i * 1000);
    assert.strictEqual(r.done, true);
    assert.strictEqual(r.off, false);
  }
});

test('arrived across a corner, but not where the route only passes its end on the way round', () => {
  // The last 70 m lie round a corner. The car stops short of it, 30 m from the end.
  const corner = new Route({ pts: [[0, 0], [0, 1000], [35, 1000], [35, 965]], metres: 1070, seconds: 100 });
  corner.update([0, 900], 0);
  assert.strictEqual(corner.update([8, 960], 1000).done, true);
  // Past the end on the other side of a wide street, then 600 m round the block to it.
  const round = [[0, 0], [0, 700], [150, 700], [150, 400], [25, 400], [25, 500]];
  const block = new Route({ pts: round, metres: 1375, seconds: 200 });
  let first = null;
  drive(block, block.line, { each: (r, s) => { if (r.done && first === null) first = s; } });
  about(first, block.line.length - 40, 8, 'arrived at');
});

test('at the end of the line it is enough to be beside it', () => {
  const route = new Route({ pts: [[0, 0], [0, 1000]], metres: 1000, seconds: 100 });
  route.update([0, 940], 0);
  assert.strictEqual(route.update([55, 980], 1000).done, true);
  const other = new Route({ pts: [[0, 0], [0, 1000]], metres: 1000, seconds: 100 });
  other.update([0, 940], 0);
  assert.strictEqual(other.update([80, 990], 1000).done, false);
});

test('odd input: no line, one point, points that repeat, no position, a clock that is set back', () => {
  [undefined, null, {}, { pts: null }, { pts: [] }, { pts: 'x' }, { pts: [null, [NaN, 1]] }].forEach((o) => {
    const route = new Route(o);
    assert.strictEqual(route.line.length, 0);
    [[0, 0], null, [NaN, 0]].forEach((p) => {
      assert.deepStrictEqual(route.update(p, 0), { s: 0, metres: 0, seconds: 0, apart: 0, off: false, done: false });
    });
  });
  const dot = new Route({ pts: [[10, 10]], metres: 5, seconds: 5 });
  assert.strictEqual(dot.update([500, 10], 0).done, false);
  assert.strictEqual(dot.update([20, 10], 1000).done, true);
  const same = new Route({ pts: [[10, 10], [10, 10]], metres: 5, seconds: 5 });
  assert.strictEqual(same.update([20, 10], 0).done, true);
  // no position: the last answer holds
  const route = new Route({ pts: [[0, 0], [0, 1000]], metres: 1000, seconds: 100 });
  route.update([3, 500], 0);
  const held = { s: 500, metres: 500, seconds: 50, apart: 3, off: false, done: false };
  [null, undefined, [], [NaN, 1], [1, Infinity]].forEach(p => assert.deepStrictEqual(route.update(p, 1000), held));
  // the clock jumps back by an hour while the car is beside the route: 8 s from then on
  route.update([100, 500], 5000);
  assert.strictEqual(route.update([100, 500], -3600000).off, false);
  assert.strictEqual(route.update([100, 500], -3600000 + 7000).off, false);
  assert.strictEqual(route.update([100, 500], -3600000 + 8000).off, true);
  assert.strictEqual(route.update([100, 500], NaN).off, false);
});

test('the line of a route is there for others to read', () => {
  const pts = [[0, 0], [0, 100]], route = new Route({ pts, metres: 1, seconds: 1 });
  assert.deepStrictEqual(route.line, measure(pts));
});
