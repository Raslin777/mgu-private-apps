'use strict';
// The page where the driver says where to go: the search on the left, and on the right the trip under way, the places
// found, or the ones driven to before. A search is one request to a paid API: nothing is looked up while typing.
const { C, text, button, panel } = require('./look');
const { icon } = require('./icons');
const { plain } = require('./overlay');
const words = require('./words');
const { Keyboard, Cursor, Sure, inside, part, wrap, notice, PASSENGER, GAP } = require('./keyboard');

const FIELD = 64, ROWS = 5;            // the field's height; the rows of keys under it, which the list beside it shares
const LEAST = 2;                       // characters that are worth a request
const KNOB = 70;                       // pixels that the kit scrolls for one step of the controller's knob
const REST_MS = 300;                   // a finger has let go of the list, or lies still
const KEY_TAB = 3;
const number = v => typeof v === 'number' && isFinite(v);

class GoPage {
  // opts.now: the clock, for tests.
  constructor(opts) {
    const now = opts && opts.now;
    this.now = now || Date.now;
    this.act = {};
    this.go = {};
    this.asked = '';           // what the places on the right were looked up for
    this.chose = null;         // the one that was pressed, while its route is not here yet
    this.list = [];            // the places in the last picture
    this.what = '';            // and what they are
    this.top = 0;              // how many of them are scrolled away over the first one shown
    this.movedAt = 0;          // when they last were moved
    this.view = { x: 0, y: 0, w: 0, h: 0, rows: ROWS, first: 0, keys: null };     // where the list stands
    this.mode = '';
    this.board = new Keyboard('place', { now, changed: () => { if (!this.board.text) this.asked = ''; } });
    this.sure = new Sure(now);
    this.cursor = new Cursor();
    this.main = { label: 'Search', run: () => this._search(), off: true };
    this.picks = [];
    this.runs = {
      stop: () => { this.sure.drop(); return this.act.stop(); },
      head: () => this._head(),
      key: () => this.act.tab(KEY_TAB),
    };
  }

  draw(cv, area, go, act) {
    const b = inside(area), from = cv.targets.length, wide = Math.round(b.w * 0.59);
    const x = b.x + wide + 24, w = b.w - wide - 24;
    const keys = { x: b.x, y: b.y + FIELD + 14, w: wide, h: b.h - FIELD - 14 };
    this.go = go;
    this.act = act;
    // The route is here, and it is not still the one from before: this search has done its work.
    const p = this.chose, trip = go.trip;
    if (p && trip && trip.state === 'on' && trip.name === (p.name || p.address || trip.name)) this._done();
    const mode = go.has ? 'go' : 'nokey';
    if (mode !== this.mode) { this.mode = mode; this.cursor.home(); this.sure.drop(); }
    if (go.has) {
      const what = this.board.text.trim(), asking = go.state === 'asking';
      const there = what === this.asked && (go.state === 'found' || go.state === 'nothing');
      const note = (what && !this.asked ? 'What you typed is kept. ' : '') + PASSENGER;
      this._field(cv, b.x, b.y, wide, FIELD);
      this.main.off = asking || what.length < LEAST || there;
      this.main.label = asking ? 'Searching' : 'Search';
      this.board.draw(cv, keys, { page: true, off: !go.typing, note, main: this.main });
      this._side(cv, x, b.y, w, keys);
    } else {
      this.list = [];
      this._nokey(cv, b.x, b.y, go.trip ? wide : b.w, b.h);
      if (go.trip) this._trip(cv, x, b.y, w, part(keys.y, keys.h, ROWS, 1) - GAP - b.y, go.trip);
    }
    this.cursor.follow(cv, from, go.typing ? this.board.first : 'row0');
  }

