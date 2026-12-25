'use strict';
// The live map: everything it draws stays inside its area, names and icons keep clear of each other and of the cards,
// it is cheap to draw, and nothing that comes in can stop it.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const app = path.join(__dirname, '..', 'apps', 'live_gps');
const { MapView, wanted } = require(path.join(app, 'mapview'));
const { Camera, STEPS } = require(path.join(app, 'camera'));
const { measure, pointAt } = require(path.join(app, 'line'));
const { C, JAM } = require(path.join(app, 'look'));
const { stubCanvas } = require('../tools/stub-canvas.cjs');

const FULL = { x: 11, y: 25, w: 1577, h: 545 }, SMALL = { x: 0, y: 38, w: 1600, h: 482 };
const AREAS = [FULL, SMALL, { x: 12, y: 25, w: 1576, h: 544 }], MODES = ['tilt', 'flat', 'north'];
const KINDS = ['police', 'accident', 'hazard', 'works', 'closed', 'jam', 'weather', 'camera', 'other'];
const DASH = '#ffd6d6', FLAG = '#1fa95b', RAD = Math.PI / 180;

// ---- a town ----
let ids = 0;
function boxOf(pts) {
  const e = pts.map(p => p[0]), n = pts.map(p => p[1]);
  return [Math.min(...e), Math.min(...n), Math.max(...e), Math.max(...n)];
}
// A road as roads.js gives it.
function road(rank, name, ref, pts) {
  return {
    id: ++ids, rank, lanes: 2, name, ref, oneway: 0, round: false, pts, length: measure(pts).length, box: boxOf(pts),
    first: String(pts[0]), last: String(pts[pts.length - 1]),
  };
}
// A long street, cut into many roads as the map has them, every other one the other way round. bent: by how many
// metres it leaves the straight line.
function street(rank, name, ref, from, to, parts, bent) {
  const out = [], off = i => Math.sin(i * 7.7) * (bent || 0), part = (i, j) => from[j] + (to[j] - from[j]) * i / parts;
  const at = i => [part(i, 0) + off(i), part(i, 1) + off(i + 5)];
  for (let i = 0; i < parts; i++) out.push(road(rank, name, ref, i & 1 ? [at(i + 1), at(i)] : [at(i), at(i + 1)]));
  return out;
}
// Streets every 130 m both ways, some of them main roads, and a motorway across them.
function town(e, n, bent) {
  let all = [];
  const size = 3900;
  for (let i = -30; i <= 30; i++) {
    const rank = i % 12 === 0 ? 2 : i % 6 === 0 ? 3 : i % 3 === 0 ? 4 : 6, ref = rank === 2 ? 'IL ' + (70 + i) : '';
    const x = e + i * 130 + 20, y = n + i * 130 + 50;
    all = all.concat(
      street(rank, 'North ' + (i + 40) + 'th Street', ref, [x, n - size], [x, n + size], 60, bent),
      street(rank, 'West ' + (i + 140) + 'th Avenue', '', [e - size, y], [e + size, y], 60, bent),
    );
  }
  [e, e + 24].forEach((x) => {
    all = all.concat(street(0, 'City Expressway', 'I 90;US 41;IL 1', [x - 3500, n - 3000], [x + 3500, n + 3600], 40));
  });
  return all.concat(street(8, '', '', [e + 200, n + 60], [e + 500, n + 700], 4));
}
const TOWN = town(0, 0), FEW = TOWN.filter(r => r.box[1] > -400 && r.box[1] < 900 && Math.abs(r.box[0]) < 700);
const LINE = measure([[70, -900], [70, 300], [400, 900], [400, 2600]]);        // a route through it: north, and a bend
const JAMS = [
  { id: 1, level: 2, closed: false, pts: [[70, 200], [70, 300], [235, 600]] },
  { id: 2, level: 5, closed: true, pts: [[-300, 50], [300, 50]] },
  { id: 3, level: 4, closed: false, pts: [[400, 900], [400, 1500]] },
  { id: 4, level: 1, closed: false, pts: [[-240, 0], [-240, 900]] },
];
JAMS.forEach((j) => { j.box = boxOf(j.pts); });
const ALERTS = [];
for (let i = 0; i < 24; i++) {
  ALERTS.push({ id: 'a' + i, kind: KINDS[i % KINDS.length], at2: [Math.sin(i * 2.4) * (90 + i * 45), 120 + i * 70] });
}

// ---- drawing it ----
const at = (e, n, turn) => ({ at: [e, n], sin: Math.sin(turn * RAD), cos: Math.cos(turn * RAD), kmh: 50 });
function scene(more) {
  return Object.assign({
    now: 1000, car: at(70, 0, 0), mode: 'tilt', roads: TOWN, version: 1, jams: [], route: null, target: null, alerts: [],
    chosen: null, smooth: true,
  }, more);
}
const busy = more => scene(Object.assign({
  jams: JAMS, alerts: ALERTS, chosen: 'a3', route: { line: LINE, s: 900 }, target: [400, 1100],
}, more));
// The car in the middle of nowhere, and what `more` adds.
const alone = more => scene(Object.assign({ roads: [], car: at(0, 0, 0) }, more));
function draw(map, s, area, k) {
  const cv = stubCanvas(), cam = new Camera().set(s && s.mode, k || 0.9, area || FULL).place(s && s.car), text = cv.text;
  let alpha = 1;
  cv.faint = [];                                         // the texts that were drawn while they came or went
  cv.alpha = (a) => { assert.ok(a >= 0 && a <= 1); alpha = a; return cv; };
  cv.text = function (str) { if (alpha < 1) cv.faint.push(str); return text.apply(cv, arguments); };
  const hits = map.draw(cv, area || FULL, s, cam);
  assert.strictEqual(alpha, 1, 'the canvas is left as it was');
  return { cv, cam, hits };
}
const once = (s, area, k) => draw(new MapView(), s, area, k);

