'use strict';
// The page for the owner's own API key. It is typed here, in the parked car, and nowhere else. What is typed is drawn
// on this page and handed to act.save, and that is all: it is in no target's name, no log and no error.
const { C, text, button, panel } = require('./look');
const { ago } = require('./words');
const { Keyboard, Cursor, Sure, ink, inside, wrap, PARKED, PASSENGER } = require('./keyboard');

const LEAST = 8;                              // the key store takes nothing shorter
const LINE = 32, CELL = 34, SPLIT = 30;       // characters in a line, a character's width, the gap after each four
const SIZE = 40;
const MIDDLE = { literal: true, font: 'bold', align: 'center' };
const ACCOUNT = 'API key from your account at app.openwebninja.com';
// What leaves the car (waze.js): a box of some miles for the reports, the place to a kilometre for a search. The exact
// place goes with a route, and during a trip the app asks for that again by itself, for new times or a new way.
const SENT = 'OpenWeb Ninja gets your key and the area around the car with each request, '
  + 'and your exact place only while a destination is set.';

const STATE = {
  saved: { sign: 'dots', colour: C.dim, title: 'The key is saved', text: 'It is tried with the next request.' },
  testing: { sign: 'dots', colour: C.blue, title: 'Trying the key', text: 'This takes one request.' },
  works: { sign: 'yes', colour: C.good, title: 'The key works', text: '' },
  refused: { sign: 'no', colour: C.bad, title: 'The key was refused', text: 'Check it character by character, and that your plan is active.' },
  failed: { sign: 'mark', colour: C.warn, title: 'The key could not be tried', text: '' },
};

// The middle of character n of a line, from the line's start.
const middleOf = n => n * CELL + Math.floor(n / 4) * SPLIT + CELL / 2;
function thousands(n) { return String(Math.max(0, Math.round(Number(n) || 0))).replace(/\B(?=(\d{3})+$)/g, ','); }
function count(n) { return n + (n === 1 ? ' character' : ' characters'); }

// What is typed, in groups of four, each character in the middle of a cell of its own.
function drawKey(cv, x, y, str, from, hidden) {
  for (let i = from; i < str.length && i < from + LINE; i++) {
    const cx = x + middleOf(i - from);
    if (hidden) cv.circle(cx, y - 14, 6, C.dim); else cv.text(str[i], cx, y, SIZE, ink(str[i]), MIDDLE);
  }
}

function sign(cv, kind, x, y, r, c) {
  cv.circle(x, y, r, c + '30');
  const s = r * 0.42, w = r * 0.15;
  const e = s * 0.8;
  if (kind === 'yes') {
    cv.line(x - s, y + s * 0.1, x - s * 0.25, y + e, w, c);
    cv.line(x - s * 0.25, y + e, x + s, y - s * 0.7, w, c);
  } else if (kind === 'no') {
    cv.line(x - e, y - e, x + e, y + e, w, c);
    cv.line(x - e, y + e, x + e, y - e, w, c);
  } else if (kind === 'mark') {
    cv.line(x, y - s, x, y + s * 0.25, w, c);
    cv.circle(x, y + s * 0.95, w * 0.62, c);
  } else [-1, 0, 1].forEach(i => cv.circle(x + i * s * 0.9, y, w * 0.75, c));
}

class KeyPage {
  // opts.now: the clock, for tests.
  constructor(opts) {
    const now = opts && opts.now;
    this.act = {};
    this.info = {};
    this.editing = false;       // a new key is typed while the old one still stands
    this.hidden = false;
    this.why = '';              // why the key was not saved, or not wholly removed
    this.mode = '';
    this.finger = null;         // tells where the last finger came down, { x, y }: a new one for each
    this.touch = null;          // the last one that was used
    this.board = new Keyboard('key', { now, changed: () => { this.why = ''; } });
    this.sure = new Sure(now);
    this.cursor = new Cursor();
    this.save = { label: 'Save', run: () => this._save(), off: true };
    this.cancel = { label: 'Cancel', run: () => this.clearDraft() };
    this.runs = {
      show: () => { this.hidden = !this.hidden; },
      test: () => { this.sure.drop(); return this.info.state === 'testing' ? undefined : this.act.test(); },
      change: () => this._change(),
      remove: () => this.sure.press('remove', () => this._remove()),
    };
  }

