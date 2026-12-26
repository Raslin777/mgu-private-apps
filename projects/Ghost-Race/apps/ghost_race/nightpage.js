'use strict';
// Bimmer Race Night: the nights a driver finds, a new one, joining with a code, and one night from its first run to its champion.
const { C, text, button, panel } = require('./look');
const { RACES, ORDER, number, sec, gap, ago } = require('./words');
const { List, empty } = require('./list');
const { sign } = require('./rows');
const { Chooser } = require('./grouppage');
const { Keyboard, Sure, wrap, notice, PARKED, PASSENGER } = require('./keyboard');
const { WHY, SIZES, CODE, roundName, howLong, nth, cleanNight } = require('./nights');
const { GOLD, DULL, YOU, bold, crown, badge, match, qr } = require('./nightlook');
const { RELAY } = require('./online');

const CARS = { stock: 'stock cars', tuned: 'tuned cars', both: 'stock and tuned cars' };
const RULES = { quick: 'quickest time wins', near: 'closest to your prediction wins' };
const NAMES = { sixty: '0-60 Night', eighth: 'Eighth Mile Night', quarter: 'Quarter Mile Night', roll: '60-130 Night' };
const LONG = 28;
const kindOf = n => (n.size ? 'Bracket of ' + n.size : 'Best run');
const runs = n => (n === 1 ? '1 run' : n + ' runs');
const over = n => n.state === 'done' || n.state === 'off';
const own = s => s.name + (s.you ? ' (you)' : '');

// How things stand, for a line under a title.
function status(N, n) {
  if (n.state === 'soon') return 'Starts ' + (n.says.starts || n.says);
  if (over(n)) return n.state === 'done' ? 'Over' : 'Over, no champion';
  return (n.size ? roundName(n.stage, n.stages) + ', ' : '') + howLong(N.left(n)) + ' left';
}
// The same for a card of the list: a badge, its colour, and two lines.
function mark(N, n) {
  const spots = n.size && n.stage === 0 && !over(n) ? (n.spots ? n.spots + (n.spots === 1 ? ' spot free' : ' spots free') : 'full') : '';
  if (n.state === 'done') return ['OVER', C.dim, n.champion.name + ' won', n.champion.s === null ? '' : sec(n.champion.s) + ' s'];
  if (n.state === 'off') return ['OVER', C.dim, 'No champion', ''];
  if (n.state === 'soon') return [n.in ? 'YOU ARE IN' : n.open === 'group' && !n.hosting ? 'INVITED' : 'SOON', C.blue, status(N, n), spots];
  if (n.in && n.stage > 0) {
    const turn = n.why === '' || n.why === 'no_prediction';
    return [turn ? 'YOUR TURN' : n.why === 'out' ? 'OUT' : 'WAITING', turn ? C.warn : C.dim, status(N, n), turn && n.against ? 'against ' + n.against : n.why === 'through' ? 'You won this round' : ''];
  }
  if (n.in) return ['LIVE', C.bad, status(N, n), n.place ? 'You are ' + nth(n.place) : 'No run of yours yet'];
  return n.open === 'group' && !n.hosting && n.stage === 0 ? ['INVITED', C.blue, status(N, n), spots || (n.group ? 'from ' + n.group : '')] : [n.stage > 0 ? 'LIVE' : 'OPEN', n.stage > 0 ? C.bad : C.good, status(N, n), spots];
}
// Keys to press for digits and letters. rows: strings of one length; '<' takes the last one off, a space is no key.
function pad(cv, x, y, w, h, rows, press) {
  const n = rows[0].length, bw = (w - (n - 1) * 8) / n, bh = (h - (rows.length - 1) * 10) / rows.length;
  rows.forEach((row, r) => row.split('').forEach((ch, k) => {
    const bx = x + k * (bw + 8), by = y + r * (bh + 10);
    if (ch === ' ') return;
    button(cv, bx, by, bw, bh, ch === '<' ? '' : ch, () => press(ch), 'p:' + ch, { size: 34, colour: ch >= '0' && ch <= '9' ? YOU : C.text });
    if (ch === '<') { const cx = bx + bw / 2, cy = by + bh / 2; cv.line(cx + 20, cy, cx - 20, cy, 4.5, C.text); cv.polyline([[cx - 6, cy - 14], [cx - 20, cy], [cx - 6, cy + 14]], 4.5, C.text); }
  }));
}

class NightPage {
  constructor(now) {
    this.at = 'home'; this.tab = 'open'; this.sub = '';
    this.code = ''; this.typed = ''; this.said = '';            // the night that is open, a code being typed, a time being typed
    this.cards = new List({ row: 124 }); this.who = new List({ row: 62 }); this.best = new List({ row: 70 }); this.hall = new List({ row: 108, cols: 2 });
    this.form = null; this.pick = ''; this.typing = false; this.half = '';
    this.chooser = new Chooser(); this.sure = new Sure(now); this.why = '';
    this.board = new Keyboard('name', { now, changed: () => { this.why = ''; } }); this.board.most = LONG;
  }
  // The list that a finger scrolls now.
  get moving() {
    if (this.at === 'new') return this.pick === 'group' ? this.chooser : null;
    return this.at === 'home' ? this.cards : this.at === 'hall' ? this.hall : this.at === 'night' ? this.list : null;
  }
  scroll(dy) { return this.moving ? this.moving.scroll(dy) : false; }
  leave() { this.typing = false; this.pick = ''; this.sure.drop(); }
  _go(at) { this.at = at; this.sub = ''; this.sure.drop(); this.why = ''; }
  // Opens a night, from a list or from the race page.
  see(code, sub) { if (code !== this.code) { this.who.reset(); this.best.reset(); this.half = ''; } this.code = code; this._go('night'); this.sub = sub || ''; }
  _up() {
    this.sure.drop();
    if (this.at === 'night' && this.sub) { this.sub = ''; return; }
    this._go('home');
  }

  draw(cv, area, w, now, act) {
    const X = area.x + 14, W = area.w - 28, T = area.y + 12, H = area.h - 18, a = [cv, X, T, W, H, w, act];
    this.list = null;
    if (this.at === 'new') this._new(...a); else if (this.at === 'code') this._code(...a); else if (this.at === 'hall') this._hall(...a); else if (this.at === 'night') this._night(...a); else this._home(...a);
  }
  // Back, a title and a line; to its right what o brings: share (what the button does), badge [label, colour], chips.
  _top(cv, X, T, W, w, title, hint, o) {
    const q = o || {}; let end = X + W;
    button(cv, X, T, 140, 56, 'Back', () => this._up(), 'leave', { size: 25 });
    if (q.share) { button(cv, end - 150, T, 150, 56, 'Share', q.share, 'share', { size: 25 }); end -= 166; }
    (q.chips || []).slice().reverse().forEach((c) => { const wide = Math.ceil(cv.textWidth(c[0], 22, { font: 'bold', literal: true })) + 34; button(cv, end - wide, T, wide, 56, c[0], c[2], 'half:' + c[0], { on: c[1], size: 22, r: 28 }); end -= wide + 8; });
    if (q.badge) end -= badge(cv, end, T + 12, q.badge[0], q.badge[1], true) + 16;
    const from = X + 164, wide = Math.min(cv.textWidth(title, 33, { font: 'bold', literal: true }), Math.max(300, (end - from) * 0.62));
    bold(cv, title, from, T + 39, 33, C.text, { width: wide + 1 });
    const say = w.note ? w.note.text : w.nights.why || hint || '', room = end - from - wide - 28, bad = w.note ? w.note.bad : !!w.nights.why;
    if (room < 90) return;
    const lines = cv.textWidth(say, 24, { literal: true }) > room ? wrap(cv, say, 20, room, 2) : [say];
    lines.forEach((s, i) => text(cv, s, from + wide + 22, T + (lines.length > 1 ? 24 + i * 25 : 38), lines.length > 1 ? 20 : 24, bad || q.warn ? C.warn : C.dim, { width: room }));
  }
  // A name and a car first; the driver page is where they are typed.
  _ready(w, act, then) { const need = w.nights.missing(); if (need) act.need(need); else then(); }