// What a drawing call covers: x0, y0, x1, y1.
function cover(call) {
  const n = call.slice(1), h = call[0] === 'line' ? n[4] / 2 : 0;
  const round = (xs, ys) => [Math.min(...xs) - h, Math.min(...ys) - h, Math.max(...xs) + h, Math.max(...ys) + h];
  if (call[0] === 'line') return round([n[0], n[2]], [n[1], n[3]]);
  if (call[0] === 'quad') return round([n[0], n[2], n[4], n[6]], [n[1], n[3], n[5], n[7]]);
  if (call[0] === 'circle') return [n[0] - n[2], n[1] - n[2], n[0] + n[2], n[1] + n[2]];
  if (call[0] === 'arc') return [n[0] - n[3], n[1] - n[3], n[0] + n[3], n[1] + n[3]];
  if (call[0] === 'text') return [n[0], n[1] - n[2] * 0.75, n[0], n[1]];
  return [n[0], n[1], n[0] + n[2], n[1] + n[3]];
}
function inside(cv, area, where) {
  const x1 = area.x + area.w + 0.6, y1 = area.y + area.h + 0.6;
  cv.calls.forEach((call) => {
    const b = cover(call), ok = b[0] >= area.x - 0.6 && b[1] >= area.y - 0.6 && b[2] <= x1 && b[3] <= y1;
    assert.ok(ok, where + ': ' + call[0] + ' reaches out of the map: ' + b.map(Math.round).join(' '));
  });
}
// The names and numbers in the picture, with the room their signs take.
function signs(cv) {
  return cv.texts.map((t) => {
    const number = t.opts.font === 'bold', y = t.y - 8;
    const w = Math.max(32, t.text.length * t.size * 0.5 + (number ? 14 : 20)) / 2;
    return { text: t.text, number, box: [t.x - w, y - 15, t.x + w, y + 15], x: t.x, y };
  });
}
const meet = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const around = (x, y, r) => [x - r, y - r, x + r, y + r];
// The lines (or whatever else) of one colour, and the colours of all lines in the order they are drawn.
const inColour = (cv, colour, what) => cv.calls.filter((c, i) => cv.colours[i] === colour && c[0] === (what || 'line'));
const lineColours = cv => cv.colours.filter((c, i) => cv.calls[i][0] === 'line');

// ---- the whole picture ----
test('nothing pokes out of the map, however it is seen', () => {
  AREAS.forEach(area => MODES.forEach(mode => STEPS.forEach(k => [true, false].forEach((smooth) => {
    const map = new MapView(), where = [mode, k, area.h, smooth].join(' ');
    [0, 77, 200].forEach((turn, i) => {
      const car = at(70 + i, i * 15, turn), route = { line: LINE, s: 900 + i * 15 };
      const d = draw(map, busy({ mode, smooth, car, now: 1000 + i * 400, route }), area, k);
      inside(d.cv, area, where);
      d.cv.texts.forEach(t => assert.ok(t.size >= 22, where + ': "' + t.text + '" at ' + t.size));
      assert.ok(d.cv.calls.length > 40, where + ': an empty map');
    });
  }))));
});

test('a dense town stays cheap, and cheaper still where the app draws the pixels itself', () => {
  const roads = town(0, 0, 9);                           // no street in it is straight
  // The app's own drawing pays for the whole box round each line.
  const cost = cv => cv.calls.filter(c => c[0] === 'line').map(cover)
    .reduce((sum, b) => sum + (b[2] - b[0]) * (b[3] - b[1]), 0);
  STEPS.forEach((k) => {
    const map = new MapView(), soft = new MapView();
    const d = draw(map, busy({ roads }), FULL, k), n = draw(soft, busy({ roads, smooth: false }), FULL, k);
    assert.ok(map.pieces > 150 && map.pieces < 6000, k + ': ' + map.pieces + ' pieces');
    assert.ok(d.cv.calls.length < 6000, k + ': ' + d.cv.calls.length + ' calls');
    assert.ok(soft.pieces < 2500, k + ': ' + soft.pieces + ' pieces');
    assert.ok(cost(n.cv) < cost(d.cv) * 0.8, k + ': ' + cost(n.cv) + ' of ' + cost(d.cv));
    assert.ok(inColour(n.cv, C.main).length > 3, 'main roads are there');
    n.cv.calls.filter(c => c[0] === 'line').forEach((c) => {
      assert.ok(Math.min(Math.abs(c[3] - c[1]), Math.abs(c[4] - c[2])) < 45, 'a long line across the picture');
    });
  });
});

