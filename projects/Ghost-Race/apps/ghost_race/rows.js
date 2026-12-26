'use strict';
// One row of the lists of rivals and of the leaderboard: a stock car, a driver's run, one's own run.
const { C, text, panel } = require('./look');
const { sec, about, ago } = require('./words');
const { crown } = require('./nightlook');

// add: not in a group, in: in one, remove: takes it out of this one.
function sign(cv, x, y, r, what) {
  if (what === 'in') { cv.circle(x, y, r, C.blue); cv.polyline([[x - r * 0.45, y + r * 0.02], [x - r * 0.1, y + r * 0.38], [x + r * 0.48, y - r * 0.34]], 4, C.text); return; }
  cv.strokeRoundRect(x - r, y - r, r * 2, r * 2, r, 2.5, C.faint);
  const d = r * 0.42;
  if (what === 'remove') { cv.line(x - d, y - d, x + d, y + d, 3.5, C.text); cv.line(x - d, y + d, x + d, y - d, 3.5, C.text); }
  else { cv.line(x - r * 0.5, y, x + r * 0.5, y, 3.5, C.dim); cv.line(x, y - r * 0.5, x, y + r * 0.5, 3.5, C.dim); }
}
// What a row says: title, line, and the colour of its dot.
function said(world, e) {
  if (e.type === 'stock') { const c = world.cars.car(e.i); return { title: c.title, line: about(c), how: c.tested ? 'tested' : 'estimate', colour: C.dim }; }
  if (e.type === 'own') return { title: 'My run', line: [e.run.car.model, ago(world.wall() - e.run.at)].filter(Boolean).join('  ·  '), colour: C.you };
  if (e.type === 'racer') return { title: e.name, line: e.model ? e.model + '  ·  no time in this race' : 'not on the leaderboard now', colour: C.them };
  if (e.type === 'gone') return { title: e.name, line: 'no longer in the list of cars', colour: C.faint };
  return { title: e.line.name + (world.mine(e.line) ? ' (you)' : ''), line: e.line.model + (e.cls === 'tuned' ? '  ·  tuned' : '  ·  stock'), colour: C.them, crown: world.nights.crowned(e.line.driver) };
}
// seen: the part of the row that shows, for what is pressed there. run: what the row does. side: { sign, run }, the round
// button at its end; without a run it only shows.
function row(cv, x, y, w, h, seen, world, e, key, run, side) {
  const s = said(world, e), left = x + (e.rank !== undefined ? 84 : 48), one = y + h / 2 - 5, two = y + h / 2 + 25, end = x + w - 20 - (side ? 62 : 0);
  if (cv.own) panel(cv, x, y, w, h, 16); else cv.fillRect(x, y + h + 3, w, 1, C.line);
  if (e.rank !== undefined) text(cv, e.rank < 9e8 ? String(e.rank) : '', x + 40, y + h / 2 + 10, 28, C.text, { font: 'bold', align: 'center' });
  if (e.rank === undefined || e.type === 'stock') cv.circle(x + (e.rank !== undefined ? 40 : 26), y + h / 2, 7, s.colour);
  const time = sec(e.s), wide = cv.textWidth(time, 34, { font: 'bold', literal: true }), room = end - wide - 24 - left;
  // Whoever won a race night this week wears a crown.
  text(cv, s.title, left, one, 27, C.text, { font: 'bold', width: s.crown ? room - 42 : room });
  if (s.crown) crown(cv, left + Math.min(room - 42, cv.textWidth(s.title, 27, { font: 'bold', literal: true })) + 26, one + 1, 27);
  text(cv, s.line, left, two, 21, C.dim, { width: s.how ? end - 100 - left : room });
  text(cv, time, end, s.how ? one + 3 : y + h / 2 + 12, 34, C.text, { font: 'bold', align: 'right' });
  if (s.how) text(cv, s.how, end, two, 21, s.how === 'tested' ? C.good : C.faint, { align: 'right' });
  if (side) sign(cv, x + w - 37, y + h / 2, 18, side.sign);
  if (!seen) return;
  const own = side && side.run;
  cv.target(x, seen.y, w - (own ? 72 : 0), seen.h, run, key, 16);
  if (own) cv.target(x + w - 68, seen.y, 68, seen.h, side.run, key + ':side', 16);
}
module.exports = { row, said, sign };