  // ---- the lists ----
  _home(cv, X, T, W, H, w, act) {
    const N = w.nights, L = Math.round(W * 0.652), top = T + 70, high = H - 70, data = N.lists[this.tab], list = data ? data.nights : [];
    N.show(this.tab);
    let x = X;
    const chip = (label, on, run, key) => { const wide = Math.ceil(cv.textWidth(label, 23, { font: 'bold', literal: true })) + 40; button(cv, x, T, wide, 54, label, run, key, { on, size: 23, r: 27, colour: on ? C.text : '#cbd4de' }); x += wide + 8; };
    const tab = t => () => { this.tab = t; this.cards.reset(); N.again(); };
    chip('Open to me', this.tab === 'open', tab('open'), 'tab:open'); chip('My nights', this.tab === 'mine', tab('mine'), 'tab:mine'); chip('Hall of Champions', false, () => { this._go('hall'); N.again(); }, 'hall');
    this.cards.measure(cv, high, list.length);
    const end = this.cards.turner(cv, X + L, T, 54), say = w.note ? w.note.text : list.length ? N.why : '', title = 'Bimmer Race Night', wide = cv.textWidth(title, 31, { font: 'bold', literal: true });
    if (say) wrap(cv, say, 20, end - x - 12, 2).forEach((s, i, l) => text(cv, s, x + 8, T + (l.length > 1 ? 23 + i * 25 : 35), 20, !w.note || w.note.bad ? C.warn : C.dim, { width: end - x - 12 }));
    else if (end - x > wide + 70) { bold(cv, title, end - 4, T + 38, 31, C.text, { align: 'right' }); crown(cv, end - 30 - wide, T + 40, 38); }
    if (!list.length) {
      if (N.why) empty(cv, X, top, L, high, 'Race nights are not there now', [N.why]);
      else if (!data) empty(cv, X, top, L, high, 'Looking for race nights…', []);
      else if (this.tab === 'mine') empty(cv, X, top, L, high, 'You are in no race night yet', ['Join one, or press New night and share its code.']);
      else empty(cv, X, top, L, high, 'No race night is open', ['Press New night, pick a race, and share its code.']);
    } else this.cards.draw(cv, X, top, L, high, list.length, (i, cx, cy, cw, ch, seen) => {
      const n = list[i], m = mark(N, n), mid = cy + ch / 2, room = cw * 0.6;
      panel(cv, cx, cy, cw, ch, 18); cv.roundRect(cx, cy + 16, 6, ch - 32, 3, m[1]);
      bold(cv, n.name, cx + 28, mid - 21, 31, C.text, { width: room });
      text(cv, kindOf(n) + '  ·  hosted by ' + (n.hosting ? 'you' : n.host), cx + 28, mid + 14, 24, C.dim, { width: room });
      text(cv, [RACES[n.course], CARS[n.cars], n.racers + (n.racers === 1 ? ' racer' : ' racers')].join('  ·  '), cx + 28, mid + 46, 23, C.faint, { width: room });
      badge(cv, cx + cw - 22, mid - 50, m[0], m[1], true);
      bold(cv, m[2], cx + cw - 22, mid + 16, 25, C.text, { align: 'right', width: cw * 0.36 });
      text(cv, m[3], cx + cw - 22, mid + 46, 23, C.dim, { align: 'right', width: cw * 0.36 });
      if (seen) cv.target(cx, seen.y, cw, seen.h, () => { this.see(n.code); N.again(); }, 'n:' + n.code, 18);
    });
    const rx = X + L + 18, rw = W - L - 18, last = N.lists.open && N.lists.open.last;
    button(cv, rx, T, rw, 80, 'New night', () => this._ready(w, act, () => { this._form(w); this._go('new'); }), 'new', { main: true, size: 31 });
    button(cv, rx, T + 90, rw, 66, 'Enter a code', () => { this.typed = ''; N.close(); this._go('code'); }, 'code', { size: 27 });
    const y = T + 170, h = H - 170 - 8, mid = rx + rw / 2;
    panel(cv, rx, y, rw, h, 18);
    text(cv, 'Champion of the last night', mid, y + 40, 23, C.dim, { align: 'center', width: rw - 40 });
    const k = Math.min(1, (h - 60) / 280), at = v => y + 40 + v * k;
    crown(cv, mid, at(96), 88 * Math.max(0.8, k), last ? GOLD : DULL);
    bold(cv, last ? last.champion.name : 'Nobody yet', mid, at(156), 38, last ? C.text : C.dim, { align: 'center', width: rw - 40 });
    if (last) {
      text(cv, last.champion.model + (last.champion.s === null ? '' : '  ·  ' + sec(last.champion.s) + ' s'), mid, at(196), 24, C.dim, { align: 'center', width: rw - 40 });
      text(cv, last.name + '  ·  ' + last.racers + (last.racers === 1 ? ' racer' : ' racers'), mid, at(232), 23, C.faint, { align: 'center', width: rw - 40 });
      cv.target(rx, y, rw, h, () => this.see(last.code), 'last', 18);
    } else text(cv, 'Win a night and wear the crown.', mid, at(196), 24, C.dim, { align: 'center', width: rw - 40 });
  }
  _hall(cv, X, T, W, H, w, act) {
    const N = w.nights, d = N.lists.hall, list = d ? d.nights : [], foot = d && d.most.length ? 82 : 0, top = T + 72, high = H - 72 - foot;
    N.show('hall'); this.hall.measure(cv, high, list.length);
    this._top(cv, X, T, this.hall.max ? W - 170 : W, w, 'Hall of Champions', 'Every night and who won it');
    this.hall.turner(cv, X + W, T, 56);
    if (!list.length) empty(cv, X, top, W, high, d ? 'No champions yet' : N.why ? 'The hall is closed just now' : 'Looking for the champions…', d ? ['A night counts when at least two drivers have run.'] : N.why ? [N.why] : []);
    else this.hall.draw(cv, X, top, W, high, list.length, (i, x, y, rw, h, seen) => {
      const n = list[i], c = n.champion, mid = y + h / 2, time = sec(c.s), wide = cv.textWidth(time, 36, { font: 'bold', literal: true }), a = rw - 108 - 24 - wide - 24;
      panel(cv, x, y, rw, h, 18); crown(cv, x + 54, mid + 20, 54, i ? '#c99a2e' : GOLD);
      bold(cv, c.name + (c.you ? ' (you)' : ''), x + 108, mid - 7, 29, c.you ? YOU : C.text, { width: a * 0.5 - 8 }); text(cv, c.model, x + 108, mid + 26, 22, C.dim, { width: a * 0.5 - 8 });
      bold(cv, n.name, x + 108 + a, mid - 8, 23, C.text, { align: 'right', width: a * 0.5 }); text(cv, RACES[n.course] + '  ·  ' + (n.size ? 'bracket of ' + n.size : n.racers + ' racers'), x + 108 + a, mid + 26, 21, C.faint, { align: 'right', width: a * 0.5 });
      bold(cv, time, x + rw - 24, mid + 13, 36, C.text, { align: 'right' });
      if (seen) cv.target(x, seen.y, rw, seen.h, () => this.see(n.code), 'h:' + n.code, 18);
    });
    if (!foot) return;
    const y = T + H - 8 - 70, base = y + 45; panel(cv, X, y, W, 70, 18); bold(cv, 'Most crowns', X + 26, base, 27);
    const room = (W - 230) / d.most.length, small = Math.min(26, 26 * room / 300);
    d.most.forEach((m, i) => {
      const x = X + 220 + i * room, many = m.n > 4, crowns = many ? 1 : m.n, end = crowns * small * 1.35 + (many ? 46 : 0);
      bold(cv, m.name, x, base, 26, m.you ? YOU : C.text, { width: room - end - 34 });
      const wide = Math.min(room - end - 34, cv.textWidth(m.name, 26, { font: 'bold', literal: true }));
      for (let k = 0; k < crowns; k++) crown(cv, x + wide + 14 + small * (0.5 + k * 1.35), base + 1, small);
      if (many) text(cv, 'x ' + m.n, x + wide + 20 + small * 1.35, base, 23, C.dim);
    });
  }