test('without a car there is the ground and nothing else', () => {
  MODES.forEach((mode) => {
    const map = new MapView();
    [null, undefined, {}, { at: null }, { at: [NaN, 0] }, { at: [0] }, { at: ['1', '2'] }].forEach((car) => {
      const d = draw(map, busy({ car, mode }));
      assert.deepStrictEqual(d.cv.calls, [['gradientRect', FULL.x, FULL.y, FULL.w, FULL.h]]);
      assert.strictEqual(d.hits.length, 0);
    });
  });
  const map = new MapView();
  assert.ok(draw(map, busy()).hits.length > 3);
  assert.strictEqual(draw(map, busy({ car: null, now: 1033 })).cv.calls.length, 1, 'the car is lost');
  assert.ok(draw(map, busy({ now: 1066 })).hits.length > 3, 'and found again');
  draw(map, busy({ car: null, now: 1100 }));
  const other = scene({ car: at(2070, 0, 0), roads: town(2000, 0), version: 2 }), back = draw(map, other);
  assert.deepStrictEqual(back.cv.calls, once(other).cv.calls, 'found somewhere else');
});

const n = NaN, up = [[0, 0], [0, 99]];
const ODD = {
  scene: [undefined, null, {}, { car: at(0, 0, 0) }],
  roads: [
    undefined, null, {}, 'roads', [],
    [null, undefined, 7, {}, { rank: 6 }, { rank: 6, pts: null }, { rank: 6, pts: [] }, { rank: 6, pts: [[0, 0]] }],
    FEW.concat([{ rank: 99, pts: up }, { rank: n, pts: up }, { rank: 2, pts: [[n, 0], [9, n]] }]),
    [{ rank: 2, name: 'A', pts: [[0, 0], null, [0, 90], [n, n], ['1', '2'], [0, 1e300], [0, 200]] }],
    [{ rank: 2, name: 5, ref: {}, pts: [[0, 0], [0, 500]] }, { rank: 0, name: '', ref: ';;;', pts: [[0, 0], [0, 0]] }],
    [road(3, 'Ring', '', [[0, 90], [90, 90], [90, 0], [0, 0], [0, 90]]), road(3, 'Point', '', [[5, 5], [5, 5]])],
  ],
  version: [undefined, null, n, 'x'], now: [undefined, null, n, -5, 'soon', 1e300], mode: ['sideways', undefined, null],
  car: [
    { at: [0, 0] }, { at: [0, 0], sin: n, cos: n }, { at: [0, 0], sin: 0, cos: 0 }, { at: [0, 0], sin: '0', cos: '1' },
    at(1e6, -1e6, 10), at(1e300, 0, 10),
  ],
  jams: [
    null, 'x', [null, 5, {}, { pts: null }, { pts: [] }],
    [{ pts: [[1, 1]], level: 3 }, { pts: [[n, 1], [1, n]], level: 3 }, { pts: [[0, 0], [0, 0]], closed: true }],
    [{ pts: up, level: 'bad' }, { pts: up, level: -4 }, { pts: up, level: 99 }, { pts: up }],
  ],
  route: [
    {}, 5, { line: null }, { line: {} }, { line: measure([]), s: 0 }, { line: measure([[1, 1]]), s: 0 }, { line: LINE },
    { line: LINE, s: n }, { line: LINE, s: -50 }, { line: LINE, s: 1e9 }, { line: { pts: up, at: [] }, s: 1 },
    { line: measure([[0, 0], [0, 0], [0, 50], [0, 50]]), s: 0 },
    { line: { pts: [null, [0, n], [0, 5]], at: [0, 1, 2] }, s: 0 },
  ],
  target: [[n, 1], [], 'home', [0, -1e6], [1e300, 0]],
  alerts: [
    null, 'x', [null, 3, {}, { at2: null }, { at2: [n, 1] }, { at2: ['1', 2] }],
    KINDS.concat(['__proto__', 'constructor', undefined, null, 5])
      .map((kind, i) => ({ kind, at2: [i * 60 - 400, 200] })),
  ],
  chosen: [undefined, {}, n, 0], smooth: [undefined, null],
};
test('nothing that comes in can stop it', () => {
  AREAS.slice(0, 2).forEach(area => MODES.forEach(mode => [true, false].forEach((smooth) => {
    const same = new MapView();
    Object.keys(ODD).forEach(what => ODD[what].forEach((value, i) => {
      const s = what === 'scene' ? value : busy(Object.assign({ mode, smooth, roads: FEW }, { [what]: value }));
      // by itself, and after all the others
      [new MapView(), same].forEach((map) => {
        for (let turn = 0; turn < 2; turn++) {
          const d = draw(map, s, area);
          inside(d.cv, area, 'odd ' + what + ' ' + i);
          assert.ok(Array.isArray(d.hits));
        }
      });
    }));
    const whole = { x: 0, y: 0, w: 1600, h: 600 };
    [null, [], [null], [{}], [{ x: n, y: 1, w: 5, h: 5 }], [whole]].forEach((keep) => {
      const map = new MapView();
      map.keep = keep;
      const d = draw(map, busy({ mode, smooth, roads: FEW }), area);
      inside(d.cv, area, 'odd cards');
      if (keep && keep[0] === whole) assert.strictEqual(d.cv.texts.length + d.hits.length, 0, 'there is no room at all');
    });
  })));
});

