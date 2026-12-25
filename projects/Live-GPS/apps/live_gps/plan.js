'use strict';
// When the next request to the Waze API may go out, and which. The owner's rule: about one a minute, whatever it is for,
// because the seller counts every one. This file decides, waze.js sends, usage.js counts.
//
// By itself the app keeps one gap between any two requests. Alerts and jams take turns, and a route gets a turn when it
// needs one. What the driver presses for may go at once; the next turn is then a whole gap later.
//
// The app calls due() a few times a second and sends what it names: sent(kind), then ended(kind, error) when the answer
// is there. For a press it asks may(kind) first.
const { apart } = require('./geo');

const MIN = 60000;
const GAP = MIN;                        // where the setting says nothing that can be used
const CLOSE = 3000;                     // at least this between any two requests, pressed ones too
const PRESSES = 10, PRESS_MS = 10 * MIN;                // so many pressed requests go out in this time, no more
const STOOD = 5 * MIN, STANDS = 5 * MIN;                // a car that has stood this long: one request in that time
const DOWN = [1 * MIN, 2 * MIN, 5 * MIN, 10 * MIN];     // after 5xx and network errors in a row
const SPENT = [5 * MIN, 15 * MIN, 30 * MIN, 60 * MIN];  // after 402 and 429 in a row, where the server names no time
const BARRED = [10 * MIN, 30 * MIN, 60 * MIN];          // after 401 and 403 in a row: the seller may have had a fault
const STOP = 10 * MIN;                  // how long a kind rests that the server does not take
const REST = 5000;                      // after a request that could not even be tried
const LOST = 2 * MIN;                   // a request whose end nobody has told by then is over
const FAR = 5000;                       // metres from where the last alerts were asked for: they come first again
const OLD = 10 * MIN;                   // and so they do after this long without any
const ALERTS_ROW = 2;                   // alerts that come first do so this often in a row: the jams get their turn
const APART = 2;                        // alerts or jams between two refreshes of a route's times

function thousands(n) { return String(n).replace(/\B(?=(\d{3})+$)/g, ','); }
function again(ms) { return ' Try again in ' + span(ms) + '.'; }
function span(ms) { return ms < MIN ? Math.max(1, Math.ceil(ms / 1000)) + ' s' : Math.ceil(ms / MIN) + ' min'; }

class Plan {
  // now: the head unit's clock. gap(): ms between two requests. limit(): requests in 31 days, 0 for none. usage: usage.js
  constructor(o) {
    this.now = o.now || Date.now;
    this.gap = o.gap || (() => GAP);
    this.limit = o.limit || (() => 0);
    this.usage = o.usage || { add() {}, month: () => 0 };
    this.time = 0;                      // the plan's own clock, in ms: see _time
    this.seen = null;
    this.s = null;                      // what due() was told last
    this.last = -Infinity;              // when the last request went out
    this.out = null;                    // the one under way
    this.asked = '';                    // the kind that a press was just allowed
    this.presses = [];                  // when pressed requests went out
    // Whose turn it is. alerts: how many came in a row without jams between them ; reports: alerts and jams since the
    // last route ; routes: route requests in a row ; route: what the last one was for ; at, place: the last alerts.
    this.order = { turn: 'alerts', alerts: 0, reports: APART, routes: 0, route: '', at: 0, place: null };
    this.keyChanged();
  }

  // A new key: what was refused before was refused to another one. The alerts come first.
  keyChanged() {
    this.refused = false;
    this.first = true;
    this.stops = {};                    // { kind: { until, row } }
    this._clear();
  }
  _clear() {
    this.down = { row: 0, until: 0, why: '' };
    this.spent = { row: 0, until: 0 };
    this.barred = { row: 0, until: 0 };
  }
  // Refused, and too short a time ago to try the same key again.
  _shut(t) { return this.refused && t < this.barred.until; }