  // ---- a new night ----
  _form(w, like) {
    const cls = w.store.data.car.class;
    this.form = like ? { name: like.name, course: like.course, size: like.size, rule: like.rule, cars: like.cars, when: 'weekend', day: 1, open: like.open === 'group' ? 'code' : like.open, group: null }
      : { name: '', course: w.race.course, size: 8, rule: 'quick', cars: cls, when: 'weekend', day: 1, open: 'code', group: null };
    this.pick = ''; this.typing = false;
  }
  _named(f) { return f.name || (f.size ? NAMES[f.course].replace('Night', 'Bracket') : NAMES[f.course]); }
  _new(cv, X, T, W, H, w, act) {
    const f = this.form, N = w.nights, open = N.lists.open, days = open ? open.days : [], g = f.group && w.groups.get(f.group), close = () => { this.pick = ''; };
    if (!g) { f.group = null; if (f.open === 'group') f.open = 'code'; }
    N.show('open');
    if (this.typing) { this._name(cv, X, T, W, H, w); return; }
    if (this.pick === 'group') {
      const items = w.groups.list.map(q => ({ key: 'g:' + q.id, name: q.name, line: q.racers.length ? q.racers.length + (q.racers.length === 1 ? ' racer' : ' racers') : 'no racers in it yet', on: q.id === f.group, run: () => { f.group = q.id; f.open = 'group'; close(); } }));
      this.chooser.draw(cv, X, T, W, H, 'Which group?', 'Its racers get an invitation. Anybody you give the code to can join as well.', items, close); return;
    }
    if (this.pick === 'day') {
      button(cv, X, T, 140, 56, 'Back', close, 'leave', { size: 25 }); bold(cv, 'Which day?', X + 164, T + 39, 33); text(cv, 'It goes from 10 AM to 11 PM.', X + 380, T + 38, 24, C.dim);
      const bw = (W - 30) / 4, bh = Math.min(86, (H - 80 - 40) / 4);
      days.slice(0, 14).forEach((d, i) => button(cv, X + (i % 4) * (bw + 10), T + 76 + Math.floor(i / 4) * (bh + 10), bw, bh, d, () => { f.day = i + 1; f.when = 'day'; close(); }, 'day:' + (i + 1), { on: f.when === 'day' && f.day === i + 1, size: 26 })); return;
    }
    this._top(cv, X, T, W * 0.7 - 10, w, 'New night', '');
    const L = Math.round(W * 0.697), lab = 172, top = T + 70, rh = (H - 70 - 2) / 6, bh = rh - 11;
    const line = (i, label, key, all, now, set) => {
      const y = top + i * rh, n = all.length, bw = (L - lab - (n - 1) * 8) / n;
      text(cv, label, X + 4, y + bh / 2 + 9, 25, C.dim);
      all.forEach((o, k) => button(cv, X + lab + k * (bw + 8), y, bw, bh, o[1], o[2] === false ? null : () => set(o[0]), key + ':' + o[0], { on: o[0] === now, off: o[2] === false, size: 24, colour: o[0] === now ? C.text : '#cbd4de' }));
    };
    line(0, 'Race', 'race', ORDER.map(k => [k, RACES[k]]), f.course, (v) => { f.course = v; });
    line(1, 'Type', 'type', SIZES.map(s => [s, s ? 'Bracket of ' + s : 'Best run']), f.size, (v) => { f.size = v; });
    line(2, 'Who wins', 'rule', [['quick', 'Quickest time'], ['near', 'Closest to your own prediction']], f.rule, (v) => { f.rule = v; });
    line(3, 'Cars', 'cars', [['stock', 'Stock'], ['tuned', 'Tuned'], ['both', 'Both']], f.cars, (v) => { f.cars = v; });
    line(4, 'When', 'when', [['tonight', 'Tonight'], ['weekend', 'This weekend'], ['week', 'One week'], ['day', f.when === 'day' && days[f.day - 1] ? days[f.day - 1] : 'Pick a day', days.length > 0]], f.when, (v) => { if (v === 'day') this.pick = 'day'; else f.when = v; });
    line(5, 'Who can join', 'open', [['group', g ? 'My group: ' + g.name : 'One of my groups'], ['code', 'With the code'], ['all', 'Everyone']], f.open, (v) => { if (v === 'group') { this.pick = 'group'; this.chooser.list.reset(); } else { f.open = v; f.group = null; } });
    const x = X + L + 18, rw = W - L - 18, h = H - 8, span = open && open.when[f.when] && open.when[f.when][f.size];
    panel(cv, x, T, rw, h, 18);
    text(cv, 'Name', x + 24, T + 38, 22, C.dim); bold(cv, this._named(f), x + 24, T + 75, 31, C.text, { width: rw - 48 });
    button(cv, x + 24, T + 90, 200, 48, 'Change name', () => { this.board.reset(); this.why = ''; this.typing = true; }, 'name', { size: 22 });
    const lines = [RACES[f.course] + ', ' + (f.size ? 'bracket of ' + f.size : 'as many runs as you like'), CARS[f.cars].replace(/^s/, 'S').replace(/^t/, 'T') + ', ' + RULES[f.rule], f.when === 'day' ? (days[f.day - 1] || '') + ', 10 AM to 11 PM' : span || '']
      .concat(f.size ? ['Three runs a round, the best one counts', 'Empty spots go to stock cars'] : ['The best run counts'], f.open === 'group' ? [g.name + ' gets an invitation'] : f.open === 'all' ? ['Everybody with the app can find it'] : ['Only people with the code can join']).filter(Boolean);
    const from = T + 176, step = Math.min(38, (h - 176 - 100) / lines.length), missing = N.missing();
    lines.forEach((s, i) => { cv.circle(x + 31, from + i * step - 8, 5, C.blue); text(cv, s, x + 50, from + i * step, 23, C.text, { width: rw - 66 }); });
    button(cv, x + 20, T + h - 88, rw - 40, 72, N.busy === 'make' ? 'Making it…' : 'Create the night', missing ? () => act.need(missing) : () => {
      N.make(Object.assign({}, f, { name: this._named(f), group: g || null }), (ok) => { if (ok && this.at === 'new') this.see(N.night.code, N.night.size ? '' : 'share'); });
    }, 'go', { main: true, off: !!N.busy, size: 29 });
  }
  _name(cv, X, T, W, H, w) {
    const b = this.board, f = this.form, said = b.text.trim();
    button(cv, X, T, 150, 76, 'Back', () => { this.typing = false; }, 'leave', { size: 25 });
    panel(cv, X + 166, T, W - 166, 76, 16);
    text(cv, b.text || this._named(f), X + 190, T + 36, 30, b.text ? C.text : C.faint, { font: 'bold', width: W - 230 });
    text(cv, this.why || 'What this night is called. Everybody in it can read it.', X + 190, T + 64, 21, this.why ? C.warn : C.dim, { width: W - 230 });
    b.draw(cv, { x: X, y: T + 88, w: W, h: H - 88 }, { off: w.locked(), page: true, note: 'The night is called ' + this._named(f) + ' for now.', main: { label: said ? 'Save' : 'Keep it', run: () => {
      if (said && !/^(?=.{2,28}$)[A-Za-z0-9]+(?:[ -][A-Za-z0-9]+)*$/.test(said)) { this.why = 'Use 2 to 28 letters and digits.'; return; }
      if (said) f.name = said;
      this.typing = false;
    } } });
  }

