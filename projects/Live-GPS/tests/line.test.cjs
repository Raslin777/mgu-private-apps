'use strict';
// Lines: lengths, the nearest place and its side, places and directions along them, parts of them, and odd input.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const app = path.join(__dirname, '..', 'apps', 'live_gps');
const { measure, nearest, pointAt, dirAt, slice } = require(path.join(app, 'line'));

const close = (a, b, by) => assert.ok(Math.abs(a - b) <= (by || 1e-9), a + ' is not ' + b);
const at = (a, b, by) => { assert.ok(a, 'no place'); close(a[0], b[0], by); close(a[1], b[1], by); };
// 100 m north, 100 m east, 100 m south.
const HOOK = [[0, 0], [0, 100], [100, 100], [100, 0]];

test('a line knows its length and how far along it each of its points is', () => {
  const line = measure(HOOK);
  assert.deepStrictEqual(line.at, [0, 100, 200, 300]);
  assert.strictEqual(line.length, 300);
  assert.strictEqual(line.pts, HOOK);
  close(measure([[0, 0], [3, 4], [6, 8]]).length, 10);
});

test('points that repeat, one point, none, and what are no points', () => {
  assert.deepStrictEqual(measure([[1, 1], [1, 1], [1, 11], [1, 11]]).at, [0, 0, 10, 10]);
  assert.deepStrictEqual(measure([[5, 5]]), { pts: [[5, 5]], at: [0], length: 0 });
  [[], null, undefined, 'x', 7, {}].forEach(p => assert.deepStrictEqual(measure(p), { pts: [], at: [], length: 0 }));
  const line = measure([[0, 0], null, [NaN, 3], [0, 'a'], [Infinity, 0], [], [0, 10]]);
  assert.deepStrictEqual(line, { pts: [[0, 0], [0, 10]], at: [0, 10], length: 10 });
});

test('the nearest place: how far along, how far beside, on which piece and which side', () => {
  const line = measure(HOOK);
  assert.deepStrictEqual(nearest(line, [10, 40]), { s: 40, apart: 10, i: 0, side: 1 });
  assert.deepStrictEqual(nearest(line, [-10, 40]), { s: 40, apart: 10, i: 0, side: -1 });
  assert.deepStrictEqual(nearest(line, [40, 120]), { s: 140, apart: 20, i: 1, side: -1 });
  assert.deepStrictEqual(nearest(line, [130, 30]), { s: 270, apart: 30, i: 2, side: -1 });
  // before the start and past the end it is the end point
  const before = nearest(line, [3, -4]), past = nearest(line, [103, -4]);
  close(before.s, 0); close(before.apart, 5);
  close(past.s, 300); close(past.apart, 5);
  // on the line itself
  close(nearest(line, [0, 55]).apart, 0);
  assert.strictEqual(nearest(line, [0, 55]).side, 1);
});

test('the side is right at a corner too, where the nearest place belongs to two pieces', () => {
  // A sharp corner to the right at [0, 100]: what is north of it lies left of the line.
  const line = measure([[0, 0], [0, 100], [20, 0]]);
  [[-1, 130], [0, 130], [1, 130], [6, 130]].forEach(p => assert.strictEqual(nearest(line, p).side, -1, String(p)));
  const left = measure([[0, 0], [0, 100], [-20, 0]]);
  [[-6, 130], [-1, 130], [0, 130], [1, 130]].forEach(p => assert.strictEqual(nearest(left, p).side, 1, String(p)));
  // also when the search begins at the corner, or ends there
  assert.deepStrictEqual([nearest(line, [-10, 130], 100, 200).side, nearest(line, [6, 130], 0, 100).side], [-1, -1]);
  assert.deepStrictEqual([nearest(left, [10, 130], 100, 200).side, nearest(left, [-6, 130], 0, 100).side], [1, 1]);
});

test('the search can be kept to a part of the line', () => {
  const line = measure(HOOK);
  assert.strictEqual(nearest(line, [1, 50], 60, 250).s, 60);
  assert.strictEqual(nearest(line, [1, 50], 200, 300).s, 250);
  close(nearest(line, [1, 50], 200, 300).apart, 99);
  assert.strictEqual(nearest(line, [50, 120], 0, 120).s, 120);
  assert.strictEqual(nearest(line, [10, 40], -500, 900).s, 40);
  assert.strictEqual(nearest(line, [10, 40], 100, 100).s, 100);
  assert.strictEqual(nearest(line, [10, 40], NaN, undefined).s, 40);
  assert.strictEqual(nearest(line, [10, 40], 301, 400), null);
  assert.strictEqual(nearest(line, [10, 40], 50, 40), null);
  assert.strictEqual(nearest(line, [10, 40], -20, -10), null);
});

test('a line that passes the same place twice gives the part that was asked for', () => {
  const line = measure([[0, 0], [0, 200], [100, 200], [100, 100], [-100, 100]]);
  assert.strictEqual(nearest(line, [0, 100], 0, 150).s, 100);
  assert.strictEqual(nearest(line, [0, 100], 300, 600).s, 500);
});

