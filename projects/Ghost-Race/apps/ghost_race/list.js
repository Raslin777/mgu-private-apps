'use strict';
// A list that a finger or the controller scrolls, in one or two columns read downwards. The page draws the rows.
const { C, text, button } = require('./look');
const GAP = 8, GUTTER = 14;

function arrow(cv, x, y, s, up, colour) {
  const d = up ? 1 : -1;
  cv.polyline([[x - s, y + d * s * 0.5], [x, y - d * s * 0.5], [x + s, y + d * s * 0.5]], 5, colour);
}
class List {
  constructor(o) { this.least = o.row; this.cols = o.cols || 1; this.y = 0; this.max = 0; this.high = o.row; this.rows = 1; this.n = 0; }
  reset() { this.y = 0; }
  scroll(dy) {
    if (typeof dy !== 'number' || !isFinite(dy)) return false;
    const y = Math.max(0, Math.min(this.max, this.y + dy)), moved = y !== this.y;
    this.y = y;
    return moved;
  }
  turn(way) {
    const first = way > 0 ? Math.floor(this.y / this.high) : Math.ceil(this.y / this.high);
    return this.scroll((first + way * this.rows * this.cols) * this.high - this.y);
  }
  // Two buttons to turn the page, w wide in all, and which rows show. Returns where what is left of them begins.
  turner(cv, right, y, h) {
    if (!this.max) return right;
    const w = 72, x1 = right - w, x0 = x1 - w - 8, a = this.y > 0, b = this.y < this.max;
    button(cv, x0, y, w, h, '', () => this.turn(-1), 'list:up');
    arrow(cv, x0 + w / 2, y + h / 2, 13, true, a ? C.text : C.faint);
    button(cv, x1, y, w, h, '', () => this.turn(1), 'list:down');
    arrow(cv, x1 + w / 2, y + h / 2, 13, false, b ? C.text : C.faint);
    return x0 - 16;
  }
  place() { const first = Math.round(this.y / this.high) + 1; return { first, last: Math.min(this.n, first + this.rows * this.cols - 1), n: this.n }; }
  // How many rows go into h, and how far n of them scroll. Before the buttons that turn the list are drawn.
  measure(cv, h, n) {
    this.n = n;
    this.rows = Math.max(1, Math.floor((h + GAP) / this.least));
    this.high = Math.floor((h + GAP) / this.rows);
    const page = this.rows * this.cols, tall = this.rows * this.high;
    this.max = Math.max(0, (cv.own ? n : Math.ceil(n / page) * page) * this.high - tall * this.cols);
    this.y = Math.max(0, Math.min(this.max, this.y));
    if (!cv.own) this.y = Math.floor(this.y / (tall * this.cols)) * tall * this.cols;
  }
  // row(i, x, y, w, h, seen) draws row i; seen: { y, h } is the part of it that shows, or null when too little does.
  draw(cv, x, y, w, h, n, row) {
    this.measure(cv, h, n);
    const tall = this.rows * this.high, bar = cv.own ? 18 : 0, wide = Math.floor((w - bar - GUTTER * (this.cols - 1)) / this.cols);
    if (cv.own) cv.clip(x - 4, y, w + 8, tall);
    for (let c = 0; c < this.cols; c++) {
      const from = this.y + c * tall, left = x + c * (wide + GUTTER);
      for (let i = Math.floor(from / this.high); i < n && i * this.high - from < tall; i++) {
        const top = y + i * this.high - from, high = this.high - GAP, a = Math.max(top, y), b = Math.min(top + high, y + tall);
        if (b > a) row(i, left, top, wide, high, b - a >= Math.min(44, high) ? { y: a, h: b - a } : null);
      }
    }
    if (cv.own) cv.noclip();
    if (cv.own && this.max > 0) {
      const long = Math.max(48, tall * tall * this.cols / (n * this.high)), b = { x: x + w - 6, y: y + (tall - GAP - long) * this.y / this.max, w: 6, h: long };
      cv.roundRect(b.x, y, b.w, tall - GAP, 3, '#ffffff12');
      cv.roundRect(b.x, b.y, b.w, b.h, 3, '#ffffff59');
      cv.scroll = { y, bar: b };          // tells the kit that a finger, or the controller, moves this list
    }
  }
}
// In place of a list: what is missing, and what to do about it.
function empty(cv, x, y, w, h, title, lines) {
  const top = y + h / 2 - 20 - lines.length * 16;
  text(cv, title, x + w / 2, top, 32, C.text, { font: 'bold', align: 'center', width: w - 40 });
  lines.forEach((s, i) => text(cv, s, x + w / 2, top + 48 + i * 36, 25, C.dim, { align: 'center', width: w - 40 }));
}
module.exports = { List, empty, arrow, GAP };
