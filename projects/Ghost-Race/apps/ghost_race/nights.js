'use strict';
// Race nights as the car knows them: the lists, the one that is open, and what the driver does in it. The relay keeps the
// nights and says who won; this only asks, and asks again every now and then while a page shows the answer.
const { RACES, number, sec } = require('./words');

const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ', CODE = 6;
const POLL_MS = 20000, TROUBLE_MS = 60000, SHOWN_MS = 1500, CROWNS_MS = 10 * 60000;
const SIZES = [0, 4, 8, 16];
// Why no run of this driver counts just now.
const WHY = {
  night_over: 'This night is over.', not_started: 'It has not started yet.', not_in: 'Join the night first.', out: 'You are out of this one.', through: 'You won this round. The next one comes.',
  no_runs_left: 'You have made your three runs.', no_prediction: 'Say your time first.',
};

// ---- what an answer of the relay has to be before a page draws it ----
const str = (x, most) => typeof x === 'string' && x.length <= (most || 60);
const time = x => x === null || (number(x) && x >= 0 && x < 1000);
const head = n => !!n && str(n.code, 8) && str(n.name) && !!RACES[n.course] && SIZES.indexOf(n.size) >= 0 && str(n.rule) && str(n.cars) && str(n.host) && str(n.state) && str(n.why) &&
  number(n.now) && (n.until === null || number(n.until)) && number(n.stage) && number(n.stages) && number(n.racers) && number(n.spots) && (!n.champion || (str(n.champion.name) && str(n.champion.model) && time(n.champion.s) && time(n.champion.call)));
const side = s => s === null || (!!s && str(s.name) && time(s.s) && time(s.call) && number(s.left) && Array.isArray(s.runs) && s.runs.every(time) && (s.stock ? str(s.key, 200) : str(s.id, 20) && str(s.model)));
const goodNight = n => head(n) && !!n.says && str(n.says.starts) && str(n.says.ends) && Array.isArray(n.says.plan) && n.says.plan.every(s => str(s)) &&
  (!n.drivers || (Array.isArray(n.drivers) && n.drivers.every(d => !!d && str(d.id, 20) && str(d.name) && str(d.model) && time(d.s) && time(d.call)))) &&
  (!n.matches || (Array.isArray(n.matches) && n.matches.length < n.stages && n.matches.every((r, i) => Array.isArray(r) && r.length === n.size >> (i + 1) && r.every(m => !!m && Array.isArray(m.sides) && m.sides.length === 2 && m.sides.every(side))))) &&
  (n.stage === 0 || !!n.matches) && (n.stage > 0 || !!n.drivers);
const goodList = d => !!d && Array.isArray(d.nights) && d.nights.every(n => head(n) && str(n.says)) && Array.isArray(d.crowns) && (!d.last || head(d.last)) &&
  (!d.most || (Array.isArray(d.most) && d.most.every(m => m && str(m.name) && number(m.n)))) && (!d.days || (Array.isArray(d.days) && d.days.every(s => str(s)))) && (!d.when || typeof d.when === 'object');

const cleanNight = text => String(text || '').toUpperCase().split('').filter(c => LETTERS.indexOf(c) >= 0).join('').slice(0, CODE);
const roundName = (stage, stages) => (stage === 0 ? 'Qualifying' : ['Final', 'Semifinals', 'Quarterfinals'][stages - 1 - stage] || 'Round ' + stage);
function howLong(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  return m < 1 ? 'less than a minute' : m < 60 ? m + ' min' : m < 2880 ? Math.floor(m / 60) + ' h' + (m < 600 && m % 60 ? ' ' + m % 60 + ' min' : '') : Math.floor(m / 1440) + ' days';
}
const nth = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');

class Nights {
  constructor(world) {
    this.w = world;
    this.lists = { open: null, mine: null, hall: null };        // { at, nights, last, most, days, when }
    this.night = null;                                          // the one that is open; base: this clock when it came
    this.crowns = new Set(); this.crownsAt = -Infinity;
    this.why = '';                                              // why the last question got no answer
    this.busy = '';                                             // what is being done: a word for the buttons
    this.asked = {}; this.shown = { what: '', at: -1e9 };
    this.checked = false;
  }
  get _s() { return this.w.store; }

