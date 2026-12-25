'use strict';
// The badges, the car's arrow and the small signs: inside the place they are given, cheap to draw, and safe with
// anything that comes in.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const app = path.join(__dirname, '..', 'apps', 'live_gps');
const { icon, arrow, sign, BADGES, SIGNS } = require(path.join(app, 'icons'));
const { KIND } = require(path.join(app, 'look'));
const { stubCanvas } = require('../tools/stub-canvas.cjs');

const ODD = [undefined, null, '', NaN, 7, {}, [], '__proto__', 'constructor', 'toString', 'hasOwnProperty', 'POLICE', 'police '];

// How far from x, y the furthest part of a drawing lies.
function reach(calls, x, y) {
  const far = (px, py, more) => Math.hypot(px - x, py - y) + more;
  return Math.max(...calls.map((call) => {
    const n = call.slice(1);
    if (call[0] === 'circle') return far(n[0], n[1], n[2]);
    if (call[0] === 'line') return Math.max(far(n[0], n[1], n[4] / 2), far(n[2], n[3], n[4] / 2));
    if (call[0] === 'quad') return Math.max(far(n[0], n[1], 0), far(n[2], n[3], 0), far(n[4], n[5], 0), far(n[6], n[7], 0));
    if (call[0] === 'roundRect') {
      const r = n[4], x0 = n[0] + r, y0 = n[1] + r, x1 = n[0] + n[2] - r, y1 = n[1] + n[3] - r;
      return Math.max(far(x0, y0, r), far(x1, y0, r), far(x0, y1, r), far(x1, y1, r));
    }
    throw new Error('a shape this test does not know: ' + call[0]);
  }));
}
function badge(kind, r, across) {
  const cv = stubCanvas();
  icon(cv, kind, 300, 200, r, across);
  return cv;
}
const same = (a, b) => JSON.stringify([a.calls, a.colours]) === JSON.stringify([b.calls, b.colours]);

test('every kind of alert has a badge of its own, and it stays inside its circle', () => {
  assert.deepStrictEqual(BADGES.slice().sort(), Object.keys(KIND).concat('flag').sort());
  [14, 17, 20, 25.9, 26, 28, 43, 60].forEach((r) => {
    const seen = {};
    BADGES.forEach((kind) => {
      const cv = badge(kind, r), glyph = cv.calls.slice(3), form = JSON.stringify(glyph);
      assert.ok(reach(cv.calls, 300, 200) <= r + 1.6, kind + ' at ' + r);
      assert.ok(glyph.length && reach(glyph, 300, 200) <= r - 1, 'what is on the ' + kind + ' badge at ' + r + ' reaches ' + reach(glyph, 300, 200));
      assert.ok(!seen[form], kind + ' looks like ' + seen[form] + ' at ' + r);
      seen[form] = kind;
    });
  });
});

test('a badge has the colours of its kind, a white ring and a dark edge', () => {
  Object.keys(KIND).forEach((kind) => {
    const cv = badge(kind, 17);
    assert.deepStrictEqual(cv.calls.slice(0, 3).map(c => c[0]), ['circle', 'circle', 'circle']);
    assert.strictEqual(cv.colours[1], '#ffffff');
    assert.strictEqual(cv.colours[2], KIND[kind].bg);
    assert.ok(cv.colours.slice(3).indexOf(KIND[kind].fg) >= 0, kind);
  });
});

test('few drawing calls: forty badges are drawn thirty times a second', () => {
  BADGES.forEach((kind) => {
    assert.ok(badge(kind, 17).calls.length <= 14, kind + ' small: ' + badge(kind, 17).calls.length);
    assert.ok(badge(kind, 60).calls.length <= 22, kind + ' big: ' + badge(kind, 60).calls.length);
  });
});

test('a report for the other side of the road has a dimmed badge with two arrows, and is still told from the others', () => {
  [15, 17, 27, 43].forEach((r) => {
    const seen = {};
    Object.keys(KIND).forEach((kind) => {
      const own = badge(kind, r), cv = badge(kind, r, true), form = JSON.stringify([cv.calls, cv.colours]);
      assert.ok(!same(cv, own), kind);
      assert.ok(cv.colours.indexOf(KIND[kind].bg) < 0, kind + ' is dimmed');
      assert.notStrictEqual(cv.colours[1], '#ffffff', 'no white ring');
      assert.ok(cv.calls.filter(c => c[0] === 'circle').length >= own.calls.filter(c => c[0] === 'circle').length + 2, 'the disc with the arrows');
      assert.ok(reach(cv.calls, 300, 200) <= r * 1.5 + 6, kind + ' at ' + r);
      assert.ok(cv.calls.length <= own.calls.length + 6, 'and is cheap to draw');
      assert.ok(!seen[form], kind + ' looks like ' + seen[form]);
      seen[form] = kind;
    });
  });
  // Only where it is known: anything else is the plain badge.
  [undefined, null, false, 1, 'true', {}].forEach(v => assert.ok(same(badge('police', 20, v), badge('police', 20)), String(v)));
  ODD.forEach(kind => assert.ok(same(badge(kind, 20, true), badge('other', 20, true)), String(kind)));
});

