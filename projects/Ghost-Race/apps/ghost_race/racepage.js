'use strict';
// The race: choose which one and against whom, the start lights, both cars side by side, and the time slip afterwards.
const { C, text, button, panel } = require('./look');
const { RACES, ORDER, number, sec, gap } = require('./words');
const { drawCar, finish } = require('./car');
const { wrap } = require('./keyboard');
const { confirm, askNight } = require('./confirm');

const MPH = 1.609344;
const LAMP = { off: '#1b232d', amber: '#ffb21a', green: '#37d871', red: '#ff3b3d' };
const MARKS = { sixty: [[1 / 3, '20'], [2 / 3, '40'], [1, '60 mph']], eighth: [[0.5, '330 ft'], [1, '1/8 mile']], quarter: [[0.5, '1/8 mile'], [1, '1/4 mile']], roll: [[1 / 7, '70'], [4 / 7, '100'], [1, '130 mph']] };
const colourOf = by => (!number(by) || Math.abs(by) < 0.005 ? C.text : by > 0 ? C.good : C.them);

// What the driver is told now: a title, a line, and whether it is good news.
function advice(w) {
  const r = w.race;
  if (!w.connected) return ['Waiting for the car\'s speed', 'Switch the ignition on.'];
  if (r.state === 'drive') return r.rolling ? ['Rolling start', 'Go from below 60 mph. The clock starts at 60.'] : ['Stop the car', 'The race starts from a standstill.'];
  if (r.state === 'staged') return ['Ready', 'Go when you like, or use the start lights.'];
  if (r.state === 'lights') { const l = r.light(w.now()); return l === 4 ? ['GO', ''] : ['Watch the lights', 'Go on green.']; }
  return ['', ''];
}

