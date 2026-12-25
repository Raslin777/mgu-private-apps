'use strict';
// How the car glides over the map between the positions that the head unit gives now and then.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { Mover } = require(path.join(__dirname, '..', 'apps', 'live_gps', 'mover'));

const RAD = Math.PI / 180, dir = degrees => [Math.sin(degrees * RAD), Math.cos(degrees * RAD)];
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, what + ': ' + a + ' is not ' + b);
function drive(m, from, seconds, mps) {
  let at = null;
  for (let t = from; t <= from + seconds * 1000; t += 33) at = m.step(t, 33, mps);
  return at;
}

test('before the first position there is no car', () => {
  const m = new Mover();
  assert.strictEqual(m.step(0, 33, 10), null);
  [[NaN, 1], [1, undefined], [null, null], ['1', '2'], [Infinity, 0]].forEach(p => m.set(p[0], p[1], [0, 1], 0));
  assert.strictEqual(m.step(33, 33, 10), null);
  m.set(5, 6, null, 0);
  const s = m.step(0, 0, 0);
  assert.deepStrictEqual(s.at, [5, 6]); assert.deepStrictEqual([s.sin, s.cos], [0, 1]);
});

test('between two positions the car glides on at its speed, without a jump', () => {
  const m = new Mover();
  let t = 0, was = null, most = 0;
  for (let second = 0; second < 20; second++) {
    m.set(0, second * 15 + (second & 1 ? 3 : -3), [0, 1], t);        // 15 m/s north, each position some metres off
    for (let i = 0; i < 30; i++, t += 1000 / 30) {
      const s = m.step(t, 1000 / 30, 15);
      if (was && second > 2) {
        assert.ok(s.at[1] > was[1], 'it never rolls back');
        most = Math.max(most, s.at[1] - was[1]);
      }
      was = s.at;
    }
  }
  assert.ok(most < 1.2, 'at most ' + most + ' m in a picture of 0.5 m');
  near(was[1], 20 * 15, 8, 'the place at the end');
  near(was[0], 0, 1e-9, 'it stays on the line');
});

test('a position far off is taken at once, a near one is leaned to', () => {
  const m = new Mover();
  m.set(0, 0, [0, 1], 0); m.step(0, 33, 0);
  m.set(100, 0, [0, 1], 100);
  const near1 = m.step(133, 33, 0).at[0];
  assert.ok(near1 > 0 && near1 < 20, 'it leans: ' + near1);
  m.set(5000, 0, [1, 0], 200);
  const s = m.step(233, 33, 0);
  near(s.at[0], 5000, 1e-6, 'it jumps'); near(s.sin, 1, 1e-9, 'with its direction');
});

test('the map turns the short way, also over north', () => {
  const m = new Mover();
  m.set(0, 0, dir(350), 0); m.step(0, 33, 10);
  m.set(0, 0, dir(10), 33);
  for (let t = 33; t < 4000; t += 33) {
    const s = m.step(t, 33, 10);
    assert.ok(s.cos > 0.98, 'it never looks away from north: ' + s.cos);
  }
  const s = m.step(4000, 33, 10);
  near(Math.atan2(s.sin, s.cos) / RAD, 10, 0.5, 'turned');
});

test('a car that stands turns nowhere, and one without a direction keeps its own', () => {
  const m = new Mover();
  m.set(0, 0, [1, 0], 0); m.step(0, 33, 10);
  m.set(0, 0, [-1, 0], 33);
  near(drive(m, 33, 2, 0).sin, 1, 1e-9, 'standing');
  m.set(0, 0, null, 3000); m.set(0, 0, [0, 0], 3000); m.set(0, 0, [NaN, 1], 3000);
  near(drive(m, 3000, 1, 10).sin, 1, 1e-9, 'no direction');
});

test('at a red light the map keeps still, though positions and directions wander', () => {
  const m = new Mover();
  let t = 0, first = null;
  for (let second = 0; second < 10; second++) {                         // it comes to a stop
    m.set(0, second < 5 ? second * 10 : 45, dir(0), t);
    for (let i = 0; i < 30; i++, t += 33) m.step(t, 33, second < 5 ? 10 : 0);
  }
  for (let second = 0; second < 60; second++) {
    m.set(Math.sin(second * 2.1) * 3, 45 + Math.cos(second * 1.3) * 3, dir(second * 50), t);
    for (let i = 0; i < 30; i++, t += 33) {
      const s = m.step(t, 33, i % 3 ? 0 : 0.3);
      if (!first) first = s;
      near(s.at[0], first.at[0], 0.05, 'to the side'); near(s.at[1], first.at[1], 0.05, 'along the road');
      assert.deepStrictEqual([s.sin, s.cos], [first.sin, first.cos]);
    }
  }
  near(first.at[1], 45, 1, 'it stands where it stopped');
  // and off it goes again
  for (let second = 1; second <= 6; second++) {
    m.set(0, 45 + second * 8, dir(0), t);
    for (let i = 0; i < 30; i++, t += 33) m.step(t, 33, 8);
  }
  near(m.step(t, 0, 8).at[1], 45 + 7 * 8, 3, 'under way');
});

