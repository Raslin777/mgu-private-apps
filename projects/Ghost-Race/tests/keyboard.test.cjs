'use strict';
// The keys: what each of them types, that they stay where they are, and that every one can be reached and hit.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { Keyboard, Cursor, Sure, ink, wrap, part, notice, PARKED, GAP } = require('../apps/ghost_race/keyboard');
const { stubCanvas } = require('../tools/stub-canvas.cjs');

const DISPLAY = path.join(__dirname, '..', '.cache', 'idrive-kit', 'kit', 'runtime', 'display.js');
const skip = !fs.existsSync(DISPLAY) && 'the app kit is not here (tools/build.py fetches it)';

// Where the two pages put the keys, in the three forms the picture can have.
const PLACES = {
  key: [{ x: 35, y: 207, w: 1529, h: 339 }, { x: 24, y: 220, w: 1552, h: 276 }, { x: 36, y: 220, w: 1528, h: 276 }],
  place: [{ x: 35, y: 127, w: 902, h: 419 }, { x: 24, y: 140, w: 916, h: 356 }, { x: 36, y: 140, w: 902, h: 356 }],
};
const KEY = 'ak_EXAMPLE0123oOIl1xyzQ-7mNvW9.dE4Rt5';
const run = () => {};
const keys = more => Object.assign({ main: { label: 'Save', run } }, more);

function drawn(board, area, o, own) {
  const cv = stubCanvas(own);
  board.draw(cv, area, o || keys());
  return cv;
}
// Presses the key of that name in a new picture, as the kit does.
function press(board, name, o) {
  const t = drawn(board, PLACES[board.kind][0], o).targets.filter(q => q.key === name)[0];
  assert.ok(t, 'a key ' + name);
  return t.run();
}
// Types a text by the letters that the picture shows on the keys, switching to capitals and back where it must.
function typeBySight(board, str) {
  str.split('').forEach((ch) => {
    if (ch === ' ') { press(board, 'space'); return; }
    const find = () => {
      const cv = drawn(board, PLACES[board.kind][0]), on = cv.texts.filter(t => t.text === ch)[0];
      return on && cv.targets.filter(t => on.x > t.x && on.x < t.x + t.w && on.y > t.y && on.y < t.y + t.h)[0];
    };
    let t = find();
    if (!t) { press(board, 'capitals'); t = find(); }
    assert.ok(t, 'a key that shows ' + ch);
    t.run();
  });
}

test('a whole key with both cases is typed by pressing what the keys show', () => {
  const board = new Keyboard('key');
  typeBySight(board, KEY);
  assert.strictEqual(board.text, KEY);
});

test('every letter, digit and sign of a key is there once, small and capital', () => {
  const board = new Keyboard('key'), shown = () => drawn(board, PLACES.key[0]).texts.map(t => t.text).filter(s => s.length === 1).sort().join('');
  const signs = '-._', digits = '0123456789', small = 'abcdefghijklmnopqrstuvwxyz';
  const sorted = s => s.split('').sort().join('');
  assert.strictEqual(shown(), sorted(signs + digits + small));
  press(board, 'capitals');
  assert.strictEqual(shown(), sorted(signs + digits + small.toUpperCase()));
});

test('capitals stay on until pressed again, and no key changes its name or place', () => {
  const board = new Keyboard('key'), places = () => drawn(board, PLACES.key[0]).targets.map(t => [t.key, t.x, t.y, t.w, t.h]);
  const before = places();
  press(board, 'k1.0'); press(board, 'capitals');
  assert.deepStrictEqual(places(), before);
  press(board, 'k1.0'); press(board, 'k1.1'); press(board, 'k0.0');
  press(board, 'capitals');
  press(board, 'k1.0');
  assert.strictEqual(board.text, 'qQW1q');
  assert.deepStrictEqual(places(), before);
});

test('names say where a key is and never what was typed', () => {
  const board = new Keyboard('key'), names = () => drawn(board, PLACES.key[0]).targets.map(t => t.key), before = names();
  typeBySight(board, KEY);
  assert.deepStrictEqual(names(), before);
  before.forEach(n => assert.ok(/^(k[0-3]\.(\d|10)|back|clear|capitals|main)$/.test(n), n));
});

test('delete takes the last one off, and does nothing where there is none', () => {
  const board = new Keyboard('key');
  press(board, 'back');
  assert.strictEqual(board.text, '');
  typeBySight(board, 'aB_');
  press(board, 'back');
  assert.strictEqual(board.text, 'aB');
});

