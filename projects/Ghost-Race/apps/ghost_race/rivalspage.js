'use strict';
// Who to race: thousands of stock cars, the drivers on the leaderboard and one's own runs, and the filters to find one.
const { C, text, button, panel } = require('./look');
const { RACES, DRIVES, number, sec, many } = require('./words');
const { List, empty, arrow } = require('./list');
const { row, said } = require('./rows');
const { Chooser } = require('./grouppage');
const { holds } = require('./groups');
const { Keyboard } = require('./keyboard');

const KIND = { C: 'Cars', T: 'SUVs and trucks' }, SORTS = [['quick', 'Quickest'], ['name', 'By name'], ['new', 'Newest'], ['power', 'Most power']];
const first = s => String(s).replace(/^./, c => c.toUpperCase());
// The filters one picks a value for: their name while open, and how a value reads.
const PICK = [
  { what: 'make', name: 'Make', all: 'All makes' }, { what: 'model', name: 'Model', all: 'All models' }, { what: 'year', name: 'Year', all: 'All years' },
  { what: 'kind', name: 'Type', all: 'All types', say: v => KIND[v] || first(v) }, { what: 'power', name: 'Power', all: 'All kinds of power', say: first },
  { what: 'drive', name: 'Drive', all: 'All drives', say: v => ({ F: 'Front', R: 'Rear', A: 'All-wheel' })[v] || DRIVES[v] || String(v) }, { what: 'gearbox', name: 'Gearbox', all: 'All gearboxes', say: first },
];

class RivalsPage {
  constructor(now) {
    this.list = new List({ row: 84, cols: 2 }); this.values = new List({ row: 70, cols: 1 });
    this.open = null;                // the filter whose values show, 'text' for the keyboard, or the row that goes into a group
    this.chooser = new Chooser();
    this.board = new Keyboard('place', { now }); this.key = '';
  }
  scroll(dy) { return this.open === 'text' ? false : (!this.open ? this.list : this.open === 'group' || typeof this.open === 'object' ? this.chooser : this.values).scroll(dy); }
  leave() { this.open = null; }

  draw(cv, area, w, now, act) {
    const X = area.x + 14, W = area.w - 28, shut = () => { this.open = null; }, group = w.adding ? w.groups.get(w.adding) : null;
    let T = area.y + 12, H = area.h - 18;
    if (group && !this.open) { this._adding(cv, X, T, W, w, group, act); T += 70; H -= 70; }
    if (this.open === 'group') { this.chooser.only(cv, X, T, W, H, w, w.filter.group || null, 'All rivals', (id) => { shut(); act.filter({ group: id }); }, shut); return; }
    if (this.open && typeof this.open === 'object') { this.chooser.member(cv, X, T, W, H, w, this.open, said(w, this.open).title, act, shut); return; }
    if (this.open === 'text') { this._search(cv, X, T, W, H, w, act); return; }
    if (this.open) { this._choose(cv, X, T, W, H, w, act); return; }
    const f = w.filter, show = w.store.data.show, all = w.rivals(), kind = w.race.course;
    const key = w.stamp + kind; if (key !== this.key) { const what = JSON.stringify([f, show, kind, w.adding]); if (this.key && this.what !== what) this.list.reset(); this.key = key; this.what = what; }
    // whose runs show
    let x = X;
    const chip = (y, h, label, on, run, name, o) => { const wide = Math.ceil(cv.textWidth(label, 23, { font: 'bold', literal: true })) + ((o && o.more) || 40); button(cv, x, y, wide, h, label, run, name, { on, size: 23, r: h / 2, colour: on ? C.text : '#cbd4de' }); x += wide + 8; };
    chip(T, 52, show.stock ? 'Stock cars shown' : 'Stock cars hidden', show.stock, () => act.show('stock'), 'show:stock');
    chip(T, 52, 'Drivers', show.drivers, () => act.show('drivers'), 'show:drivers');
    if (!group) chip(T, 52, 'My runs', show.own, () => act.show('own'), 'show:own');
    x += 14;
    chip(T, 52, f.text ? '“' + f.text.slice(0, 16) + '”' : 'Search', !!f.text, () => { this.board.reset(); this.board._set(f.text || ''); this.open = 'text'; }, 'search');
    const sort = SORTS.map(s => s[0]).indexOf(f.sort);
    chip(T, 52, 'Sort: ' + SORTS[Math.max(0, sort)][1], false, () => act.filter({ sort: SORTS[(sort + 1) % SORTS.length][0] === 'quick' ? null : SORTS[(sort + 1) % SORTS.length][0] }), 'sort');
    // one press takes every filter off
    const set = Object.keys(w.store.data.filter).length > 0 || !show.stock || !show.drivers || !show.own;
    if (set) chip(T, 52, 'Clear all', false, act.clear, 'clear');
    // how many there are, and the pages
    const y = T + 122, top = w.note ? y + 38 : y, high = T + H - top;
    this.list.measure(cv, high, all.list.length);
    const end = this.list.turner(cv, X + W, T, 52);
    if (end - x > 90) text(cv, many(all.list.length) + (end - x > 260 ? (all.list.length === 1 ? ' rival' : ' rivals') + ', ' + RACES[kind] : ''), end, T + 35, 23, C.dim, { align: 'right', width: end - x - 6 });
    // the filters
    x = X;
    const T2 = T + 62;
    const row2 = [], put = (label, on, run, name) => row2.push({ label, on, run, name, wide: Math.ceil(cv.textWidth(label, 23, { font: 'bold', literal: true })) + 36 });
    const only = !group && f.group ? w.groups.get(f.group) : null;
    if (!group) put(only ? only.name : 'Groups', !!only, () => { this.chooser.list.reset(); this.open = 'group'; }, 'pick:group');
    PICK.forEach((p) => { const v = f[p.what], on = v !== null && v !== undefined; if (p.what === 'model' && !f.make) return; put(on ? (p.say ? p.say(v) : String(v)) : p.name, on, () => { this.values.reset(); this.open = p.what; }, 'pick:' + p.what); });
    const best = w.best(kind);
    put(f.within ? 'Within ' + f.within + ' s of my best' : 'Close to my best', !!f.within && best !== null, best === null ? () => w.say('Make a ' + RACES[kind] + ' run first.', true) : act.within, 'within');
    put('Tested', f.tested, () => act.filter({ tested: !f.tested }), 'tested');
    // all on one line, whatever was picked: the longest ones give way
    for (let over = row2.reduce((n, c) => n + c.wide + 8, -8) - W; over > 0;) { const c = row2.reduce((a, b) => (b.wide > a.wide ? b : a)), less = Math.min(over, 12); c.wide -= less; over -= less; }
    row2.forEach((c) => { button(cv, x, T2, c.wide, 48, c.label, c.run, c.name, { on: c.on, size: 23, r: 24, colour: c.on ? C.text : '#cbd4de' }); x += c.wide + 8; });
    // the list
    if (w.note) { text(cv, w.note.text, X + W / 2, y + 24, 24, w.note.bad ? C.warn : C.good, { align: 'center' }); }
    if (all.list.length) this.list.draw(cv, X, top, W, high, all.list.length, (i, rx, ry, rw, rh, seen) => {
      const e = all.list[i];
      row(cv, rx, ry, rw, rh, seen, w, e, 'r:' + (e.type === 'stock' ? 's' + e.i : e.type === 'own' ? 'o' + e.run.id : 'b' + e.cls + e.line.id), () => (group ? act.member(group.id, e) : act.race(e)),
        group ? { sign: w.inGroup(group.id, e) ? 'in' : 'add' } : w.member(e) ? { sign: w.grouped(e) ? 'in' : 'add', run: () => { this.chooser.list.reset(); this.open = e; } } : null);
    });
    else {
      const none = !w.cars && show.stock ? ['The stock cars could not be read', ['Install the app again to get them back.']]
        : !show.stock && !show.drivers && !show.own ? ['Everything is hidden', ['Switch on stock cars, drivers or your own runs above.']]
          : !show.stock && !all.people ? ['No runs yet', ['Nobody has posted a ' + RACES[kind] + ' run that fits. Stock cars are hidden.']]
            : ['Nothing fits these filters', ['Take one off, or press Clear all.']];
      empty(cv, X, top, W, high, none[0], none[1]);
    }
  }

