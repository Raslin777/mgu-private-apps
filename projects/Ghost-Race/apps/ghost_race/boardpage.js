'use strict';
// The leaderboard: who is quickest, in stock and in tuned cars, and where the stock cars would stand among them.
const { C, text, button } = require('./look');
const { RACES, ORDER, many, ago } = require('./words');
const { List, empty } = require('./list');
const { row, said } = require('./rows');
const { Chooser } = require('./grouppage');

class BoardPage {
  constructor() { this.list = new List({ row: 84, cols: 2 }); this.stock = false; this.key = ''; this.group = null; this.open = null; this.chooser = new Chooser(); }
  scroll(dy) { return (this.open ? this.chooser : this.list).scroll(dy); }
  leave() { this.open = null; }
  draw(cv, area, w, now, act) {
    const X = area.x + 14, W = area.w - 28, T = area.y + 12, H = area.h - 18, cls = w.store.data.board === 'tuned' ? 'tuned' : 'stock', kind = w.race.course;
    const shut = () => { this.open = null; };
    if (this.open === 'group') { this.chooser.only(cv, X, T, W, H, w, this.group, 'All racers', (id) => { this.group = id; shut(); }, shut); return; }
    if (this.open) { this.chooser.member(cv, X, T, W, H, w, this.open, said(w, this.open).title, act, shut); return; }
    const g = this.group ? w.groups.get(this.group) : null; if (!g) this.group = null;
    const list = w.board(cls, kind, this.stock, this.group), key = cls + kind + this.stock + this.group; if (key !== this.key) { this.key = key; this.list.reset(); }
    let x = X;
    const chip = (label, on, run, name) => { const wide = Math.ceil(cv.textWidth(label, 23, { font: 'bold', literal: true })) + 40; button(cv, x, T, wide, 54, label, run, name, { on, size: 23, r: 27, colour: on ? C.text : '#cbd4de' }); x += wide + 8; };
    chip('Stock cars', cls === 'stock', () => act.board('stock'), 'class:stock');
    chip('Tuned cars', cls === 'tuned', () => act.board('tuned'), 'class:tuned');
    x += 14;
    const free = w.race.state !== 'run' && w.race.state !== 'lights';
    ORDER.forEach(k => chip(RACES[k], k === kind, free ? () => act.course(k) : null, 'race:' + k));
    x += 14;
    chip(this.stock ? 'Hide factory times' : 'Show factory times', this.stock, () => { this.stock = !this.stock; }, 'factory');
    chip(g ? g.name.slice(0, 14) : 'Group', !!g, () => { this.open = 'group'; }, 'group');
    const T2 = T + 66, y = T2 + 58, h = T + H - y;
    this.list.measure(cv, h, list.length);
    this.list.turner(cv, X + W, T, 54);
    const on = w.online, posted = list.reduce((n, e) => n + (e.type === 'board' ? 1 : 0), 0);
    const state = w.busy.board ? 'Looking for new runs…' : on.boardWhy ? on.boardWhy + (on.board ? ' This is the last one.' : '') : isFinite(on.boardAt) ? 'Updated ' + ago(on.now() - on.boardAt) : on.board ? 'The last one' : '';
    text(cv, (w.note ? w.note.text : posted ? many(posted) + (posted === 1 ? ' driver' : ' drivers') + '. Press one to race.' : 'No ' + RACES[kind] + ' runs in ' + cls + ' cars yet' + (g ? ' from this group' : '')), X + 6, T2 + 30, 24, w.note && w.note.bad ? C.warn : C.dim, { width: W * 0.55 });
    const wide = 150;
    button(cv, X + W - wide, T2, wide, 46, 'Refresh', act.refresh, 'refresh', { off: !!w.busy.board, size: 23 });
    text(cv, state, X + W - wide - 18, T2 + 30, 22, C.dim, { align: 'right', width: W * 0.35 });
    if (!list.length) { empty(cv, X, y, W, h, g && on.board ? 'Nobody of this group here' : on.board ? 'Be the first' : 'No leaderboard yet', g && on.board ? ['Try another race, tuned or stock cars, or all racers.'] : on.board ? ['Make a run on the Race page and post it.'] : ['It comes as soon as the head unit is online.']); return; }
    this.list.draw(cv, X, y, W, h, list.length, (i, rx, ry, rw, rh, seen) => { const e = list[i]; row(cv, rx, ry, rw, rh, seen, w, e, 'b:' + (e.type === 'stock' ? 's' + e.i : e.line.id), () => act.race(e), w.member(e) ? { sign: w.grouped(e) ? 'in' : 'add', run: () => { this.chooser.list.reset(); this.open = e; } } : null); });
  }
}
module.exports = { BoardPage };