test('a standing car that is really somewhere else goes there', () => {
  const m = new Mover();
  m.set(0, 0, dir(0), 0); m.step(0, 33, 0);
  m.set(0, 20, dir(0), 33);
  near(drive(m, 33, 4, 0).at[1], 20, 0.2, 'the new place');
});

test('pictures 0 ms and 1000 ms apart', () => {
  const m = new Mover(), slow = new Mover(), fast = new Mover();
  m.set(3, 4, dir(90), 0); m.step(0, 33, 10);
  const a = m.step(33, 33, 10), b = m.step(33, 0, 10), c = m.step(33, 0, 10);
  assert.deepStrictEqual(b, c); assert.deepStrictEqual(a, b, 'no time, no way');
  let s = null, f = null;
  for (let second = 0; second < 12; second++) {                         // east at 12 m/s
    slow.set(second * 12, 0, dir(90), second * 1000);
    fast.set(second * 12, 0, dir(90), second * 1000);
    s = slow.step(second * 1000, 1000, 12);
    for (let i = 0; i < 30; i++) f = fast.step(second * 1000 + i * 1000 / 30, 1000 / 30, 12);
    if (second > 2) near(s.at[0], second * 12, 4, 'one picture a second, after ' + second + ' s');
    if (second > 2) near(f.at[0], (second + 1) * 12, 2, 'thirty a second, after ' + second + ' s');
  }
  near(s.at[1], 0, 1e-6, 'on the line'); near(s.sin, 1, 1e-6, 'its direction');
});

test('a car that loses its direction keeps the last one, and takes a new one', () => {
  const m = new Mover();
  m.set(0, 0, dir(90), 0); m.step(0, 33, 10);
  m.set(10, 0, null, 1000);
  near(drive(m, 1000, 1, 10).sin, 1, 1e-9, 'lost');
  m.set(20, 0, dir(180), 2000);
  const s = drive(m, 2000, 3, 10);
  near(s.cos, -1, 0.01, 'found again');
  // the first direction of all is taken at once
  const late = new Mover();
  late.set(0, 0, null, 0);
  assert.deepStrictEqual([late.step(0, 33, 10).sin, late.step(33, 33, 10).cos], [0, 1]);
  late.set(0, 5, dir(90), 66);
  near(late.step(66, 33, 10).sin, 1, 1e-9, 'the first one');
});

test('without a new position the car runs on for some seconds only', () => {
  const m = new Mover();
  m.set(0, 0, [0, 1], 0); m.step(0, 33, 10);
  const three = drive(m, 33, 3, 10).at[1], ten = drive(m, 3100, 7, 10).at[1];
  near(three, 30, 3, 'after three seconds'); near(ten, 30, 1, 'after ten');
});

test('odd times and speeds do no harm', () => {
  const m = new Mover();
  m.set(1, 2, [0, 1], undefined);
  [
    [NaN, 33, 5], [0, NaN, 5], [0, -5, 5], [0, 1e9, 5], [0, 33, NaN], [0, 33, -4], [0, 33, 1e9], [-1e9, 33, 5],
    [undefined, undefined, undefined],
  ].forEach((a) => {
    const s = m.step(a[0], a[1], a[2]);
    assert.ok([s.at[0], s.at[1], s.sin, s.cos].every(isFinite), String(a));
    assert.ok(Math.abs(s.at[1]) < 1000, String(a) + ' leads to ' + s.at[1]);
  });
});

test('each answer of the car is its own', () => {
  const m = new Mover();
  m.set(0, 0, [0, 1], 0);
  const a = m.step(0, 33, 10), b = m.step(33, 33, 10);
  assert.notStrictEqual(a.at, b.at);
  a.at[0] = 1e6;
  assert.ok(m.step(66, 33, 10).at[0] < 1);
});