  // ---- asking ----
  _took(n) { n.base = this.w.now(); n.skew = n.now - this.w.wall(); this._remember(n); return n; }
  // The lists know the open night too: which runs count for it is read from there.
  _remember(n) {
    const l = this.lists.open; if (!l) return;
    l.nights = l.nights.map(q => (q.code !== n.code ? q : Object.assign({}, q, { why: n.why, from: n.from, left: n.left, call: n.call, in: n.in, stage: n.stage, state: n.state, until: n.until, now: n.now, racers: n.racers, spots: n.spots, place: n.place, champion: n.champion, base: n.base, skew: n.skew })));
  }
  load(show, cb) {
    const done = cb || (() => {});
    if (this.asked[show]) { this.asked[show].push(done); return; }
    this.asked[show] = [done];
    this.w.online.nights(this._s.secret, show, (r) => {
      const all = this.asked[show]; delete this.asked[show];
      const ok = r.ok && goodList(r.data), now = this.w.now();
      if (ok) {
        const d = r.data; d.nights.concat(d.last || []).forEach((n) => { n.base = now; n.skew = n.now - this.w.wall(); });
        this.lists[show] = { at: now, nights: d.nights, last: d.last || null, most: d.most || [], days: d.days || [], when: d.when || {} };
        this.crowns = new Set(d.crowns.filter(id => /^[0-9a-f]{16}$/.test(id))); this.crownsAt = now; this.why = ''; this.w.stamp++;
      } else { this.why = r.ok ? 'The race nights could not be read. Is there an update of the app?' : r.why; this.whyOf = show; this.trouble = now; }
      all.forEach(f => f(ok));
    });
  }
  // code: which night to open. cb(true) when it is there.
  open(code, cb) {
    const done = cb || (() => {}), key = 'n' + code;
    if (this.asked[key]) { this.asked[key].push(done); return; }
    this.asked[key] = [done]; this.wanted = code; this.shown = { what: key, at: this.w.now() };      // not the one that showed until now
    if (this.night && this.night.code !== code) this.night = null;
    this.w.online.night(this._s.secret, code, (r) => {
      const all = this.asked[key]; delete this.asked[key];
      const ok = r.ok && !!r.data && goodNight(r.data.night);
      if (this.wanted === code) {
        if (ok) { this.night = this._took(r.data.night); this.why = ''; }
        else { this.why = r.ok ? 'This night could not be read. Is there an update of the app?' : r.why; this.whyOf = key; this.trouble = this.w.now(); if (r.error === 'no_such_night') this.night = null; }
      }
      all.forEach(f => f(ok));
    });
  }
  close() { this.night = null; this.wanted = null; this.why = ''; this.shown = { what: '', at: -1e9 }; }
  // A page says what it shows, with every picture. what: 'open', 'mine', 'hall' or 'n' and a code.
  show(what) { const now = this.w.now(); if (this.whyOf !== what) this.why = ''; this.shown = { what, at: now }; }
  tick(now) {
    const s = this.w.race.state;
    if (s === 'run' || s === 'lights') return;
    if (this._s.data.nights && !this.checked && this._s.data.safe) { this.checked = true; this.load('open'); }      // who has been in one: are there runs to make?
    if (now - this.shown.at > SHOWN_MS || this.busy || now - (this.trouble || -1e9) < (this.why ? TROUBLE_MS : 0)) return;
    const what = this.shown.what, code = what[0] === 'n' ? what.slice(1) : '';
    if (code) { if (!this.night || this.night.code !== code || now - this.night.base > POLL_MS) { if (!this.asked[what]) this.open(code); } } else if (!this.lists[what] || now - this.lists[what].at > POLL_MS) { if (!this.asked[what]) this.load(what); }
  }
  again() { this.trouble = -1e9; }
  // For the leaderboard: who wears a crown this week.
  wantCrowns() { if (this.w.now() - this.crownsAt > CROWNS_MS && this.w.store.data.safe && !this.asked.open) this.load('open'); }
  crowned(id) { return !!id && this.crowns.has(id); }

  // ---- time, as the relay's clock says ----
  left(n) { return n.until === null ? 0 : Math.max(0, n.until - n.now - (this.w.now() - n.base)); }
  ago(n, at) { return Math.max(0, n.now + (this.w.now() - n.base) - at); }

