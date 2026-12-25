'use strict';
// The list of all alerts: first those on the driver's road, for either side, and near, then the others, each the
// nearest first (ahead.js).
// It has two columns that are read downwards: the list runs from the foot of the left one on to the top of the right
// one, and scrolling moves both. A press on a row shows that alert on the map.
const { C, text, panel, button } = require('./look');
const { icon, sign } = require('./icons');
const { status, plain, sane, OTHER } = require('./overlay');
const words = require('./words');

const EDGE = 14, GAP = 8, GUTTER = 14, ROW = 84;          // ROW: the least height of a row with the gap under it
const LABEL = { literal: true }, BOLD = { font: 'bold', literal: true };
// The filters: their name, the kinds of alerts in them, and what is missing when there are none.
const GROUPS = [
  { name: 'All', kinds: null, none: 'No alerts around you' },
  { name: 'Police', kinds: ['police', 'camera'], none: 'No police reports around you' },
  { name: 'Accidents', kinds: ['accident'], none: 'No accidents around you' },
  { name: 'Hazards', kinds: ['hazard', 'works', 'weather', 'other'], none: 'No hazards around you' },
  { name: 'Traffic', kinds: ['jam', 'closed'], none: 'No traffic or closed roads around you' },
];
const WHERE = { route: 'On your route', road: 'Ahead on your road', other: 'Other side', near: 'Nearby', far: 'In the area', back: 'Behind you' };
// Why the list is empty, by the state of the Waze data: a title and a sentence.
const EMPTY = {
  nokey: ['The alerts need an API key', 'The reports come from Waze through a key of your own. Type it once on the API key page.'],
  badkey: ['The key was refused', 'Check it on the API key page, or type a new one.'],
  limit: ['The request limit is reached', 'The app asks Waze again later. How many requests it may send is in Settings.'],
  offline: ['No internet', 'The alerts come as soon as the head unit is online.'],
  busy: ['Waze does not answer', 'The app asks again by itself.'],
  place: ['Waiting for the car\'s position', 'Then the app asks for the alerts around you.'],
  asking: ['Asking Waze', 'The first answer takes a few seconds.'],
};

const number = v => typeof v === 'number' && isFinite(v);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const groupOf = (kind) => { for (let i = 1; i < GROUPS.length; i++) if (GROUPS[i].kinds.indexOf(kind) >= 0) return i; return 3; };

class AlertsPage {
  constructor() {
    this.group = 0;
    this.y = 0;                 // how far the list is scrolled, in pixels of the drawing
    this.max = 0;               // the furthest it can go
    this.high = ROW;            // the height of a row
    this.rows = 5;              // rows in a column
    this.list = [];             // the alerts of the group, as shown
    this.from = null;           // the list they were taken from
    this.count = GROUPS.map(() => 0);
    this.chips = GROUPS.map((g, i) => ({ x: 0, w: 0, run: () => this.filter(i) }));
    this.mark = null;           // the row chosen with the head unit's own buttons: its alert's id
    this.act = null;
    this.toKey = false;         // nothing to list: the page with the key would help
  }

  // Back to the nearest alert.
  reset() { this.y = 0; this.mark = null; }
  // Shows one group of alerts: 0 all, then police, accidents, hazards, traffic.
  filter(i) {
    if (!number(i) || !GROUPS[i] || i === this.group) return false;
    this.group = i;
    this.from = null;
    this.reset();
    return true;
  }
  // Moves the list by so many pixels. True when it moved.
  scroll(dy) {
    if (!number(dy)) return false;
    const y = clamp(this.y + dy, 0, this.max), moved = y !== this.y;
    this.y = y;
    return moved;
  }
  // One screenful on (1) or back (-1), so that rows stand whole again.
  turn(way) {
    const first = way > 0 ? Math.floor(this.y / this.high) : Math.ceil(this.y / this.high);
    return this.scroll((first + way * this.rows * 2) * this.high - this.y);
  }
  // For the head unit's own buttons, where the page has none: moves the mark by so many rows, and opens its alert.
  move(rows) {
    const n = this.list.length, at = this._marked();
    if (!n || !number(rows)) return false;
    const to = clamp(at + Math.round(rows), 0, n - 1);
    this.mark = this.list[to].id;
    return to !== at;
  }
  press() {
    const act = this.act, item = this.list[this._marked()];
    if (!act) return false;
    if (item) { this._open(item.id); return true; }
    if (this.toKey) { act.tab(3); return true; }
    return false;
  }
  _open(id) { this.act.choose(id); this.act.tab(0); }
  _marked() {
    for (let i = 0; i < this.list.length; i++) if (this.list[i].id === this.mark) return i;
    return 0;
  }

  // The alerts of the group, taken anew only when the app has sorted them anew.
  _take(items) {
    if (items === this.from) return;
    const at = this._marked(), seen = {};
    this.from = items;
    this.count.fill(0);
    this.list = [];
    (Array.isArray(items) ? items : []).forEach((item) => {
      if (!item || typeof item !== 'object' || seen['_' + item.id]) return;
      seen['_' + item.id] = true;
      const g = groupOf(item.kind);
      this.count[0]++;
      this.count[g]++;
      if (!this.group || g === this.group) this.list.push(item);
    });
    // The alert with the mark is gone: the mark stays where it was.
    const n = this.list.length;
    if (this.mark !== null && n && !this.list.some(o => o.id === this.mark)) this.mark = this.list[Math.min(at, n - 1)].id;
  }

