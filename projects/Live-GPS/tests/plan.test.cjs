'use strict';
// When a request may go out: about one a minute, whatever it is for. Driven the way the app drives it, four times a
// second, through hours of a clock that the test sets.
const test = require('node:test');
const assert = require('node:assert');
const { Plan } = require('../apps/live_gps/plan');

const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN, YEAR = 365 * 24 * HOUR;
const NOW = Date.UTC(2026, 5, 1, 12), HOME = [20, 50];
const REFRESH = 5 * MIN;                // how old a route's times get before the app wants new ones
const bad = (why, more) => Object.assign({ why, text: 'x', status: 0, wait: 0, sent: true }, more);

// An app with nothing but its requests. o.answer(kind, n): the error of the n-th request, or nothing for a good answer.
function make(o) {
  const w = { now: NOW, gap: MIN, limit: 0, used: 0, log: [], call: null, press: '', trip: null, why: null,
    answer: null, takes: 500,
    s: { shown: true, key: true, online: true, place: HOME, traffic: true, still: 0 } };
  Object.assign(w, o);
  const usage = { add() { w.used++; }, undo() { w.used--; }, month: () => w.used };
  w.plan = new Plan({ now: () => w.now, gap: () => w.gap, limit: () => w.limit, usage });
  // What the app wants of a route: 'new' until there is one, 'off' when the car has left it, 'old' after five minutes.
  w.need = () => (!w.trip ? '' : !w.trip.has ? 'new' : w.trip.off ? 'off' : w.now - w.trip.at > REFRESH ? 'old' : '');
  w.send = (kind, pressed) => {
    const e = { at: w.now, kind, pressed, need: w.need(), error: null };
    w.plan.sent(kind);
    w.log.push(e);
    e.error = (w.answer && w.answer(kind, w.log.length)) || null;
    if (kind === 'route' && w.trip) w.trip.at = w.now;
    w.call = { e, done: w.now + w.takes };
  };
  w.step = (ms) => {
    w.now += ms || 250;
    if (w.call) {
      if (w.now < w.call.done) return;
      const e = w.call.e;
      w.call = null;
      if (e.kind === 'route' && !e.error && w.trip) { w.trip.has = true; w.trip.off = !!w.trip.lost; }
      w.plan.ended(e.kind, e.error);
      return;
    }
    if (w.press) {
      if (w.plan.hold() > 0) return;
      const kind = w.press;
      w.press = '';
      w.why = w.plan.may(kind);
      if (!w.why) { w.send(kind, true); return; }
    }
    const kind = w.plan.due(Object.assign({}, w.s, { route: w.need() }));
    if (kind) w.send(kind, false);
  };
  // each(done): before each quarter of a second.
  w.run = (ms, each) => {
    const from = w.log.length;
    for (let done = 0; done < ms; done += 250) { if (each) each(done); w.step(); }
    return w.log.slice(from);
  };
  w.kinds = from => w.log.slice(from || 0).map(e => e.kind);
  return w;
}
const gaps = list => list.slice(1).map((e, i) => e.at - list[i].at);
const of = (list, kind) => list.filter(e => e.kind === kind);
const between = (n, low, high, what) => assert.ok(n >= low && n <= high, (what || 'count') + ': ' + n);

// ---- the rule ----

test('an hour of driving: sixty requests, alerts and jams in turn, each a minute after the one before', () => {
  const w = make(), list = w.run(HOUR);
  between(list.length, 59, 61);
  assert.ok(list.every(e => !e.pressed));
  gaps(list).forEach(g => between(g, MIN, MIN + 500, 'gap'));
  list.forEach((e, i) => assert.strictEqual(e.kind, i % 2 ? 'jams' : 'alerts'));
  assert.strictEqual(w.used, list.length);
  assert.ok(list[0].at - NOW <= 250, 'the first goes at once');
});

test('an hour with a route: the same number, and the route\'s new times cost the jams a turn now and then', () => {
  const w = make();
  w.run(5 * MIN);
  w.trip = { has: false, at: 0 };
  w.press = 'route';
  const list = w.run(HOUR), own = list.filter(e => !e.pressed), routes = of(list, 'route');
  assert.ok(list[0].pressed && list[0].kind === 'route' && list[0].at - (NOW + 5 * MIN) <= 3500,
    'the first route goes at once');
  between(own.length, 59, 61);
  gaps(list).forEach(g => between(g, MIN, MIN + 500, 'gap'));
  between(routes.length, 9, 12, 'routes');
  gaps(routes).forEach(g => between(g, REFRESH, REFRESH + 3 * MIN, 'between two routes'));
  // The alerts lose nothing by it: never more than one other request between two of them.
  gaps(of(list, 'alerts')).forEach(g => between(g, 2 * MIN - 500, 2 * MIN + 1000, 'between two alerts'));
  between(of(list, 'jams').length, 18, 22, 'jams');
});