test('drawing makes no new lists of points', () => {
  const cv = stubCanvas(), quad = cv.quad, lists = new Set();
  cv.quad = (pts, c) => { lists.add(pts); pts.forEach(p => lists.add(p)); return quad(pts, c); };
  for (let i = 0; i < 40; i++) { icon(cv, BADGES[i % BADGES.length], 40 * i, 200, i % 2 ? 17 : 43); arrow(cv, 800, 400, 30, i / 7, i / 40); }
  assert.strictEqual(lists.size, 5, 'one list of four corners, used again and again');
});

test('a kind that is not known gets the badge for other alerts', () => {
  const other = badge('other', 20);
  ODD.forEach(kind => assert.ok(same(badge(kind, 20), other), String(JSON.stringify(kind))));
});

test('the arrow points where the car goes, light on top with a dark edge', () => {
  for (let i = 0; i < 16; i++) {
    const a = i * Math.PI / 8, cv = stubCanvas();
    arrow(cv, 500, 300, 30, a, 0);
    const corners = [];
    cv.calls.filter(c => c[0] === 'quad').forEach((c) => { for (let k = 1; k < 9; k += 2) corners.push((c[k] - 500) * Math.sin(a) - (c[k + 1] - 300) * Math.cos(a)); });
    assert.ok(Math.abs(Math.max(...corners) - 30) < 0.01, 'the tip is one radius ahead at ' + a);
    assert.ok(Math.min(...corners) > -27, 'nothing is as far behind');
    assert.ok(reach(cv.calls, 500, 300) <= 30 * 1.3);
  }
  const cv = stubCanvas();
  arrow(cv, 500, 300, 30, 0.4, 1);
  assert.strictEqual(cv.calls[0][0], 'line');
  assert.strictEqual(cv.colours[0], '#070b10');
  assert.strictEqual(cv.colours[cv.colours.length - 1], '#ffffff');
});

test('the arrow lies back with the map', () => {
  const size = (tilt) => {
    const cv = stubCanvas(), x = [], y = [];
    arrow(cv, 500, 300, 30, 0, tilt);
    cv.calls.filter(c => c[0] === 'line').forEach((c) => { x.push(c[1], c[3]); y.push(c[2], c[4]); });
    return { w: Math.max(...x) - Math.min(...x), h: Math.max(...y) - Math.min(...y) };
  };
  const up = size(0), half = size(0.5), back = size(1);
  assert.ok(up.h > half.h && half.h > back.h, [up.h, half.h, back.h].join(' '));
  assert.ok(Math.abs(up.w - back.w) < 0.01);
});

test('an arrow with an odd angle or tilt is drawn all the same', () => {
  const drawn = (angle, tilt) => { const cv = stubCanvas(); arrow(cv, 500, 300, 30, angle, tilt); return cv; };
  [undefined, null, NaN, '', 'x', {}].forEach(v => assert.ok(same(drawn(v, v), drawn(0, 0)), String(v)));
  assert.ok(same(drawn(1, 9), drawn(1, 1)));
  assert.ok(same(drawn(1, -9), drawn(1, 0)));
});

test('the small signs stay in their place and take the colour they are given', () => {
  assert.ok(SIGNS.length >= 10);
  SIGNS.forEach((name) => {
    const cv = stubCanvas();
    sign(cv, name, 100, 50, 40, '#123456', '#654321');
    assert.ok(cv.calls.length && cv.calls.length <= 8, name + ': ' + cv.calls.length);
    assert.ok(reach(cv.calls, 100, 50) <= 30, name + ' reaches ' + reach(cv.calls, 100, 50));
    assert.strictEqual(cv.colours[0], '#123456', name);
    assert.ok(cv.colours.every(c => c === '#123456' || c === '#654321'), name);
  });
  const cv = stubCanvas();
  ODD.forEach(name => sign(cv, name, 100, 50, 40, '#123456'));
  assert.strictEqual(cv.calls.length, 0, 'an unknown sign draws nothing');
});