class RacePage {
  constructor() { this.ask = null; this.night = null; }      // the run that waits for a yes before it is posted, or before it counts for a race night
  leave() { this.ask = null; this.night = null; }
  draw(cv, area, w, now, act) {
    const X = area.x + 18, W = area.w - 36, T = area.y + 14, B = area.y + area.h - 14, busy = w.race.state === 'run' || w.race.state === 'lights';
    if (!w.store.data.safe) { this._closed(cv, X, T, W, B - T, act); return; }
    const run = w.race.state === 'done' && w.last && this.ask === w.last.id && !w.whyNot(w.last) && !w.last.pending ? w.last : null;
    if (!run) this.ask = null;
    const done = w.race.state === 'done' && w.last && !w.last.demo; if (done) w.nights.show('open');
    const asked = done && !run && this.night && this.night.id === w.last.id && w.nights.wants(w.last).length > 0; if (!asked) this.night = null;
    this._head(cv, X, T, W, 60, w, act, busy || !!run || asked);
    if (asked) askNight(cv, X, T + 74, W, B - T - 74, w, w.last, this.night, act, () => { this.night = null; });
    else if (run) confirm(cv, X, T + 74, W, B - T - 74, w, run, () => { this.ask = null; act.post(run); }, () => { this.ask = null; });
    else if (w.race.state === 'done') this._slip(cv, X, T + 74, W, B - T - 74, w, act);
    else { const high = Math.round((B - T - 74) * 0.48); this._track(cv, X, T + 74, W, high, w, now); this._foot(cv, X, T + 88 + high, W, B - T - 88 - high, w, now, act); }
  }
  // Once, before the first race.
  _closed(cv, x, y, w, h, act) {
    const mid = x + w / 2, top = y + h / 2 - 170;
    text(cv, 'Only on a drag strip or a closed course', mid, top + 40, 42, C.text, { font: 'bold', align: 'center', width: w - 40 });
    ['Racing on a public road is illegal and kills people. Use this app where racing is allowed,', 'with a clear road ahead, everyone belted in, and your eyes on the road and not on the screen.', 'You alone are responsible for how you drive.']
      .forEach((s, i) => text(cv, s, mid, top + 100 + i * 40, 28, C.dim, { align: 'center', width: w - 40 }));
    button(cv, mid - 210, top + 230, 420, 76, 'I understand', act.safe, 'safe', { main: true, size: 30 });
    text(cv, 'With internet, the app sends a scrambled number made from the head unit\'s serial number, so your name comes back after a reinstall.', mid, top + 348, 22, C.faint, { align: 'center', width: w - 40 });
    text(cv, 'An anonymous one-time installation count is shared online. Turn it off in Settings.', mid, top + 378, 21, C.faint, { align: 'center', width: w - 40 });
  }
  _head(cv, x, y, w, h, world, act, busy) {
    const race = world.race, rival = world.rival;
    let at = x;
    ORDER.forEach((k) => { const wide = 168; button(cv, at, y, wide, h, RACES[k], busy ? null : () => act.course(k), 'course:' + k, { on: race.course === k, size: 25, colour: race.course === k ? C.text : '#cbd4de' }); at += wide + 10; });
    const left = at + 14, room = x + w - left;
    button(cv, left, y, room, h, '', busy ? null : act.rivals, 'rival', {});
    cv.circle(left + 32, y + h / 2, 10, rival ? C.them : C.faint);
    const s = rival && rival.result[race.course], end = rival && number(s) ? sec(s) + ' s' : '', wide = end ? cv.textWidth(end, 28, { font: 'bold', literal: true }) : 0;
    text(cv, rival ? (rival.type === 'stock' ? rival.title : rival.title + ', ' + rival.line) : world.rivalBusy ? 'Getting the run…' : 'Choose a rival', left + 56, y + h / 2 + 9, 26, C.text, { font: 'bold', width: room - 90 - wide });
    if (end) text(cv, end, left + room - 20, y + h / 2 + 10, 28, C.them, { font: 'bold', align: 'right' });
  }
  _track(cv, x, y, w, h, world, now) {
    const v = world.race.view(now), kind = world.race.course, long = 118, from = x + 226 + long, to = x + w - 74, lane = (h - 34) / 2;
    cv.roundRect(x, y, w, h, 18, C.road);
    cv.strokeRoundRect(x, y, w, h, 18, 1.5, C.panelEdge);
    MARKS[kind].forEach((m) => { const mx = from + (to - from) * m[0]; if (m[0] < 1) cv.fillRect(mx - 1, y + 10, 2, lane * 2 - 4, '#ffffff1f'); text(cv, m[1], m[0] < 1 ? mx : mx + 12, y + h - 10, 21, C.dim, { align: 'center' }); });
    finish(cv, to, y + 8, lane * 2 - 6, 12);
    for (let i = from - long; i < to - 20; i += 54) cv.fillRect(i, y + 8 + lane - 2, 30, 3, '#ffffff33');
    const row = (name, line, part, colour, r) => {
      const mid = y + 8 + lane * (r + 0.5);
      text(cv, name, x + 24, mid + (line ? -2 : 9), 26, colour, { font: 'bold', width: 190 });
      if (line) text(cv, line, x + 24, mid + 26, 21, C.dim, { width: 190 });
      if (part !== null) { if (part > 0.01) cv.fillRect(from - long, mid - 2, (to - from) * part + 8, 4, colour + '66'); drawCar(cv, from + (to - from) * part, mid, long, colour); }
    };
    const rival = world.rival, mine = world.best(kind), course = world.race.rolling ? 'from 60 mph' : 'standing start';
    row(world.store.data.name || 'You', mine === null ? course : 'Best ' + sec(mine) + ' s', v.p, C.you, 0);
    // A rival without a time for this race (a car that never sees 130 mph) still drives, as far as it goes.
    if (world.race.ghost) row(rival.title, number(rival.result[kind]) ? sec(rival.result[kind]) + ' s' : 'no time', v.q === null ? 0 : v.q, C.them, 1);
    else row(rival ? rival.title : 'No rival', rival ? 'never at 60 mph' : 'race the clock', null, C.faint, 1);
  }
  _foot(cv, x, y, w, h, world, now, act) {
    const race = world.race, v = race.view(now), state = race.state, col = Math.floor((w - 28) / 3), mid = y + h / 2;
    // the speed
    panel(cv, x, y, col, h);
    const kmh = world.demo ? (race.last ? race.last.v : 0) : world.speed.kmh, mph = number(kmh) ? String(Math.round(kmh / MPH)) : '--', big = Math.min(120, h * 0.62);
    text(cv, mph, x + col / 2 + 20, mid + big * 0.36, big, C.text, { font: 'bold', align: 'right' });
    text(cv, 'mph', x + col / 2 + 36, mid + big * 0.36, 34, C.dim);
    // the clock, or what to do
    const cx = x + col + 14;
    panel(cv, cx, y, col, h);
    if (state === 'run') {
      text(cv, v.s.toFixed(1), cx + col / 2 + 20, mid + big * 0.36, big, C.text, { font: 'bold', align: 'right' });
      text(cv, 's', cx + col / 2 + 36, mid + big * 0.36, 34, C.dim);
    } else {
      const say = world.note ? [world.note.bad ? 'That did not work' : 'Done', world.note.text] : race.why ? [race.why, 'Try again.'] : advice(world), lines = wrap(cv, say[1], 25, col - 40, 2);
      const top = mid - lines.length * 17 + 6;
      text(cv, say[0], cx + col / 2, top, 34, say[0] === 'GO' || say[0] === 'Ready' ? C.good : C.text, { font: 'bold', align: 'center', width: col - 30 });
      lines.forEach((s, i) => text(cv, s, cx + col / 2, top + 42 + i * 34, 25, C.dim, { align: 'center', width: col - 30 }));
    }
    // the gap, or the lights
    const rx = cx + col + 14, wide = x + w - rx;
    panel(cv, rx, y, wide, h);
    if (state === 'run') {
      const by = v.seconds, col2 = colourOf(by);
      text(cv, number(by) ? gap(by) : '--', rx + wide / 2, mid + (h > 190 ? 12 : 8), Math.min(96, h * 0.48), col2, { font: 'bold', align: 'center' });
      text(cv, !number(by) ? (race.ghost ? 'the gap comes' : 'no rival') : Math.abs(by) < 0.005 ? 'side by side' : by > 0 ? 'seconds ahead' : 'seconds behind', rx + wide / 2, y + h - 24, 26, C.dim, { align: 'center' });
    } else if (race.rolling) text(cv, '60-130 needs no lights', rx + wide / 2, mid + 9, 26, C.dim, { align: 'center', width: wide - 30 });
    else {
      const l = race.light(world.now()), r = Math.min(30, h * 0.16), step = r * 2.5, y0 = y + 26 + r, from = rx + wide / 2 - step * 1.5;
      for (let i = 0; i < 4; i++) cv.circle(from + i * step, y0, r, l === -1 ? (i === 3 ? LAMP.red : LAMP.off) : l === 4 ? (i === 3 ? LAMP.green : LAMP.off) : i < l && i < 3 ? LAMP.amber : LAMP.off);
      const by = y0 + r + 20, high = Math.min(66, y + h - 18 - by);
      if (state === 'lights') text(cv, l === 4 ? 'Go' : 'Wait for green', rx + wide / 2, by + high / 2 + 9, 27, C.dim, { align: 'center' });
      else button(cv, rx + 24, by, wide - 48, high, state === 'staged' ? 'Start the lights' : 'Lights: when the car stands', act.lights, 'lights', { main: true, off: state !== 'staged', size: 25 });
    }
  }
  _slip(cv, x, y, w, h, world, act) {
    const race = world.race, slip = race.slip, wide = Math.round(w * 0.64), rx = x + wide + 14, rw = w - wide - 14;
    panel(cv, x, y, wide, h);
    if (!slip) {
      text(cv, race.why || 'No time', x + wide / 2, y + h / 2 - 8, 36, C.text, { font: 'bold', align: 'center', width: wide - 40 });
      text(cv, 'Nothing was kept.', x + wide / 2, y + h / 2 + 34, 26, C.dim, { align: 'center' });
    } else {
      const rows = world.slip(), head = 54, high = (h - head - 12) / 4, c1 = x + wide * 0.5, c2 = x + wide * 0.75, c3 = x + wide - 26;
      text(cv, 'Time slip', x + 24, y + 37, 26, C.dim, { font: 'bold' });
      text(cv, 'You', c1, y + 37, 24, C.you, { font: 'bold', align: 'right' });
      text(cv, world.rival ? world.rival.title : 'Rival', c2, y + 37, 24, C.them, { font: 'bold', align: 'right', width: wide * 0.24 });
      text(cv, 'Gap', c3, y + 37, 24, C.dim, { font: 'bold', align: 'right' });
      rows.forEach((r, i) => {
        const top = y + head + i * high, base = top + high / 2 + 12, on = r.kind === race.course;
        if (on) cv.roundRect(x + 10, top + 2, wide - 20, high - 4, 12, C.blueSoft); else cv.fillRect(x + 24, top, wide - 48, 1, C.line);
        text(cv, RACES[r.kind], x + 24, base, 28, on ? C.text : '#cbd4de', { font: 'bold' });
        const mph = r.kind === 'eighth' || r.kind === 'quarter' ? slip.result[r.kind + 'Mph'] : null;
        if (number(mph)) text(cv, Math.round(mph) + ' mph', c1 - 118, base, 22, C.dim, { align: 'right' });
        text(cv, sec(r.mine), c1, base, 34, C.text, { font: 'bold', align: 'right' });
        text(cv, sec(r.theirs), c2, base, 34, C.text, { font: 'bold', align: 'right' });
        text(cv, gap(r.by), c3, base, 34, r.by === null ? C.faint : colourOf(r.by), { font: 'bold', align: 'right' });
      });
    }
    panel(cv, rx, y, rw, h);
    const main = world.slip() ? world.slip().filter(r => r.kind === race.course)[0] : null, by = main ? main.by : null;
    const title = !slip ? 'Try again' : by === null ? (main && main.mine !== null ? sec(main.mine) + ' s' : 'No ' + RACES[race.course] + ' time') : by > 0 ? 'You win' : by < 0 ? 'You lose' : 'Dead heat';
    text(cv, title, rx + rw / 2, y + 56, 42, by === null ? C.text : colourOf(by), { font: 'bold', align: 'center', width: rw - 30 });
    const more = [];
    if (slip && slip.early) more.push('You left before green'); else if (slip && number(slip.reaction)) more.push('Reaction ' + slip.reaction.toFixed(2) + ' s');
    if (slip && slip.note) more.push(slip.note);
    if (world.last && world.last.demo) more.push('Simulated: not kept');
    const note = world.note ? world.note.text : more.join('. ');
    const night = slip && world.last && !world.last.demo ? world.nights.wants(world.last)[0] : null, sending = world.nights.busy === 'run', three = !!(night || sending);
    const bh = Math.min(66, three ? (h - 140) / 3 - 10 : (h - 150) / 2 - 10), b2 = y + h - 16 - bh, b1 = b2 - bh - 12 - (three ? bh + 12 : 0);
    if (three) button(cv, rx + 18, b1, rw - 36, bh, sending ? 'Sending it…' : 'Count it for ' + night.name, () => { this.night = { id: world.last.id, i: 0 }; }, 'night', { main: true, off: sending, size: 26 });
    wrap(cv, note, 24, rw - 36, Math.max(1, Math.floor((b1 - y - 72) / 32))).forEach((s, i) => text(cv, s, rx + rw / 2, y + 96 + i * 32, 24, world.note && world.note.bad ? C.warn : C.dim, { align: 'center', width: rw - 30 }));
    const why = world.whyNot(world.last), need = why === 'Choose a name first.' || why === 'Say what you drive first.';
    if (slip) button(cv, rx + 18, b2 - bh - 12, rw - 36, bh, world.busy.post ? 'Posting…' : why === 'Posted' ? 'Posted' : world.last.pending ? 'Post queued — My runs' : 'Post to the leaderboard', need ? act.driver : () => { this.ask = world.last.id; }, 'post', { off: !!world.busy.post || !!world.last.pending || (!!why && !need), size: 26 });
    button(cv, rx + 18, b2, rw - 36, bh, 'Race again', act.again, 'again', { main: !three, size: 26 });
  }
}
module.exports = { RacePage, advice };
