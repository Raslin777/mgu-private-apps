'use strict';
// The page for a destination: searching, choosing, the places driven to before, the trip under way. By pressing what
// the page shows. The places are well known ones in Chicago, or invented.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { GoPage } = require('../apps/live_gps/gopage');
const { PARKED } = require('../apps/live_gps/keyboard');
const { stubCanvas } = require('../tools/stub-canvas.cjs');

const KIT = path.join(__dirname, '..', '.cache', 'idrive-kit', 'kit', 'runtime');
const skip = !fs.existsSync(path.join(KIT, 'record.js')) && 'the app kit is not here (tools/build.py fetches it)';

const AREAS = [{ x: 11, y: 25, w: 1577, h: 545 }, { x: 0, y: 38, w: 1600, h: 482 }, { x: 12, y: 38, w: 1576, h: 482 }];
const place = (name, address, metres) => ({ name, address, place: [-87.63, 41.88], metres });
const RECENT = [place('Navy Pier', '600 E Grand Ave, Chicago', 3100), place('Millennium Park', '201 E Randolph St, Chicago', 1900), place('Field Museum', '1400 S DuSable Lake Shore Dr, Chicago', 2700)];
const many = n => Array.from({ length: n }, (_, i) => place('Example Place ' + (i + 1), (i + 1) * 100 + ' W Example St, Chicago', 500 * i));
const go = more => Object.assign({ has: true, typing: true, units: 'mi', state: 'idle', text: '', results: [], recent: RECENT, trip: null }, more);
const trip = more => Object.assign({ name: 'Garfield Park Conservatory', address: '300 N Central Park Ave, Chicago', metres: 7600, seconds: 1080, state: 'on', text: '' }, more);

class Bench {
  constructor(state) {
    this.now = 1000;
    this.page = new GoPage({ now: () => this.now });
    this.state = state || go();
    this.did = [];
    this.act = {};
    ['search', 'go', 'stop', 'forget', 'tab'].forEach((k) => { this.act[k] = (...a) => { this.did.push([k].concat(a)); }; });
  }
  look(area, own) { const cv = stubCanvas(own); this.page.draw(cv, area || AREAS[0], this.state, this.act); return cv; }
  names() { return this.look().targets.map(t => t.key); }
  rows(area, own) { return this.look(area, own).targets.filter(t => /^row/.test(t.key)); }
  press(...names) {
    names.forEach((name) => {
      const t = this.look().targets.filter(q => q.key === name)[0];
      assert.ok(t, 'nothing to press is named ' + name + ' among ' + this.names().join(' '));
      t.run();
    });
  }
  type(str) {
    const keys = this.page.board.keys;
    str.split('').forEach(c => this.press(c === ' ' ? 'space' : keys.filter(k => k.ch.toLowerCase() === c.toLowerCase())[0].name));
  }
  says(str) { return this.look().texts.some(t => t.text.indexOf(str) >= 0); }
  asked() { return this.did.filter(d => d[0] === 'search'); }
}

test('one search is one request, and typing is none', () => {
  const b = new Bench();
  b.type('navy pier');
  assert.deepStrictEqual(b.did, []);
  b.press('main');
  assert.deepStrictEqual(b.did, [['search', 'Navy Pier']]);
  b.state = go({ state: 'asking' });
  assert.ok(b.says('Searching') && b.says('Search for "Navy Pier"'));
  b.press('main');
  b.state = go({ state: 'found', results: RECENT });
  b.press('main');
  assert.strictEqual(b.asked().length, 1, 'neither while it is under way nor for what is there already');
  b.type('s');
  b.press('main');
  assert.deepStrictEqual(b.asked()[1], ['search', 'Navy Piers']);
  b.state = go({ state: 'failed', text: 'No connection.' });
  b.press('main');
  assert.strictEqual(b.asked().length, 3, 'one that failed can be asked again');
});

test('one letter, or only spaces, is no search', () => {
  const b = new Bench();
  b.press('main');
  b.type(' n ');
  b.press('main');
  assert.deepStrictEqual(b.did, []);
});