  draw(cv, area, hud, act) {
    const h = hud || {}, own = cv.own === true, units = h.units === 'km' ? 'km' : 'mi';
    this.act = act;
    if (!own) this.filter(0);          // (nothing there could change it back)
    this._take(h.items);
    const left = area.x + EDGE, right = area.x + area.w - EDGE, top = area.y + (own ? 80 : 54), n = this.list.length;
    this.rows = Math.max(1, Math.floor((area.y + area.h - 4 - top) / ROW));
    this.high = Math.floor((area.y + area.h - 4 - top) / this.rows);
    const tall = this.rows * this.high, wide = Math.floor((right - left - GUTTER - (own ? GUTTER + 6 : 0)) / 2);
    this.max = Math.max(0, n * this.high - tall * 2);
    if (!own) this.y = Math.floor(this._marked() / (this.rows * 2)) * tall * 2;
    else this.y = clamp(this.y, 0, this.max);
    this.toKey = false;
    if (own) this._places(cv, left, right, area.y + 12);
    if (n) {
      const chosen = own ? h.chosen ? h.chosen.id : null : this.list[this._marked()].id;
      if (own) cv.clip(area.x, top, area.w, tall);
      for (let col = 0; col < 2; col++) this._column(cv, left + col * (wide + GUTTER), top, wide, tall, this.y + col * tall, units, chosen);
      if (own) cv.noclip();
      // (where nothing is cut off, a row that stands half over the edge is painted over)
      if (this.y % this.high) { cv.fillRect(area.x, area.y, area.w, top - area.y, C.page); cv.fillRect(area.x, top + tall, area.w, area.y + area.h - top - tall, C.page); }
    } else this._empty(cv, area, top, h, act);
    if (own) this._head(cv, right, area.y + 12, h, n); else this._title(cv, left, right, area.y + 36, h, n);
    if (own && this.max > 0) {
      const long = Math.max(48, tall * tall * 2 / (n * this.high)), bar = { x: right - 6, y: top + (tall - GAP - long) * this.y / this.max, w: 6, h: long };
      cv.roundRect(bar.x, top, bar.w, tall - GAP, 3, '#ffffff12');
      cv.roundRect(bar.x, bar.y, bar.w, bar.h, 3, '#ffffff59');
      cv.scroll = { y: top, bar };          // tells the kit that a finger, or the controller, moves this list
    }
  }

  // The part of the list from `from` on, as high as a column.
  _column(cv, x, top, w, tall, from, units, chosen) {
    const high = this.high, h = high - GAP;
    for (let i = Math.floor(from / high); i < this.list.length && i * high - from < tall; i++) {
      const y = top + i * high - from, item = this.list[i];
      if (y + h <= top) continue;
      this._row(cv, x, y, w, h, item, units, item.id === chosen);
      if (!cv.own) continue;
      const y0 = Math.max(y, top), y1 = Math.min(y + h, top + tall);
      if (y1 - y0 >= 56) cv.target(x, y0, w, y1 - y0, () => this._open(item.id), 'alert:' + item.id, 16);
    }
  }
  _row(cv, x, y, w, h, item, units, marked) {
    // Without the head unit's renderer every pixel costs time: a line between the rows, and a ground only for the mark.
    if (cv.own) panel(cv, x, y, w, h, 16);
    else cv.fillRect(x, y + h + GAP / 2 - 1, w, 1, C.line);
    if (marked) { cv.roundRect(x, y, w, h, 16, C.blueSoft); cv.strokeRoundRect(x, y, w, h, 16, 3, C.blue); }
    const one = y + h / 2 - 6, two = y + h / 2 + 25, end = x + w - 18, start = x + 86, mid = end - 200, room = mid - 134 - start;
    const mine = item.on === 'route' || item.on === 'road';
    icon(cv, item.kind, x + 44, y + h / 2, 27, item.on === 'other');
    text(cv, plain(item.title) || 'Alert', start, one, 28, C.text, { font: 'bold', width: room });
    const street = plain(item.street), city = plain(item.city), place = street && city ? street + ', ' + city : street || city;
    if (place) text(cv, place, start, two, 22, C.dim, { width: room });
    if (sane(item.metres)) text(cv, words.distance(item.metres, units), end, one + 2, 32, mine ? C.text : '#cbd4de', { font: 'bold', align: 'right' });
    if (has(WHERE, item.on)) text(cv, WHERE[item.on], end, two, 22, mine ? '#6fb0ff' : item.on === 'other' ? OTHER : C.dim, { align: 'right', width: 180 });
    if (number(item.age)) text(cv, words.ago(item.age), mid, one, 22, C.dim, { align: 'right', width: 126 });
    if (number(item.up) && item.up >= 1) {
      const up = String(Math.floor(item.up));
      text(cv, up, mid, two, 22, C.dim, { align: 'right' });
      sign(cv, 'thumb', mid - cv.textWidth(up, 22, LABEL) - 17, two - 8, 22, C.dim);
    }
  }

