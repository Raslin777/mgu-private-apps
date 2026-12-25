'use strict';
// The page for the API key: typing, saving, correcting and removing it, by pressing what the page shows. The keys in
// here are made up.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { KeyPage } = require('../apps/live_gps/keypage');
const { PARKED } = require('../apps/live_gps/keyboard');
const { stubCanvas } = require('../tools/stub-canvas.cjs');

const RECORD = path.join(__dirname, '..', '.cache', 'idrive-kit', 'kit', 'runtime', 'record.js');
const skip = !fs.existsSync(RECORD) && 'the app kit is not here (tools/build.py fetches it)';

const AREAS = [{ x: 11, y: 25, w: 1577, h: 545 }, { x: 0, y: 38, w: 1600, h: 482 }, { x: 12, y: 38, w: 1576, h: 482 }];
const KEY = 'ak_EXAMPLE0123oOIl1xyzQ-7mNvW9_dE4Rt5';
const STAYS = 'The key is no longer used, but its file could not be removed.';
const LONG = 'ak_EXAMPLE0123456789abcdefghijKLMNOPQRSTuvwxyz0123456789_-ABCDEFghij';

const info = more => Object.assign({ has: false, masked: '', typing: true, state: 'none', text: '', use: { month: 0, today: 0, limit: 10000 }, gap: 60,
  waze: { state: 'nokey', age: null, wait: null } }, more);
const saved = more => info(Object.assign({ has: true, masked: '····' + KEY.slice(-4), state: 'works', use: { month: 1284, today: 96, limit: 10000 }, waze: { state: 'ok', age: 125, wait: 20 } }, more));

// The page with what is told to it and what it asks for.
class Bench {
  constructor(state) {
    this.now = 1000;
    this.page = new KeyPage({ now: () => this.now });
    this.state = state || info();
    this.did = [];
    this.answer = '';           // what save and remove say
    this.act = {
      save: (t) => { this.did.push(['save', t]); return this.answer; },
      test: () => { this.did.push(['test']); },
      remove: () => { this.did.push(['remove']); return this.answer; },
    };
  }
  look(area, own) {
    const cv = stubCanvas(own), text = cv.text;
    cv.seen = [];
    cv.text = (str, x, y, size, c, o) => { cv.seen.push({ str, x, y, size, c, o: o || {} }); return text(str, x, y, size, c, o); };
    this.page.draw(cv, area || AREAS[0], this.state, this.act);
    return cv;
  }
  names() { return this.look().targets.map(t => t.key); }
  press(...names) {
    names.forEach((name) => {
      const t = this.look().targets.filter(q => q.key === name)[0];
      assert.ok(t, 'nothing to press is named ' + name + ' among ' + this.names().join(' '));
      t.run();
    });
  }
  type(str) {
    const keys = this.page.board.keys;
    str.split('').forEach((c) => {
      const big = /[A-Z]/.test(c);
      if (/[a-z]/i.test(c) && big !== this.page.board.capitals) this.press('capitals');
      this.press(keys.filter(k => k.ch && k.ch.toLowerCase() === c.toLowerCase())[0].name);
    });
  }
  says(str) { return this.look().seen.some(t => t.str.indexOf(str) >= 0); }
  // The characters in the field, as they stand there.
  field() { return this.look().seen.filter(t => t.size === 40 && t.str.length === 1 && t.y < 200); }
  // A finger at a place of the picture, or on character n of those that show. The kit gives a new object for each.
  touch(x, y) { this.page.finger = () => this.down; this.down = { x, y }; this.press('field'); return this.page.board.at; }
  on(n) { const f = this.field()[n]; return this.touch(f.x, f.y - 14); }
}

test('a key is typed and saved, exactly as typed', () => {
  const b = new Bench();
  assert.ok(b.says('Type the API key from your account at app.openwebninja.com'));
  assert.ok(b.says('Capitals matter') && b.says('The map works without a key too'));
  b.type(KEY);
  assert.ok(b.says('37 characters'));
  assert.deepStrictEqual(b.did, []);
  b.press('main');
  assert.deepStrictEqual(b.did, [['save', KEY]]);
});