  // ---- a code ----
  _code(cv, X, T, W, H, w, act) {
    const N = w.nights, code = this.typed, full = code.length === CODE, top = T + 72, L = Math.round(W * 0.43), bw = (L - 28 - 50) / 6, high = Math.min(108, H * 0.21);
    if (full) N.show('n' + code);
    this._top(cv, X, T, W, w, 'Enter a code', 'Six letters and digits from the host');
    for (let i = 0; i < CODE; i++) {
      const x = X + i * (bw + 10) + (i > 2 ? 28 : 0), on = i < code.length;
      cv.roundRect(x, top, bw, high, 16, on ? C.blueSoft : '#ffffff0a'); cv.strokeRoundRect(x, top, bw, high, 16, 2, on || i === code.length ? C.blue : '#ffffff24');
      if (on) bold(cv, code[i], x + bw / 2, top + high / 2 + 20, 54, C.text, { align: 'center' });
    }
    const y = top + high + 16, h = T + H - 8 - y, n = full && N.night && N.night.code === code ? N.night : null;
    panel(cv, X, y, L, h, 18);
    if (!n) text(cv, !full ? 'The night comes up here.' : N.why || 'Looking for it…', X + L / 2, y + h / 2 + 8, 25, full && N.why ? C.warn : C.dim, { align: 'center', width: L - 40 });
    else {
      const m = mark(N, n);
      text(cv, 'Found', X + 26, y + 40, 23, C.dim); badge(cv, X + L - 22, y + 18, n.in ? 'YOU ARE IN' : m[3] && n.size && n.stage === 0 ? m[3].toUpperCase() : m[0], n.in ? C.blue : m[1], true);
      bold(cv, n.name, X + 26, y + 80, 34, C.text, { width: L - 52 });
      text(cv, [kindOf(n), RACES[n.course], CARS[n.cars]].join('  ·  '), X + 26, y + 116, 24, C.text, { width: L - 52 });
      text(cv, 'Hosted by ' + (n.hosting ? 'you' : n.host) + '  ·  ' + status(N, n), X + 26, y + 150, 23, C.dim, { width: L - 52 });
      const deed = this._joins(w, n, act), b = 68, by = y + h - b - 18, half = (L - 44 - 10) / 2;
      if (deed) { button(cv, X + 22, by, half, b, deed.label, deed.run, 'join', { main: true, off: deed.off, size: 26 }); button(cv, X + 32 + half, by, half, b, 'Just look', () => this.see(code), 'look', { size: 26 }); }
      else button(cv, X + 22, by, L - 44, b, 'Open this night', () => this.see(code), 'look', { main: true, size: 28 });
    }
    const x = X + L + 26, area = { x, y: top, w: X + W - x, h: H - 72 - 8 };
    if (w.locked()) { notice(cv, area, PARKED, PASSENGER, true); return; }
    pad(cv, x, top, area.w, area.h, ['23456789', 'ABCDEFGH', 'JKMNPQRS', 'TUVWXYZ<'], (ch) => {
      const was = this.typed; this.typed = ch === '<' ? was.slice(0, -1) : cleanNight(was + ch);
      if (this.typed !== was) { N.close(); if (this.typed.length === CODE) N.open(this.typed); }
    });
  }
  // The button to join with, or null when there is nothing to join.
  _joins(w, n, act) {
    const N = w.nights, cls = w.store.data.car.class;
    if (n.in || over(n) || n.stage > 0) return null;
    if (!n.spots) return { label: 'This night is full', off: true };
    if (n.cars !== 'both' && !N.missing() && cls !== n.cars) return { label: 'For ' + CARS[n.cars] + ' only', off: true };
    return { label: N.busy === 'join' ? 'Joining…' : 'Join this night', off: !!N.busy, run: () => this._ready(w, act, () => N.join((ok) => { if (ok && this.at === 'code') this.see(n.code); })) };
  }