  // Above the list while it marks cars and racers for a group.
  _adding(cv, X, T, W, w, g, act) {
    cv.roundRect(X, T, W, 60, 16, C.blueSoft); cv.strokeRoundRect(X, T, W, 60, 16, 1.5, C.blue);
    text(cv, 'Adding to ' + g.name, X + 24, T + 40, 28, C.text, { font: 'bold', width: 480 });
    text(cv, holds(g) + '.  Press a row to add it or take it out.', X + 530, T + 39, 24, C.dim, { width: W - 740 });
    button(cv, X + W - 180, T + 6, 172, 48, 'Done', act.added, 'done', { main: true, size: 25, r: 12 });
  }

  // The values of one filter.
  _choose(cv, X, T, W, H, w, act) {
    const p = PICK.filter(q => q.what === this.open)[0], now = w.filter[p.what], list = [null].concat(w.choices(p.what)), cols = p.what === 'make' ? 5 : p.what === 'model' ? 4 : p.what === 'year' ? 6 : 3, wide = Math.floor((W - 18 - (cols - 1) * 10) / cols);
    button(cv, X, T, 150, 56, 'Back', () => { this.open = null; }, 'leave', { size: 25 });
    text(cv, p.name + (p.what === 'model' ? ': ' + w.filter.make : ''), X + 176, T + 39, 32, C.text, { font: 'bold' });
    this.values.measure(cv, H - 72, Math.ceil(list.length / cols));
    this.values.turner(cv, X + W, T, 56);
    this.values.draw(cv, X, T + 72, W, H - 72, Math.ceil(list.length / cols), (r, rx, ry, rw, rh, seen) => {
      for (let c = 0; c < cols && r * cols + c < list.length; c++) {
        const v = list[r * cols + c], x = rx + c * (wide + 10), label = v === null ? p.all : p.say ? p.say(v) : String(v), run = () => { this.open = null; act.filter({ [p.what]: v }); };
        button(cv, x, ry, wide, rh, label, null, '', { on: v === now, size: 25, r: 14, colour: v === null ? C.dim : C.text });
        if (seen) cv.target(x, seen.y, wide, seen.h, run, 'v:' + (v === null ? '' : v), 14);
      }
    });
  }
  // Words in a car's or a driver's name.
  _search(cv, X, T, W, H, w, act) {
    const off = w.locked(), b = this.board;
    button(cv, X, T, 150, 60, 'Back', () => { this.open = null; }, 'leave', { size: 25 });
    panel(cv, X + 166, T, W - 166, 60, 16);
    text(cv, b.text || 'A make, a model or a driver', X + 190, T + 41, 30, b.text ? C.text : C.faint, { width: W - 230 });
    b.draw(cv, { x: X, y: T + 74, w: W, h: H - 74 }, { off, page: true, note: 'The filters work without typing.', main: { label: b.text ? 'Search' : 'Show all', run: () => { this.open = null; act.filter({ text: b.text.trim() }); } } });
  }
}
module.exports = { RivalsPage, PICK, KIND };