  // ---- doing ----
  // Why the driver cannot join or make a night; '' when all is there.
  missing() { const d = this._s.data; return !d.name ? 'Choose a name first.' : !d.car.model ? 'Say what you drive first.' : ''; }
  _do(word, ask, cb) {
    if (this.busy) return;
    this.busy = word;
    ask((r) => {
      this.busy = '';
      const ok = r.ok && !!r.data && goodNight(r.data.night);
      if (ok) { this.night = this._took(r.data.night); this.wanted = this.night.code; this.why = ''; this.checked = true; if (this.night.in || this.night.hosting) this._s.set('nights', true); this.load('open'); }
      else { this.w.say(r.ok ? 'The answer could not be read.' : r.why, true); if (r.error === 'no_name') this._s.set('name', null); if (this.night && !r.offline) this.open(this.night.code); }
      if (cb) cb(ok, r);
    });
  }
  // o: name, course, size, rule, cars, when, day, open, group (one of the driver's groups).
  make(o, cb) {
    const m = { name: o.name, course: o.course, size: o.size, rule: o.rule, cars: o.cars, when: o.when, open: o.open, car: this._car() };
    if (o.when === 'day') m.day = o.day;
    if (o.open === 'group' && o.group) { const name = plain(o.group.name); if (name) m.group = name; m.invite = o.group.racers.map(r => r.id).slice(0, 100); }
    this._do('make', done => this.w.online.newNight(this._s.secret, m, done), cb);
  }
  _car() { const c = this._s.data.car; return { model: c.model, class: c.class }; }
  act(what, more, cb) { const n = this.night; if (n) this._do(what, done => this.w.online.nightAct(this._s.secret, n.code, what, more || {}, done), cb); }
  join(cb) { this.act('join', { car: this._car() }, cb); }

  // ---- runs ----
  // The nights that a run just made could count for, the one it was started from first.
  wants(run) {
    if (!run || run.demo || !run.result || !this.lists.open) return [];
    const done = run.counted || [], cls = (run.car.model ? run.car : this._s.data.car).class;
    return this.lists.open.nights.filter(n => n.in && n.why === '' && n.state === 'open' && this.left(n) > 0 && number(run.result[n.course]) && (n.cars === 'both' || n.cars === cls) &&
      done.indexOf(n.code) < 0 && run.at + n.skew >= n.from).sort((a, b) => (b.code === this.racing) - (a.code === this.racing));
  }
  // After a run: does a night want it?
  ran() { if (this._s.data.nights) this.load('open'); }
  count(run, n, cb) {
    if (this.busy) return;
    if (!run.car.model) run.car = this._car();
    this.busy = 'run';
    this.w.online.nightRun(this._s.secret, n.code, run, this.w.version, Math.max(0, Math.round(this.w.wall() - run.at)), (r) => {
      this.busy = '';
      const ok = r.ok && !!r.data && goodNight(r.data.night);
      if (r.ok || r.error === 'too_old') { run.counted = (run.counted || []).concat(n.code); this._s.save(); }
      if (ok) {
        const v = this._took(r.data.night); if (this.wanted === n.code || !this.night) { this.night = v; this.wanted = v.code; }
        this.w.say(sec(run.result[n.course]) + ' counts for ' + n.name + '.');
      } else this.w.say(r.ok ? 'The run counts, but the answer could not be read.' : r.why, true);
      this.load('open'); this.w.stamp++;
      if (cb) cb(r.ok);
    });
  }

  // ---- whom to race ----
  // For the best run: the next one above, or whoever comes after when the driver leads. For a bracket: the opponent.
  rivalOf(n) {
    if (n.matches) { const m = this.myMatch(n); return m ? m.sides.filter(s => s && !s.you)[0] || null : null; }
    const ran = (n.drivers || []).filter(d => d.s !== null), i = ran.map(d => d.you).indexOf(true);
    return (i < 0 ? ran[0] : ran[i - 1] || ran[1]) || null;
  }
  myMatch(n) { return n.matches && number(n.match) && n.matches[n.stage - 1] ? n.matches[n.stage - 1][n.match] || null : null; }
  // Sets up the race against them. cb(true) when it can start.
  race(n, cb) {
    const w = this.w, r = this.rivalOf(n);
    this.racing = n.code; w.setCourse(n.course);
    if (r && r.stock) {
      const i = w.cars ? w.cars.find1(r.key) : -1;
      if (i >= 0) w.raceStock(i); else { w.clearRival(); w.say(r.name + ' is not in this app\'s list. Race the clock: ' + sec(r.s) + ' s.'); }
      cb(true);
    } else if (r && r.run) w.raceNight(n.code, r, (ok) => { if (!ok) w.clearRival(); cb(true); });      // race the clock then
    else { if (w.rival && w.rival.type === 'night') w.clearRival(); cb(true); }
  }
}
// A name as the relay takes it for a group; '' when nothing of it can be used.
const plain = s => String(s).replace(/[^A-Za-z0-9À-ÖØ-öø-ÿ _/-]+/g, ' ').replace(/[ _/-]*([ _/-])[ _/-]*/g, '$1').replace(/^[ _/-]+|[ _/-]+$/g, '').slice(0, 28).replace(/[ _/-]+$/, '');
module.exports = { Nights, WHY, SIZES, LETTERS, CODE, POLL_MS, cleanNight, roundName, howLong, nth, plain, goodNight, goodList };