test('typing can go on in the middle: delete takes off the one before that place, a letter goes in there', () => {
  let n = 0;
  const board = new Keyboard('key', { changed: () => { n++; } }), at = () => [board.text, board.at];
  typeBySight(board, 'abXdef');
  board.at = 3;                         // behind the X
  press(board, 'back');
  assert.deepStrictEqual(at(), ['abdef', 2]);
  typeBySight(board, 'c');
  assert.deepStrictEqual(at(), ['abcdef', 3]);
  typeBySight(board, '1_Z');
  assert.deepStrictEqual(at(), ['abc1_Zdef', 6]);
  assert.strictEqual(n, 11, 'the page hears of each');
  // before the first one
  board.at = 0;
  press(board, 'back');
  assert.deepStrictEqual(at(), ['abc1_Zdef', 0]);
  typeBySight(board, 'q');
  assert.deepStrictEqual(at(), ['qabc1_Zdef', 1]);
  // before the last one, and there until it is told otherwise
  board.at = 9;
  typeBySight(board, '7');
  assert.deepStrictEqual(at(), ['qabc1_Zde7f', 10]);
  // emptied: at the end again
  press(board, 'clear'); press(board, 'clear');
  assert.deepStrictEqual(at(), ['', null]);
  typeBySight(board, 'ab');
  board.at = 1;
  board.reset();
  typeBySight(board, 'cd');
  assert.deepStrictEqual(at(), ['cd', null]);
  // full is full in the middle too
  for (let i = 0; i < 300; i++) board.type('x');
  board.at = 5;
  board.type('y');
  assert.deepStrictEqual([board.text.length, board.text.indexOf('y'), board.at], [200, -1, 5]);
});

test('clearing a key wants a second press within five seconds', () => {
  let now = 5000;
  const board = new Keyboard('key', { now: () => now }), says = str => drawn(board, PLACES.key[0]).texts.some(t => t.text === str);
  board.text = KEY;
  press(board, 'clear');
  assert.strictEqual(board.text, KEY);
  assert.ok(says('Press again') && !says('Clear'));
  now += 5001;
  assert.ok(says('Clear'));
  press(board, 'clear');
  assert.strictEqual(board.text, KEY, 'too late: that was a first press again');
  press(board, 'k0.0');
  press(board, 'clear');
  assert.strictEqual(board.text, KEY + '1', 'another key in between: again a first press');
  now += 4000;
  press(board, 'clear');
  assert.strictEqual(board.text, '');
  press(board, 'clear');
  assert.ok(says('Clear'), 'nothing to ask for where nothing is typed');
});

test('a clock that is set back does not leave a button waiting', () => {
  let now = 1e6;
  const sure = new Sure(() => now), did = [];
  sure.press('a', () => did.push('a'));
  assert.ok(sure.waits('a') && !sure.waits('b'));
  now -= 60000;
  assert.ok(!sure.waits('a'));
  sure.press('a', () => did.push('a'));
  sure.press('b', () => did.push('b'));
  sure.press('a', () => did.push('a'));
  assert.deepStrictEqual(did, []);
  assert.strictEqual(sure.press('a', () => 'done'), 'done');
  assert.ok(!sure.waits('a'));
});

test('a place is written as places are', () => {
  const said = (str) => { const b = new Keyboard('place'); str.split('').forEach(c => b.type(c)); return b.text; };
  assert.strictEqual(said('LAKE SHORE DR'), 'Lake Shore Dr');
  assert.strictEqual(said('  NAVY   PIER'), 'Navy Pier');
  assert.strictEqual(said('O\'HARE'), 'O\'Hare');
  assert.strictEqual(said('MACY\'S'), 'Macy\'s');
  assert.strictEqual(said('233 S WACKER DR'), '233 S Wacker Dr');
  assert.strictEqual(said('PARK-VIEW'), 'Park-View');
  const board = new Keyboard('place');
  typeBySight(board, 'NAVY PIER 2');
  assert.strictEqual(board.text, 'Navy Pier 2');
  press(board, 'clear');
  assert.strictEqual(board.text, '', 'one press clears a place');
});

test('there is an end to what can be typed', () => {
  [['key', 200], ['place', 80]].forEach(([kind, most]) => {
    const board = new Keyboard(kind);
    for (let i = 0; i < most + 20; i++) press(board, 'k1.0');
    assert.strictEqual(board.text.length, most);
  });
  assert.throws(() => new Keyboard('other'), /no such keyboard/);
});

test('changed is called for each change and for nothing else', () => {
  let n = 0;
  const board = new Keyboard('key', { changed: () => { n++; } });
  press(board, 'back'); press(board, 'capitals'); press(board, 'main');
  assert.strictEqual(n, 0);
  press(board, 'k1.0'); press(board, 'back');
  assert.strictEqual(n, 2);
});