test('what is typed stands in groups of four on two lines, digits and capitals in colours of their own', () => {
  const b = new Bench();
  b.type(KEY);
  const f = b.field();
  assert.strictEqual(f.map(t => t.str).join(''), KEY);
  const lines = Array.from(new Set(f.map(t => t.y)));
  assert.strictEqual(lines.length, 2);
  const first = f.filter(t => t.y === lines[0]);
  assert.strictEqual(first.length, 32);
  const steps = first.slice(1).map((t, i) => t.x - first[i].x), step = steps[0];
  steps.forEach((s, i) => assert.ok(i % 4 === 3 ? s > step * 1.7 : s === step, 'after character ' + (i + 1) + ': ' + s));
  const colour = ch => f.filter(t => t.str === ch)[0].c;
  assert.strictEqual(new Set(['0', 'O', 'o'].map(colour)).size, 3);
  assert.strictEqual(new Set(['1', 'l', 'I'].map(colour)).size, 3);
  ['small', 'CAPITAL', 'digit'].forEach(s => assert.ok(b.says(s), 'the colours are explained'));
});

test('of a very long key the end shows', () => {
  const b = new Bench();
  LONG.split('').forEach(c => b.page.board.type(c));
  assert.strictEqual(b.field().map(t => t.str).join(''), LONG.slice(32));
  assert.ok(b.says('…') && b.says('68 characters'));
});

test('a touch on a character: it is marked, delete takes it off and a new one goes in there', () => {
  const b = new Bench();
  b.type('ak_EXAMPLX0123');
  assert.ok(b.says('Compare it with your account. Touch a character to correct it.'));
  assert.strictEqual(b.on(9), 10);      // the X that should be an E
  assert.ok(b.says('Delete takes off the marked character. A new one goes in there.'));
  const f = b.field()[9], marks = b.look().calls.filter(c => c[0] === 'roundRect' && c[3] < 60 && c[1] < f.x && c[1] + c[3] > f.x && c[2] < f.y - 14 && c[2] + c[4] > f.y - 14);
  assert.strictEqual(marks.length, 1, 'the mark is round that character');
  b.press('back');
  b.type('E');
  assert.strictEqual(b.page.board.text, 'ak_EXAMPLE0123');
  b.type('_');
  assert.strictEqual(b.page.board.text, 'ak_EXAMPLE_0123', 'the next one goes in behind it');
  b.press('back');
  // On the last one it is as before: typing goes on at the end.
  assert.strictEqual(b.on(13), null);
  assert.ok(!b.says('Delete takes off'));
  b.type('4');
  b.press('main');
  assert.deepStrictEqual(b.did, [['save', 'ak_EXAMPLE01234']]);
});

test('wherever in the field the finger comes down, the nearest character is meant', () => {
  const b = new Bench();
  b.type(KEY);
  const f = b.field(), field = b.look().targets.filter(t => t.key === 'field')[0], low = field.y + field.h - 5;
  [[field.y + 5, 0, 32], [low, 32, KEY.length]].forEach(([y, from, to]) => {
    for (let x = field.x + 1; x < field.x + field.w; x += 3) {
      const line = f.slice(from, to).map((t, i) => ({ at: from + i + 1, off: Math.abs(t.x - x) })).sort((p, q) => p.off - q.off);
      const got = b.touch(x, y), at = got === null ? KEY.length : got;
      if (x < f[from].x - 17) assert.strictEqual(at, from, 'left of the first: before it');
      else if (!line[1] || line[1].off - line[0].off > 1) assert.strictEqual(at, line[0].at, x + ' ' + y);
    }
  });
  // of a very long key too, whose first line does not show
  const long = new Bench();
  LONG.split('').forEach(c => long.page.board.type(c));
  assert.strictEqual(long.on(0), 33);
  assert.strictEqual(long.field()[0].str, LONG[32], 'the lines stay where they are');
  long.press('back', 'back');
  assert.strictEqual(long.page.board.text, LONG.slice(0, 31) + LONG.slice(33));
  assert.strictEqual(long.field()[0].str, LONG[0], 'and move with the place that is typed at');
  assert.strictEqual(long.on(40), 41);
  assert.ok(long.says('…'));
});