  _nokey(cv, x, y, w, h) {
    const middle = x + w / 2, top = Math.round(y + h / 2 - 82), align = 'center', width = w - 48;
    cv.roundRect(x, y, w, h, 18, '#ffffff08');
    text(cv, 'Searching for a place needs your API key', middle, top + 24, 32, C.text, { font: 'bold', align, width });
    text(cv, 'It comes from your OpenWeb Ninja account.', middle, top + 62, 26, C.dim, { align, width });
    button(cv, middle - 160, top + 92, 320, 72, 'Type the API key', this.runs.key, 'key', { main: true });
  }

  _field(cv, x, y, w, h) {
    const typing = this.go.typing, size = 32, o = { literal: true, font: 'bold' };
    const left = x + 72, room = w - 72 - 28, base = y + h / 2 + 11;
    cv.roundRect(x, y, w, h, 16, '#05080b');
    cv.strokeRoundRect(x, y, w, h, 16, 2, typing ? C.blue : C.panelEdge);
    cv.arc(x + 36, y + h / 2 - 3, 9, 12, 0, 360, C.dim);
    cv.line(x + 44, y + h / 2 + 5, x + 51, y + h / 2 + 12, 4, C.dim);
    // The end of a long text is what is being typed.
    let str = this.board.text;
    while (str.length > 1 && cv.textWidth(str, size, o) > room) str = str.slice(1);
    if (str) text(cv, str, left, base, size, typing ? C.text : C.dim, { font: 'bold' });
    else text(cv, 'Place or address', left + (typing ? 12 : 0), base, 28, C.faint);
    if (typing) cv.fillRect(left + (str ? cv.textWidth(str, size, o) + 3 : 0), y + 15, 3, h - 30, C.blue);
  }

  // ---- the right side ----
  // What it shows now: 'recent' (the places driven to before, of which only those with what is typed in them), or the
  // search: 'asking', 'found', 'nothing', 'failed'. Sets this.list.
  _look() {
    const go = this.go, all = go.recent || [], typed = go.typing ? this.board.text.trim().toLowerCase() : '';
    if (this.asked && go.state && go.state !== 'idle') {
      this.list = go.state === 'found' ? go.results || [] : [];
      return go.state;
    }
    const has = p => (plain(p.name) + ' ' + plain(p.address)).toLowerCase().indexOf(typed) >= 0;
    this.list = typed ? all.filter(has) : all;
    return 'recent';
  }
  _side(cv, x, y, w, keys) {
    const trip = this.go.trip, first = trip ? 2 : 0, v = this.view, what = this._look();
    const row = i => part(keys.y, keys.h, ROWS, i);
    if (what !== this.what) { this.what = what; this.top = 0; this.sure.drop(); }
    v.x = x; v.y = row(first); v.w = w; v.h = keys.y + keys.h - v.y;
    v.rows = ROWS - first; v.first = first; v.keys = keys;
    // The list comes to rest with whole places.
    const rest = !cv.own || Math.abs(this.now() - this.movedAt) > REST_MS;
    this.top = Math.max(0, Math.min(this._most(), rest ? Math.round(this.top) : this.top));

    const start = Math.floor(this.top), end = Math.min(this.list.length, Math.ceil(this.top + v.rows));
    for (let i = start; i < end; i++) this._place(cv, i);
    if (this.top % 1) {
      // A place that a finger has moved partly out of the list's room is covered there.
      const high = this._pitch();
      cv.fillRect(x, v.y - high, w, high, C.page);
      cv.fillRect(x, v.y + v.h, w, high, C.page);
    }
    if (!end) this._none(cv, v, what);
    if (trip) this._trip(cv, x, y, w, row(1) - GAP - y, trip);
    this._title(cv, x, trip ? row(1) : y, w, trip ? row(2) - GAP - row(1) : FIELD, what);
    for (let i = start; i < end; i++) {
      const t = this._target(i);
      if (t) cv.target(t.x, t.y, t.w, t.h, t.run, t.key, t.r);
    }

    const most = this._most();
    if (most > 0) {
      const long = Math.max(48, v.h * v.rows / this.list.length);
      const bar = { x: x + w + 9, y: v.y + (v.h - long) * this.top / most, w: 6, h: long };
      cv.roundRect(bar.x, v.y, bar.w, v.h, 3, '#ffffff12');
      cv.roundRect(bar.x, bar.y, bar.w, bar.h, 3, '#ffffff59');
      // y: the knob goes through what ends over it before it moves the list. So first the places to be seen, then more.
      cv.scroll = { y: v.y + v.h, bar };
    }
  }