test('the same scene gives the same picture, whatever was drawn before', () => {
  const a = once(busy()).cv, map = new MapView();
  draw(map, scene({ car: at(9000, 9000, 40), roads: town(9000, 9000), version: 8 }));
  const b = draw(map, busy({ now: 1500 })).cv;                       // the car is somewhere else all of a sudden
  assert.deepStrictEqual(b.calls, a.calls);
  assert.deepStrictEqual(b.colours, a.colours);
  assert.deepStrictEqual(b.faint, [], 'names are there at once');
});

// ---- the roads ----
test('a street that the map has cut into many roads is drawn in one go', () => {
  const map = new MapView(), roads = street(3, '', '', [30, -1500], [30, 1500], 60);
  draw(map, scene({ roads, mode: 'north' }));
  assert.ok(map.pieces <= 2, map.pieces + ' pieces from above');
  draw(map, scene({ roads, now: 1033 }));
  assert.ok(map.pieces < 40, map.pieces + ' pieces tilted: they get thinner further off');
});

test('a bend is drawn with few pieces, and none of them leaves it', () => {
  const pts = [];
  for (let i = 0; i <= 200; i++) pts.push([1500 - 1500 * Math.cos(i / 200), 1500 * Math.sin(i / 200) - 300]);
  MODES.forEach((mode) => {
    const map = new MapView(), d = draw(map, alone({ roads: [road(1, '', '', pts)], mode }));
    const lines = inColour(d.cv, C.freeway);
    assert.ok(map.pieces < 80, mode + ': ' + map.pieces + ' pieces for 200');
    pts.forEach((p) => {
      if (!d.cam.to(p[0], p[1]) || d.cam.x < 40 || d.cam.x > 1560 || d.cam.y < 60 || d.cam.y > 540) return;
      const off = Math.min(...lines.map(l => apart(d.cam.x, d.cam.y, l)));
      assert.ok(off < 0.6, mode + ': ' + off + ' px beside the road');
    });
  });
});
// How far a place in the picture is from a line.
function apart(x, y, l) {
  const dx = l[3] - l[1], dy = l[4] - l[2], part = ((x - l[1]) * dx + (y - l[2]) * dy) / (dx * dx + dy * dy || 1);
  const s = Math.max(0, Math.min(1, part));
  return Math.hypot(l[1] + dx * s - x, l[2] + dy * s - y);
}

test('a road that comes from behind the camera reaches the lower edge of the picture', () => {
  [[[0, -9000], [0, 9000]], [[0, 9000], [0, -9000]], [[0, -9000], [0, -30], [500, 400]], [[5000, -9000], [-900, 1000]]]
    .forEach((pts, i) => {
      const cv = once(alone({ roads: [road(1, '', '', pts)] }), FULL, 2.2).cv, lines = inColour(cv, C.freeway);
      const low = Math.max(...lines.map(c => Math.max(c[2], c[4]) + c[5] / 2));
      const strips = inColour(cv, C.freeway, 'quad').map(c => cover(c)[3]);
      if (i < 3) assert.ok(Math.max(low, ...strips) > FULL.y + FULL.h - 2, i + ': it ends at ' + low);
      else assert.ok(lines.length > 0);
    });
});

test('a road along the edge of the picture is cut off there without gaps', () => {
  const edge = -FULL.h / 2 / 0.9, pts = [-900, -500, -100, 300, 900].map((e, i) => [e, edge + (i & 1 ? 2 : -2)]);
  const d = once(alone({ roads: [road(0, '', '', pts)], mode: 'north' }));
  const quads = inColour(d.cv, C.freeway, 'quad').map(cover).sort((a, b) => a[0] - b[0]);
  assert.ok(quads.length >= 4);
  quads.forEach((q, i) => assert.ok(!i || q[0] < quads[i - 1][2] - 1, 'a fine line shows between two pieces'));
});

test('main roads lie over small ones, motorways over all, each with its colour and width', () => {
  const roads = [0, 6, 2, 4].map((rank, i) => road(rank, '', '', [[-300, 10 + i * 30], [300, 10 + i * 30]]));
  const cv = once(alone({ roads })).cv, order = lineColours(cv);
  const last = [C.small, C.street, C.big, C.casing, C.freeway].map(c => order.lastIndexOf(c));
  const wide = [C.small, C.street, C.big, C.freeway, C.casing].map(c => inColour(cv, c)[0][5]);
  last.forEach((v, i) => assert.ok(v >= 0 && (!i || v > last[i - 1]), 'in the wrong order: ' + last.join(' ')));
  wide.forEach((v, i) => assert.ok(!i || v > wide[i - 1], 'too wide or too thin: ' + wide.join(' ')));
});

test('roads are wider close by than far off, and wider zoomed in than zoomed out', () => {
  const roads = street(1, '', '', [0, -200], [0, 3000], 1);
  const widths = k => inColour(once(alone({ roads }), FULL, k).cv, C.freeway).map(c => [Math.max(c[2], c[4]), c[5]])
    .sort((a, b) => a[0] - b[0]).map(l => l[1]);
  const near = widths(2.2), far = widths(0.33);
  near.forEach((w, i) => assert.ok(!i || w >= near[i - 1] - 0.01, 'further down in the picture is wider'));
  assert.ok(near[near.length - 1] > near[0] * 2);
  assert.ok(near[near.length - 1] > far[far.length - 1] * 1.5);
});

