'use strict';
// Typing on the head unit: the keys; a cursor for a head unit where neither a finger nor the controller reaches the
// page; and the few small things that the two pages with a keyboard share.
const { C, text, button } = require('./look');

const GAP = 8;             // between two keys
const SURE_MS = 5000;      // a second press within this time counts as "yes", as with the kit's own buttons
const PARKED = 'Typing works while the car is parked';
const PASSENGER = 'For a passenger it can be allowed in Settings.';

// Digits, capitals and small letters each have their colour, on the keys and in what was typed. In this font 0 and O
// look much alike, and l and I are the same bar.
const INK = { digit: '#7fbcff', capital: '#ffcb66', small: C.text };
function ink(ch) { return ch >= '0' && ch <= '9' ? INK.digit : ch >= 'A' && ch <= 'Z' ? INK.capital : INK.small; }

// The keys on a grid of equal columns, so that a push of the controller goes straight on. A string is a row of
// characters, a pair is something else to press and the columns it is wide.
const KINDS = {
  key: { columns: 12, most: 200, rows: [
    ['1234567890', ['back', 2]],
    ['qwertyuiop', ['clear', 2]],
    ['asdfghjkl_', ['side', 2]],
    [['capitals', 1], 'zxcvbnm-.', ['main', 2]],
  ] },
  // Names and cars: the first letter of a word is a capital by itself, the capitals key holds them on.
  name: { columns: 10, most: 24, rows: [
    ['1234567890'],
    ['qwertyuiop'],
    ['asdfghjkl-'],
    [['capitals', 1], 'zxcvbnm', ['back', 2]],
    [['clear', 2], ['space', 5], ['main', 3]],
  ] },
  place: { columns: 10, most: 80, rows: [
    ['1234567890'],
    ['QWERTYUIOP'],
    ['ASDFGHJKL\''],
    ['ZXCVBNM-', ['back', 2]],
    [['clear', 2], ['space', 5], ['main', 3]],
  ] },
};

// The page inside its margins, the same on every page with a keyboard.
function inside(area) { return { x: area.x + 24, y: area.y + 24, w: area.w - 48, h: area.h - 48 }; }
// Where part i of n begins on a length that starts at `from`, in whole pixels, with GAP between two parts. What stands
// beside the keys takes the same rows by it.
function part(from, length, n, i) { return Math.round(from + i * (length + GAP) / n); }

// Text broken into at most `most` lines of `width`. What is left over is cut off with three dots by the caller's text().
function wrap(cv, str, size, width, most, font) {
  const o = { literal: true, font: font || 'label' }, out = [];
  String(str === null || str === undefined ? '' : str).split(/\s+/).forEach((word) => {
    if (!word) return;
    const last = out.length - 1, longer = last < 0 ? word : out[last] + ' ' + word;
    if (last >= 0 && (out.length === most || cv.textWidth(longer, size, o) <= width)) out[last] = longer;
    else out.push(word);
  });
  return out;
}

// A button that wants a second press. Only one at a time waits for it.
class Sure {
  constructor(now) { this.now = now || Date.now; this.key = null; this.until = 0; }
  waits(key) { const left = this.until - this.now(); return this.key === key && left > 0 && left <= SURE_MS; }
  press(key, run) {
    if (this.waits(key)) { this.key = null; return run(); }
    this.key = key;
    this.until = this.now() + SURE_MS;
    return undefined;
  }
  drop() { this.key = null; }
}

// Where the head unit's own bar of buttons is all there is to press with, this walks over a page instead of the
// controller. It knows no page: it takes the targets that the page has just drawn, and goes to the one nearest that
// way by the kit's own rule (display.js). With nothing further that way it comes back in at the other end.
class Cursor {
  constructor() { this.key = null; this.at = null; this.list = []; }

  // After a page has been drawn: cv.targets from number `from` on are its own. first: where to start.
  follow(cv, from, first) {
    const list = this.list;
    let at = null, start = null;
    list.length = 0;
    for (let i = from; i < cv.targets.length; i++) {
      const t = cv.targets[i];
      list.push(t);
      if (t.key === this.key) at = t;
      if (t.key === first) start = t;
    }
    // What it stood on is gone: to what is nearest to that place now.
    if (!at && this.key !== null && this.at) at = this._nearest(this.at);
    this.at = at || start || list[0] || null;
    if (this.at) this.key = this.at.key;
    if (this.at && !cv.own) this._ring(cv, this.at);
  }
  _ring(cv, t) {
    cv.strokeRoundRect(t.x - 4, t.y - 4, t.w + 8, t.h + 8, (t.r === undefined ? t.h / 2 : t.r) + 4, 3, C.text);
  }
  _nearest(p) {
    let best = null, least = Infinity;
    this.list.forEach((t) => {
      const far = Math.abs(t.x + t.w / 2 - p.x - p.w / 2) + Math.abs(t.y + t.h / 2 - p.y - p.h / 2);
      if (far < least) { least = far; best = t; }
    });
    return best;
  }
  // The next picture starts at the page's first choice again.
  home() { this.key = null; this.at = null; }