test('a day of driving stays at one a minute', () => {
  const w = make();
  w.trip = { has: false, at: 0 };
  between(w.run(24 * HOUR).length, 24 * 60 - 10, 24 * 60 + 1);
});

test('the gap is a setting', () => {
  [[30 * SEC, 119, 121], [90 * SEC, 39, 41], [10 * MIN, 6, 7]].forEach((c) => {
    const w = make({ gap: c[0] }), list = w.run(HOUR);
    between(list.length, c[1], c[2]);
    gaps(list).forEach(g => assert.ok(g >= c[0]));
  });
  // One that cannot be used is a minute, never none.
  [undefined, null, NaN, 0, -5, 2, 'x', Infinity, {}].forEach(gap => between(make({ gap }).run(HOUR).length, 59, 61,
    String(gap)));
  assert.strictEqual(make({ gap: '60000' }).run(HOUR).length, 60);
  // Changed while the app runs: it holds from the last request on.
  const w = make();
  w.run(10 * SEC);
  w.gap = 5 * MIN;
  assert.strictEqual(w.run(4 * MIN).length, 0);
  w.gap = 30 * SEC;
  assert.strictEqual(w.run(SEC).length, 1);
});

test('without traffic only alerts, one a minute', () => {
  const w = make();
  w.s.traffic = false;
  const list = w.run(HOUR);
  between(list.length, 59, 61);
  assert.ok(list.every(e => e.kind === 'alerts'));
  w.trip = { has: false, at: 0 };
  w.press = 'route';
  const more = w.run(HOUR);
  between(of(more, 'route').length, 9, 12, 'routes');
  between(more.length, 59, 62);
  w.s.traffic = undefined;              // where nothing is said the jams are asked for
  assert.ok(of(w.run(5 * MIN), 'jams').length >= 2);
});

test('nothing goes out while the app is not shown, or has no key, no uplink or no place', () => {
  ['shown', 'key', 'online', 'place'].forEach((what) => {
    const w = make(), was = w.s[what];
    w.run(10 * SEC);
    assert.strictEqual(w.log.length, 1);
    w.s[what] = what === 'place' ? null : false;
    assert.strictEqual(w.run(HOUR).length, 0, what);
    assert.strictEqual(w.plan.wait(), null);
    w.s[what] = was;
    const list = w.run(3 * MIN);
    assert.ok(list[0].at - (NOW + 10 * SEC + HOUR) <= 250, 'the next goes at once: the last was an hour ago');
    assert.strictEqual(list[0].kind, 'alerts', 'the old ones first, though it was the turn of the jams');
    between(list.length, 3, 4);
  });
  assert.strictEqual(new Plan({ now: () => NOW, usage: { add() {}, month: () => 0 } }).due({}), null);
});

test('leaving the app and coming back does not make more requests', () => {
  const w = make(), list = w.run(HOUR, (done) => { w.s.shown = Math.floor(done / (7 * SEC)) % 2 === 0; });
  between(list.length, 50, 61);
  gaps(list).forEach(g => assert.ok(g >= MIN));
});

test('a car that stands: one request in five minutes, and the usual gap when it drives on', () => {
  const w = make();
  w.run(HOUR, () => { w.s.still += 250; });
  const list = w.log, slow = list.filter(e => e.at > NOW + 6 * MIN);
  gaps(slow).forEach(g => between(g, 5 * MIN, 5 * MIN + 500, 'gap'));
  between(list.length, 15, 18);
  const from = w.now;
  w.run(MIN + SEC, () => { w.s.still += 250; });
  w.s.still = 0;
  const on = w.run(3 * MIN);
  assert.ok(on.length >= 2 && on[0].at - from <= 2 * MIN);
  // A longer gap than five minutes stays what it is.
  const long = make({ gap: 10 * MIN });
  long.s.still = HOUR;
  between(long.run(HOUR).length, 6, 7);
});

// ---- whose turn it is ----

test('far from where the last alerts were asked for they come first, but not for ever', () => {
  const w = make();
  w.run(MIN + SEC);
  assert.deepStrictEqual(w.kinds(), ['alerts', 'jams']);
  w.run(MIN);
  assert.deepStrictEqual(w.kinds(), ['alerts', 'jams', 'alerts']);
  w.s.place = [20, 50.05];              // five and a half kilometres on
  w.run(3 * MIN);
  assert.deepStrictEqual(w.kinds(3), ['alerts', 'jams', 'alerts']);
  // Six kilometres a minute: the alerts are always far, and the jams still get a turn in three.
  const fast = make();
  fast.run(30 * MIN, (done) => { fast.s.place = [20, 50 + done / MIN * 0.055]; });
  assert.ok(of(fast.log, 'jams').length >= 9, fast.kinds().join(' '));
  assert.ok(of(fast.log, 'alerts').length >= 18, fast.kinds().join(' '));
  assert.ok(!/alerts alerts alerts/.test(fast.kinds().join(' ')));
});