test('small streets are left out where they would be a tangle', () => {
  const small = k => inColour(once(scene(), FULL, k).cv, C.small).length;
  assert.ok(small(1.4) > 10);
  assert.strictEqual(small(0.33), 0);
  assert.strictEqual(small(0.2), 0);
});

test('new roads take the place of the old ones bit by bit, and never leave a hole', () => {
  const map = new MapView(), other = street(1, '', '', [70, -500], [70, 3000], 9);
  const pieces = (more) => { draw(map, scene(more)); return map.pieces; };
  const all = pieces({}), few = pieces({ roads: other, version: 2, now: 1066 });
  assert.ok(all > few * 2 && few > 0, 'the first picture is a whole one, and few roads are ready at once');
  // From few to many: the old picture stays until the new one is ready.
  const list = [];
  for (let i = 1; i <= 40; i++) list.push(pieces({ version: 3, now: 1066 + i * 33 }));
  const change = list.indexOf(all);
  assert.ok(change >= 2 && change <= 30, 'it took ' + change + ' pictures');
  list.forEach((v, i) => assert.strictEqual(v, i < change ? few : all, 'picture ' + i));
  // Roads that change with every picture are drawn as well.
  for (let i = 0; i < 6; i++) assert.ok(pieces({ version: 4 + i, now: 3000 + i * 33 }) === all, 'change ' + i);
});

test('another version of the same list means that its roads are others', () => {
  const map = new MapView(), roads = street(1, '', '', [70, -500], [70, 3000], 9);
  const pieces = (version, now) => { draw(map, scene({ roads, version, now })); return map.pieces; };
  const all = pieces(1, 1000);
  roads.length = 0;
  assert.strictEqual(pieces(1, 1033), all, 'nobody said that they changed');
  assert.strictEqual(pieces(2, 1066), 0);
});

// ---- which roads it asks for ----
test('it asks for roads again before it runs out of them, and not all the time', () => {
  [true, false].forEach(smooth => STEPS.forEach((k) => {
    const cam = new Camera(), small = smooth ? Math.min(1500, 2500 * k) : Math.min(420, 600 * k);
    let want = null, asked = 0;
    for (let i = 0; i <= 400; i++) {
      cam.set('tilt', k, FULL).place(at(i * 30, i * 4, 82));
      const next = wanted(want, cam, smooth), gone = Math.hypot(cam.e - next.at[0], cam.n - next.at[1]);
      if (next !== want) asked++;
      want = next;
      assert.ok(gone + cam.reach() <= want.reach, 'the picture shows what was not asked for');
      if (k > 0.36) assert.ok(gone + small <= want.minor, 'a small street is missing');
      else assert.strictEqual(want.minor, 0);
    }
    assert.ok(asked <= 12000 / 200 && asked >= 2, k + ': asked ' + asked + ' times in 12 km');
  }));
});

test('it asks again when the zoom or the way of drawing changes', () => {
  const cam = new Camera().set('tilt', 0.9, FULL).place(at(5, 6, 0)), first = wanted(null, cam, true);
  assert.deepStrictEqual(first.at, [5, 6]);
  assert.strictEqual(wanted(first, cam, true), first);
  assert.ok(wanted(first, cam, false).minor < first.minor);
  assert.notStrictEqual(wanted(first, cam.set('tilt', 0.33, FULL), true), first, 'further out');
  assert.notStrictEqual(wanted(first, cam.set('tilt', 2.2, FULL), true), first, 'much closer: far fewer will do');
  assert.ok(wanted(undefined, cam, true).reach > cam.reach());
  assert.ok(wanted(null, new Camera(), true).reach > 0, 'before the car has a place');
});

// ---- the route and the traffic ----
test('the route begins at the car, and what lies behind it is gone', () => {
  const map = new MapView(), before = JSON.stringify(LINE);
  [900, 1234, 100, 900, 2000].forEach((s, i) => {
    const p = pointAt(LINE, s), car = at(p[0], p[1], 0), now = 1000 + i * 33;
    const d = draw(map, scene({ roads: [], route: { line: LINE, s }, car, now })), lines = inColour(d.cv, C.blue);
    assert.ok(lines.length > 0);
    lines.forEach(l => assert.ok(Math.max(l[2], l[4]) <= d.cam.cy + 1, s + ': there is a part behind the car'));
    const starts = lines.map(l => Math.hypot(l[1] - d.cam.cx, l[2] - d.cam.cy));
    assert.ok(Math.min(...starts) < 0.5, s + ': it does not begin at the car');
    assert.strictEqual(inColour(d.cv, C.blueDark).length, lines.length, 'with a darker edge');
  });
  assert.strictEqual(JSON.stringify(LINE), before, 'the line itself is left alone');
  assert.strictEqual(inColour(once(scene({ roads: [], route: { line: LINE, s: LINE.length } })).cv, C.blue).length, 0);
});

test('traffic lies on the route, the worst on top, and a closed road is dashed', () => {
  const cv = once(busy({ roads: [], alerts: [], target: null })).cv, order = lineColours(cv);
  const up = [C.blue, JAM[1], JAM[2], JAM[4], JAM[5], DASH];
  const first = c => order.indexOf(c), last = c => order.lastIndexOf(c);
  up.forEach((c, i) => assert.ok(first(c) >= 0 && (!i || first(c) > last(up[i - 1])), c + ' is in the wrong place'));
  assert.ok(inColour(cv, DASH).length > 5);
  assert.strictEqual(inColour(once(busy({ jams: JAMS.filter(j => !j.closed) })).cv, DASH).length, 0);
});