test('a place found is driven to: the very object that was handed in', () => {
  const b = new Bench(), found = many(4);
  b.type('example');
  b.press('main');
  b.state = go({ state: 'found', results: found });
  assert.ok(b.says('Results for "Example"') && b.says('Example Place 3') && b.says('300 W Example St, Chicago') && b.says('0.6 mi'));
  b.press('row2');
  assert.strictEqual(b.did.pop()[1], found[2]);
  b.state = go({ state: 'found', results: found, trip: trip({ state: 'asking' }) });
  b.look();
  assert.strictEqual(b.page.board.text, 'Example', 'without a route yet, another place can still be taken');
  b.state = go({ state: 'found', results: found, trip: trip({ state: 'failed', text: 'No route came back for this place.' }) });
  assert.ok(b.says('Example Place 1') && b.says('No route came back'));
  b.press('row0');
  b.state = go({ state: 'found', results: found, trip: trip({ name: 'Example Place 1' }) });
  assert.ok(b.says('Recent places') && !b.says('Results for'));
  assert.strictEqual(b.page.board.text, '');
});

test('a trip from before leaves a new search alone', () => {
  const b = new Bench(go({ trip: trip() }));
  b.type('museum');
  b.press('main');
  b.state = go({ trip: trip(), state: 'found', results: RECENT });
  assert.ok(b.says('Results for "Museum"'));
  assert.strictEqual(b.page.board.text, 'Museum');
  // Another place is chosen, and for a moment the old trip is still there: what was found and paid for stays until
  // the new route is.
  b.press('row0');
  assert.ok(b.says('Results for "Museum"'));
  b.state = go({ trip: trip({ name: 'Navy Pier' }), state: 'found', results: RECENT });
  assert.ok(b.says('Recent places'));
});

test('with nothing typed the recent places show, and typing sifts them for nothing', () => {
  const b = new Bench();
  assert.deepStrictEqual(b.rows().map(t => t.key), ['row0', 'row1', 'row2']);
  b.type('mu');
  assert.ok(b.says('Field Museum') && !b.says('Navy Pier'));
  b.press('row0');
  assert.deepStrictEqual(b.did, [['go', RECENT[2]]]);
  b.type('x');
  assert.strictEqual(b.rows().length, 0);
  assert.ok(b.says('Not among the recent places') && b.says('A search is one request.'));
  b.press('clear');
  assert.strictEqual(b.rows().length, 3);
  b.type('randolph');
  assert.ok(b.says('Millennium Park'), 'by the address too');
});

test('back leaves the results for the recent places', () => {
  const b = new Bench();
  b.type('example');
  b.press('main');
  b.state = go({ state: 'found', results: many(3) });
  b.press('head');
  assert.ok(b.says('Navy Pier') && !b.says('Example Place 1') && b.page.board.text === '');
  assert.strictEqual(b.asked().length, 1);
});

test('emptying the field does the same', () => {
  const b = new Bench();
  b.type('ex');
  b.press('main');
  b.state = go({ state: 'found', results: many(3) });
  b.press('back');
  assert.ok(b.says('Example Place 1'), 'the results stay while the text is changed');
  b.press('back');
  assert.ok(b.says('Navy Pier'));
});

test('nothing found and a search that failed are said in plain words', () => {
  const b = new Bench();
  b.type('exmaple');
  b.press('main');
  b.state = go({ state: 'nothing' });
  assert.ok(b.says('Nothing was found') && b.says('Check the spelling'));
  b.state = go({ state: 'failed', text: 'No connection to the server.' });
  assert.ok(b.says('The search did not work') && b.says('No connection to the server.'));
  b.state = go({ state: 'failed', text: '' });
  assert.ok(b.says('Press Search to try again.'));
});

test('forgetting the recent places wants a second press', () => {
  const b = new Bench();
  b.press('head');
  assert.ok(b.says('Press again'));
  b.now += 5001;
  b.press('head');
  assert.deepStrictEqual(b.did, []);
  b.press('head');
  assert.deepStrictEqual(b.did, [['forget']]);
  b.state = go({ recent: [] });
  assert.ok(b.says('No places yet'));
  assert.ok(b.names().indexOf('head') >= 0, 'the controller, which stands there, keeps its place');
  b.press('head', 'head');
  assert.strictEqual(b.did.length, 1);
});

