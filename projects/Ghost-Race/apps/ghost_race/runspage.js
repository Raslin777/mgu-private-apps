'use strict';
// The driver's own runs: the list, and the slip of one of them.
const { C, text, button, panel } = require('./look');
const { RACES, ORDER, number, sec, ago } = require('./words');
const { List, empty } = require('./list');
const { Sure, wrap } = require('./keyboard');
const { confirm, askNight } = require('./confirm');

class RunsPage {
  constructor(now) { this.list = new List({ row: 88, cols: 1 }); this.id = null; this.ask = null; this.night = null; this.sure = new Sure(now); }
  scroll(dy) { return this.list.scroll(dy); }
  leave() { this.sure.drop(); this.ask = null; this.night = null; }
  draw(cv, area, w, now, act) {
    const X = area.x + 14, W = area.w - 28, T = area.y + 12, H = area.h - 24, runs = w.store.data.runs, best = w.store.data.best;
    const asked = this.ask && runs.filter(r => r.id === this.ask && !w.whyNot(r))[0];
    if (asked) { confirm(cv, X, T, W, H, w, asked, () => { this.ask = null; act.post(asked); }, () => { this.ask = null; }); return; }
    this.ask = null;
    if (w.store.data.nights) w.nights.show('open');
    const forNight = this.night && runs.filter(r => r.id === this.night.id)[0];
    if (forNight && askNight(cv, X, T, W, H, w, forNight, this.night, act, () => { this.night = null; })) return;
    this.night = null;
    this.list.measure(cv, H - 64, runs.length);
    if (!runs.length) { empty(cv, X, T, W, H, 'No runs yet', ['Every race you finish is kept here, on the head unit.', 'You choose which ones go on the leaderboard.']); return; }
    const run = runs.filter(r => r.id === this.id)[0] || runs[0], wide = Math.round(W * 0.56);
    const unposted = runs.filter(r => !r.sent).length;
    text(cv, runs.length + (runs.length === 1 ? ' run' : ' runs') + ' · ' + unposted + ' unposted', X + 8, T + 36, 28, C.text, { font: 'bold' });
    this.list.turner(cv, X + wide, T, 52);
    this.list.draw(cv, X, T + 64, wide, H - 64, runs.length, (i, x, y, rw, h, seen) => {
      const r = runs[i], on = r.id === run.id;
      if (cv.own) panel(cv, x, y, rw, h, 16); else cv.fillRect(x, y + h + 3, rw, 1, C.line);
      if (on) { cv.roundRect(x, y, rw, h, 16, C.blueSoft); cv.strokeRoundRect(x, y, rw, h, 16, 3, C.blue); }
      text(cv, ago(w.wall() - r.at) + (r.sent ? '  ·  posted' : r.pending ? '  ·  queued' : ''), x + 20, y + h / 2 - 6, 25, C.text, { font: 'bold', width: rw * 0.36 });
      text(cv, r.car.model || 'your car', x + 20, y + h / 2 + 25, 21, C.dim, { width: rw * 0.36 });
      ORDER.forEach((k, n) => { const end = x + rw - 20 - (3 - n) * 122, top = best[k] && best[k].id === r.id; text(cv, sec(r.result[k]), end, y + h / 2 - 2, 27, top ? C.good : C.text, { font: 'bold', align: 'right' }); text(cv, RACES[k].replace(' mph', ''), end, y + h / 2 + 25, 19, C.faint, { align: 'right' }); });
      if (seen) cv.target(x, seen.y, rw, seen.h, () => { this.id = r.id; this.sure.drop(); }, 'run:' + r.id, 16);
    });
    // the one that is chosen
    const x = X + wide + 14, rw = W - wide - 14, bh = 60, res = run.result;
    panel(cv, x, T, rw, H);
    text(cv, run.car.model || 'Your car', x + 24, T + 44, 32, C.text, { font: 'bold', width: rw - 48 });
    text(cv, [run.car.class === 'tuned' ? 'tuned' : 'stock', ago(w.wall() - run.at), run.rival ? 'against ' + run.rival : ''].filter(Boolean).join('  ·  '), x + 24, T + 78, 22, C.dim, { width: rw - 48 });
    const by = T + H - 16 - bh * 2 - 10, from = T + 96, high = Math.min(46, (by - from - 44) / 4);
    ORDER.forEach((k, i) => {
      const base = from + high * (i + 0.72), mph = k === 'eighth' ? res.eighthMph : k === 'quarter' ? res.quarterMph : null;
      text(cv, RACES[k], x + 24, base, 25, C.dim);
      if (number(mph)) text(cv, Math.round(mph) + ' mph', x + rw - 150, base, 22, C.dim, { align: 'right' });
      text(cv, sec(res[k]), x + rw - 24, base, 30, best[k] && best[k].id === run.id ? C.good : C.text, { font: 'bold', align: 'right' });
    });
    const why = w.whyNot(run), need = why === 'Choose a name first.' || why === 'Say what you drive first.', say = w.note ? w.note.text : run.sent ? 'On the leaderboard, entry ' + run.sent.entry : run.pending ? 'Approved: waiting for internet/retry.' : need ? why : 'Saved locally — not posted.';
    wrap(cv, say, 22, rw - 48, 1).forEach(s => text(cv, s, x + 24, by - 14, 22, w.note && w.note.bad ? C.warn : C.dim, { width: rw - 48 }));
    button(cv, x + 18, by, rw - 36, bh, w.busy.post === run.id ? 'Posting…' : run.sent ? 'Posted' : run.pending ? 'Cancel queued post' : 'Post to the leaderboard', run.pending ? () => act.cancelPost(run) : need ? act.driver : () => { this.ask = run.id; }, 'post', { main: !run.sent && !run.pending, off: !!w.busy.post || !!run.sent, size: 25 });
    const night = w.nights.busy === 'run' || w.nights.wants(run).length > 0, n = night ? 3 : 2, half = (rw - 36 - 10 * (n - 1)) / n, waits = this.sure.waits('del' + run.id);
    button(cv, x + 18, by + bh + 10, half, bh, night ? 'Race it' : 'Race this run', () => act.race({ type: 'own', run }), 'own', { size: 24 });
    if (night) button(cv, x + 28 + half, by + bh + 10, half, bh, w.nights.busy === 'run' ? 'Sending it…' : 'For the night', () => { this.night = { id: run.id, i: 0 }; }, 'night', { off: !!w.nights.busy, size: 24, colour: '#ffcb45' });
    button(cv, x + 18 + (half + 10) * (n - 1), by + bh + 10, half, bh, waits ? 'Press again' : 'Delete', () => this.sure.press('del' + run.id, () => act.remove(run.id)), 'delete', { size: 24, colour: waits ? C.bad : C.text });
  }
}
module.exports = { RunsPage };