  _trip(cv, x, y, w, h, t) {
    const over = t.state === 'done' || t.state === 'failed', middle = Math.round(y + h / 2);
    const left = x + 84, room = w - 84 - 16 - 124 - 20;
    const name = plain(t.name) || plain(t.address) || 'Destination', address = plain(t.address);
    let line = plain(t.text) || 'Asking for the route', colour = C.dim, size = 24;
    if (t.state === 'done') { line = 'You are there'; colour = C.good; size = 28; }
    else if (t.state === 'failed') { line = plain(t.text) || 'No route'; colour = C.warn; }
    else if (t.state === 'off') { line = plain(t.text) ? 'Off the route. ' + plain(t.text) : 'Getting a new route'; colour = C.warn; }
    else if (t.state === 'on' && number(t.seconds) && number(t.metres)) {
      line = words.time(t.seconds) + '  ·  ' + words.distance(t.metres, this.go.units);
      colour = C.text; size = 30;
    }
    panel(cv, x, y, w, h);
    icon(cv, 'flag', x + 46, middle, 25);
    // Name, address and one line, or a sentence of up to three lines in place of the last two.
    const lines = wrap(cv, line, size, room, 3), n = lines.length, where = n < 2 && address && address !== name;
    // From the middle of the card to the name, to the first of the lines, and from one line to the next.
    const [head, first, step] = n > 2 ? [-42, -8, 30] : n > 1 ? [-28, 8, 32] : where ? [-28, 44, 0] : [-6, 34, 0];
    text(cv, name, left, middle + head, 28, C.text, { font: 'bold', width: room });
    if (where) text(cv, address, left, middle + 4, 22, C.dim, { width: room });
    lines.forEach((s, i) => text(cv, s, left, middle + first + i * step, size, colour, { width: room }));
    button(cv, x + w - 20 - 124, middle - 38, 124, 76, over ? 'Close' : 'Stop', this.runs.stop, 'stop');
  }

  // Over the list: what it is, and a button that takes it away.
  _title(cv, x, y, w, h, what) {
    const recent = what === 'recent', waits = recent && this.sure.waits('head');
    const off = recent && !(this.go.recent || []).length, middle = Math.round(y + h / 2), left = x + w - 160;
    const come = what === 'found' || what === 'nothing' ? 'Results for "' : 'Search for "';
    const label = !recent ? 'Back' : waits ? 'Press again' : 'Forget all';
    text(cv, recent ? 'Recent places' : come + this.asked + '"', x, middle + 9, 26, C.dim, { width: w - 176 });
    button(cv, left, middle - 28, 160, 56, label, null, 'head', { size: 24, off, colour: waits ? C.bad : C.text });
    // Also where it has nothing to do: what the controller stands on must not go from under it.
    cv.target(left, middle - 28, 160, 56, this.runs.head, 'head', 16);
  }
  // No places to list.
  _none(cv, v, what) {
    const go = this.go, again = go.typing ? 'Press Search to try again.' : '';
    let title = 'No places yet', note = 'The places you drive to are kept here.';
    if (what === 'asking') { title = 'Searching'; note = ''; }
    else if (what === 'nothing' || what === 'found') {
      title = 'Nothing was found'; note = 'Check the spelling, or add the town.';
    } else if (what === 'failed') {
      title = 'The search did not work'; note = plain(go.text) || again;
    } else if (go.typing && this.board.text.trim()) {
      title = go.recent && go.recent.length ? 'Not among the recent places' : 'Not looked up yet';
      note = 'Press Search to look for it. A search is one request.';
    }
    notice(cv, v, title, note);
  }