test('while driving: no typing, but places and Stop', () => {
  const b = new Bench();
  b.type('mus');
  b.state = go({ typing: false, trip: trip() });
  const names = b.names();
  assert.deepStrictEqual(names, ['stop', 'head', 'row0', 'row1', 'row2'], 'all the recent places, whatever is typed');
  assert.ok(b.says(PARKED) && b.says('What you typed is kept.') && b.says('Mus'));
  assert.ok(/For a passenger it can be allowed in Settings\./.test(b.look().texts.map(t => t.text).join(' ')));
  b.press('row0', 'stop');
  assert.deepStrictEqual(b.did, [['go', RECENT[0]], ['stop']]);
  b.state = go();
  assert.strictEqual(b.page.board.text, 'Mus');
});

test('the trip under way, in every state', () => {
  const b = new Bench(), at = more => { b.state = go({ trip: trip(Object.assign({ name: 'Garfield Park' }, more)) }); };
  at();
  assert.ok(b.says('Garfield Park') && b.says('300 N Central Park Ave') && b.says('18 min') && b.says('4.7 mi') && b.says('Stop'));
  b.state = go({ units: 'km', trip: trip() });
  assert.ok(b.says('7.6 km'));
  at({ state: 'asking', metres: null, seconds: null });
  assert.ok(b.says('Asking for the route'));
  at({ state: 'asking', metres: null, seconds: null, text: 'One moment.' });
  assert.ok(b.says('One moment.'));
  at({ state: 'off' });
  assert.ok(b.says('Getting a new route'));
  at({ state: 'off', text: 'The request limit is reached.' });
  assert.ok(b.look().texts.map(t => t.text).join(' ').indexOf('Off the route. The request limit is reached.') >= 0);
  at({ state: 'done' });
  assert.ok(b.says('You are there') && b.says('Close') && !b.says('Stop'));
  at({ state: 'failed' });
  assert.ok(b.says('No route') && b.says('Close'));
  b.press('stop');
  assert.deepStrictEqual(b.did, [['stop']]);
  at({ name: '', address: '233 S Wacker Dr' });
  assert.ok(b.says('233 S Wacker Dr'));
});

test('without a key: one sentence, and the way to its page', () => {
  const b = new Bench(go({ has: false }));
  assert.deepStrictEqual(b.names(), ['key']);
  assert.ok(b.says('needs your API key'));
  b.press('key');
  assert.deepStrictEqual(b.did, [['tab', 3]]);
  b.state = go({ has: false, trip: trip() });
  assert.deepStrictEqual(b.names(), ['key', 'stop'], 'a trip can be ended all the same');
});

// ---- the list ----
function searched(results, more) {
  const b = new Bench();
  b.type('example');
  b.press('main');
  b.state = go(Object.assign({ state: 'found', results }, more));
  b.look();
  return b;
}

test('a list that fits does not scroll, and asks the kit for nothing', () => {
  const b = searched(many(5));
  assert.strictEqual(b.look().scroll, undefined);
  assert.strictEqual(b.page.scroll(70), false);
  assert.strictEqual(b.page.scroll(-70), false);
  assert.strictEqual(new GoPage().scroll(70), false, 'nor before the first picture');
});

test('the knob goes on by one place, to the end and back', () => {
  const b = searched(many(9)), first = () => b.rows()[0].key;
  for (let i = 1; i <= 4; i++) { assert.strictEqual(b.page.scroll(70), true); assert.strictEqual(first(), 'row' + i); }
  assert.strictEqual(b.page.scroll(70), false);
  assert.deepStrictEqual(b.rows().map(t => t.key), ['row4', 'row5', 'row6', 'row7', 'row8']);
  assert.strictEqual(b.page.scroll(-210), true);
  assert.strictEqual(first(), 'row1');
  assert.strictEqual(b.page.scroll(-700), true);
  assert.strictEqual(b.page.scroll(-70), false);
  assert.strictEqual(first(), 'row0');
  [NaN, undefined, null, 0].forEach(v => assert.strictEqual(b.page.scroll(v), false));
});