  // ms on a clock that only runs forward. The head unit's own may be set by years while the app runs: set back, it would
  // hold up everything for as long. Set forward, it ends the waits early, once.
  _time() {
    const now = this.now();
    if (this.seen !== null && now > this.seen) this.time += now - this.seen;
    this.seen = now;
    return this.time;
  }
  _gap() { const ms = Number(this.gap()); return ms >= CLOSE && isFinite(ms) ? ms : GAP; }
  // ms between two requests that go out by themselves, as things are now.
  every() { const gap = this._gap(); return this.s && this.s.still > STOOD ? Math.max(gap, STANDS) : gap; }
  _most() { const n = Number(this.limit()); return n > 0 ? n : 0; }
  _full() { const most = this._most(); return most > 0 && this.usage.month() >= most; }

  // What the app may send now by itself, or null.
  // s: { shown, key, online, place, traffic, route: '' | 'new' | 'off' | 'old', still }. place: [longitude, latitude],
  // or null while it is not known. With true instead of a place, only `far from the last alerts` does not work.
  due(s) {
    const t = this._time(), before = this.s;
    this.s = Object.assign({}, s);
    this.asked = '';
    // The uplink is back: the wait after a network error ends. If it fails again, the next wait is the longer one.
    if (before && !before.online && this.s.online && this.down.why === 'offline') this.down.until = 0;
    if (this.out && t - this.out.at < LOST) return null;
    this.out = null;
    const next = this._next(t);
    return next && next.at <= t ? next.kind : null;
  }

  // The next request by itself: { kind, at }, or null while there is none.
  _next(t) {
    const s = this.s;
    if (!s || !s.shown || !s.key || !s.online || !s.place || this._shut(t) || this._full()) return null;
    const at = Math.max(t, this.last + this.every(), this.down.until, this.spent.until), turns = this._turns(t);
    let next = null;
    for (let i = 0; i < turns.length; i++) {
      const stop = this.stops[turns[i]], free = stop ? Math.max(at, stop.until) : at;
      if (!next || free < next.at) next = { kind: turns[i], at: free };
    }
    return next;
  }
  _rests(kind, t) { const stop = this.stops[kind]; return !!stop && stop.until > t; }
  // What wants to go out, the most wanted first. The next one gets the turn while the first is stopped.
  _turns(t) {
    const s = this.s, o = this.order, both = s.traffic !== false;
    const far = Array.isArray(s.place) && Array.isArray(o.place) && apart(s.place, o.place) > FAR;
    const first = (this.first || far || t - o.at > OLD) && o.alerts < ALERTS_ROW;
    const turns = !both ? ['alerts'] : first || o.turn === 'alerts' ? ['alerts', 'jams'] : ['jams', 'alerts'];
    // A route that is lost again and again must not keep the reports away.
    if (!s.route || o.routes > 1 || (o.routes === 1 && o.route !== 'new')) return turns;
    // New times for a route are the least urgent: they take a turn of the jams, now and then.
    const lead = turns.filter(k => !this._rests(k, t))[0];
    if (s.route !== 'old' || (o.reports >= APART && !(both && lead === 'alerts'))) turns.unshift('route');
    return turns;
  }

  // A request goes out.
  sent(kind) {
    const t = this._time(), o = this.order, pressed = this._pressed(kind);
    this.out = { kind, pressed, at: t, last: this.last, order: Object.assign({}, o) };
    this.asked = '';
    this.last = t;
    if (pressed) this.presses.push(t);
    if (kind === 'route') {
      o.route = pressed ? 'new' : (this.s && this.s.route) || 'off';
      o.routes++;
      o.reports = 0;
      if (o.route === 'old') o.turn = 'alerts';
    } else if (kind === 'alerts' || kind === 'jams') {
      const alerts = kind === 'alerts';
      o.routes = 0;
      o.reports++;
      o.alerts = alerts ? o.alerts + 1 : 0;
      o.turn = alerts ? 'jams' : 'alerts';
      if (alerts) { o.at = t; o.place = this.s && this.s.place; }
    }
    this.usage.add();
  }
  _pressed(kind) { return kind === 'search' || kind === 'test' || this.asked === kind; }