  // ---- one night ----
  _night(cv, X, T, W, H, w, act) {
    const N = w.nights, n = N.night && N.night.code === this.code ? N.night : null, a = [cv, X, T, W, H, w, n, act];
    N.show('n' + this.code);
    if (!n) { this.sub = ''; this._top(cv, X, T, W, w, 'Race night', ''); empty(cv, X, T + 72, W, H - 72, N.why ? 'This night is not there now' : 'Getting the night…', N.why ? [N.why] : []); return; }
    if (this.sub === 'call' && (!n.in || n.locked || over(n))) this.sub = '';
    if (this.sub === 'match' && !N.myMatch(n)) this.sub = '';
    if (this.sub === 'call') this._call(...a);
    else if (this.sub === 'share') this._lobby(...a);
    else if (n.state === 'done' && this.sub !== 'all') this._champion(...a);
    else if (!n.size) this._times(...a);
    else if (n.stage === 0) this._lobby(...a);
    else if (this.sub === 'match') this._match(...a);
    else this._bracket(...a);
  }
  // What the driver can do in a night now, the most important first.
  _deeds(w, n, act) {
    const N = w.nights, list = [], busy = !!N.busy;
    if (over(n)) return list;
    const join = this._joins(w, n, act);
    if (join) list.push(Object.assign({ key: 'join', main: true }, join));
    if (n.in) {
      const near = n.rule === 'near', r = N.rivalOf(n), call = () => { this.said = ''; this.sub = 'call'; };
      if (near && n.call === null) list.push({ key: 'call', label: 'Say your time', main: true, run: call, off: busy });
      else if (n.why === '') list.push({ key: 'race', label: n.stage === 0 || !r ? 'Race' : r.stock ? 'Race this stock car' : r.run ? 'Race against their best run' : 'Race', main: true, run: () => act.nightRace(n) });
      else list.push({ key: 'race', label: n.why === 'not_started' ? status(N, n) : WHY[n.why] || 'Not now', main: true, off: true });
      if (near && n.call !== null && !n.locked) list.push({ key: 'call', label: 'Your time: ' + sec(n.call), run: call, off: busy });
    }
    return list;
  }
  _row(cv, x, y, w, h, deeds, size) {
    if (!deeds.length) return;
    const all = deeds.reduce((s, d) => s + (d.main ? 1.5 : 1), 0), room = w - (deeds.length - 1) * 12; let at = x;
    deeds.forEach((d) => { const wide = room * (d.main ? 1.5 : 1) / all; button(cv, at, y, wide, h, d.label, d.run, d.key, { main: d.main, off: d.off, size: size || 27, colour: d.colour }); at += wide + 12; });
  }
  _twice(key, label, run) { const waits = this.sure.waits(key); return { key, label: waits ? 'Press again' : label, colour: waits ? C.bad : C.text, run: () => this.sure.press(key, run) }; }

  // The code, who is in, and what the host can do. Before the draw this is the night's page.
  _lobby(cv, X, T, W, H, w, n, act) {
    const N = w.nights, share = this.sub === 'share', host = n.hosting && !over(n), y = T + 72, h = H - 80, L = Math.round(W * 0.362), q = Math.min(236, h - 206), tx = X + 30 + q + 28, tw = X + L - tx - 16;
    this._top(cv, X, T, W, w, n.name, status(N, n), { badge: n.hosting ? ['YOU ARE THE HOST', GOLD] : null });
    panel(cv, X, y, L, h, 18);
    qr(cv, X + 30, y + 28, q, RELAY + '/n/' + n.code);
    text(cv, 'Code', tx, y + 56, 24, C.dim); bold(cv, n.code.slice(0, 3) + ' ' + n.code.slice(3), tx, y + 108, 50, GOLD, { width: tw });
    wrap(cv, 'Type it in Ghost Race to join', 24, tw, 3).forEach((s, i) => text(cv, s, tx, y + 148 + i * 30, 24, C.text, { width: tw }));
    text(cv, 'Scan it with a phone to watch', X + 30, y + q + 62, 25, C.text, { width: L - 50 }); text(cv, 'the night live, no app needed.', X + 30, y + q + 93, 25, C.dim, { width: L - 50 });
    const by = y + h - 74, more = hours => () => N.act('extend', { hours });
    if (host) this._row(cv, X + 22, by, L - 44, 58, [{ key: 'hour', label: '1 hour more', run: more(1), off: !!N.busy }, { key: 'day', label: '1 day more', run: more(24), off: !!N.busy }, this._twice('end', 'End it', () => N.act('end'))], 22);
    else if (n.in && !over(n)) this._row(cv, X + 22, by, L - 44, 58, [this._twice('quit', 'Leave this night', () => N.act('leave'))], 24);
    // who is in
    const x = X + L + 18, rw = W - L - 18, deeds = share ? [] : this._deeds(w, n, act), people = n.drivers || n.matches[0].reduce((l, m) => l.concat(m.sides.filter(s => s && !s.stock)), []).sort((a, b) => a.seed - b.seed);
    if (host && n.size && n.stage === 0 && n.state === 'open' && !share && n.racers) deeds.push(Object.assign(this._twice('draw', 'Draw the bracket now', () => N.act('draw')), { off: !!N.busy }));
    const top = y + 46, high = h - 46 - (deeds.length ? 82 : 0);
    this.list = this.who; this.who.measure(cv, high, people.length);
    const end = this.who.turner(cv, x + rw, y - 8, 46);
    bold(cv, 'Who is in', x + 6, y + 28, 28);
    text(cv, !n.size || n.stage > 0 ? n.racers + (n.racers === 1 ? ' racer' : ' racers') : n.racers + ' of ' + n.size + (!n.spots ? '' : n.spots === 1 ? ', one spot goes to a stock car' : ', ' + n.spots + ' spots go to stock cars'), end - 4, y + 28, 23, C.dim, { align: 'right', width: end - x - 170 });
    if (!people.length) empty(cv, x, top, rw, high, 'Nobody is in yet', ['Give the code to your friends.']);
    else this.who.draw(cv, x, top, rw, high, people.length, (i, rx, ry, rr, rh, seen) => {
      const d = people[i], mid = ry + rh / 2 + 9, out = host && !d.you && !d.gone, waits = this.sure.waits('out' + d.id), right = rx + rr - (host ? 76 : 24), time = n.stage === 0 || !n.size ? sec(d.s) : '';
      panel(cv, rx, ry, rr, rh, 14); bold(cv, n.stage > 0 && n.size ? String(d.seed) : d.s === null ? '' : String(i + 1), rx + 32, mid, 25, C.dim, { align: 'center' });
      bold(cv, own(d), rx + 64, mid, 27, d.you ? YOU : C.text, { width: rr * 0.32 }); text(cv, d.model, rx + 64 + rr * 0.34, mid, 23, C.dim, { width: rr * 0.3 });
      if (waits) text(cv, 'Press again to take out', right, mid, 22, C.bad, { align: 'right' });
      else if (d.gone) text(cv, 'left', right, mid, 23, C.faint, { align: 'right' });
      else if (d.s === null && time) text(cv, 'no run yet', right, mid, 23, C.warn, { align: 'right' });
      else if (time) bold(cv, time, right, mid + 2, 31, C.text, { align: 'right' });
      if (out) { sign(cv, rx + rr - 36, ry + rh / 2, 17, 'remove'); if (seen) cv.target(rx + rr - 68, seen.y, 68, seen.h, () => this.sure.press('out' + d.id, () => N.act('remove', { who: d.id })), 'out:' + d.id, 14); }
    });
    this._row(cv, x, y + h - 70, rw, 70, deeds, 27);
  }