test('the controller has no finger: each press goes back by a group of four, and round to the end', () => {
  const b = new Bench(), seen = [];
  b.type(KEY);                          // 37 characters
  for (let i = 0; i < 11; i++) { b.press('field'); seen.push(b.page.board.at); }
  assert.deepStrictEqual(seen, [36, 32, 28, 24, 20, 16, 12, 8, 4, null, 36]);
  // nor does a finger count that came down before, there or elsewhere on the page
  assert.strictEqual(b.on(20), 21);
  b.press('field');
  assert.strictEqual(b.page.board.at, 20);
  assert.strictEqual(b.touch(700, 400), 16);
  // it goes there on a hidden key too, and shows none of it
  b.press('show', 'field');
  assert.deepStrictEqual([b.page.board.at, b.field().length], [12, 0]);
});

test('hidden, no character of it is drawn', () => {
  const b = new Bench();
  b.type('Zz9');
  b.press('show');
  assert.strictEqual(b.field().length, 0);
  assert.ok(b.says('Show') && !b.says('CAPITAL') && b.says('3 characters'));
  b.press('show');
  assert.strictEqual(b.field().length, 3);
});

test('too short a key cannot be saved', () => {
  const b = new Bench();
  b.type('ak_1234');
  b.press('main');
  assert.deepStrictEqual(b.did, []);
  b.type('5');
  b.press('main');
  assert.deepStrictEqual(b.did, [['save', 'ak_12345']]);
});

test('a key that was not saved: why, until something is changed, and all of it still there', () => {
  const b = new Bench();
  b.type(KEY);
  b.answer = 'There is no room left on the head unit.';
  b.press('main');
  assert.ok(b.says(b.answer));
  assert.strictEqual(b.page.board.text, KEY);
  b.press('back');
  assert.ok(!b.says(b.answer));
});

test('while the car moves nothing is typed and nothing is lost', () => {
  const b = new Bench();
  b.type('ak_EX');
  b.state = info({ typing: false });
  assert.deepStrictEqual(b.names(), ['show']);
  assert.ok(b.says(PARKED) && b.says('What you typed is kept.'));
  assert.ok(/For a passenger it can be allowed in Settings\./.test(b.look().seen.map(t => t.str).join(' ')));
  assert.strictEqual(b.field().length, 5);
  b.state = info();
  b.type('AMPLE');
  assert.strictEqual(b.page.board.text, 'ak_EXAMPLE');
});

test('the page of a saved key says how it stands', () => {
  const b = new Bench(saved());
  ['The key works', 'The last reports came 2 min ago.', '1,284', 'of 10,000', '96', '60 s'].forEach(s => assert.ok(b.says(s), s));
  assert.strictEqual(b.look().seen.filter(t => t.size === 40 && t.str.length === 1).map(t => t.str).join(''), KEY.slice(-4));
  assert.ok(b.says('gets your key and the area around the car with each request') && b.says('and your exact place only while'));
  [['saved', 'The key is saved'], ['testing', 'Trying the key'], ['failed', 'The key could not be tried']].forEach(([state, title]) => {
    b.state = saved({ state, text: 'Because of something.' });
    assert.ok(b.says(title) && b.says('Because of something.'), state);
  });
  // What is to be done about a refused one says the page itself.
  b.state = saved({ state: 'refused', text: 'Because of something.' });
  const all = b.look().seen.map(t => t.str).join(' ');
  assert.ok(/The key was refused/.test(all) && /Check it character by character, and that your plan is active\./.test(all) && !/Because of something/.test(all));
  b.state = saved({ use: { month: 5, today: 5, limit: 0 }, gap: 300 });
  assert.ok(b.says('no limit set') && b.says('5 min'));
});