test('locked: no keys, a sentence why, and the text stays', () => {
  const board = new Keyboard('key');
  typeBySight(board, 'aB1');
  const late = drawn(board, PLACES.key[0]).targets, cv = drawn(board, PLACES.key[0], { off: true, note: 'What you typed is kept.' });
  assert.strictEqual(cv.targets.length, 0);
  assert.ok(cv.texts.some(t => t.text === PARKED) && cv.texts.some(t => t.text === 'What you typed is kept.'));
  late.forEach(t => t.run());           // a press on the picture before
  assert.strictEqual(board.text, 'aB1');
  assert.strictEqual(board.press(), false);
  assert.ok(drawn(board, PLACES.key[0]).targets.length > 40);
});

test('the page\'s own keys run only when they are on, and can be stood on all the same', () => {
  const did = [], board = new Keyboard('key'), o = off => ({ main: { label: 'Save', run: () => did.push('main'), off }, side: { label: 'Cancel', run: () => did.push('side') } });
  press(board, 'main', o(true));
  assert.deepStrictEqual(did, []);
  press(board, 'main', o(false)); press(board, 'side', o(true));
  assert.deepStrictEqual(did, ['main', 'side']);
  assert.ok(!drawn(board, PLACES.key[0]).targets.some(t => t.key === 'side'), 'without one there is no place for it');
});

test('every key is big enough, apart from the others, and inside', () => {
  ['key', 'place'].forEach(kind => PLACES[kind].forEach((area, form) => [null, { label: 'Cancel', run }].forEach((side) => {
    const list = drawn(new Keyboard(kind), area, keys({ side })).targets, where = kind + ' ' + form;
    list.forEach((t, i) => {
      assert.ok(t.w >= 80 && t.h >= 60, where + ' ' + t.key + ': ' + t.w + ' x ' + t.h);
      assert.ok(t.x >= area.x && t.y >= area.y && t.x + t.w <= area.x + area.w && t.y + t.h <= area.y + area.h, where + ' ' + t.key);
      list.slice(i + 1).forEach((o) => {
        const across = Math.max(t.x, o.x) - Math.min(t.x + t.w, o.x + o.w), down = Math.max(t.y, o.y) - Math.min(t.y + t.h, o.y + o.h);
        assert.ok(Math.max(across, down) >= GAP, where + ': ' + t.key + ' and ' + o.key);
      });
    });
    // They fill their room to its edges.
    assert.strictEqual(Math.min.apply(null, list.map(t => t.x)), area.x);
    assert.strictEqual(Math.max.apply(null, list.map(t => t.x + t.w)), area.x + area.w);
    assert.strictEqual(Math.max.apply(null, list.map(t => t.y + t.h)), area.y + area.h);
  })));
});

test('the knob goes through the keys as one reads', () => {
  ['key', 'place'].forEach((kind) => {
    const board = new Keyboard(kind), order = drawn(board, PLACES[kind][0], keys({ side: { label: 'Cancel', run } })).targets.map(t => t.key);
    const read = board.keys.slice().sort((a, b) => a.row - b.row || a.col - b.col).map(k => k.name).filter(n => kind === 'key' || n !== 'side');
    assert.deepStrictEqual(order, read);
  });
});

// From every place to every other: next(from, dir) says where a step leads.
function connected(names, next) {
  names.forEach((from) => {
    const seen = {}, open = [from];
    seen[from] = true;
    while (open.length) {
      const at = open.pop();
      ['N', 'S', 'E', 'W'].forEach((dir) => { const to = next(at, dir); if (to && !seen[to]) { seen[to] = true; open.push(to); } });
    }
    names.forEach(n => assert.ok(seen[n], 'from ' + from + ' to ' + n));
  });
}

test('the controller comes from every key to every other by pushing', { skip }, () => {
  const { Display } = require(DISPLAY);
  ['key', 'place'].forEach(kind => PLACES[kind].forEach(area => [null, { label: 'Cancel', run }].forEach((side) => {
    const ring = drawn(new Keyboard(kind), area, keys({ side })).targets.map(t => ({ k: t.key, tgt: t }));
    const unit = { focusKey: null, _ring: () => ring, _rectOf: p => p.tgt };
    connected(ring.map(p => p.k), (from, dir) => { unit.focusKey = from; const to = Display.prototype._toward.call(unit, dir, 0); return to && to.k; });
  })));
});