  // The best run: everybody's time, and what it takes to get one place up.
  _times(cv, X, T, W, H, w, n, act) {
    const N = w.nights, rw = Math.round(W * 0.315), L = W - rw - 18, near = n.rule === 'near', list = n.drivers, top = T + 70, high = H - 70, first = list.length && list[0].s !== null ? list[0] : null;
    this._top(cv, X, T, L, w, n.name, [RACES[n.course], RULES[n.rule]].join(', '), { share: () => { this.sub = 'share'; }, badge: over(n) ? ['OVER', C.dim] : n.state === 'soon' ? ['SOON', C.blue] : ['LIVE', C.bad] });
    this.list = this.best;
    if (!list.length) empty(cv, X, top, L, high, 'Nobody is in yet', ['Press Share and give the code to your friends.']);
    else this.best.draw(cv, X, top, L, high, list.length, (i, x, y, rr, h) => {
      const d = list[i], mid = y + h / 2, base = mid + 10, lead = d === first, off = d.s === null || d.call === null ? null : d.s - d.call;
      panel(cv, x, y, rr, h, 16);
      if (d.you) { cv.roundRect(x, y, rr, h, 16, C.blueSoft); cv.strokeRoundRect(x, y, rr, h, 16, 2, C.blue); } else if (lead) cv.strokeRoundRect(x, y, rr, h, 16, 2, GOLD);
      if (lead) crown(cv, x + 44, mid + 15, 40); else if (d.s !== null) bold(cv, String(i + 1), x + 44, base, 29, C.text, { align: 'center' });
      bold(cv, own(d), x + 92, base, 28, d.you ? YOU : C.text, { width: rr * 0.25 }); text(cv, d.model, x + 92 + rr * 0.265, base, 23, C.dim, { width: rr * 0.24 });
      if (d.s === null) { text(cv, near && d.call !== null ? 'said ' + sec(d.call) : 'no run yet', x + rr - 26, base, 23, C.faint, { align: 'right' }); return; }
      text(cv, near ? 'said ' + sec(d.call) : number(d.at) ? ago(N.ago(n, d.at)) : '', x + rr * 0.735, base, 22, near ? C.dim : C.faint, { align: 'right' });
      text(cv, near ? (off < -0.004 ? '-' : '+') + Math.abs(off).toFixed(2) : lead ? '' : '+' + (d.s - first.s).toFixed(2), x + rr * 0.845, base, 25, near && off < -0.004 ? C.bad : C.them, { align: 'right' });
      bold(cv, sec(d.s), x + rr - 26, base + 3, 36, lead ? GOLD : C.text, { align: 'right' });
    });
    // where the driver stands
    const x = X + L + 18, mid = x + rw / 2, h = H - 8, deeds = this._deeds(w, n, act), bh = 68, bottom = deeds.length ? deeds.length * (bh + 10) + 8 : 0, room = h - bottom - 14, k = room / 392, at = v => T + v * k;
    panel(cv, x, T, rw, h, 18);
    const i = list.findIndex(d => d.you), me = i >= 0 ? list[i] : null, up = me && me.s !== null && i > 0 ? list[i - 1] : null;
    text(cv, me && me.s !== null ? 'Your place' : 'In this night', mid, at(44), 25, C.dim, { align: 'center' });
    bold(cv, me && me.s !== null ? nth(i + 1) : String(n.racers), mid, at(128), Math.min(82, 82 * k + 8), C.text, { align: 'center' });
    text(cv, me && me.s !== null ? 'of ' + n.racers + (n.racers === 1 ? ' racer' : ' racers') : n.racers === 1 ? 'racer' : 'racers', mid, at(168), 25, C.dim, { align: 'center' });
    cv.fillRect(x + 30, at(192), rw - 60, 1.5, C.line);
    const say = over(n) ? ['Nobody ran', 'No champion'] : up && !near ? ['To take ' + nth(i) + ' you need', sec(up.s - 0.01) + ' or quicker'] : up && up.s >= up.call - 0.004 ? ['To take ' + nth(i) + ' get within', Math.max(0, up.s - up.call - 0.01).toFixed(2) + ' s of your time']
      : up ? ['To take ' + nth(i), 'do not be quicker than said'] : me && me.s !== null ? (list[1] && list[1].s !== null && !near ? ['You lead by', (list[1].s - me.s).toFixed(2) + ' s'] : ['You lead', 'Keep it up']) : first ? ['The one to beat', first.name] : ['Nobody has run yet', 'Be the first'];
    text(cv, say[0], mid, at(232), 24, C.dim, { align: 'center', width: rw - 30 }); bold(cv, say[1], mid, at(270), 31, C.text, { align: 'center', width: rw - 30 });
    text(cv, n.state === 'soon' ? 'It starts' : over(n) ? 'It ended' : 'It ends in', mid, at(326), 24, C.dim, { align: 'center' }); bold(cv, n.state === 'soon' ? n.says.starts : over(n) ? n.says.ends : howLong(N.left(n)), mid, at(364), 31, over(n) ? C.dim : C.warn, { align: 'center', width: rw - 30 });
    deeds.forEach((d, j) => button(cv, x + 20, T + h - bottom + j * (bh + 10), rw - 40, bh, d.label, d.run, d.key, { main: d.main, off: d.off, size: d.main ? 30 : 25 }));
  }

  // The time a driver says before running.
  _call(cv, X, T, W, H, w, n, act) {
    const N = w.nights, top = T + 72, h = H - 80, L = Math.round(W * 0.56), best = w.best(n.course), s = parseFloat(this.said), good = isFinite(s) && s > 0;
    this._top(cv, X, T, W, w, 'Say your time', n.name + ', ' + RACES[n.course]);
    panel(cv, X, top, L, h, 18);
    text(cv, 'My ' + RACES[n.course] + ' will take', X + 30, top + 46, 26, C.dim);
    bold(cv, this.said || '0.00', X + 30, top + 132, 88, this.said ? C.text : C.faint); text(cv, 's', X + 44 + cv.textWidth(this.said || '0.00', 88, { font: 'bold', literal: true }), top + 132, 36, C.dim);
    const lines = wrap(cv, 'Whoever comes closest to their own time wins. Go quicker than you said and you rank behind everybody who did not, so leave a little room.', 24, L - 60, 3);
    if (number(best)) lines.push('Your best on this head unit: ' + sec(best) + ' s');
    if (n.call !== null) lines.push('What you have said so far: ' + sec(n.call) + ' s');
    lines.forEach((q, i) => text(cv, q, X + 30, top + 182 + i * 32, 24, i > 2 ? C.text : C.dim, { width: L - 60 }));
    button(cv, X + 24, top + h - 86, L - 48, 68, N.busy === 'predict' ? 'Sending…' : 'This is my time', () => N.act('predict', { s }, (ok) => { if (ok) this.sub = ''; }), 'main', { main: true, off: !good || !!N.busy, size: 29 });
    const x = X + L + 24, area = { x, y: top, w: X + W - x, h };
    if (w.locked()) { notice(cv, area, PARKED, PASSENGER, true); return; }
    pad(cv, x, top, area.w, h, ['123', '456', '789', '.0<'], (ch) => { const t = ch === '<' ? this.said.slice(0, -1) : this.said + ch; if (/^\d{0,2}(\.\d{0,2})?$/.test(t) && t !== '.') this.said = t; });
  }