test('the bar goes with the requests, and changes its colour near the limit', () => {
  const b = new Bench(), bar = (month) => {
    b.state = saved({ use: { month, today: 0, limit: 10000 } });
    const cv = b.look(), i = cv.calls.map(c => c[0] === 'roundRect' && c[4] === 16 && c[5] === 8), all = cv.calls.map((c, n) => ({ w: c[3], c: cv.colours[n] })).filter((c, n) => i[n]);
    return { part: all.length > 1 ? all[1].w / all[0].w : 0, colour: all.length > 1 ? all[1].c : '' };
  };
  assert.strictEqual(bar(0).part, 0);
  assert.ok(Math.abs(bar(5000).part - 0.5) < 0.01);
  assert.strictEqual(bar(25000).part, 1);
  assert.strictEqual(new Set([5000, 8000, 10000].map(n => bar(n).colour)).size, 3);
});

test('test asks once, not while an answer is awaited', () => {
  const b = new Bench(saved());
  b.press('main');
  b.state = saved({ state: 'testing' });
  b.press('main');
  assert.deepStrictEqual(b.did, [['test']]);
});

test('remove wants a second press, soon and with nothing in between', () => {
  const b = new Bench(saved());
  b.press('remove');
  assert.ok(b.says('Press again'));
  b.now += 5001;
  assert.ok(!b.says('Press again'));
  b.press('remove', 'main', 'remove');
  assert.deepStrictEqual(b.did, [['test']]);
  b.press('remove');
  assert.deepStrictEqual(b.did, [['test'], ['remove']]);
});

test('a key that was not wholly removed: the page says so until something is typed', () => {
  const b = new Bench(saved());
  b.answer = STAYS;
  b.press('remove', 'remove');
  b.state = info();
  assert.ok(b.says(STAYS));
  b.type('a');
  assert.ok(!b.says(STAYS) && b.says('Type the API key'));
  // One that is gone leaves nothing to say, whatever remove gives back.
  [undefined, null, '', 3].forEach((v) => {
    const c = new Bench(saved());
    c.answer = v;
    c.press('remove', 'remove');
    c.state = info();
    assert.ok(c.says('Type the API key'));
  });
});

test('a new key while the old one stands: cancel keeps the old, save takes the new', () => {
  const b = new Bench(saved());
  b.press('side');
  assert.ok(b.says('Type the new API key') && b.says('Cancel'));
  b.type('zz_zz');
  b.press('side');
  assert.ok(b.says('The key works'));
  assert.strictEqual(b.page.board.text, '');
  b.press('side');
  b.type('zz_NEW_KEY_9');
  b.press('main');
  assert.deepStrictEqual(b.did, [['save', 'zz_NEW_KEY_9']]);
  b.state = saved({ state: 'testing' });
  assert.ok(b.says('Trying the key'));
});

test('driving off while a new key is typed: the page of the old one, and the typed one waits', () => {
  const b = new Bench(saved());
  b.press('side');
  b.type('zz_zz');
  b.state = saved({ typing: false });
  assert.ok(b.says('The key works') && b.says('Typing works while the car is parked. What you typed is kept.'));
  b.press('side');
  assert.ok(b.says('The key works'), 'it cannot be changed now');
  b.state = saved();
  assert.ok(b.says('Type the new API key'));
  assert.strictEqual(b.page.board.text, 'zz_zz');
});

test('a refused key can be corrected without typing it all again', () => {
  const b = new Bench();
  b.type(KEY);
  b.press('main');
  b.state = saved({ state: 'testing' });
  b.look();
  b.state = saved({ state: 'refused' });
  assert.ok(b.says('Correct it'));
  b.press('side');
  assert.strictEqual(b.page.board.text, KEY);
  b.press('back');
  b.type('6');
  b.press('main');
  assert.deepStrictEqual(b.did[1], ['save', KEY.slice(0, -1) + '6']);
  b.state = saved({ state: 'works' });
  b.look();
  assert.strictEqual(b.page.board.text, '', 'it works: nothing of it stays');
  // Refused later, with nothing typed in this drive: from the beginning.
  b.state = saved({ state: 'refused' });
  assert.ok(b.says('Change') && !b.says('Correct it'));
});