  // What became of it. error: as waze.js gives it, or null.
  ended(kind, error) {
    const t = this._time(), out = this.out, pressed = out ? out.pressed : this._pressed(kind);
    this.out = null;
    if (!error) { this._good(kind); return; }
    if (error.sent === false && out) this._never(out);
    const why = error.why, named = error.wait > 0 ? error.wait : 0;
    if (kind === 'alerts') this.first = true;
    if (why === 'stopped') return;      // by the app itself
    if (why === 'key') {
      const step = this._step(this.barred, BARRED, t, pressed);
      this.barred.until = Math.max(this.barred.until, t + step);
      this.refused = true;
      return;
    }
    if (why === 'limit') {
      const step = this._step(this.spent, SPENT, t, pressed);
      this.spent.until = named ? t + named : Math.max(this.spent.until, t + step);
      this.refused = false;             // the key itself was taken
      return;
    }
    if (why === 'request' || why === 'answer') {
      const row = (this.stops[kind] ? this.stops[kind].row : 0) + 1;
      this.stops[kind] = { row, until: t + (why === 'request' ? STOP : DOWN[Math.min(row, DOWN.length) - 1]) };
      return;
    }
    // Not even tried: no key, no uplink. due() is told of both, so this only keeps it from asking again at once.
    if (error.sent === false && why !== 'net') { this.down.until = Math.max(this.down.until, t + REST); return; }
    const step = this._step(this.down, DOWN, t, pressed);
    this.down.until = Math.max(this.down.until, t + step, t + named);
    this.down.why = why === 'busy' ? 'busy' : 'offline';
  }
  _good(kind) {
    this.refused = false;
    this._clear();
    delete this.stops[kind];
    if (kind === 'alerts') this.first = false;
  }
  // The request never left the head unit: it is not counted, and the next one is not later for it.
  _never(out) {
    this.last = out.last;
    this.order = out.order;
    if (out.pressed) this.presses.pop();
    if (this.usage.undo) this.usage.undo();
  }
  // How long to wait after one more failure in a row. A press that fails while a wait runs does not make it longer:
  // whoever tries again and again in a tunnel must not wait ten minutes behind it.
  _step(w, steps, t, pressed) {
    if (pressed && w.until > t) return 0;
    w.row = Math.min(w.row + 1, steps.length);
    return steps[w.row - 1];
  }

  // May a request that the driver pressed for go out now? '' or why not, as a sentence for the driver.
  may(kind) {
    const t = this._time();
    delete this.stops[kind];            // another question than the one the server did not take
    const why = this._reason(kind, t);
    this.asked = why ? '' : kind;
    return why;
  }
  _reason(kind, t) {
    const test = kind === 'test';       // the way out of a refusal
    if (this.out && t - this.out.at < LOST) return 'Another request is still under way.';
    if (this._full()) return 'Your limit of ' + thousands(this._most()) + ' requests in 31 days is reached.';
    if (this._shut(t) && !test) return 'The API key was refused. Check it on its page.';
    if (t < this.spent.until && !test) return 'OpenWeb Ninja asks for a pause.' + again(this.spent.until - t);
    if (t - this.last < CLOSE) return 'One moment.' + again(this.last + CLOSE - t);
    this.presses = this.presses.filter(p => t - p < PRESS_MS);
    return this.presses.length < PRESSES ? '' : 'Too many requests at once.' + again(this.presses[0] + PRESS_MS - t);
  }
  // ms until the last request is long enough ago for a press: at most three seconds. The app can hold a press that long
  // instead of refusing it.
  hold() { return Math.max(0, this.last + CLOSE - this._time()); }

  // ms until the next request by itself, or null while there is none.
  wait() {
    const t = this._time(), next = this._next(t);
    return next ? Math.max(0, next.at - t) : null;
  }

  // What holds the requests up.
  get why() {
    const t = this._time(), s = this.s;
    if (this.refused) return 'key';
    if (this._full() || t < this.spent.until) return 'limit';
    if (t < this.down.until) return this.down.why;
    if (s && !s.online) return 'offline';
    return s && this._rests('alerts', t) && (s.traffic === false || this._rests('jams', t)) ? 'busy' : '';
  }
}
module.exports = { Plan };