  // The filters, and the buttons to turn the list. The controller's knob goes through what can be pressed in the order
  // it is named here, so these come before the rows. They are drawn after them: a row may stand half above the list.
  _places(cv, left, right, y) {
    let x = left;
    this.chips.forEach((chip, i) => {
      chip.x = x;
      chip.w = cv.textWidth(GROUPS[i].name, 24, BOLD) + cv.textWidth(String(this.count[i]), 22, LABEL) + 54;
      cv.target(x, y, chip.w, 56, chip.run, 'group:' + GROUPS[i].name, 28);
      x += chip.w + 10;
    });
    if (!this.max) return;
    cv.target(right - 162, y, 76, 56, () => this.turn(-1), 'previous', 16);
    cv.target(right - 76, y, 76, 56, () => this.turn(1), 'next', 16);
  }
  _head(cv, right, y, hud, n) {
    let end = right;
    this.chips.forEach((chip, i) => {
      const on = i === this.group, name = GROUPS[i].name;
      button(cv, chip.x, y, chip.w, 56, '', null, '', { on, r: 28 });
      text(cv, name, chip.x + 22, y + 37, 24, on ? C.text : '#cbd4de', { font: 'bold' });
      text(cv, String(this.count[i]), chip.x + 32 + cv.textWidth(name, 24, BOLD), y + 36, 22, on ? '#a9cdff' : C.dim);
    });
    if (this.max > 0) {
      const first = Math.round(this.y / this.high) + 1, place = first + ' to ' + Math.min(n, first + this.rows * 2 - 1) + ' of ' + n;
      button(cv, end - 162, y, 76, 56, '', null, '');
      sign(cv, 'up', end - 124, y + 28, 36, this.y <= 0 ? C.faint : C.text);
      button(cv, end - 76, y, 76, 56, '', null, '');
      sign(cv, 'down', end - 38, y + 28, 36, this.y >= this.max ? C.faint : C.text);
      end -= 180;
      text(cv, place, end, y + 36, 22, C.dim, { align: 'right' });
      // (room for the longest, so that what stands beside it does not move while the list does)
      end -= cv.textWidth(n + ' to ' + n + ' of ' + n, 22, LABEL) + 26;
    }
    const last = this.chips[this.chips.length - 1];
    if (n) this._state(cv, last.x + last.w + 20, end, y + 36, hud);
  }
  // Without buttons: what the list is, and where in it the page stands.
  _title(cv, left, right, y, hud, n) {
    text(cv, 'Alerts around you', left, y, 28, C.text, { font: 'bold' });
    if (!n) return;
    const first = Math.round(this.y / this.high) + 1, place = 'Your way first, ' + first + ' to ' + Math.min(n, first + this.rows * 2 - 1) + ' of ' + n;
    text(cv, place, right, y, 22, C.dim, { align: 'right' });
    this._state(cv, left + 420, right - cv.textWidth(place, 22, LABEL) - 40, y, hud);
  }
  // How old the list is, or why it is not newer. Left out where there is no room for it.
  _state(cv, from, to, y, hud) {
    const s = status(hud), w = cv.textWidth(s.text, 22, LABEL);
    if (to - from < w + 24) return;
    cv.circle(to - w - 14, y - 8, 5, s.tone === 'warn' ? C.warn : s.tone === 'wait' ? C.faint : C.good);
    text(cv, s.text, to, y, 22, s.tone === 'warn' ? C.text : C.dim, { align: 'right' });
  }

  _empty(cv, area, top, hud, act) {
    const w = hud.waze || {}, known = this.count[0] > 0 || hud.demo || number(w.age) && (w.state === 'ok' || w.state === 'asking');
    const say = !known && has(EMPTY, w.state) ? EMPTY[w.state] : known ? null : EMPTY.asking;
    const middle = area.x + area.w / 2, y = (top + area.y + area.h) / 2, key = !!say && (w.state === 'nokey' || w.state === 'badkey');
    const title = say ? say[0] : GROUPS[this.group].none, all = this.count[0];
    const line = say ? say[1] : this.group && all ? 'Waze has ' + all + (all === 1 ? ' alert' : ' alerts') + ' of other kinds here.' : 'Waze has no reports here at the moment.';
    const up = key && cv.own ? 60 : 24;
    this.toKey = key;
    text(cv, title, middle, y - up, 36, C.text, { align: 'center', font: 'bold', width: area.w - 80 });
    text(cv, line, middle, y - up + 46, 26, C.dim, { align: 'center', width: area.w - 80 });
    if (key && cv.own) button(cv, middle - 170, y + 24, 340, 72, w.state === 'nokey' ? 'Type your API key' : 'Open the key page', () => act.tab(3), 'key', { main: true, size: 28, r: 20 });
  }
}
module.exports = { AlertsPage, GROUPS };
