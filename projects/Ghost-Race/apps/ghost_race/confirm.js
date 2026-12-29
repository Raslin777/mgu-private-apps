'use strict';
// Nothing is posted without a yes: what would go out, shown before it does.
const { C, text, button, panel } = require('./look');
const { RACES, ORDER, number, sec } = require('./words');
const { wrap } = require('./keyboard');

// The same before a run counts for a race night n. more: another night wants this run too, and what shows that one.
function confirmNight(cv, x, y, w, h, world, run, n, yes, no, more) {
  const car = run.car.model ? run.car : world.store.data.car, wide = Math.round(w * 0.6), rx = x + wide + 14, rw = w - wide - 14, near = n.rule === 'near', s = run.result[n.course];
  panel(cv, x, y, wide, h);
  text(cv, 'Count this run for the night?', x + 28, y + 54, 38, C.text, { font: 'bold', width: wide - 56 });
  const lines = [['Night', n.name], ['Race', RACES[n.course]], ['Your time', sec(s) + ' s'], near ? ['You said', sec(n.call) + ' s'] : ['Car', car.model + (car.class === 'tuned' ? ', tuned' : ', stock')], n.size ? ['Runs left after this', String(Math.max(0, n.left - 1))] : ['Counts', 'your best run']];
  const from = y + 78, high = (h - 78 - 14) / lines.length;
  lines.forEach((l, i) => {
    const base = from + high * (i + 0.5) + 10;
    cv.fillRect(x + 28, from + high * i, wide - 56, 1, C.line);
    text(cv, l[0], x + 28, base, 25, C.dim);
    text(cv, l[1], x + wide - 28, base, i === 2 ? 36 : 29, near && i === 2 && s < n.call - 0.004 ? C.warn : C.text, { font: 'bold', align: 'right', width: wide * 0.62 });
  });
  panel(cv, rx, y, rw, h);
  const bh = Math.min(72, h * 0.17), step = bh + 12, first = y + h - 18 - bh - step * (more ? 2 : 1), room = Math.max(1, Math.floor((first - y - 60) / 31));
  text(cv, 'Everybody in it can see it', rx + 26, y + 50, 28, C.text, { font: 'bold', width: rw - 52 });
  wrap(cv, (n.size ? 'It is one of your three runs of this round, also when it is not your best. ' : '') + 'It goes out with its speed readings, so others can race against it. Your location and your VIN are not sent.', 23, rw - 52, room).forEach((q, i) => text(cv, q, rx + 26, y + 88 + i * 31, 23, C.dim, { width: rw - 52 }));
  button(cv, rx + 20, first, rw - 40, bh, 'Count it', yes, 'yes', { main: true, size: 28 });
  button(cv, rx + 20, first + step, rw - 40, bh, 'Don\'t count it', no, 'no', { size: 28 });
  if (more) button(cv, rx + 20, first + step * 2, rw - 40, bh, 'For ' + more.name + ' instead', more.run, 'other', { size: 25 });
}
// The question for the nights that want a run: which is asked about now, and what its buttons do. false: none is left.
function askNight(cv, x, y, w, h, world, run, ask, act, shut) {
  const list = world.nights.wants(run); if (!list.length) return false;
  const i = (ask.i || 0) % list.length, next = list.length > 1 ? list[(i + 1) % list.length] : null;
  confirmNight(cv, x, y, w, h, world, run, list[i], () => { shut(); act.count(run, list[i]); }, shut, next ? { name: next.name, run: () => { ask.i = i + 1; } } : null);
  return true;
}

// yes and no: what the two buttons do.
function confirm(cv, x, y, w, h, world, run, yes, no) {
  const d = world.store.data, car = run.car.model ? run.car : d.car, wide = Math.round(w * 0.6), rx = x + wide + 14, rw = w - wide - 14, res = run.result;
  panel(cv, x, y, wide, h);
  text(cv, 'Post this run?', x + 28, y + 54, 38, C.text, { font: 'bold', width: wide - 56 });
  const from = y + 78, high = (h - 78 - 14) / 6;
  const line = (i, name, value, more) => {
    const base = from + high * (i + 0.5) + 10;
    cv.fillRect(x + 28, from + high * i, wide - 56, 1, C.line);
    text(cv, name, x + 28, base, 25, C.dim);
    if (more) text(cv, more, x + wide - 170, base, 22, C.dim, { align: 'right' });
    text(cv, value, x + wide - 28, base, 29, C.text, { font: 'bold', align: 'right', width: wide * 0.62 });
  };
  line(0, 'Name', d.name || '');
  line(1, 'Car', car.model + (car.class === 'tuned' ? ', tuned' : ', stock'));
  ORDER.forEach((k, i) => { const mph = k === 'eighth' ? res.eighthMph : k === 'quarter' ? res.quarterMph : null; line(i + 2, RACES[k], sec(res[k]), number(mph) ? Math.round(mph) + ' mph' : ''); });
  panel(cv, rx, y, rw, h);
  const bh = Math.min(72, h * 0.18), b2 = y + h - 18 - bh, b1 = b2 - bh - 12, room = Math.max(2, Math.floor((b1 - y - 60) / 31));
  text(cv, 'Everybody can see it', rx + 26, y + 50, 28, C.text, { font: 'bold', width: rw - 52 });
  const lines = wrap(cv, 'Public leaderboard: speed readings for others to race. If offline, this approved post retries; cancel in My runs.', 23, rw - 52, 4).concat(wrap(cv, 'Your location and your VIN are not sent.', 23, rw - 52, 2));
  lines.slice(0, room).forEach((s, i) => text(cv, s, rx + 26, y + 88 + i * 31, 23, C.dim, { width: rw - 52 }));
  button(cv, rx + 20, b1, rw - 40, bh, 'Post it', yes, 'yes', { main: true, size: 28 });
  button(cv, rx + 20, b2, rw - 40, bh, 'Don\'t post', no, 'no', { size: 28 });
}
module.exports = { confirm, askNight };
