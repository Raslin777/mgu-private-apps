'use strict';
// Nothing is posted without a yes: what would go out, shown before it does.
const { C, text, button, panel } = require('./look');
const { RACES, ORDER, number, sec } = require('./words');
const { wrap } = require('./keyboard');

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
  const lines = wrap(cv, 'It goes on the public leaderboard with the speed readings of this run, so others can race against it.', 23, rw - 52, 4).concat(wrap(cv, 'Your location and your VIN are not sent.', 23, rw - 52, 2));
  lines.slice(0, room).forEach((s, i) => text(cv, s, rx + 26, y + 88 + i * 31, 23, C.dim, { width: rw - 52 }));
  button(cv, rx + 20, b1, rw - 40, bh, 'Post it', yes, 'yes', { main: true, size: 28 });
  button(cv, rx + 20, b2, rw - 40, bh, 'Don\'t post', no, 'no', { size: 28 });
}
module.exports = { confirm };