  draw(cv, area, info, act) {
    const b = inside(area), from = cv.targets.length;
    this.info = info;
    this.act = act;
    // It has worked, so there is nothing left to correct in what was typed.
    if (info.has && !this.editing && info.state === 'works' && this.board.text) this.board.reset();
    // While the car moves, the page of the key in use shows. What was typed for a new one waits.
    const mode = !info.has || (this.editing && info.typing) ? 'type' : 'status';
    if (mode !== this.mode) { this.mode = mode; this.cursor.home(); this.sure.drop(); }
    if (mode === 'type') this._type(cv, b, info); else this._status(cv, b, info);
    this.cursor.follow(cv, from, mode === 'type' ? this.board.first : 'main');
  }

  // ---- typing ----
  _type(cv, b, info) {
    const board = this.board, n = board.text.length, right = b.x + b.w;
    const title = this.why || (board.at !== null ? 'Delete takes off the marked character. A new one goes in there.'
      : n >= LEAST && info.typing ? 'Compare it with your account. Touch a character to correct it.' : (info.has ? 'Type the new ' : 'Type the ') + ACCOUNT);
    text(cv, title, b.x, b.y + 21, 28, this.why ? C.warn : C.text, { font: 'bold', width: b.w - 560 });
    if (n) {
      let x = right - text(cv, count(n), right, b.y + 21, 26, C.dim, { align: 'right' }) - 44;
      // What the colours say.
      if (!this.hidden) {
        [['digit', '0'], ['CAPITAL', 'C'], ['small', 's']].forEach(([s, like]) => {
          x -= text(cv, s, x, b.y + 21, 24, ink(like), { align: 'right', font: 'bold' }) + 20;
        });
      }
    }

    const top = b.y + 40, h = 104;
    cv.roundRect(b.x, top, b.w, h, 16, '#05080b');
    cv.strokeRoundRect(b.x, top, b.w, h, 16, 2, info.typing ? C.blue : C.panelEdge);
    const skip = this._typed(cv, b.x + 32, top, info.typing);
    if (n && info.typing) cv.target(b.x, top, b.w - 172, h, () => this._point({ x: b.x, y: top, w: b.w - 172, h }, skip), 'field', 16);
    const label = this.hidden ? 'Show' : 'Hide';
    button(cv, right - 16 - 132, top + 18, 132, h - 36, label, this.runs.show, 'show', { size: 26, r: 12 });

    this.save.off = n < LEAST;
    board.draw(cv, { x: b.x, y: top + h + 14, w: b.w, h: b.h - 40 - h - 14 }, {
      page: true, off: !info.typing, note: (n ? 'What you typed is kept. ' : '') + PASSENGER,
      main: this.save, side: info.has ? this.cancel : null,
    });
  }
  // Two lines of what is typed: the last ones, or those where typing goes on. Returns how many are left out before them.
  _typed(cv, x, y, typing) {
    const str = this.board.text, lines = Math.max(1, Math.ceil(str.length / LINE)), at = this.board.at === null ? str.length : this.board.at;
    const line = Math.floor(Math.max(0, at - 1) / LINE), skip = Math.max(0, Math.min(lines - 2, line)), n = at - line * LINE, low = (line - skip) * 46;
    if (this.board.at !== null && n > 0 && typing) cv.roundRect(x + middleOf(n - 1) - CELL / 2 - 2, y + 11 + low, CELL + 2, 38, 8, '#2f8cff59');
    if (skip) text(cv, '…', x - 13, y + 44, 24, C.dim, { align: 'center' });
    if (lines > skip + 2) text(cv, '…', x + middleOf(LINE - 1) + CELL / 2 + 12, y + 90, 24, C.dim, { align: 'center' });
    for (let i = skip; i < lines && i < skip + 2; i++) drawKey(cv, x, y + 44 + (i - skip) * 46, str, i * LINE, this.hidden);
    if (typing) cv.fillRect((n > 0 ? x + middleOf(n - 1) + CELL / 2 : x) + (n > 0 ? 2 : -5), y + 13 + low, 3, 34, C.blue);
    if (str) return skip;
    text(cv, 'About 30 to 60 letters and digits. Capitals matter: the ABC key switches to them and back.', x + 18, y + 42, 26, C.faint);
    text(cv, 'The map works without a key too, and Settings has a simulated drive to try the rest.', x + 18, y + 80, 26, C.faint);
    return skip;
  }
  // A press on what is typed: typing goes on behind the character under the finger. The controller points at none: with
  // each press it goes back by a group of four. field: the place of it all, skip: the lines left out before it.
  _point(field, skip) {
    const board = this.board, n = board.text.length, p = typeof this.finger === 'function' ? this.finger() : null;
    const here = !!p && p !== this.touch && p.x >= field.x && p.x < field.x + field.w && p.y >= field.y && p.y < field.y + field.h;
    this.touch = p;
    let at = board.at === null ? n : board.at;
    if (here) {
      const from = Math.min(skip + (p.y < field.y + field.h / 2 ? 0 : 1), Math.floor((n - 1) / LINE)) * LINE, x = p.x - field.x - 32;
      at = x < 0 ? from : from + 1;
      for (let i = from + 1; i < n && i < from + LINE; i++) if (Math.abs(middleOf(i - from) - x) < Math.abs(middleOf(at - 1 - from) - x)) at = i + 1;
    } else at = at > 4 ? Math.floor((at - 1) / 4) * 4 : n;
    board.at = at < n ? at : null;
  }
  _save() {
    const board = this.board;
    if (board.text.length < LEAST) return;
    const why = this.act.save(board.text);
    if (why) { this.why = String(why); return; }
    // What was typed stays until the key has worked: refused for one wrong character, it need not all be typed again.
    this.editing = false;
  }
  _remove() {
    this.clearDraft();
    // Out of use, but perhaps still on the head unit's disk: the owner must know.
    const why = this.act.remove();
    if (typeof why === 'string') this.why = why;
  }
  _change() {
    this.sure.drop();
    if (!this.info.typing) return;
    if (this.info.state !== 'refused') this.board.reset();
    this.why = '';
    this.editing = true;
  }