test('a place that is only said to be there does as well', () => {
  const w = make();
  w.s.place = true;
  between(w.run(HOUR).length, 59, 61);
});

test('a route that is lost again and again does not keep the reports away', () => {
  const w = make();
  w.trip = { has: true, at: NOW, off: true, lost: true };
  const list = w.run(HOUR), text = list.map(e => e.kind).join(' ');
  between(list.length, 59, 61);
  assert.ok(!/route route/.test(text), text);
  between(of(list, 'route').length, 29, 31, 'routes');
  between(of(list, 'alerts').length, 14, 17, 'alerts');
  between(of(list, 'jams').length, 14, 17, 'jams');
});

test('two routes in a row only where the first was for a place just chosen', () => {
  const w = make();
  w.run(10 * SEC);
  w.trip = { has: false, at: 0 };
  w.press = 'route';
  w.run(10 * SEC);
  w.trip.off = w.trip.lost = true;      // the car turns off at once
  const text = w.run(20 * MIN).map(e => e.kind).join(' ');
  assert.ok(/^route (alerts|jams) route/.test(text), text);
  assert.ok(!/route route/.test(text), text);
});

test('a place chosen while no press may go out is asked for at the next turn', () => {
  const w = make();
  w.run(SEC);
  w.trip = { has: false, at: 0 };
  const list = w.run(3 * MIN);
  assert.deepStrictEqual(list.map(e => e.kind), ['route', 'jams', 'alerts']);
});

test('a route that never comes is asked for at every second turn at most', () => {
  const w = make({ answer: kind => (kind === 'route' ? bad('busy') : null) });
  w.trip = { has: false, at: 0 };
  const text = w.run(HOUR).map(e => e.kind).join(' ');
  assert.ok(!/route route route/.test(text), text);
  assert.ok(/alerts/.test(text) && /jams/.test(text), text);
});

test('new times for a route take a turn of the jams, not of the alerts', () => {
  const w = make();
  w.run(MIN + SEC);                     // alerts, jams: the alerts are next
  w.trip = { has: true, at: NOW - HOUR };
  const list = w.run(4 * MIN);
  assert.deepStrictEqual(list.map(e => e.kind), ['alerts', 'route', 'alerts', 'jams']);
});

test('with a long gap a route is always due for new times, and the jams still get a turn', () => {
  const w = make({ gap: 10 * MIN });
  w.trip = { has: true, at: NOW - HOUR };
  const list = w.run(10 * HOUR), text = list.map(e => e.kind).join(' ');
  assert.ok(/alerts jams alerts route alerts jams alerts route/.test(text), text);
});

test('alerts that did not come are asked for again before the jams, once', () => {
  let fails = 0;
  const w = make({ answer: (kind, n) => (kind === 'alerts' && n > 2 && fails++ < 3 ? bad('busy') : null) });
  assert.deepStrictEqual(w.run(20 * MIN).slice(0, 8).map(e => e.kind), ['alerts', 'jams', 'alerts', 'alerts', 'jams',
    'alerts', 'alerts', 'jams']);
});

// ---- what the driver presses for ----

test('a press goes at once, inside the gap, and the next one by itself comes a whole gap later', () => {
  const w = make();
  w.run(20 * SEC);
  w.press = 'search';
  const from = w.now, list = w.run(3 * MIN);
  assert.strictEqual(w.why, '');
  assert.ok(list[0].pressed && list[0].at - from <= 250);
  between(list[1].at - list[0].at, MIN, MIN + 250, 'gap');
  assert.strictEqual(list[1].kind, 'jams', 'the turn is the one it would have been');
});

test('three seconds lie between any two requests', () => {
  const w = make();
  w.run(SEC);
  assert.ok(/moment/.test(w.plan.may('search')));
  between(w.plan.hold(), 1, 3000, 'hold');
  w.press = 'search';
  w.run(5 * SEC);
  assert.strictEqual(w.why, '');
  between(w.log[1].at - w.log[0].at, 3000, 3250, 'gap');
  assert.strictEqual(make().plan.hold(), 0);
});

test('ten presses in ten minutes, no more', () => {
  const w = make();
  w.run(5 * MIN, () => { if (!w.call && !w.press && !w.why) w.press = 'search'; });
  assert.strictEqual(w.log.filter(e => e.pressed).length, 10);
  assert.ok(/^Too many requests at once\. Try again in \d+ min\.$/.test(w.why), w.why);
  // The requests by themselves go on.
  assert.ok(w.run(5 * MIN).length >= 4);
  w.now += 2 * MIN;
  assert.strictEqual(w.plan.may('search'), '');
});