test('clearDraft forgets what was typed and goes back to the page of the key', () => {
  const b = new Bench(saved());
  b.press('side');
  b.type('zz_Zz');
  b.page.clearDraft();
  assert.strictEqual(b.page.board.text, '');
  assert.strictEqual(b.page.board.capitals, false);
  assert.ok(b.says('The key works'));
  const empty = new Bench();
  empty.type('ak_1');
  empty.page.clearDraft();
  assert.strictEqual(empty.field().length, 0);
});

test('what is typed is in no name, no log and no translation', () => {
  const said = [], keep = {}, loud = ['log', 'info', 'warn', 'error', 'debug'];
  loud.forEach((k) => { keep[k] = console[k]; console[k] = (...a) => said.push(a.join(' ')); });
  const names = [], texts = [];
  try {
    const b = new Bench(), note = () => { const cv = b.look(); cv.targets.forEach(t => names.push(t.key)); cv.seen.forEach(t => texts.push(t)); };
    note();
    KEY.split('').forEach((c) => { b.type(c); note(); });
    b.answer = 'No.'; b.press('main'); note();
    b.answer = ''; b.press('main');
    ['testing', 'refused', 'works'].forEach((state) => { b.state = saved({ state }); note(); });
  } finally { loud.forEach((k) => { console[k] = keep[k]; }); }
  assert.deepStrictEqual(said, []);
  const known = /^(k[0-3]\.(\d|10)|back|clear|capitals|main|side|show|field|remove)$/;
  names.forEach(n => assert.ok(known.test(n), n));
  // The kit keeps what it translates. Literal text goes past that.
  texts.forEach(t => assert.strictEqual(t.o.literal, true, t.str));
});

// ---- every state, in every form of the picture ----
const TYPED = b => KEY.split('').forEach(c => b.page.board.type(c));
const STATES = {
  'nothing typed': [info()],
  'typed': [info(), TYPED],
  'long': [info(), b => LONG.split('').forEach(c => b.page.board.type(c))],
  'long, at its start': [info(), (b) => { LONG.split('').forEach(c => b.page.board.type(c)); b.page.board.at = 7; }],
  'to be corrected': [info(), (b) => { TYPED(b); b.page.board.at = 12; }],
  'before the first': [info(), (b) => { TYPED(b); b.page.board.at = 0; }],
  'hidden': [info(), (b) => { TYPED(b); b.press('show'); }],
  'not saved': [info(), (b) => { TYPED(b); b.answer = 'The key was not saved. There is no room left on the head unit.'; b.press('main'); }],
  'not wholly removed': [info(), (b) => { const s = b.state; b.state = saved(); b.answer = STAYS; b.press('remove', 'remove'); b.state = s; }],
  'locked': [info({ typing: false }), TYPED],
  'locked, nothing typed': [info({ typing: false })],
  'saved': [saved({ state: 'saved', use: { month: 0, today: 0, limit: 0 } })],
  'testing': [saved({ state: 'testing' })],
  'works': [saved()],
  'works, much used': [saved({ use: { month: 199999, today: 2880, limit: 200000 }, gap: 600, waze: { state: 'ok', age: 90000 } })],
  'refused': [saved({ state: 'refused', text: 'OpenWeb Ninja does not accept this API key. Check that it was typed right and that the plan is active, then try it once more.' })],
  'failed': [saved({ state: 'failed', text: 'OpenWeb Ninja asks for a pause. Try again in 59 minutes.' }), b => b.press('remove')],
  'driving': [saved({ typing: false })],
  'a new key': [saved(), (b) => { b.press('side'); TYPED(b); }],
  'odd': [{ has: true, typing: true, state: 'other', gap: 60 }],
};
function each(what) {
  Object.keys(STATES).forEach(name => AREAS.forEach((area, form) => {
    const b = new Bench(STATES[name][0]);
    if (STATES[name][1]) STATES[name][1](b);
    what(b, area, form === 0, name + ', form ' + form);
  }));
}