test('the keyboard\'s own cursor comes from every key to every other, and round the edges', () => {
  const STEP = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };
  ['key', 'place'].forEach(kind => PLACES[kind].forEach((area) => {
    const board = new Keyboard(kind), all = drawn(board, area, keys({ side: { label: 'Cancel', run } }), false).targets;
    const stand = (name) => { board.cursor.key = name; board.cursor.at = all.filter(t => t.key === name)[0]; };
    connected(all.map(t => t.key), (from, dir) => { stand(from); board.move(STEP[dir][0], STEP[dir][1]); return board.cursor.key; });
    stand('k1.0');
    assert.strictEqual(board.move(-1, 0), true);
    assert.strictEqual(board.cursor.key, kind === 'key' ? 'clear' : 'k1.9', 'left of the first one is the last one of the row');
    assert.strictEqual(board.move(1, 0), true);
    assert.strictEqual(board.cursor.key, 'k1.0');
  }));
});

test('without a finger a whole key is typed with the cursor alone', () => {
  const board = new Keyboard('key'), o = keys(), look = () => drawn(board, PLACES.key[1], o, false);
  look();
  assert.strictEqual(board.cursor.key, 'k1.0', 'it starts on the first letter');
  // Row by row, then along the row: always there within a few steps.
  const go = (name) => {
    const to = look().targets.filter(t => t.key === name)[0], mid = t => [t.x + t.w / 2, t.y + t.h / 2];
    for (let i = 0; i < 20 && board.cursor.key !== name; i++) {
      const at = mid(board.cursor.at), want = mid(to);
      if (Math.abs(want[1] - at[1]) > 40) board.move(0, want[1] > at[1] ? 1 : -1); else board.move(want[0] > at[0] ? 1 : -1, 0);
      look();
    }
    assert.strictEqual(board.cursor.key, name);
  };
  let capitals = false;
  KEY.split('').forEach((c) => {
    const key = board.keys.filter(k => k.ch && k.ch.toLowerCase() === c.toLowerCase())[0], big = /[A-Z]/.test(c);
    if (/[a-z]/i.test(c) && big !== capitals) { go('capitals'); assert.ok(board.press()); capitals = big; }
    go(key.name);
    assert.ok(board.press());
  });
  assert.strictEqual(board.text, KEY);
});

test('the cursor shows only where the head unit marks nothing itself', () => {
  const rings = own => drawn(new Keyboard('key'), PLACES.key[0], keys(), own).calls.filter(c => c[0] === 'strokeRoundRect' && c[6] === 3).length;
  assert.strictEqual(rings(true), 0);
  assert.strictEqual(rings(false), 1);
});

test('a cursor whose place is gone goes to the nearest one', () => {
  const c = new Cursor(), cv = stubCanvas(false), target = (key, x, y) => cv.target(x, y, 80, 60, run, key, 12);
  assert.strictEqual(c.move(1, 0), false);
  assert.strictEqual(c.press(), false);
  target('a', 0, 0); target('b', 100, 0); target('c', 500, 0);
  c.follow(cv, 0, 'c');
  assert.strictEqual(c.key, 'c');
  cv.targets.length = 2;
  c.follow(cv, 0, 'a');
  assert.strictEqual(c.key, 'b');
  cv.targets.length = 0;
  c.follow(cv, 0, 'a');
  assert.strictEqual(c.press(), false);
});

test('0 and O, and 1, l and I have three colours', () => {
  assert.strictEqual(new Set(['0', 'O', 'o'].map(ink)).size, 3);
  assert.strictEqual(new Set(['1', 'I', 'l'].map(ink)).size, 3);
  const cv = stubCanvas(), seen = {}, text = cv.text;
  cv.text = (str, x, y, size, c, o) => { seen[str] = c; return text(str, x, y, size, c, o); };
  const board = new Keyboard('key');
  board.draw(cv, PLACES.key[0], keys());
  assert.ok(seen['0'] === ink('0') && seen.l === ink('l') && seen['0'] !== seen.l, 'and so have their keys');
});

test('lines and rows', () => {
  const cv = stubCanvas();
  assert.deepStrictEqual(wrap(cv, null, 20, 100, 2), []);
  assert.deepStrictEqual(wrap(cv, '  one two  three ', 20, 100, 9), ['one two', 'three']);
  assert.deepStrictEqual(wrap(cv, 'one two three four', 20, 70, 2), ['one two', 'three four']);
  [[35, 1529, 12], [140, 356, 5]].forEach(([from, length, n]) => {
    assert.strictEqual(part(from, length, n, 0), from);
    assert.strictEqual(part(from, length, n, n) - GAP, from + length);
  });
  // No single word is left over for the last line of a sentence in the middle of the page.
  notice(cv, { x: 0, y: 0, w: 560, h: 300 }, 'Title', 'The internet connection dropped. Press Search to try again.');
  const lines = cv.texts.filter(t => t.size === 24).map(t => t.text);
  assert.strictEqual(lines.length, 2);
  assert.ok(lines[1].split(' ').length > 2, lines.join(' | '));
});