test('while one request is under way no other may go', () => {
  const w = make({ takes: 20 * SEC });
  w.run(10 * SEC);
  assert.ok(/under way/.test(w.plan.may('search')));
  assert.strictEqual(w.plan.due(Object.assign({ route: 'new' }, w.s)), null);
  w.run(15 * SEC);
  assert.strictEqual(w.plan.may('search'), '');
  // Nor when it takes longer than the gap.
  const slow = make({ gap: 30 * SEC });
  slow.run(SEC);
  slow.run(5 * SEC);
  slow.plan.sent('jams');
  slow.now += 40 * SEC;
  assert.strictEqual(slow.plan.due(Object.assign({ route: '' }, slow.s)), null);
  slow.plan.ended('jams', null);
  assert.strictEqual(slow.plan.due(Object.assign({ route: '' }, slow.s)), 'alerts');
});

test('a press that was allowed and not sent does not turn the next request into a pressed one', () => {
  const w = make();
  w.run(10 * SEC);
  assert.strictEqual(w.plan.may('route'), '');
  w.trip = { has: true, at: NOW, off: true, lost: true };
  const text = w.run(10 * MIN).map(e => e.kind).join(' ');
  assert.ok(!/route route/.test(text), text);
  assert.strictEqual(w.plan.presses.length, 0);
});

test('what the driver is told is a short sentence', () => {
  const all = [], say = (w, kind) => all.push(w.plan.may(kind || 'search'));
  const w = make({ takes: 10 * SEC });
  w.run(SEC); say(w);
  w.run(10 * SEC); w.plan.sent('search'); w.plan.ended('search', null); say(w);
  const full = make({ limit: 10000, used: 10000 }); say(full);
  const key = make({ answer: () => bad('key') }); key.run(5 * SEC); say(key);
  const spent = make({ answer: () => bad('limit') }); spent.run(5 * SEC); say(spent);
  assert.strictEqual(new Set(all).size, 5);
  all.forEach(t => assert.ok(/^[A-Z][ -~]{8,75}\.$/.test(t), t));
  assert.ok(/ 10,000 /.test(all[2]) && / 5 min\.$/.test(all[4]), all.join(' '));
});

// ---- the month's limit ----

test('at the limit nothing goes out, pressed or not', () => {
  const w = make({ limit: 25 });
  assert.strictEqual(w.run(2 * HOUR).length, 25);
  assert.strictEqual(w.plan.why, 'limit');
  assert.strictEqual(w.plan.wait(), null);
  ['search', 'route', 'test'].forEach(k => assert.ok(/limit of 25 requests/.test(w.plan.may(k)), k));
  w.used = 24;                          // a day has fallen out of the 31
  assert.strictEqual(w.plan.why, '');
  assert.strictEqual(w.run(10 * MIN).length, 1);
  w.limit = 30;                         // the owner sets a higher one
  assert.strictEqual(w.run(HOUR).length, 5);
});

test('no limit is no limit', () => {
  [0, undefined, null, NaN, -1, 'x'].forEach((limit) => {
    const w = make({ limit, used: 1e6 });
    between(w.run(HOUR).length, 59, 61, String(limit));
    assert.strictEqual(w.plan.why, '');
  });
});

// ---- refusals and failures ----

test('a refused key is tried again after 10, 30, 60 minutes: the seller may have had a fault', () => {
  const w = make({ answer: () => bad('key', { status: 401 }) });
  assert.strictEqual(w.run(10 * MIN).length, 1);
  assert.deepStrictEqual([w.plan.why, w.plan.wait()], ['key', null]);
  assert.ok(/refused/.test(w.plan.may('search')) && /refused/.test(w.plan.may('route')));
  w.run(5 * HOUR - 10 * MIN);
  assert.deepStrictEqual(gaps(w.log).map(g => Math.round(g / MIN)), [10, 30, 60, 60, 60, 60], 'seven requests in five hours');
  gaps(w.log).forEach((g, i) => between(g, [10, 30, 60, 60, 60, 60][i] * MIN, [10, 30, 60, 60, 60, 60][i] * MIN + 2 * SEC, 'gap'));
  assert.ok(w.log.every(e => !e.pressed));
  // It is taken after all: on it goes, one a minute, as if nothing had been.
  w.answer = null;
  const list = w.run(65 * MIN), first = list[0].at;
  assert.strictEqual(w.plan.why, '');
  assert.deepStrictEqual(list.slice(0, 4).map(e => [e.kind, Math.round((e.at - first) / MIN)]), [['alerts', 0], ['jams', 1], ['alerts', 2], ['jams', 3]]);
  // and the next refusal waits ten minutes again
  w.answer = () => bad('key', { status: 403 });
  const again = w.log.length;
  w.run(15 * MIN);
  assert.strictEqual(w.log.length - again, 2);
});