  // ---- the bracket ----
  // Whoever is known of a match that has not come up yet.
  _coming(n, r, i) {
    const m = n.matches[r] && n.matches[r][i]; if (m) return { sides: m.sides, open: m.open };
    return { open: false, sides: [0, 1].map((k) => { const q = n.matches[r - 1] && n.matches[r - 1][i * 2 + k], won = q && q.sides.filter(s => s && s.won)[0]; return won ? Object.assign({}, won, { s: null, call: null, won: true, wait: own(won) }) : { wait: q && !q.open && !over(n) ? 'nobody' : 'waiting' }; }) };
  }
  _bracket(cv, X, T, W, H, w, n, act) {
    const N = w.nights, big = n.size === 16, mine = n.matches[0].findIndex(m => m.sides.some(s => s && s.you)), half = this.half || (n.stage > 2 ? 'end' : mine > 3 ? 'low' : 'up'), my = N.myMatch(n), near = n.rule === 'near';
    const cols = !big ? (n.size === 4 ? [[0, 0, 2], [1, 0, 1]] : [[0, 0, 4], [1, 0, 2], [2, 0, 1]]) : half === 'end' ? [[2, 0, 2], [3, 0, 1]] : half === 'up' ? [[0, 0, 4], [1, 0, 2], [2, 0, 1]] : [[0, 4, 4], [1, 2, 2], [2, 1, 1]];
    const turn = my && n.why === '' ? 'Your turn: ' + runs(n.left) + ' and ' + howLong(N.left(n)) + ' left' : my && n.why === 'no_prediction' ? 'Your turn: say your time first' : '';
    this._top(cv, X, T, W, w, n.name, turn || (over(n) ? status(N, n) : RACES[n.course] + ', ' + RULES[n.rule]), { warn: !!turn, share: () => { this.sub = 'share'; },
      badge: over(n) || big ? null : [roundName(n.stage, n.stages).toUpperCase(), C.warn], chips: big ? [['Upper half', 'up'], ['Lower half', 'low'], ['Final', 'end']].map(c => [c[0], half === c[1], () => { this.half = c[1]; }]) : null });
    const few = cols.length === 2, step = few ? 660 : 480, wide = few ? 560 : 410, lastW = Math.min(W - step * (cols.length - 1), 600), top = T + 104, room = H - 104 - 4, space = few ? 46 : 11, h = few ? Math.min(112, (room - 46) / 2) : Math.floor((room - 33) / 4), lead = few ? (room - h * 2 - space) / 2 : 0;
    let ys = cols[0][2] === 4 ? [0, 1, 2, 3].map(i => top + i * (h + space)) : [0, 1].map(i => top + lead + i * (h + space));
    cols.forEach((c, k) => {
      const x = X + k * step, ww = k === cols.length - 1 ? lastW : wide, label = roundName(c[0] + 1, n.stages);
      text(cv, label, x + 6, T + 90, 23, C.dim);
      if (!k && n.matches[c[0]] && n.matches[c[0]].some(m => m.sides.some(s => s && s.stock))) { const at = x + 34 + cv.textWidth(label, 23, { literal: true }); cv.circle(at, T + 82, 6, C.dim); text(cv, 'stock car', at + 16, T + 90, 22, C.faint); }
      if (k) {
        const to = [], from = X + (k - 1) * step + wide, half2 = (from + x) / 2;
        for (let i = 0; i < c[2]; i++) {
          const a = ys[i * 2] + h / 2, b = ys[i * 2 + 1] + h / 2, m = (a + b) / 2; to.push(m - h / 2);
          [a, b].forEach((v, j) => { const q = n.matches[c[0] - 1] && n.matches[c[0] - 1][(c[1] + i) * 2 + j], you = q && q.sides.some(s => s && s.you && s.won); cv.polyline([[from, v], [half2, v], [half2, m], [x, m]], 3, you ? C.blue : '#ffffff30'); });
        }
        ys = to;
      }
      ys.forEach((y, i) => { const m = this._coming(n, c[0], c[1] + i); match(cv, x, y, ww, h, m.sides, { near, open: m.open }); });
    });
    const x = X + step * (cols.length - 1), mid = x + lastW / 2, y = ys[0], final = cols[cols.length - 1][0] === n.stages - 2;
    if (final) { crown(cv, mid, y - 20, 70, n.crown ? GOLD : DULL); if (!over(n)) text(cv, 'Final by ' + n.says.plan[n.stages - 1], mid, y + h + 34, 23, C.dim, { align: 'center', width: lastW }); }
    const b = n.champion ? ['See the champion', () => { this.sub = ''; }, 'champion'] : my ? ['Open my match', () => { this.sub = 'match'; }, 'mine'] : null;
    if (b) button(cv, x, T + H - 78, W - step * (cols.length - 1), 70, b[0], b[1], b[2], { main: true, size: 28 });
  }

  // The driver's own match: both sides, their runs, and the race.
  _match(cv, X, T, W, H, w, n, act) {
    const N = w.nights, m = N.myMatch(n), me = m.sides.filter(s => s && s.you)[0], them = m.sides.filter(s => s && !s.you)[0], near = n.rule === 'near';
    const y = T + 74, ww = Math.round(W * 0.413), h = Math.min(304, H - 74 - 18 - 80 - 44), x2 = X + W - ww, mid = X + W / 2, top = 112, bh = h - top - 56;
    this._top(cv, X, T, W, w, roundName(n.stage, n.stages).replace(/s$/, ''), n.name + ', ' + RACES[n.course] + (near ? ', ' + RULES.near : ''), { badge: over(n) ? ['OVER', C.dim] : [howLong(N.left(n)).toUpperCase() + ' LEFT', C.warn] });
    const side = (x, s, colour, lead, say) => {
      panel(cv, x, y, ww, h, 20); cv.roundRect(x + 24, y, ww - 48, 5, 2, colour);
      const time = sec(s.s), wide = cv.textWidth(time, 62, { font: 'bold', literal: true });
      bold(cv, own(s), x + 30, y + 52, 34, C.text, { width: ww - 90 - wide }); text(cv, s.stock ? 'stock car' : s.model, x + 30, y + 86, 24, C.dim, { width: ww - 90 - wide });
      bold(cv, time, x + ww - 30, y + 80, 62, s.s === null ? C.faint : lead ? C.good : C.text, { align: 'right' });
      const n3 = s.stock ? 1 : 3, bw = (ww - 60 - (n3 - 1) * 10) / n3; let marked = false;
      for (let i = 0; i < n3; i++) {
        const r = s.runs[i], on = !marked && r !== undefined && r === s.s, bx = x + 30 + i * (bw + 10); if (on) marked = true;
        cv.roundRect(bx, y + top, bw, bh, 14, on ? colour + '2e' : '#ffffff0a'); cv.strokeRoundRect(bx, y + top, bw, bh, 14, 1.5, on ? colour : '#ffffff20');
        text(cv, s.stock ? 'Its time' : 'Run ' + (i + 1), bx + bw / 2, y + top + bh / 2 - 12, 21, C.dim, { align: 'center' });
        bold(cv, r === undefined ? (s.gone || !m.open ? '-' : 'to do') : sec(r), bx + bw / 2, y + top + bh / 2 + 24, r === undefined ? 25 : 31, r === undefined ? C.faint : C.text, { align: 'center' });
      }
      text(cv, say, x + 30, y + h - 20, 24, C.dim, { width: ww - 60 });
    };
    const worth = s => (s.s === null ? 1e6 : !near ? s.s : s.s > s.call - 0.004 ? s.s - s.call : 1000 + s.call - s.s), by = worth(them) - worth(me), call = s => (near && s.call !== null ? 'Said ' + sec(s.call) + '. ' : '');
    side(X, me, C.you, by >= 0 && me.s !== null, call(me) + (me.left === 3 ? 'Three runs, the best one counts.' : me.left ? runs(me.left).replace(/^1/, 'One').replace(/^2/, 'Two') + ' left. Your best one counts.' : 'You have made your three runs.'));
    side(x2, them, C.them, by < 0, call(them) + (them.stock ? 'Beat it and you are through.' : them.gone ? 'Has left the night.' : them.left === 0 ? 'Has made all three runs.' : them.left === 3 ? 'No run yet.' : 'Has ' + runs(them.left) + ' left.'));
    const both = me.s !== null && them.s !== null;
    bold(cv, 'VS', mid, y + h * 0.4, 58, C.faint, { align: 'center' });
    if (both) { text(cv, Math.abs(by) < 0.005 ? 'side by side' : by > 0 ? (Math.abs(by) > 500 ? 'you are' : 'ahead by') : Math.abs(by) > 500 ? 'you are' : 'behind by', mid, y + h * 0.6, 24, C.dim, { align: 'center' }); if (Math.abs(by) >= 0.005) bold(cv, Math.abs(by) > 500 ? (by > 0 ? 'ahead' : 'behind') : Math.abs(by).toFixed(2) + ' s', mid, y + h * 0.74, 38, by > 0 ? C.good : C.them, { align: 'center' }); }
    const b = y + h + 16; this._row(cv, X, b, W, 80, this._deeds(w, n, act), 32);
    text(cv, n.why === '' ? (them.run ? 'Their saved run drives beside you. ' : '') + 'After your run the app asks before it counts for the night.' : n.why === 'no_prediction' ? 'Say your time before your first run of this round.' : 'The next round begins when all matches of this one are over.', X + W / 2, b + 112, 23, C.dim, { align: 'center', width: W - 40 });
  }