test('the dashes stay where they are on the ground while the car drives', () => {
  // Which metres of the road lie under a dash.
  const dashes = (pts, n) => {
    const d = once(alone({ jams: [{ id: 1, level: 5, closed: true, pts }], car: at(0, n, 0) })), out = [];
    inColour(d.cv, DASH).forEach((l) => {
      const a = d.cam.back(l[1], l[2])[1], b = d.cam.back(l[3], l[4])[1];
      for (let i = Math.round(a); i < Math.round(b); i++) out[i] = true;
    });
    return out;
  };
  const same = (a, b, what) => {
    let other = 0, under = 0;
    for (let i = 30; i < 400; i++) { if (a[i]) under++; if (!a[i] !== !b[i]) other++; }
    assert.ok(under > 120 && under < 240, under + ' of 370 m under dashes');
    assert.ok(other < 25, what + ': ' + other + ' m are not the same');
  };
  const whole = dashes([[0, 0], [0, 2000]], 0);
  same(whole, dashes([[0, 0], [0, 2000]], 7), 'the car went on');
  same(whole, dashes([0, 13, 60, 71, 150, 222, 300, 390, 2000].map(n => [0, n]), 0), 'a road of many points');
});

// ---- names ----
test('names and numbers stand clear of each other, of the cards, the icons, the car and motorways', () => {
  const cards = [{ x: 600, y: 100, w: 400, h: 150 }, { x: 40, y: 380, w: 300, h: 180 }];
  let count = 0;
  AREAS.slice(0, 2).forEach(area => MODES.forEach(mode => [2.2, 1.4, 0.9, 0.55].forEach((k, z) => {
    const card = { x: area.x + 14, y: area.y + 14, w: 430, h: 200 };
    const usual = [card, { x: area.x + area.w - 90, y: area.y, w: 90, h: area.h }];
    [0, 30, 118, 255].forEach((turn, i) => {
      const map = new MapView(), where = [mode, k, turn].join(' ') + ': ';
      map.keep = i & 1 ? cards : null;
      const d = draw(map, busy({ mode, car: at(70 + i * 40, i * 90, turn), route: null }), area, k), list = signs(d.cv);
      const clear = (s, box, what) => assert.ok(!meet(s.box, box), where + s.text + ' lies on ' + what);
      list.forEach((a, j) => {
        list.slice(j + 1).forEach((b) => {
          clear(a, b.box, b.text);
          assert.ok(a.text !== b.text || Math.abs(a.x - b.x) > 900, where + a.text + ' is there twice');
        });
        (map.keep || usual).forEach(o => clear(a, [o.x, o.y, o.x + o.w, o.y + o.h], 'a card'));
        d.hits.forEach(h => clear(a, around(h.x, h.y, h.r), 'an icon'));
        clear(a, around(d.cam.cx, d.cam.cy, 38), 'the car');
        const roads = a.number ? [] : inColour(d.cv, C.freeway);
        assert.ok(!roads.some(l => under(l, a.box)), where + a.text + ' lies on a motorway');
      });
      count += list.length;
      if (z < 3 && !(i & 1)) assert.ok(list.length >= 3, where + 'only ' + list.length + ' names');
    });
  })));
  assert.ok(count > 400, count + ' names in all');
});
// Whether the middle of a line runs through a box.
function under(l, b) {
  for (let i = 0; i <= 50; i++) {
    const x = l[1] + (l[3] - l[1]) * i / 50, y = l[2] + (l[4] - l[2]) * i / 50;
    if (x > b[0] && x < b[2] && y > b[1] && y < b[3]) return true;
  }
  return false;
}

test('the software form names main roads only', () => {
  const sign = r => r.name.replace(/^([NW])\w+ (.*) (St|Ave)\w+$/, '$1 $2 $3');
  const main = new Set(TOWN.filter(r => r.rank <= 3).map(sign));
  const list = signs(once(scene({ smooth: false })).cv).filter(s => !s.number);
  assert.ok(list.length > 1 && list.length <= 7);
  list.forEach(s => assert.ok(main.has(s.text), s.text));
});

test('names stay on their streets while the car drives, and do not flicker', () => {
  const map = new MapView(), was = new Map(), gone = new Map(), shown = new Map();
  let flickers = 0, sum = 0;
  for (let i = 0; i < 900; i++) {                                       // 30 seconds at 13.6 m/s
    const now = 1000 + i * 33, d = draw(map, scene({ now, car: at(70, i * 0.45, 0) })), here = new Set();
    signs(d.cv).filter(s => !s.number).forEach((s) => {
      const o = was.get(s.text), g = d.cam.back(s.x, s.y);
      here.add(s.text);
      if (o) assert.ok(Math.hypot(g[0] - o[0], g[1] - o[1]) < 1, s.text + ' has jumped');
      else if (gone.has(s.text) && now - gone.get(s.text) < 2000) flickers++;
      was.set(s.text, g);
      shown.set(s.text, (shown.get(s.text) || 0) + 33);
    });
    was.forEach((g, text) => { if (!here.has(text)) { was.delete(text); gone.set(text, now); } });
    sum += here.size;
  }
  const times = Array.from(shown.values()).sort((a, b) => a - b);
  assert.ok(sum / 900 > 4, 'names at a time: ' + (sum / 900).toFixed(1));
  assert.ok(flickers <= 1, flickers + ' names were gone for a moment');
  assert.ok(times[times.length >> 1] > 4000, 'the middle one shows for ' + times[times.length >> 1] + ' ms');
});