test('everything to press is big enough, apart, and inside the margins', () => {
  each((b, area, own, where) => {
    const list = b.look(area, own).targets;
    assert.ok(list.length, where);
    list.forEach((t, i) => {
      assert.ok(t.w >= 64 && t.h >= 56, where + ' ' + t.key + ': ' + t.w + ' x ' + t.h);
      assert.ok(t.x >= area.x + 24 && t.y >= area.y + 24 && t.x + t.w <= area.x + area.w - 24 && t.y + t.h <= area.y + area.h - 24, where + ' ' + t.key);
      list.slice(i + 1).forEach((o) => {
        const across = Math.max(t.x, o.x) - Math.min(t.x + t.w, o.x + o.w), down = Math.max(t.y, o.y) - Math.min(t.y + t.h, o.y + o.h);
        assert.ok(Math.max(across, down) >= 8, where + ': ' + t.key + ' and ' + o.key);
      });
    });
  });
});

test('with the real letters no text covers another or leaves the page, and none is small', { skip }, () => {
  const { Recorder } = require(RECORD);
  each((b, area, own, where) => {
    const r = new Recorder(1600, 520), boxes = [], text = r.text;
    r.own = own;
    r.text = function (str, x, y, size, c, o) {
      const w = r.textWidth(str, size, o), a = (o && o.align) || 'left', left = a === 'center' ? x - w / 2 : a === 'right' ? x - w : x;
      assert.ok(size >= 22, where + ': "' + str + '" at ' + size);
      if (w) boxes.push({ str, x0: left, x1: left + w, y0: y - size * 0.7, y1: y });
      return text.call(this, str, x, y, size, c, o);
    };
    b.page.draw(r, area, b.state, b.act);
    // What is sent, to the end of the sentence.
    if (b.state.has && b.state.typing && !b.page.editing) assert.ok(boxes.some(p => /^OpenWeb Ninja gets .* only while a destination is set\.$/.test(p.str)), where);
    if (/^not wholly/.test(where)) assert.ok(boxes.some(p => p.str === STAYS), where);
    boxes.forEach((p, i) => {
      assert.ok(p.x0 >= area.x + 14 && p.x1 <= area.x + area.w - 23 && p.y0 >= area.y + 22 && p.y1 <= area.y + area.h - 22, where + ': "' + p.str + '" leaves the page');
      boxes.slice(i + 1).forEach(q => assert.ok(p.x1 <= q.x0 + 1 || q.x1 <= p.x0 + 1 || p.y1 <= q.y0 || q.y1 <= p.y0, where + ': "' + p.str + '" and "' + q.str + '"'));
    });
  });
});

test('move and press reach everything there is', () => {
  const STEPS = [[0, -1], [0, 1], [1, 0], [-1, 0]];
  each((b, area, own, where) => {
    if (own) return;
    const all = b.look(area, false).targets, c = b.page.cursor, first = c.key, seen = {}, open = [first];
    assert.ok(all.some(t => t.key === first), where + ': it stands on something from the start');
    seen[first] = true;
    while (open.length) {
      const from = open.pop();
      STEPS.forEach(([dx, dy]) => {
        c.key = from; c.at = all.filter(t => t.key === from)[0];
        b.page.move(dx, dy);
        if (!seen[c.key]) { seen[c.key] = true; open.push(c.key); }
      });
    }
    all.forEach(t => assert.ok(seen[t.key], where + ': ' + t.key));
  });
});

test('press runs what the cursor stands on', () => {
  const b = new Bench(saved());
  b.look(AREAS[1], false);
  assert.strictEqual(b.page.cursor.key, 'main');
  assert.strictEqual(b.page.press(), true);
  assert.deepStrictEqual(b.did, [['test']]);
  b.page.move(1, 0);
  b.page.press();
  assert.ok(b.look(AREAS[1], false).seen.some(t => /new API key/.test(t.str)));
  assert.strictEqual(b.page.cursor.key, 'k1.0', 'on the page with the keys it starts on the first letter');
  b.page.press();
  assert.strictEqual(b.page.board.text, 'q');
});