  // ---- the end ----
  _champion(cv, X, T, W, H, w, n, act) {
    const c = n.champion, ww = Math.round(W * 0.568), h = H - 8, k = h / 519, mid = X + ww / 2, at = v => T + v * k;
    panel(cv, X, T, ww, h, 20); cv.strokeRoundRect(X, T, ww, h, 20, 2, n.crown ? GOLD : '#ffffff30');
    if (n.crown) for (let i = 0; i < 46; i++) { const a = (i * 97) % ww, b = (i * 113) % 185, s = 6 + i % 5; if ((Math.abs(a - ww / 2) > 150 || b < 24) && (a > 170 || b > 74)) cv.roundRect(X + 14 + a * 0.96, at(14 + b), s, s, i % 2 ? 1 : s / 2, [GOLD, C.blue, C.them, C.good, C.bad][i % 5] + 'b0'); }
    button(cv, X + 14, T + 14, 130, 52, 'Back', () => this._up(), 'leave', { size: 24 });
    crown(cv, mid, at(174), 160 * k, n.crown ? GOLD : DULL);
    text(cv, 'Champion of ' + n.name, mid, at(232), 27, C.dim, { align: 'center', width: ww - 60 }); bold(cv, c.name + (c.you && !/you/i.test(c.name) ? ', that is you' : ''), mid, at(300), c.you ? 52 : 62, n.crown ? GOLD : C.text, { align: 'center', width: ww - 60 });
    text(cv, c.model + (c.s === null ? '' : '  ·  ' + sec(c.s) + ' s in the ' + RACES[n.course] + (c.call === null ? '' : ', said ' + sec(c.call))), mid, at(346), 26, C.text, { align: 'center', width: ww - 60 });
    text(cv, n.crown ? 'The crown stays beside ' + (c.you ? 'your' : 'the') + ' name on the leaderboard for a week.' : c.stock ? 'A stock car won, so nobody gets the crown.' : 'Nobody else ran, so there is no crown this time.', mid, at(388), 23, C.dim, { align: 'center', width: ww - 40 });
    this._row(cv, X + 22, T + h - 88, ww - 44, 68, [{ key: 'again', label: 'Rematch', main: true, run: () => this._ready(w, act, () => { this._form(w, n); this._go('new'); }) }, { key: 'all', label: n.size ? 'The bracket' : 'All times', run: () => { this.sub = 'all'; } }, { key: 'hall', label: 'Champions', run: () => { this._go('hall'); } }], 26);
    // how it was won
    const x = X + ww + 18, rw = W - ww - 18, items = [];
    if (n.matches) for (let r = n.matches.length - 1; r >= 0; r--) {
      const m = n.matches[r].filter(q => q.sides.some(s => s && s.won && (c.stock ? s.stock && s.name === c.name : s.id === c.id)))[0]; if (!m) continue;
      const a = m.sides.filter(s => s && s.won)[0], b = m.sides.filter(s => s !== a)[0];
      items.push({ title: roundName(r + 1, n.stages).replace(/s$/, ''), a: c.you ? 'You' : a.name, as: sec(a.s), b: b ? b.name + (b.stock ? ', stock car' : '') : 'Nobody', bs: b ? sec(b.s) : '', by: b && a.s !== null && b.s !== null && n.rule === 'quick' ? 'won by ' + Math.abs(b.s - a.s).toFixed(2) + ' s' : b && b.s === null ? 'no run against it' : '' });
    } else n.drivers.filter(d => d.s !== null).slice(0, 3).forEach((d, i) => items.push({ title: nth(i + 1), a: own(d), as: sec(d.s), b: d.model, bs: n.rule === 'near' ? 'said ' + sec(d.call) : i ? '+' + (d.s - n.drivers[0].s).toFixed(2) : '', by: '' }));
    bold(cv, n.matches ? (c.you ? 'How you won it' : 'How it was won') : 'The first ' + (items.length > 2 ? 'three' : items.length > 1 ? 'two' : 'one'), x + 6, T + 34, 29);
    const hh = Math.min(146, (h - 54 - (items.length - 1) * 12) / Math.max(1, items.length)), tight = hh < 122;
    items.forEach((q, i) => {
      const y = T + 54 + i * (hh + 12), l1 = y + (tight ? hh * 0.4 : 38), l2 = y + hh * 0.58, l3 = y + (tight ? hh * 0.8 : hh * 0.84); panel(cv, x, y, rw, hh, 18);
      text(cv, q.title, x + 26, l1, 23, i ? C.dim : GOLD); if (q.by) text(cv, q.by, x + rw - 26, l1, 22, C.good, { align: 'right' });
      if (tight) { text(cv, q.b, x + 26, l3, 24, C.dim, { width: rw - 250 }); bold(cv, q.as + (q.bs ? ' to ' + q.bs : ''), x + rw - 26, l3, 26, C.text, { align: 'right' }); return; }
      bold(cv, q.a, x + 26, l2, 27, c.you && n.matches ? YOU : C.text, { width: rw - 170 }); bold(cv, q.as, x + rw - 26, l2, 31, C.text, { align: 'right' });
      text(cv, q.b, x + 26, l3, 24, C.dim, { width: rw - 190 }); text(cv, q.bs, x + rw - 26, l3, 25, C.dim, { align: 'right' });
    });
  }
}
module.exports = { NightPage, mark, status };