test('or at once where another is typed', () => {
  const w = make({ answer: () => bad('key', { status: 401 }) });
  assert.strictEqual(w.run(9 * MIN).length, 1);
  w.answer = null;
  w.plan.keyChanged();
  assert.strictEqual(w.plan.why, '');
  const list = w.run(3 * MIN);
  assert.deepStrictEqual(list.map(e => e.kind), ['alerts', 'jams', 'alerts']);
});

test('or until the driver has it tested, and the test is good', () => {
  let good = false;
  const w = make({ answer: () => (good ? null : bad('key', { status: 403 })) });
  w.run(5 * MIN);
  w.press = 'test';
  w.run(4 * MIN);
  assert.deepStrictEqual([w.log.length, w.why, w.plan.why], [2, '', 'key'], 'refused once more');
  // (a press that is refused does not make the wait longer)
  assert.strictEqual(w.run(2 * MIN).length, 1);
  assert.strictEqual(Math.round((w.log[2].at - w.log[0].at) / MIN), 10);
  good = true;
  w.press = 'test';
  const list = w.run(3 * MIN);
  // (after two refused questions for alerts it is the jams' turn, and the test itself brings the alerts)
  assert.deepStrictEqual(list.map(e => e.kind), ['test', 'jams', 'alerts']);
  assert.strictEqual(w.plan.why, '');
  // Where the test says that the limit is reached, the key itself was taken.
  const spent = make({ answer: kind => bad(kind === 'test' ? 'limit' : 'key') });
  spent.run(MIN);
  spent.press = 'test';
  spent.run(SEC);
  assert.strictEqual(spent.plan.why, 'limit');
  between(spent.plan.wait(), 4 * MIN, 5 * MIN, 'wait');
});

test('a new key brings the alerts first, whoever\'s turn it was', () => {
  const w = make();
  w.run(10 * SEC);                      // the jams would be next
  w.plan.keyChanged();
  assert.deepStrictEqual(w.run(2 * MIN).map(e => e.kind), ['alerts', 'jams']);
});

test('after 429 and 402 the wait the server names, else 5, 15, 30, 60 minutes', () => {
  const w = make({ answer: () => bad('limit', { status: 429 }) }), list = w.run(6 * HOUR);
  assert.deepStrictEqual(gaps(list).slice(0, 5).map(g => Math.round(g / MIN)), [5, 15, 30, 60, 60]);
  assert.strictEqual(w.plan.why, 'limit');
  between(w.plan.wait(), 1, HOUR, 'wait');
  assert.ok(/pause/.test(w.plan.may('search')) && /pause/.test(w.plan.may('route')));
  assert.strictEqual(w.plan.may('test'), '', 'the key can be tested all the same');
  // A good answer ends it, and the steps begin again.
  let n = 0;
  const once = make({ answer: () => (++n === 1 || n === 2 || n === 4 ? bad('limit') : null) });
  assert.deepStrictEqual(gaps(once.run(HOUR)).slice(0, 4).map(g => Math.round(g / MIN)), [5, 15, 1, 5]);
  // What the server names counts, longer or shorter, but the app's own gap stays.
  [[2 * HOUR, 2 * HOUR], [90 * SEC, 90 * SEC], [SEC, MIN]].forEach((c) => {
    const s = make({ answer: () => bad('limit', { wait: c[0] }) });
    gaps(s.run(5 * HOUR)).forEach(g => between(g, c[1], c[1] + SEC, 'named ' + c[0]));
  });
});

test('after 5xx and network errors 1, 2, 5, 10 minutes', () => {
  ['busy', 'net', 'something new', undefined].forEach((why) => {
    const w = make({ answer: () => bad(why) }), list = w.run(HOUR);
    assert.deepStrictEqual(gaps(list).slice(0, 6).map(g => Math.round(g / MIN)), [1, 2, 5, 10, 10, 10], String(why));
    assert.strictEqual(w.plan.why, why === 'busy' ? 'busy' : 'offline');
    w.answer = null;
    w.run(10 * MIN);
    assert.strictEqual(w.plan.why, '');
    gaps(w.run(10 * MIN)).forEach(g => between(g, MIN, MIN + 500, 'gap'));
  });
  // A server that names a longer wait gets it; a shorter one does not shorten the app's own.
  assert.strictEqual(Math.round(gaps(make({ answer: () => bad('busy', { wait: 20 * MIN }) }).run(HOUR))[0] / MIN), 20);
  assert.strictEqual(Math.round(gaps(make({ answer: () => bad('busy', { wait: SEC }) }).run(HOUR))[1] / MIN), 2);
});