test('a finger takes the list with it, and it comes to rest with whole places', () => {
  const b = searched(many(9)), top = b.rows()[0].y, high = b.rows()[0].h;
  for (let i = 0; i < 4; i++) assert.strictEqual(b.page.scroll(11), true);
  let rows = b.rows();
  assert.deepStrictEqual(rows.map(t => t.key), ['row1', 'row2', 'row3', 'row4'], 'what shows too little of itself cannot be hit');
  assert.ok(rows[0].y > top + 30 && rows[0].y < top + 50);
  b.now += 400;
  rows = b.rows();
  assert.ok(rows.every(t => Math.abs(t.h - high) <= 1) && rows.length === 5 && rows[0].y === top);
  // Part of a place at the edge, enough for a finger: only that part can be pressed.
  b.page.scroll(-20);
  rows = b.rows();
  rows.forEach(t => assert.ok(t.h >= 56 && t.y >= top && t.y + t.h <= 546, t.key));
  assert.deepStrictEqual([rows.length, rows[4].key, rows[4].h < high], [5, 'row5', true]);
  b.press('row5');
  assert.strictEqual(b.did.pop()[1], b.state.results[5]);
});

test('the bar beside the list says where it stands, and the knob comes to it after the places', { skip }, () => {
  const { Display } = require(path.join(KIT, 'display.js'));
  const b = searched(many(20)), cv = b.look(), v = b.page.view;
  const ring = (c) => Display.prototype._ring.call({ _tabList: () => ({ tabs: [], settings: -1 }), pageScroll: c.scroll, onScroll: () => {}, pageTargets: c.targets, buttons: () => [{ id: 'next' }] }).map(p => p.k);
  const order = ring(cv);
  assert.deepStrictEqual(order.slice(-3), ['tgt:row4', 'scroll', 'bar:next']);
  assert.strictEqual(cv.scroll.bar.y, v.y);
  b.page.scroll(7000);
  const bar = b.look().scroll.bar;
  assert.ok(Math.abs(bar.y + bar.h - v.y - v.h) < 0.01 && bar.h >= 48 && bar.x + bar.w <= AREAS[0].x + AREAS[0].w);
});

test('other places, or a shorter list, begin at the top again', () => {
  const b = searched(many(12));
  b.page.scroll(700);
  assert.strictEqual(b.rows()[0].key, 'row7');
  b.state = go({ state: 'found', results: many(6) });
  assert.strictEqual(b.rows()[0].key, 'row1');
  b.press('head');
  assert.strictEqual(b.rows()[0].key, 'row0');
});

test('a press that comes late, for a place that is gone, does nothing', () => {
  const b = searched(many(6)), late = b.rows()[4];
  b.state = go({ state: 'found', results: many(2) });
  b.look();
  late.run();
  assert.strictEqual(b.did.filter(d => d[0] === 'go').length, 0);
});

test('with the buttons of the head unit\'s bar the whole list is gone through, down and up', () => {
  const b = searched(many(12)), look = () => b.look(AREAS[1], false), c = b.page.cursor;
  look();
  for (let i = 0; i < 20 && c.key !== 'row0'; i++) { b.page.move(1, 0); look(); if (/^k|^back|^main/.test(c.key)) continue; if (c.key !== 'row0') b.page.move(0, 1); look(); if (/^row/.test(c.key)) break; }
  while (c.key !== 'row0') { assert.ok(/^row/.test(c.key), c.key); b.page.move(0, -1); look(); }
  for (let i = 1; i < 12; i++) {
    assert.strictEqual(b.page.move(0, 1), true);
    const t = look().targets.filter(q => q.key === c.key)[0];
    assert.ok(t && c.key === 'row' + i, 'it stands on a place that shows: ' + c.key);
  }
  b.page.press();
  assert.strictEqual(b.did.pop()[1], b.state.results[11]);
  // Two presses of a button between two pictures.
  b.page.move(0, -1); b.page.move(0, -1); b.page.move(0, -1); b.page.move(0, -1); b.page.move(0, -1); b.page.move(0, -1);
  b.page.press();
  assert.strictEqual(b.did.pop()[1], b.state.results[5]);
  look();
  for (let i = 4; i >= 0; i--) { b.page.move(0, -1); look(); assert.strictEqual(c.key, 'row' + i); }
  b.page.move(0, -1);
  look();
  assert.strictEqual(c.key, 'head');
});