test('a new name fades in, and is there at once in another view', () => {
  const map = new MapView();
  assert.strictEqual(draw(map, scene()).cv.faint.length, 0, 'the first picture');
  let faint = 0;
  for (let i = 1; i < 200; i++) {
    faint += draw(map, scene({ now: 1000 + i * 33, car: at(70, i * 2, 0) })).cv.faint.length;
  }
  assert.ok(faint > 0);
  const cv = draw(map, scene({ now: 9000, car: at(70, 400, 0), mode: 'north' })).cv;
  assert.ok(cv.texts.length > 3 && cv.faint.length === 0);
});

// What stands on the only road there is.
const written = (rank, name, ref) => once(alone({ roads: street(rank, name, ref, [-900, 200], [900, 200], 6) })).cv;
test('streets are named as their signs have it', () => {
  const list = {
    'North Lake Shore Drive': 'N Lake Shore Dr', 'West 63rd Street': 'W 63rd St', 'Main Street Northwest': 'Main St NW',
    'North Avenue': 'North Ave', 'West Street': 'West St', 'East Drive': 'East Dr', 'Court Street': 'Court St',
    'Broadway': 'Broadway', 'Avenue of the Stars': 'Avenue of the Stars',
    'Hauptstra\u00dfe': 'Hauptstrasse', 'Rue de l\u2019\u00c9glise': 'Rue de l\'Eglise',
    'S\u00f8ndre gate': 'Sondre gate',
    '\u0141\u00f3d\u017a Boulevard': 'Lodz Blvd', '\u041d\u0435\u0432\u0441\u043a\u0438\u0439': '', '\u6771\u4eac': '',
    ' ': '', 'A name that is far too long for any sign beside any street': '',
  };
  Object.keys(list).forEach(k => assert.strictEqual(written(3, k, '').texts.map(t => t.text).join(), list[k], k));
});

test('roads have their numbers on shields, two at most', () => {
  const list = {
    'I 90;I 94': '90 94', 'I 90;US 41;IL 1': '90 41', 'I-290': '290', 'IL 64': '64', 'US 41A': '41A', 'I 90; I 90': '90',
    'A 7': 'A 7', 'XX 12': 'XX 12', 'a number that is none': '', '\u00d6 1': '', ';': '',
  };
  Object.keys(list).forEach((k) => {
    assert.strictEqual(written(0, 'Expressway', k).texts.map(t => t.text).join(' '), list[k], k);
  });
  assert.strictEqual(written(6, 'Lane', 'CR 5').texts[0].text, 'Lane', 'a small street has none');
  const blue = ref => written(0, '', ref).colours.indexOf('#2456b0') >= 0;
  assert.ok(blue('I 90') && !blue('US 41') && !blue('IL 64'));
});

// ---- alerts ----
const police = (id, e, n) => ({ id, kind: 'police', at2: [e, n] });
const names = hits => hits.map(h => h.id).sort();
test('an alert stands over its place, and says where it can be pressed', () => {
  const only = (e, n) => once(alone({ alerts: [police('x', e, n)] })), d = only(120, 300), h = d.hits[0];
  assert.deepStrictEqual(names(d.hits), ['x']);
  assert.ok(d.cam.to(120, 300));
  assert.ok(Math.abs(h.x - d.cam.x) < 0.01 && h.y < d.cam.y && d.cam.y - h.y < h.r * 1.5, 'its point is on the place');
  assert.ok(h.r >= 12 && h.r <= 30);
  assert.ok(only(120, 900).hits[0].r < h.r, 'smaller further off');
  assert.strictEqual(only(0, -4000).hits.length, 0, 'behind the camera');
  assert.strictEqual(only(9000, 300).hits.length, 0, 'beside the picture');
});

test('the chosen alert is bigger, marked and on top', () => {
  const alerts = [police(1, 0, 300), { id: 2, kind: 'other', at2: [4, 302] }, { id: 3, kind: 'jam', at2: [-300, 200] }];
  const plain = once(alone({ alerts })), d = once(alone({ alerts, chosen: 2 })), last = d.hits[d.hits.length - 1];
  assert.deepStrictEqual(names(plain.hits), [1, 3], 'the more important one of two');
  assert.deepStrictEqual(names(d.hits), [2, 3], 'the chosen one stays');
  assert.strictEqual(last.id, 2);
  assert.ok(last.r > plain.hits.filter(h => h.id === 1)[0].r * 1.2);
  assert.ok(inColour(d.cv, C.blue, 'circle').length > inColour(plain.cv, C.blue, 'circle').length, 'it has a ring');
  assert.strictEqual(once(alone({ alerts, chosen: 99 })).hits.length, 2, 'one that is not there any more');
});