test('nearest copes with lines of no length and places that are none', () => {
  const dot = nearest(measure([[3, 4]]), [0, 0]);
  assert.deepStrictEqual(dot, { s: 0, apart: 5, i: 0, side: 1 });
  const same = nearest(measure([[3, 4], [3, 4], [3, 4]]), [0, 0]);
  close(same.apart, 5);
  assert.strictEqual(same.s, 0);
  assert.strictEqual(nearest(measure([]), [0, 0]), null);
  [null, undefined, [], [NaN, 0], [0, Infinity]].forEach(p => assert.strictEqual(nearest(measure(HOOK), p), null));
  // repeated points in the middle do not break it
  const line = measure([[0, 0], [0, 50], [0, 50], [0, 50], [0, 100]]);
  assert.strictEqual(nearest(line, [4, 50]).s, 50);
  assert.strictEqual(nearest(line, [4, 80], 50, 100).s, 80);
});

test('places along a line', () => {
  const line = measure(HOOK);
  at(pointAt(line, 0), [0, 0]);
  at(pointAt(line, 30), [0, 30]);
  at(pointAt(line, 100), [0, 100]);
  at(pointAt(line, 150), [50, 100]);
  at(pointAt(line, 300), [100, 0]);
  at(pointAt(line, -5), [0, 0]);
  at(pointAt(line, 1e9), [100, 0]);
  at(pointAt(line, NaN), [0, 0]);
  at(pointAt(measure([[7, 8]]), 3), [7, 8]);
  assert.strictEqual(pointAt(measure([]), 3), null);
  // the answer is the caller's own: writing to it leaves the line as it was
  const p = pointAt(line, 0);
  p[0] = 99;
  assert.deepStrictEqual(line.pts[0], [0, 0]);
});

test('directions along a line', () => {
  const line = measure(HOOK);
  assert.deepStrictEqual(dirAt(line, 50), [0, 1]);
  assert.deepStrictEqual(dirAt(line, 150), [1, 0]);
  assert.deepStrictEqual(dirAt(line, 250), [0, -1]);
  assert.deepStrictEqual(dirAt(line, 100), [1, 0]);      // at a corner: the way it goes on
  assert.deepStrictEqual(dirAt(line, -9), [0, 1]);
  assert.deepStrictEqual(dirAt(line, 999), [0, -1]);
  // a piece without length has none: the next one that has, else the one before
  const line2 = measure([[0, 0], [0, 0], [10, 0], [10, 0]]);
  assert.deepStrictEqual(dirAt(line2, 0), [1, 0]);
  assert.deepStrictEqual(dirAt(line2, 10), [1, 0]);
  [measure([]), measure([[1, 1]]), measure([[1, 1], [1, 1]])].forEach(l => assert.deepStrictEqual(dirAt(l, 0), [0, 1]));
});

test('a part of a line', () => {
  const line = measure(HOOK);
  assert.deepStrictEqual(slice(line, 50, 250), [[0, 50], [0, 100], [100, 100], [100, 50]]);
  assert.deepStrictEqual(slice(line, 0, 300), HOOK);
  assert.deepStrictEqual(slice(line, -50, 900), HOOK);
  assert.deepStrictEqual(slice(line, 100, 200), [[0, 100], [100, 100]]);
  assert.deepStrictEqual(slice(line, 10, 20), [[0, 10], [0, 20]]);
  assert.deepStrictEqual(slice(line, 250, undefined), [[100, 50], [100, 0]]);
  const none = [[200, 200], [250, 100], [300, 400], [-20, 0], [-20, -10], [400, 500]];
  none.forEach(([a, b]) => assert.deepStrictEqual(slice(line, a, b), []));
  [measure([]), measure([[1, 1]]), measure([[1, 1], [1, 1]])].forEach(l => assert.deepStrictEqual(slice(l, 0, 10), []));
  // no point comes twice, also where the line repeats one
  assert.deepStrictEqual(slice(measure([[0, 0], [0, 5], [0, 5], [0, 9]]), 0, 9), [[0, 0], [0, 5], [0, 9]]);
});

test('on a long winding line everything agrees with everything', () => {
  const pts = [];
  let e = 0, n = 0;
  for (let i = 0; i < 2000; i++) { pts.push([e, n]); e += 8 * Math.sin(i / 30); n += 8 + 3 * Math.cos(i / 11); }
  const line = measure(pts);
  for (let s = 1; s < line.length; s += line.length / 97) {
    const p = pointAt(line, s), d = dirAt(line, s), near = nearest(line, p, s - 100, s + 100);
    close(Math.hypot(d[0], d[1]), 1);
    close(near.s, s, 1e-6);
    close(near.apart, 0, 1e-6);
    const right = nearest(line, [p[0] + 3 * d[1], p[1] - 3 * d[0]], s - 20, s + 20);
    assert.strictEqual(right.side, 1);
    close(measure(slice(line, 0, s)).length, s, 1e-6);
    close(measure(slice(line, s, line.length)).length, line.length - s, 1e-6);
  }
});