// ---- every state, in every form of the picture ----
const ODD = [
  place('The Reverend Doctor Martin Luther King Junior Memorial Community Center and Library', 'S Dr. Martin Luther King Jr. Dr and E Pershing Rd, Bronzeville, Chicago, Cook County, Illinois 60653', 162000),
  place('Pilsen Caf\u00e9 Jumping Be\u00e1n', '1439 W 18th St, Chicago', 40), place('Union Station', '', 120), place('', '233 S Wacker Dr, Chicago', 450), place('', '', NaN), { place: [-87.6, 41.8] },
  place('Navy Pier', '600 E Grand Ave, Chicago', null),
];
const LIMIT = 'Your limit of 200,000 requests in 31 days is reached, and no route can be asked for before some of them are older than that.';
const after = text => (b) => { const s = b.state; b.state = go(); text.split('').forEach(c => b.page.board.type(c)); b.press('main'); b.state = s; };
const STATES = {
  'first time': [go({ recent: [] })],
  'recent': [go()],
  'recent, more than fit': [go({ recent: many(8) })],
  'typed': [go(), b => b.type('zz')],
  'typed, first time': [go({ recent: [] }), b => b.type('zz')],
  'long text': [go(), b => 'The Very Long Name Of A Place That Does Not Fit Into The Field Of This Page At All'.split('').forEach(c => b.page.board.type(c))],
  'asking': [go({ state: 'asking' }), after('museum')],
  'found': [go({ state: 'found', results: many(20) }), after('museum')],
  'found odd ones': [go({ state: 'found', results: ODD, units: 'km' }), after('the very long name of a place that is asked for')],
  'nothing': [go({ state: 'nothing' }), after('museum')],
  'failed': [go({ state: 'failed', text: LIMIT }), after('museum')],
  'on a trip': [go({ trip: trip() })],
  'long trip': [go({ recent: many(8), units: 'km', trip: trip({ name: ODD[0].name, address: ODD[0].address, metres: 3456000, seconds: 180000 }) })],
  'trip asked for': [go({ trip: trip({ state: 'asking', metres: null, seconds: null }) })],
  'trip that cannot be asked for': [go({ trip: trip({ state: 'asking', metres: null, seconds: null, text: LIMIT }) })],
  'off the route': [go({ trip: trip({ state: 'off' }) })],
  'there': [go({ trip: trip({ state: 'done' }) })],
  'no route': [go({ trip: trip({ state: 'failed', text: 'No route came back for this place.' }) })],
  'driving': [go({ typing: false })],
  'driving on a trip': [go({ typing: false, recent: many(8), trip: trip() })],
  'driving with a search': [go({ typing: false, state: 'found', results: many(9), trip: trip() }), after('museum')],
  'no key': [go({ has: false })],
  'no key on a trip': [go({ has: false, trip: trip() })],
  'little known': [{ has: true, typing: true, trip: { state: 'on' } }],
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
    list.forEach((t, i) => {
      assert.ok(t.w >= 64 && t.h >= 56, where + ' ' + t.key + ': ' + t.w + ' x ' + t.h);
      assert.ok(t.x >= area.x + 24 && t.y >= area.y + 24 && t.x + t.w <= area.x + area.w - 24 && t.y + t.h <= area.y + area.h - 24, where + ' ' + t.key);
      assert.ok(/^(k[0-3]\.\d|back|clear|space|main|stop|head|key|row\d+)$/.test(t.key), 'a name says nothing about a place: ' + t.key);
      list.slice(i + 1).forEach((o) => {
        const across = Math.max(t.x, o.x) - Math.min(t.x + t.w, o.x + o.w), down = Math.max(t.y, o.y) - Math.min(t.y + t.h, o.y + o.h);
        assert.ok(Math.max(across, down) >= 8, where + ': ' + t.key + ' and ' + o.key);
      });
    });
  });
});