  // Steps to the right (dx) and down (dy), or back. True if it went anywhere.
  move(dx, dy) {
    const from = this.key;
    for (let i = Math.min(20, Math.abs(dx)); i > 0; i--) this._step(dx < 0 ? -1 : 1, 0);
    for (let i = Math.min(20, Math.abs(dy)); i > 0; i--) this._step(0, dy < 0 ? -1 : 1);
    return this.key !== from;
  }
  _step(sx, sy) {
    const c = this.at;
    if (!c) return;
    const x = c.x + c.w / 2, y = c.y + c.h / 2;
    let on = null, least = Infinity, round = null, back = Infinity;
    this.list.forEach((t) => {
      if (t === c) return;
      const dx = t.x + t.w / 2 - x, dy = t.y + t.h / 2 - y;
      const ahead = sx ? dx * sx : dy * sy, side = Math.abs(sx ? dy : dx);
      if (ahead > 4) { if (ahead + 2 * side < least) { least = ahead + 2 * side; on = t; } }
      else if (ahead < -4 && ahead + 4 * side < back) { back = ahead + 4 * side; round = t; }
    });
    const to = on || round;
    if (to) { this.at = to; this.key = to.key; }
  }
  press() {
    if (!this.at) return false;
    this.at.run();
    return true;
  }
}

// A sign for "take the last one off": s is half its width.
function eraser(cv, x, y, s, c) {
  const w = s * 0.13, nose = x - s * 0.42, end = x + s, top = y - s * 0.66, low = y + s * 0.66;
  cv.line(x - s, y, nose, top, w, c);
  cv.line(nose, top, end, top, w, c);
  cv.line(end, top, end, low, w, c);
  cv.line(end, low, nose, low, w, c);
  cv.line(nose, low, x - s, y, w, c);
  cv.line(x - s * 0.02, y - s * 0.27, x + s * 0.52, y + s * 0.27, w, c);
  cv.line(x - s * 0.02, y + s * 0.27, x + s * 0.52, y - s * 0.27, w, c);
}

// A place on the page that has nothing to press now: what is the matter, and a second sentence. parked: under the sign
// for a parked car.
function notice(cv, a, title, note, parked) {
  let lines = wrap(cv, note, 24, a.w - 56, 3);
  // Lines of about one length: no single word is left for the last one.
  for (let i = 1, least = lines.length; least > 1 && i < 9; i++) {
    const closer = wrap(cv, note, 24, (a.w - 56) * (1 - i * 0.05), 3 + 1);
    if (closer.length > least) break;
    lines = closer;
  }
  const x = a.x + a.w / 2, high = (parked ? 96 : 0) + 24 + lines.length * 34;
  let y = Math.round(a.y + (a.h - high) / 2);
  cv.roundRect(a.x, a.y, a.w, a.h, 18, '#ffffff08');
  if (parked) {
    cv.roundRect(x - 32, y, 64, 64, 14, C.blueDark);
    text(cv, 'P', x, y + 48, 46, C.text, { font: 'bold', align: 'center' });
    y += 96;
  }
  text(cv, title, x, y + 22, 28, C.text, { font: 'bold', align: 'center', width: a.w - 40 });
  lines.forEach((s, i) => text(cv, s, x, y + 60 + i * 34, 24, C.dim, { align: 'center', width: a.w - 40 }));
}

class Keyboard {
  // kind: 'key' (both cases, digits, _ - .) or 'place' (words with a capital each, digits, space).
  // opts: now (the clock, for tests), changed (called after the text has changed).
  constructor(kind, opts) {
    const k = KINDS[kind], o = opts || {};
    if (!k) throw new Error('no such keyboard');
    this.kind = kind;
    this.text = '';
    this.at = null;            // the place in the text where typing goes on: so many characters before it. null: its end
    this.most = k.most;
    this.capitals = kind === 'name';
    this.lock = false;         // the capitals key was pressed
    this.locked = false;
    this.changed = o.changed || null;
    this.sure = new Sure(o.now);
    this.cursor = new Cursor();
    this.page = {};
    this.columns = k.columns;
    this.rows = k.rows.length;
    this.keys = [];
    k.rows.forEach((row, r) => {
      let col = 0;
      const add = (act, ch, span) => {
        // A key is named by its place. So the name stays when capitals come on, and gives nothing away.
        const key = { act, ch, row: r, col, span, name: act === 'type' ? 'k' + r + '.' + col : act, run: null };
        key.run = () => this._pressed(key);
        this.keys.push(key);
        col += span;
      };
      row.forEach((some) => {
        if (typeof some === 'string') some.split('').forEach(ch => add('type', ch, 1)); else add(some[0], '', some[1]);
      });
    });
    this.first = 'k1.0';
  }