  // ---- the key in use ----
  _status(cv, b, info) {
    const wide = Math.round(b.w * 0.59), gap = 24, low = 72, foot = 44, h = b.h - foot;
    this._state(cv, b.x, b.y, wide, h - low - 16, info);
    this._use(cv, b.x + wide + gap, b.y, b.w - wide - gap, h, info);

    const y = b.y + h - low, w = (wide - 32) / 3, state = info.state, refused = state === 'refused';
    const testing = state === 'testing', kept = refused && !!this.board.text;
    const place = i => Math.round(b.x + i * (w + 16)), across = Math.round(w);
    button(cv, place(0), y, across, low, testing ? 'Testing' : 'Test', null, 'main',
      { off: testing, main: !testing && !refused && state !== 'works' });
    cv.target(place(0), y, across, low, this.runs.test, 'main', 16);
    button(cv, place(1), y, across, low, kept ? 'Correct it' : 'Change', null, 'side',
      { off: !info.typing, main: refused && info.typing });
    cv.target(place(1), y, across, low, this.runs.change, 'side', 16);
    const waits = this.sure.waits('remove');
    button(cv, place(2), y, across, low, waits ? 'Press again' : 'Remove', this.runs.remove, 'remove',
      { colour: waits ? C.bad : C.text });

    const locked = PARKED + '. ' + (this.editing && this.board.text ? 'What you typed is kept. ' : '') + PASSENGER;
    text(cv, info.typing ? SENT : locked, b.x, b.y + b.h - 8, 24, C.dim, { width: b.w });
  }
  _state(cv, x, y, w, h, info) {
    const s = STATE[info.state] || STATE.saved, age = info.waze ? info.waze.age : null, left = x + 32, foot = 104;
    const came = info.state === 'works' && typeof age === 'number';
    // (that the key was refused says the title already)
    const more = came ? 'The last reports came ' + ago(age) + '.' : info.state === 'refused' ? s.text : info.text || s.text;
    const lines = wrap(cv, more, 26, w - 192, 2), middle = Math.round(y + (h - foot) / 2);
    panel(cv, x, y, w, h);
    sign(cv, s.sign, left + 46, middle, 46, s.colour);
    const top = middle + 14 - lines.length * 18;
    text(cv, s.title, left + 128, top, 40, C.text, { font: 'bold', width: w - 192 });
    lines.forEach((line, i) => text(cv, line, left + 128, top + 40 + i * 34, 26, C.dim, { width: w - 192 }));
    // Only the last four characters: enough to know it by.
    const base = y + h - 38, at = x + w - 32 - 4 * CELL, dots = at - 2 * SPLIT - 8 * CELL + CELL / 2;
    cv.fillRect(left, y + h - foot, w - 64, 1.5, C.line);
    text(cv, 'Your key', left, base, 26, C.dim);
    for (let i = 0; i < 8; i++) cv.circle(dots + i * CELL + (i > 3 ? SPLIT : 0), base - 10, 6, C.faint);
    drawKey(cv, at, base, String(info.masked || '').slice(-4), 0, false);
  }
  _use(cv, x, y, w, h, info) {
    const use = info.use || {}, limit = Number(use.limit) || 0, month = Number(use.month) || 0;
    const full = limit ? Math.min(1, month / limit) : 0, left = x + 32, right = x + w - 32;
    const low = 66, foot = low * 2 + 10, base = Math.round(y + (h - foot) / 2);
    panel(cv, x, y, w, h);
    text(cv, 'Requests in the last 31 days', left, base - 66, 26, C.dim, { width: w - 64 });
    const wide = text(cv, thousands(month), left, base + 16, 80, C.text, { font: 'num' }) + 18;
    const most = limit ? 'of ' + thousands(limit) : 'no limit set';
    text(cv, most, left + wide, base + 16, 30, C.dim, { width: Math.max(1, right - left - wide) });
    if (limit) {
      const colour = full >= 1 ? C.bad : full >= 0.8 ? C.warn : C.blue;
      cv.roundRect(left, base + 46, w - 64, 16, 8, '#ffffff1f');
      if (full > 0) cv.roundRect(left, base + 46, Math.max(16, (w - 64) * full), 16, 8, colour);
    }
    const row = (i, label, value) => {
      const top = y + h - foot + i * low;
      cv.fillRect(left, top, w - 64, 1.5, C.line);
      text(cv, label, left, top + 43, 26, C.dim);
      text(cv, value, right, top + 43, 28, C.text, { font: 'bold', align: 'right' });
    };
    const gap = info.gap, minutes = gap >= 120 && gap % 60 === 0;
    row(0, 'Today', thousands(use.today));
    row(1, 'One request every', minutes ? gap / 60 + ' min' : thousands(gap) + ' s');
  }

  // Forgets what was typed, and that a new key was to be typed.
  clearDraft() {
    this.editing = false;
    this.why = '';
    this.sure.drop();
    this.board.reset();
  }
  // For the head unit's own bar of buttons: steps to the right and down (or back), and a press.
  move(dx, dy) { return this.cursor.move(dx, dy); }
  press() { return this.cursor.press(); }
}

module.exports = { KeyPage };