test('of alerts on one spot the most important shows, and never twice the same', () => {
  const urgent = ['police', 'accident', 'closed', 'camera'];
  // (those are a little further off than the others)
  const heap = KINDS.map((kind, i) => ({ id: kind, kind, at2: [i % 3, urgent.indexOf(kind) < 0 ? 300 : 306] }));
  const top = once(alone({ alerts: heap })).hits;
  assert.strictEqual(top.length, 1);
  assert.ok(urgent.indexOf(top[0].id) >= 0, top[0].id);
  assert.strictEqual(once(alone({ alerts: [police('x', 0, 300), police('x', 200, 300)] })).hits.length, 1);
  const pairs = ALERTS.concat(ALERTS.map((a, i) => ({ id: 'b' + i, kind: a.kind, at2: [a.at2[0] + 5, a.at2[1]] })));
  const many = once(alone({ alerts: pairs })).hits;
  assert.ok(many.length > 6);
  many.forEach((a, i) => {
    many.slice(i + 1).forEach((b) => {
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > (a.r + b.r) * 0.75, a.id + ' lies on ' + b.id);
      assert.ok(a.y <= b.y + 15, 'the nearest is drawn last');
    });
  });
});

test('a report for the other side of the road is drawn as one, can be pressed, and gives way to one for the driver', () => {
  const theirs = o => Object.assign(police('t', 0, 300), { other: true }, o), own = once(alone({ alerts: [police('t', 0, 300)] })), d = once(alone({ alerts: [theirs()] }));
  assert.deepStrictEqual(names(d.hits), ['t']);
  assert.deepStrictEqual([d.hits[0].x, d.hits[0].y], [own.hits[0].x, own.hits[0].y]);
  assert.ok(inColour(d.cv, require(path.join(app, 'look')).KIND.police.bg, 'circle').length < inColour(own.cv, require(path.join(app, 'look')).KIND.police.bg, 'circle').length, 'dimmed');
  // On one spot the driver's own stays, also a less important one; the more important of two others does.
  const spot = (a, b) => names(once(alone({ alerts: [a, b] })).hits);
  assert.deepStrictEqual(spot(theirs(), Object.assign(police('own', 4, 296), { other: false })), ['own']);
  assert.deepStrictEqual(spot(theirs(), Object.assign(police('own', 4, 296), { kind: 'hazard' })), ['own']);
  assert.deepStrictEqual(names(once(alone({ alerts: [theirs(), police('own', 4, 296)], chosen: 't' })).hits), ['t'], 'the chosen one stays');
});

test('an alert under a card is not pressed, and the answer is the same list each time', () => {
  const map = new MapView(), alerts = [police('x', 0, 300)], hits = draw(map, alone({ alerts })).hits;
  const h = Object.assign({}, hits[0]);
  assert.strictEqual(hits.length, 1);
  map.keep = [{ x: h.x - 40, y: h.y - 40, w: 80, h: 80 }];
  const d = draw(map, alone({ alerts, now: 1033 }));
  assert.strictEqual(d.hits, hits);
  assert.strictEqual(hits.length, 0);
  map.keep = null;
  draw(map, alone({ alerts, now: 1066 }));
  assert.strictEqual(hits.length, 1);
});

test('alerts come and go softly, and follow a new list', () => {
  const map = new MapView(), a = police(1, 0, 300), b = police(2, 250, 300), both = [a, b], sizes = [];
  const hits = (alerts, now) => draw(map, alone({ alerts, now })).hits, full = hits([a], 1000)[0].r;
  for (let i = 1; i <= 10; i++) sizes.push(hits(both, 1000 + i * 33).filter(h => h.id === 2).map(h => h.r)[0]);
  assert.ok(sizes[0] < sizes[4] && sizes[9] > full * 0.9, 'it grows: ' + sizes.join(' '));
  const moved = hits([police(1, -250, 300)], 1400);
  assert.strictEqual(moved.length, 1);
  assert.ok(moved[0].x < 700, 'it stands where the new list has it');
  assert.strictEqual(hits([], 1433).length, 0);
});

// ---- the destination and the car ----
test('the destination has its flag, clear of the alerts', () => {
  const flags = d => inColour(d.cv, FLAG, 'circle').length, only = target => flags(once(alone({ target })));
  const d = once(alone({ alerts: [police(1, 2, 300), police(2, 400, 300)], target: [0, 300] }));
  assert.ok(flags(d) > 0);
  assert.deepStrictEqual(names(d.hits), [2]);
  assert.strictEqual(only(null), 0);
  assert.strictEqual(only([0, -5000]), 0, 'behind');
  assert.strictEqual(only([50000, 300]), 0, 'beside the picture');
});

test('the car stands at its place: an arrow, or a dot while nobody knows where it is heading', () => {
  MODES.forEach((mode) => {
    const arrow = once(alone({ mode, car: at(500, 500, 30) })), dot = once(alone({ mode, car: { at: [500, 500] } }));
    [arrow, dot].forEach((d) => {
      const own = d.cv.calls.filter(c => c[0] !== 'gradientRect').map(cover), most = around(d.cam.cx, d.cam.cy, 43);
      assert.ok(own.length > 2);
      own.forEach(b => assert.ok(b[0] >= most[0] && b[1] >= most[1] && b[2] <= most[2] && b[3] <= most[3]));
    });
    assert.ok(arrow.cv.calls.some(c => c[0] === 'quad') && !dot.cv.calls.some(c => c[0] === 'quad'));
  });
});