  // area: where the keys go, no margin of its own. o: off (typing is locked; note: a second line then), page (the
  // page has a cursor of its own), main and side: { label, run, off } for the keys that are the page's. Without
  // `side` the main key takes its place too.
  draw(cv, area, o) {
    const s = o || {}, from = cv.targets.length;
    this.locked = !!s.off;
    this.page = s;
    if (s.off) notice(cv, area, PARKED, s.note, true);
    else {
      const across = i => part(area.x, area.w, this.columns, i), down = i => part(area.y, area.h, this.rows, i);
      for (let i = 0; i < this.keys.length; i++) {
        const k = this.keys[i], tall = k.act === 'main' && this.kind === 'key' && !s.side;
        if (k.act === 'side' && !s.side) continue;
        const x = across(k.col), y = down(tall ? k.row - 1 : k.row);
        this._key(cv, k, x, y, across(k.col + k.span) - GAP - x, down(k.row + 1) - GAP - y);
      }
    }
    if (!s.page) this.cursor.follow(cv, from, this.first);
  }
  _key(cv, k, x, y, w, h) {
    const size = Math.min(26, h * 0.42);
    if (k.act === 'type') {
      const ch = this.capitals ? k.ch.toUpperCase() : k.ch;
      button(cv, x, y, w, h, ch, k.run, k.name, { size: 34, r: 12, colour: this.kind === 'key' ? ink(ch) : C.text });
    } else if (k.act === 'main' || k.act === 'side') {
      const p = this.page[k.act] || {};
      button(cv, x, y, w, h, p.label || '', null, k.name, { main: k.act === 'main' && !p.off, off: p.off, size, r: 12 });
      // It can be stood on even when it does nothing just now: the controller would lose its place otherwise.
      cv.target(x, y, w, h, k.run, k.name, 12);
    } else if (k.act === 'back') {
      button(cv, x, y, w, h, '', k.run, k.name, { r: 12 });
      const wide = cv.textWidth('Delete', size, { font: 'bold', literal: true }), left = x + (w - wide - 46) / 2;
      eraser(cv, left + 17, y + h / 2, 17, C.text);
      text(cv, 'Delete', left + 46, y + h / 2 + size * 0.36, size, C.text, { font: 'bold' });
    } else if (k.act === 'clear') {
      const waits = this.sure.waits('clear');
      const label = waits ? 'Press again' : 'Clear';
      button(cv, x, y, w, h, label, k.run, k.name, { size, r: 12, colour: waits ? C.bad : C.text });
    } else if (k.act === 'capitals') {
      const on = this.capitals;
      button(cv, x, y, w, h, 'ABC', k.run, k.name, { size, r: 12, on, colour: on ? INK.capital : C.text });
    } else button(cv, x, y, w, h, 'Space', k.run, k.name, { size, r: 12, colour: C.dim });
  }

  _pressed(k) {
    if (this.locked) return undefined;
    if (k.act !== 'clear') this.sure.drop();
    if (k.act === 'type') this.type(this.capitals ? k.ch.toUpperCase() : k.ch);
    else if (k.act === 'space') this.type(' ');
    else if (k.act === 'capitals') { this.capitals = !this.capitals; this.lock = this.capitals; }
    else if (k.act === 'back') this._put('');
    else if (k.act === 'clear') {
      if (this.kind === 'place' || !this.text) this._set('');
      else this.sure.press('clear', () => this._set(''));
    } else {
      const p = this.page[k.act];
      return p && !p.off && p.run ? p.run() : undefined;
    }
    return undefined;
  }
  // One character more, as if its key had been pressed.
  type(ch) {
    let c = ch;
    if (this.text.length >= this.most) return;
    if (this.kind === 'name') {
      if (c === ' ' && (!this.text || this.text.slice(-1) === ' ')) return;
      this._put(c);
      if (!this.lock) this.capitals = c === ' ';
      return;
    }
    if (this.kind === 'place') {
      if (c === ' ' && (!this.text || this.text.slice(-1) === ' ')) return;
      // "Lake Shore Dr", "O'Hare", but "Macy's"
      c = /(^|[ -])(\w')?$/.test(this.text) ? c.toUpperCase() : c.toLowerCase();
    }
    this._put(c);
  }
  // Puts a character in where typing goes on, or takes off the one before it ('').
  _put(c) {
    const i = this.at === null ? this.text.length : this.at, from = c ? i : Math.max(0, i - 1);
    if (this.at !== null) this.at = from + c.length;
    this._set(this.text.slice(0, from) + c + this.text.slice(i));
  }
  _set(value) {
    if (this.at !== null && this.at >= value.length) this.at = null;
    if (value === this.text) return;
    this.text = value;
    if (this.changed) this.changed();
  }
  // Empty again, as it was at first.
  reset() { this.capitals = this.kind === 'name'; this.lock = false; this.sure.drop(); this._set(''); }

  move(dx, dy) { return this.cursor.move(dx, dy); }
  press() { return this.cursor.press(); }
}

module.exports = { Keyboard, Cursor, Sure, ink, inside, part, wrap, notice, PARKED, PASSENGER, GAP };