test('presses go out while a failure is waited for, and do not make the wait longer', () => {
  const w = make({ answer: () => bad('net') });
  w.run(4 * MIN);                       // two failures by itself: the wait is five minutes now
  const wait = w.plan.wait(), before = w.log.length;
  assert.ok(wait > MIN);
  for (let i = 0; i < 4; i++) { w.press = 'search'; w.run(4 * SEC); assert.strictEqual(w.why, ''); }
  assert.strictEqual(w.log.length, before + 4);
  between(w.plan.wait(), wait - 17 * SEC, wait, 'wait');
  // One that gets through shows that the rest will too.
  w.answer = null;
  w.press = 'search';
  w.run(5 * SEC);
  between(w.plan.wait(), 50 * SEC, MIN, 'wait');
  assert.strictEqual(w.plan.why, '');
});

test('when the uplink is back a network failure is not waited for any longer', () => {
  const w = make({ answer: () => bad('net', { sent: false }) });
  w.run(30 * MIN);
  assert.ok(w.plan.wait() > MIN);
  w.s.online = false;
  w.run(MIN);
  assert.strictEqual(w.plan.why, 'offline');
  w.s.online = true;
  w.answer = null;
  const from = w.now, list = w.run(MIN);
  assert.ok(list.length === 1 && list[0].at - from <= 250);
  assert.strictEqual(w.plan.why, '');
  // The server's trouble is another matter.
  const busy = make({ answer: () => bad('busy') });
  busy.run(30 * MIN);
  const wait = busy.plan.wait();
  busy.s.online = false; busy.run(SEC); busy.s.online = true;
  assert.strictEqual(busy.run(SEC).length, 0);
  between(busy.plan.wait(), wait - 3 * SEC, wait, 'wait');
});

test('a kind the server does not take rests for ten minutes, the others go on', () => {
  const w = make({ answer: kind => (kind === 'jams' ? bad('request', { status: 400 }) : null) }), list = w.run(HOUR);
  between(list.length, 59, 61);
  gaps(of(list, 'jams')).forEach(g => between(g, 10 * MIN, 12 * MIN, 'jams'));
  between(of(list, 'alerts').length, 53, 56, 'alerts');
  assert.strictEqual(w.plan.why, '');
  const a = make({ answer: kind => (kind === 'alerts' ? bad('request', { status: 422 }) : null) }), other = a.run(HOUR);
  gaps(of(other, 'alerts')).forEach(g => between(g, 10 * MIN, 12 * MIN, 'alerts'));
  between(other.length, 59, 61);
  // A route that cannot be: the reports go on every minute.
  const r = make({ answer: kind => (kind === 'route' ? bad('request', { status: 404 }) : null) });
  r.trip = { has: false, at: 0 };
  const third = r.run(HOUR);
  between(third.length, 59, 61);
  between(of(third, 'route').length, 5, 7, 'routes');
});

test('an answer that cannot be read stops its kind for a while, longer each time', () => {
  const w = make({ answer: kind => (kind === 'jams' ? bad('answer') : null) }), list = w.run(2 * HOUR),
    jams = gaps(of(list, 'jams')).map(g => g / MIN);
  between(list.length, 118, 121);
  assert.ok(jams[0] >= 1 && jams[1] >= 2 && jams[2] >= 5 && jams[3] >= 10 && jams[4] >= 10 && jams[4] <= 12,
    jams.join(' '));
  // A good one in between, and the next pause is the short one again.
  let n = 0;
  const other = make({ answer: kind => (kind === 'jams' && [3, 5, 6].indexOf(++n) < 0 ? bad('answer') : null) }),
    rest = gaps(of(other.run(HOUR), 'jams')).map(g => Math.round(g / MIN));
  assert.deepStrictEqual(rest.slice(0, 9), [2, 3, 2, 2, 2, 2, 2, 3, 6], rest.join(' '));
});

test('when both reports rest the app says so, and goes on after it', () => {
  const w = make({ answer: () => bad('request') }), list = w.run(HOUR);
  assert.strictEqual(w.plan.why, 'busy');
  between(w.plan.wait(), 1, 10 * MIN, 'wait');
  between(list.length, 10, 13);
});

test('another question is let through though the last one was not taken', () => {
  const w = make({ answer: kind => (kind === 'search' ? bad('request') : null) });
  w.run(5 * SEC);
  for (let i = 0; i < 3; i++) { w.press = 'search'; w.run(5 * SEC); assert.strictEqual(w.why, ''); }
  assert.strictEqual(of(w.log, 'search').length, 3);
  // Another place, chosen when no press may go out any more, does not wait out the pause of the one before.
  const r = make({ answer: (kind, n) => (kind === 'route' && n < 4 ? bad('request') : null) });
  r.run(5 * SEC);
  r.trip = { has: false, at: 0 };
  r.press = 'route';
  r.run(5 * SEC);
  while (!r.why) { r.press = 'search'; r.run(4 * SEC); }
  assert.ok(/Too many/.test(r.why));
  r.press = 'route';
  assert.strictEqual(r.run(MIN + SEC).map(e => e.kind)[0], 'route');
});