  // From one place to the next, and where place i of the list begins now: in the rows of the keys.
  _pitch() { const k = this.view.keys; return k ? (k.h + GAP) / ROWS : 1; }
  _y(i) { const v = this.view; return part(v.keys.y, v.keys.h, ROWS, v.first + i - this.top); }
  _place(cv, i) {
    const v = this.view, p = this.list[i], y = this._y(i), h = this._y(i + 1) - GAP - y;
    const start = v.x + 22, end = v.x + v.w - 22, middle = y + h / 2;
    const name = plain(p.name) || plain(p.address) || 'Unnamed place', address = plain(p.address);
    const far = number(p.metres) ? words.distance(p.metres, this.go.units) : '';
    const two = address && address !== name, base = middle + (two ? -5 : 10);
    panel(cv, v.x, y, v.w, h, 16);
    const wide = far ? text(cv, far, end, base, 28, C.text, { align: 'right', font: 'bold' }) + 20 : 0;
    text(cv, name, start, base, 28, C.text, { font: 'bold', width: end - start - wide });
    if (two) text(cv, address, start, middle + 23, 22, C.dim, { width: end - start });
  }
  // What can be pressed of place i: as much of it as shows. Null where that is too little for a finger.
  _target(i) {
    const v = this.view, y = this._y(i), top = Math.max(v.y, y), low = Math.min(v.y + v.h, this._y(i + 1) - GAP);
    if (low - top < 56) return null;
    if (!this.picks[i]) this.picks[i] = () => this._pick(i);
    return { x: v.x, y: top, w: v.w, h: low - top, run: this.picks[i], key: 'row' + i, r: 16 };
  }

  // ---- what is pressed ----
  _search() {
    const what = this.board.text.trim();
    if (what.length < LEAST || this.go.state === 'asking') return undefined;
    this.asked = what;
    this.chose = null;
    this.top = 0;
    return this.act.search(what);
  }
  _pick(i) {
    const p = this.list[i];
    if (!p) return undefined;
    this.chose = p;
    this.sure.drop();
    return this.act.go(p);
  }
  _head() {
    if (this.what !== 'recent') { this._done(); return undefined; }
    return (this.go.recent || []).length ? this.sure.press('head', () => this.act.forget()) : undefined;
  }
  // Back to the recent places, with nothing typed.
  _done() { this.chose = null; this.asked = ''; this.board.reset(); }

  // How many places can be scrolled away.
  _most() { return Math.max(0, this.list.length - this.view.rows); }
  // Moves the list by dy pixels, down for more. False if it was at its end already. A finger takes the list with it, a
  // step of the controller's knob goes to the next place.
  scroll(dy) {
    if (!number(dy) || !dy) return false;
    const to = dy % KNOB ? this.top + dy / this._pitch() : Math.round(this.top) + dy / KNOB;
    const top = Math.max(0, Math.min(this._most(), to)), moved = top !== this.top;
    this.top = top;
    this.movedAt = this.now();
    return moved;
  }

  // For the head unit's own bar of buttons: steps to the right and down (or back), and a press. In the list a step
  // up or down goes to the next place, and the list follows.
  move(dx, dy) {
    const c = this.cursor, on = /^row(\d+)$/.exec(c.key || ''), i = on ? Number(on[1]) + dy : -1;
    if (!on || !dy || dx || i < 0 || i >= this.list.length) return c.move(dx, dy);
    this.top = Math.max(i - this.view.rows + 1, Math.min(i, this.top));
    c.at = this._target(i);
    c.key = c.at.key;
    return true;
  }
  press() { return this.cursor.press(); }
}

module.exports = { GoPage };
