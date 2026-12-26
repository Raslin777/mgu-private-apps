'use strict';
// The driver's groups: all of them, and one of them with its cars and racers, to add, to remove and to race.
const { C, text, button, panel } = require('./look');
const { List, empty } = require('./list');
const { row } = require('./rows');
const { Keyboard, Sure } = require('./keyboard');
const { holds, LONG } = require('./groups');

// Groups to choose from, in three columns: to put something in or take it out, or to see only one of them.
class Chooser {
  constructor() { this.list = new List({ row: 92, cols: 1 }); }
  scroll(dy) { return this.list.scroll(dy); }
  // items: [{ key, name, line, on, run }]
  draw(cv, X, T, W, H, title, hint, items, leave) {
    const cols = 3, wide = Math.floor((W - 18 - (cols - 1) * 10) / cols), n = Math.ceil(items.length / cols);
    button(cv, X, T, 150, 56, 'Back', leave, 'leave', { size: 25 });
    this.list.measure(cv, H - 112, n);
    const end = this.list.turner(cv, X + W, T, 56);
    text(cv, title, X + 176, T + 39, 32, C.text, { font: 'bold', width: end - X - 190 });
    text(cv, hint, X + 6, T + 92, 24, C.dim, { width: W - 12 });
    this.list.draw(cv, X, T + 112, W, H - 112, n, (r, rx, ry, rw, rh, seen) => {
      for (let c = 0; c < cols && r * cols + c < items.length; c++) {
        const it = items[r * cols + c], x = rx + c * (wide + 10);
        button(cv, x, ry, wide, rh, '', null, '', { on: it.on, r: 16 });
        text(cv, it.name, x + 22, ry + rh / 2 + (it.line ? -3 : 9), 27, C.text, { font: 'bold', width: wide - 90 });
        if (it.line) text(cv, it.line, x + 22, ry + rh / 2 + 26, 21, C.dim, { width: wide - 90 });
        if (it.on) cv.polyline([[x + wide - 52, ry + rh / 2], [x + wide - 42, ry + rh / 2 + 10], [x + wide - 24, ry + rh / 2 - 12]], 5, C.blue);
        if (seen) cv.target(x, seen.y, wide, seen.h, it.run, it.key, 16);
      }
    });
  }
  // In which groups something is; every press puts it in or takes it out.
  member(cv, X, T, W, H, w, e, title, act, leave) {
    const items = w.groups.list.map(g => ({ key: 'g:' + g.id, name: g.name, line: holds(g), on: w.inGroup(g.id, e), run: () => act.member(g.id, e) }));
    items.push({ key: 'g:new', name: 'New group', line: 'with this in it', on: false, run: () => act.newGroup(e) });
    this.draw(cv, X, T, W, H, title, w.note ? w.note.text : 'Press a group to add it there, press again to take it out.', items, leave);
  }
  // Only the cars and racers of one group. now: its id, or null for all.
  only(cv, X, T, W, H, w, now, all, pick, leave) {
    const items = [{ key: 'g:', name: all, line: '', on: now === null, run: () => pick(null) }].concat(w.groups.list.map(g => ({ key: 'g:' + g.id, name: g.name, line: holds(g), on: g.id === now, run: () => pick(g.id) })));
    this.draw(cv, X, T, W, H, 'Group', 'Show only the cars and racers of one group.', items, leave);
  }
}

class GroupPage {
  constructor(now) {
    this.id = null;                  // the group that is open
    this.typing = false;
    this.cards = new List({ row: 118, cols: 2 }); this.list = new List({ row: 84, cols: 2 });
    this.board = new Keyboard('name', { now, changed: () => { this.why = ''; } }); this.board.most = LONG;
    this.sure = new Sure(now); this.why = '';
  }
  scroll(dy) { return this.typing ? false : (this.id ? this.list : this.cards).scroll(dy); }
  leave() { this.typing = false; this.sure.drop(); }
  _open(id) { this.id = id; this.list.reset(); this.sure.drop(); }
  _type() { this.board.reset(); this.why = ''; this.typing = true; }