test('the places stand in the same rows as the keys beside them', () => {
  AREAS.forEach((area, form) => [null, trip()].forEach((t) => {
    const b = new Bench(go({ recent: many(8), trip: t })), list = b.look(area, form === 0).targets, one = k => list.filter(q => q.key === k)[0];
    const keys = ['k0.0', 'k1.0', 'k2.0', 'k3.0', 'clear'].slice(t ? 2 : 0);
    keys.forEach((k, i) => assert.deepStrictEqual([one('row' + i).y, one('row' + i).h], [one(k).y, one(k).h]));
    assert.ok(!one('row' + keys.length));
  }));
});

test('with the real letters no text covers another or leaves the page, and none is small', { skip }, () => {
  const { Recorder } = require(path.join(KIT, 'record.js'));
  each((b, area, own, where) => {
    const r = new Recorder(1600, 520), boxes = [], text = r.text;
    r.own = own;
    r.text = function (str, x, y, size, c, o) {
      const w = r.textWidth(str, size, o), a = (o && o.align) || 'left', left = a === 'center' ? x - w / 2 : a === 'right' ? x - w : x;
      assert.ok(size >= 22, where + ': "' + str + '" at ' + size);
      assert.strictEqual(o && o.literal, true, 'the kit keeps what it translates: ' + str);
      assert.ok(/^[\x20-\x7e\u00b0\u00b1\u00b7\u00d7\u2013\u2014\u2026]*$/.test(str), 'the letters are in the font: ' + str);
      if (w) boxes.push({ str, x0: left, x1: left + w, y0: y - size * 0.7, y1: y });
      return text.call(this, str, x, y, size, c, o);
    };
    b.page.draw(r, area, b.state, b.act);
    boxes.forEach((p, i) => {
      assert.ok(p.x0 >= area.x + 23 && p.x1 <= area.x + area.w - 23 && p.y0 >= area.y + 24 && p.y1 <= area.y + area.h - 24, where + ': "' + p.str + '" leaves the page');
      boxes.slice(i + 1).forEach(q => assert.ok(p.x1 <= q.x0 + 1 || q.x1 <= p.x0 + 1 || p.y1 <= q.y0 || q.y1 <= p.y0, where + ': "' + p.str + '" and "' + q.str + '"'));
      // and none runs under something to press beside it
      r.targets.forEach((t) => {
        const over = Math.min(p.x1, t.x + t.w) - Math.max(p.x0, t.x), down = Math.min(p.y1, t.y + t.h) - Math.max(p.y0, t.y), within = p.x0 >= t.x && p.x1 <= t.x + t.w && p.y0 >= t.y && p.y1 <= t.y + t.h;
        assert.ok(within || over <= 0 || down <= 0, where + ': "' + p.str + '" and ' + t.key);
      });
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
        c.key = from; c.at = all.filter(t => t.key === from)[0]; b.page.top = 0;
        b.page.move(dx, dy);
        if (!seen[c.key] && all.some(t => t.key === c.key)) { seen[c.key] = true; open.push(c.key); }
      });
    }
    all.forEach(t => assert.ok(seen[t.key], where + ': ' + t.key));
  });
});

test('the controller comes from everything to everything by pushing', { skip }, () => {
  const { Display } = require(path.join(KIT, 'display.js'));
  each((b, area, own, where) => {
    const ring = b.look(area, own).targets.map(t => ({ k: t.key, tgt: t })), unit = { focusKey: null, _ring: () => ring, _rectOf: p => p.tgt };
    ring.forEach((start) => {
      const seen = {}, open = [start.k];
      seen[start.k] = true;
      while (open.length) {
        const from = open.pop();
        ['N', 'S', 'E', 'W'].forEach((dir) => { unit.focusKey = from; const to = Display.prototype._toward.call(unit, dir, 0); if (to && !seen[to.k]) { seen[to.k] = true; open.push(to.k); } });
      }
      ring.forEach(p => assert.ok(seen[p.k], where + ': from ' + start.k + ' to ' + p.k));
    });
  });
});