test('a request that never left is not counted, and the next is not later for it', () => {
  // No connection could be made: a pause, but no request used up.
  const w = make({ answer: () => bad('net', { sent: false }) }), list = w.run(HOUR);
  assert.strictEqual(w.used, 0);
  assert.deepStrictEqual(gaps(list).slice(0, 5).map(g => Math.round(g / MIN)), [1, 2, 5, 10, 10]);
  // The uplink went away between the asking and the sending: asked again soon, but not four times a second.
  let gone = true;
  const o = make({ answer: () => (gone ? bad('offline', { sent: false }) : null) });
  between(o.run(MIN).length, 8, 12);
  gone = false;
  assert.strictEqual(o.run(10 * SEC).length, 1);
  assert.strictEqual(o.used, 1);
  assert.strictEqual(o.log[o.log.length - 1].kind, 'alerts', 'whose turn it was it still is');
  // Pressed ones that never left do not use up the ten.
  const p = make();
  p.run(5 * SEC);
  p.answer = kind => (kind === 'search' ? bad('net', { sent: false }) : null);
  for (let i = 0; i < 20; i++) { p.press = 'search'; p.run(4 * SEC); assert.strictEqual(p.why, '', 'press ' + i); }
  assert.strictEqual(p.used, of(p.log, 'alerts').length + of(p.log, 'jams').length);
  // A counter that cannot take one back is no reason to stop.
  const plain = new Plan({ now: () => NOW, usage: { add() {}, month: () => 0 } });
  plain.due(Object.assign({ route: '' }, w.s)); plain.sent('alerts');
  plain.ended('alerts', bad('net', { sent: false }));
});

test('a request stopped by the app itself is no failure', () => {
  const w = make({ answer: kind => (kind === 'jams' ? bad('stopped') : null) });
  between(w.run(HOUR).length, 59, 61);
  assert.strictEqual(w.plan.why, '');
});

test('a request whose end nobody tells does not hold the others up for ever', () => {
  const w = make();
  w.run(SEC);
  w.plan.sent('jams');
  assert.strictEqual(w.plan.due(Object.assign({ route: '' }, w.s)), null);
  w.now += 2 * MIN + SEC;
  assert.strictEqual(w.plan.due(Object.assign({ route: '' }, w.s)), 'alerts');
  assert.strictEqual(w.plan.may('search'), '');
});

// ---- the clock ----

test('a clock that is set by years makes neither a flood nor a silence', () => {
  [[-6 * YEAR, 'back'], [6 * YEAR, 'on'], [-30 * SEC, 'back a little'], [HOUR, 'on an hour']].forEach((c) => {
    const w = make();
    w.run(10 * MIN + 20 * SEC);
    w.now += c[0];
    const list = w.run(10 * MIN);
    between(list.length, 10, 11, c[1]);
    assert.ok(w.log.length <= 22);
    gaps(list).forEach(g => between(g, MIN, MIN + 500, c[1]));
  });
  // Set back again and again: never more than the gap, and never a storm.
  const w = make();
  w.run(30 * MIN, (done) => { if (done % (10 * SEC) === 0) w.now -= 5 * SEC; });
  between(w.log.length, 28, 31);
  // No time at all: nothing new goes out, and nothing breaks.
  const dead = make();
  dead.run(SEC);
  dead.now = NaN;
  for (let i = 0; i < 100; i++) dead.step();
  assert.strictEqual(dead.log.length, 1);
  assert.ok(dead.plan.wait() > 0);
  dead.now = NOW + 10 * SEC;
  between(dead.run(3 * MIN).length, 2, 3);
});

// ---- what the page shows ----

test('next in 42 seconds', () => {
  const w = make();
  assert.strictEqual(w.plan.wait(), null, 'before anything is known');
  w.run(250);
  assert.strictEqual(w.log.length, 1);
  assert.strictEqual(w.plan.wait(), MIN);
  w.run(18 * SEC);
  assert.strictEqual(w.plan.wait(), 42 * SEC);
  w.s.still = HOUR;
  w.step();
  between(w.plan.wait(), 281 * SEC, 282 * SEC, 'a car that stands');
  w.s.still = 0;
  w.s.online = false;
  w.step();
  assert.deepStrictEqual([w.plan.wait(), w.plan.why], [null, 'offline']);
});

test('what the pages ask for with every picture changes nothing', () => {
  const w = make({ limit: 10000, answer: (kind, n) => (n % 5 ? null : bad('busy')) }),
    still = make({ limit: 10000, answer: (kind, n) => (n % 5 ? null : bad('busy')) });
  w.run(HOUR, () => { w.plan.wait(); assert.ok(typeof w.plan.why === 'string'); w.plan.hold(); });
  still.run(HOUR);
  assert.deepStrictEqual(w.log, still.log);
});

// ---- all of it at once ----