  draw(cv, area, w, now, act) {
    const X = area.x + 14, W = area.w - 28, T = area.y + 12, H = area.h - 18, g = this.id ? w.groups.get(this.id) : null;
    if (!g) { this.id = null; this.typing = false; }
    if (g && this.typing) this._name(cv, X, T, W, H, w, g, act);
    else if (g) this._one(cv, X, T, W, H, w, g, act);
    else this._all(cv, X, T, W, H, w, act);
  }
  _all(cv, X, T, W, H, w, act) {
    const all = w.groups.list, top = T + 76, high = H - 76;
    text(cv, 'Groups', X + 6, T + 42, 36, C.text, { font: 'bold' });
    button(cv, X + W - 230, T, 230, 58, 'New group', () => { const id = act.newGroup(null); if (id) { this._open(id); if (!w.locked()) this._type(); } }, 'new', { main: true, size: 25 });
    this.cards.measure(cv, high, all.length);
    const end = this.cards.turner(cv, X + W - 246, T, 58);
    text(cv, w.note ? w.note.text : 'Cars and racers you want to keep together.', X + 170, T + 40, 25, w.note && w.note.bad ? C.warn : C.dim, { width: end - X - 190 });
    if (!all.length) { empty(cv, X, top, W, high, 'No groups yet', ['Press New group, then add cars and racers to it.']); return; }
    this.cards.draw(cv, X, top, W, high, all.length, (i, x, y, rw, h, seen) => {
      const g = all[i], names = w.namesIn(g, 3);
      panel(cv, x, y, rw, h, 18);
      text(cv, g.name, x + 24, y + h / 2 - (names ? 20 : -10), 31, C.text, { font: 'bold', width: rw - 250 });
      text(cv, holds(g), x + rw - 24, y + h / 2 - (names ? 20 : -10), 24, C.dim, { align: 'right' });
      if (names) text(cv, names, x + 24, y + h / 2 + 24, 23, C.dim, { width: rw - 48 });
      if (seen) cv.target(x, seen.y, rw, seen.h, () => this._open(g.id), 'open:' + g.id, 18);
    });
  }
  _one(cv, X, T, W, H, w, g, act) {
    const list = w.members(g.id), T2 = T + 68, top = T + 136, high = H - 136, waits = this.sure.waits('del' + g.id);
    button(cv, X, T, 150, 56, 'Back', () => { this.id = null; }, 'leave', { size: 25 });
    this.list.measure(cv, high, list.length);
    const end = this.list.turner(cv, X + W, T, 56), wide = cv.textWidth(g.name, 34, { font: 'bold', literal: true });
    text(cv, g.name, X + 176, T + 40, 34, C.text, { font: 'bold', width: 560 });
    text(cv, w.note ? w.note.text : holds(g), X + 176 + Math.min(560, wide) + 24, T + 39, 25, w.note && w.note.bad ? C.warn : C.dim, { width: end - X - 210 - Math.min(560, wide) });
    let x = X;
    const b = (label, run, key, o) => { const bw = Math.ceil(cv.textWidth(label, 24, { font: 'bold', literal: true })) + 56; button(cv, x, T2, bw, 56, label, run, key, Object.assign({ size: 24 }, o)); x += bw + 10; };
    b('Add or remove', () => act.add(g.id), 'add', { main: true });
    b('Race them', () => act.raceGroup(g.id), 'rivals', { off: !list.length });
    b('Leaderboard', () => act.boardGroup(g.id), 'board', { off: !g.racers.length });
    b('Rename', () => this._type(), 'rename');
    b(waits ? 'Press again' : 'Delete group', () => this.sure.press('del' + g.id, () => { act.dropGroup(g.id); this.id = null; }), 'delete', { colour: waits ? C.bad : C.text });
    if (!list.length) { empty(cv, X, top, W, high, 'Nobody in it yet', ['Press Add or remove and mark cars and racers in the list.', 'Racers can be added once they have a run on the leaderboard.']); return; }
    this.list.draw(cv, X, top, W, high, list.length, (i, rx, ry, rw, rh, seen) => {
      const e = list[i];
      row(cv, rx, ry, rw, rh, seen, w, e, 'm:' + e.id, () => act.race(e), { sign: 'remove', run: () => act.take(g.id, e.m) });
    });
  }
  _name(cv, X, T, W, H, w, g, act) {
    const off = w.locked(), b = this.board, said = b.text.trim();
    button(cv, X, T, 150, 76, 'Back', () => { this.typing = false; }, 'leave', { size: 25 });
    panel(cv, X + 166, T, W - 166, 76, 16);
    text(cv, b.text || g.name, X + 190, T + 36, 30, b.text ? C.text : C.faint, { font: 'bold', width: W - 230 });
    text(cv, this.why || 'A name for this group.', X + 190, T + 64, 21, this.why ? C.warn : C.dim, { width: W - 230 });
    b.draw(cv, { x: X, y: T + 88, w: W, h: H - 88 }, { off, page: true, note: 'The group is called ' + g.name + ' for now.', main: { label: said ? 'Save' : 'Keep ' + g.name, run: () => { this.why = said ? act.nameGroup(g.id, said) : ''; if (!this.why) this.typing = false; } } });
  }
}
module.exports = { GroupPage, Chooser };
