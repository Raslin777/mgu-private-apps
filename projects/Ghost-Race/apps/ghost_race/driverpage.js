'use strict';
// Who drives: the name on the leaderboard, the car, and the code that gives the name back on another head unit.
const { C, text, button, panel } = require('./look');
const { Keyboard, wrap } = require('./keyboard');
const { readName } = require('./rules');
const { cleanCode } = require('./store');

const NOBODY = '0'.repeat(64), MODEL = /^(?=.{1,24}$)[A-Za-z0-9]+(?:[ -][A-Za-z0-9]+)*$/;
const tidy = s => String(s).replace(/[ -]+$/, '').replace(/^[ -]+/, '');
const FIELDS = {
  name: { title: 'Name on the leaderboard', most: 20, hint: '2 to 20 letters and digits. Nobody else can take it.' },
  car: { title: 'What you drive', most: 24, hint: 'For example BMW M340i.' },
  code: { title: 'Your driver code', most: 24, hint: 'Type the code from your other head unit to get your name back.' },
};

class DriverPage {
  constructor(now) {
    this.field = 'name'; this.words = null;
    this.boards = {};
    Object.keys(FIELDS).forEach((k) => { const b = this.boards[k] = new Keyboard('name', { now, changed: () => { this.words = null; } }); b.most = FIELDS[k].most; });
    this.fresh = true;
  }
  scroll() { return false; }
  leave() { this.words = null; this.fresh = true; if (this.field === 'code') { this.boards.code.reset(); this.field = 'name'; } }
  pick(k) { this.field = k; this.words = null; }

  draw(cv, area, w, now, act) {
    const d = w.store.data, X = area.x + 16, W = area.w - 32, T = area.y + 14, H = area.h - 26, wide = Math.round(W * 0.35), x2 = X + wide + 16, rw = W - wide - 16;
    if (this.fresh) { this.fresh = false; if (!d.name) this.field = 'name'; else if (!d.car.model) this.field = 'car'; ['name', 'car'].forEach((k) => { const b = this.boards[k], v = k === 'name' ? d.name || (d.pendingName && d.pendingName.name) || '' : d.car.model; if (!b.text && v) { b._set(v); b.capitals = false; } }); this.words = null; }
    // what is known
    const high = Math.floor((H - 24) / 4), card = (k, i, value, line, colour) => {
      const y = T + i * (high + 8), on = this.field === k;
      panel(cv, X, y, wide, high, 16);
      if (on) { cv.roundRect(X, y, wide, high, 16, C.blueSoft); cv.strokeRoundRect(X, y, wide, high, 16, 3, C.blue); }
      text(cv, FIELDS[k].title, X + 20, y + 30, 21, C.dim);
      text(cv, value, X + 20, y + 66, 30, colour || C.text, { font: 'bold', width: wide - 40 });
      if (line && high > 96) text(cv, line, X + 20, y + 94, 20, C.dim, { width: wide - 40 });
      cv.target(X, y, wide, high, () => this.pick(k), 'field:' + k, 16);
    };
    card('name', 0, d.name || (d.pendingName && d.pendingName.name) || 'Not chosen yet', d.pendingName ? 'Queued — will register online' : '', d.name ? C.text : C.warn);
    card('car', 1, d.car.model || 'Not said yet', '', d.car.model ? C.text : C.warn);
    const y3 = T + 2 * (high + 8), half = (wide - 10) / 2;
    ['stock', 'tuned'].forEach((c, i) => button(cv, X + i * (half + 10), y3, half, high, c === 'stock' ? 'Stock' : 'Tuned', () => act.car({ class: c }), 'class:' + c, { on: d.car.class === c, size: 27 }));
    card('code', 3, w.store.codeShown, d.linked ? 'This head unit knows you, also after a reinstall.' : 'Take a photo of it. It gives you your name back.');
    // typing
    const f = FIELDS[this.field], b = this.boards[this.field], off = w.locked(), busy = !!w.busy.name;
    panel(cv, x2, T, rw, 92, 16);
    text(cv, b.text || f.title, x2 + 22, T + 42, 32, b.text ? C.text : C.faint, { font: 'bold', width: rw - 44 });
    const say = d.pendingName ? { text: 'Queued: ' + d.pendingName.name + ' — will register online' } : w.note || this.words || { text: f.hint };
    text(cv, busy ? (w.nameRetrying ? 'Connection failed — retrying automatically…' : 'Asking whether it is free…') : wrap(cv, say.text, 22, rw - 44, 1)[0] || '', x2 + 22, T + 76, 22, say.bad ? C.warn : say.good ? C.good : C.dim, { width: rw - 44 });
    const internet = w.internet || { state: 'checking', text: 'Checking internet…' };
    const statusColour = internet.state === 'online' ? C.good : internet.state === 'checking' ? C.dim : C.warn;
    text(cv, internet.text, x2 + 12, T + 124, 21, statusColour, { width: rw - 155 });
    button(cv, x2 + rw - 133, T + 94, 133, 50, w.healthBusy ? 'Checking…' : 'Test internet', off || w.healthBusy ? null : act.internet, 'internet-test', { size: 17, off: off || w.healthBusy });
    const cancel = this.field === 'name' && d.pendingName && tidy(b.text) === d.pendingName.name;
    const label = this.field === 'name' ? (busy ? 'Asking…' : cancel ? 'Cancel queued name' : d.pendingName ? 'Replace queued name' : 'Take this name') : this.field === 'car' ? 'Save' : 'Use this code';
    b.draw(cv, { x: x2, y: T + 150, w: rw + 8, h: H - 150 + 8 }, { off, page: true, note: 'You can race without a name.', main: { label, off: busy || !tidy(b.text), run: () => { if (cancel) { act.cancelName(); this.words = null; } else this._save(w, act); } } });
  }
  _save(w, act) {
    const said = tidy(this.boards[this.field].text), tell = (t, bad) => { this.words = { text: t, bad, good: !bad }; };
    if (this.field === 'name') {
      let ok = '';
      try { ok = readName({ v: 1, driver: NOBODY, name: said }).name; } catch (e) { tell(/cannot/.test(e.message) ? 'That name cannot be used.' : 'Use 2 to 20 letters and digits.', true); return; }
      act.name(ok, (r) => { if (r.ok) { tell(r.name + ' is yours.' + (w.store.data.car.model ? '' : ' Now say what you drive.')); if (!w.store.data.car.model) this.field = 'car'; } else if (r.queued) { this.words = null; if (!w.store.data.car.model) this.field = 'car'; } else tell(r.why, true); });
    } else if (this.field === 'car') {
      if (!MODEL.test(said)) { tell('Use letters, digits and single spaces.', true); return; }
      act.car({ model: said });
      tell('Saved.' + (w.store.data.name ? '' : ' Now choose a name.'));
    } else {
      if (!cleanCode(said)) { tell('A code has 16 letters and digits, without 0, O, 1, I and L.', true); return; }
      const why = act.code(said, (r) => { if (r.ok && r.name) { tell('Welcome back, ' + r.name + '.'); this.boards.name._set(r.name); this.boards.name.capitals = false; } else tell(r.ok ? 'No name belongs to this code yet. Choose one.' : r.why, !r.ok); });
      if (why) { tell(why, true); return; }
      this.boards.code.reset(); this.boards.name.reset(); this.field = 'name';
      if (!this.words) tell('Looking for your name…');
    }
  }
}
module.exports = { DriverPage };