test('whatever happens, the owner\'s rules hold', () => {
  for (let round = 1; round <= 60; round++) {
    let seed = round * 7919, own = 0;    // own: time as the plan can know it, without the jumps back
    const chance = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const pick = list => list[Math.floor(chance() * list.length)], now = [];
    let refused = false, barred = -Infinity, lost = 0;    // barred: until then no request may go out with the same key
    const why = ['key', 'limit', 'busy', 'request', 'net', 'offline', 'nokey', 'answer', 'stopped', 'odd'];
    const w = make({ gap: pick([30, 60, 60, 90, 300]) * SEC, limit: pick([0, 0, 80, 10000]),
      takes: pick([250, 500, 5000, 40000]) });
    w.answer = () => {
      if (chance() < 0.7) return null;
      const y = pick(why);
      return bad(y, { wait: pick([0, 0, 1000, 90000, 7200000]), sent: ['offline', 'nokey'].indexOf(y) < 0
        && chance() < 0.7 });
    };
    const left = [], pressed = [], said = 'round ' + round;
    let rows = 0, first = '';
    const send = w.send;
    w.send = (kind, byHand) => {
      const s = w.s, need = w.need(), before = left[left.length - 1];
      assert.ok(!w.limit || w.used < w.limit, said + ': the limit');
      if (!byHand) {
        assert.ok(s.shown && s.key && s.online && s.place, said + ': not now');
        assert.ok(!refused || own >= barred, said + ': the key was refused');
        assert.ok(kind !== 'route' || need, said + ': a route nobody wants');
        assert.ok(kind !== 'jams' || s.traffic, said + ': jams nobody wants');
        assert.strictEqual(w.plan.wait(), 0, said + ': wait() and due() agree');
        if (before !== undefined) assert.ok(own - before >= Math.max(w.gap, s.still > 5 * MIN ? 5 * MIN : 0),
          said + ': the gap was ' + (own - before));
        if (kind === 'route') assert.ok(rows === 0 || (rows === 1 && first === 'new'), said + ': routes in a row');
      } else assert.ok(!refused || kind === 'test' || own >= barred, said + ': the key was refused');
      if (before !== undefined) assert.ok(own - before >= 3000, said + ': three seconds');
      send(kind, byHand);
      const error = w.call.e.error;
      if (error && error.sent === false) return;
      left.push(own);
      if (byHand) {
        pressed.push(own);
        assert.ok(pressed.filter(p => own - p < 10 * MIN).length <= 10, said + ': ten presses');
      }
      if (kind === 'route') {
        rows++;
        first = byHand ? 'new' : need;
      } else if (kind === 'alerts' || kind === 'jams') rows = 0;
    };
    const ended = w.plan.ended.bind(w.plan);
    w.plan.ended = (kind, error) => {
      if (error && error.why === 'key') { refused = true; if (own >= barred) barred = own + 10 * MIN; }
      else if (!error) { refused = false; barred = -Infinity; } else if (error.why === 'limit') refused = false;
      ended(kind, error);
    };
    for (let i = 0; i < 12000; i++) {
      const c = chance();
      if (c < 0.004) w.s.shown = !w.s.shown; else if (c < 0.006) w.s.online = !w.s.online;
      else if (c < 0.007) w.s.place = w.s.place ? null : HOME;
      else if (c < 0.012 && w.s.place) w.s.place = [20 + chance(), 50 + chance()];
      else if (c < 0.013) w.s.traffic = !w.s.traffic;
      else if (c < 0.016) w.s.still = pick([0, 0, 10 * MIN]);
      else if (c < 0.02) w.press = pick(['search', 'route', 'test']);
      else if (c < 0.022) w.trip = pick([null, { has: false, at: 0 },
        { has: true, at: w.now, off: true, lost: chance() < 0.5 }]);
      else if (c < 0.0225) { w.plan.keyChanged(); refused = false; barred = -Infinity; } else if (c < 0.023) w.s.key = !w.s.key;
      else if (c < 0.0235) {
        const by = pick([-YEAR, -HOUR, HOUR, MIN]);
        w.now += by;
        if (w.call) w.call.done += by;
        if (by > 0) own += by;
      }
      else if (c < 0.0237 && w.call) { w.call = null; lost++; }      // nobody tells how it ended
      const step = pick([250, 250, 250, 1000]);
      own += step;
      w.step(step);
      now.push(w.plan.why);
      const wait = w.plan.wait();
      assert.ok(wait === null || (wait >= 0 && isFinite(wait)), said);
      assert.ok(['', 'key', 'limit', 'busy', 'offline'].indexOf(w.plan.why) >= 0, said);
    }
    // Counted when it goes out: one whose end is not told, or not yet, may never have left.
    between(w.used - left.length, 0, lost + (w.call ? 1 : 0), said + ': counted');
  }
});
