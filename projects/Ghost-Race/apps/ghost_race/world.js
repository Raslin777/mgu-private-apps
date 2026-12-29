'use strict';
// The app's state: the car's speed, the race, the rival, the lists, and what is asked of the leaderboard. The pages only
// show it. Everything that goes over the internet answers later and through a callback; nothing here waits.
const { Race, compare } = require('./race');
const { Cars, NONE } = require('./cars');
const { Store } = require('./store');
const { Usage } = require('./usage');
const { Online } = require('./online');
const { Groups } = require('./groups');
const { Nights } = require('./nights');
const { results } = require('./rules');
const { RACES, ORDER, about } = require('./words');

const VEHICLE = 'de.bmw.infotainment.vehicle.Vehicle2';
const MOVING_KMH = 5, NOTE_MS = 8000, ARMED_MS = 3000, WHO_MS = 60000, UNIT_TRIES = 3;
const WITHIN = [0, 0.2, 0.5, 1];

class World {
  // o: dataDir, appDir, version, signals, get(setting), log, now, unit() (promises the head unit's number, unit.js); online, random and wall for the tests.
  constructor(o) {
    this.o = o; this.now = o.now || Date.now; this.wall = o.wall || Date.now; this.setting = o.get || (() => undefined);
    this.version = o.version || '0.0.0';
    this.store = new Store(o.dataDir, o.store);
    this.groups = new Groups(this.store);
    this.adding = null;             // the group that the list of rivals is marking cars and racers for
    this.online = o.online || new Online({ dataDir: o.dataDir, version: this.version, racing: () => !!this.race && (this.race.state === 'run' || this.race.state === 'lights') });
    this.nights = new Nights(this);
    this.cars = null;
    this.speed = { kmh: null, at: -1e9 };
    this.armedAt = -1e9;            // when the race page was last on show
    this.race = new Race(ORDER.indexOf(this.store.data.course) >= 0 ? this.store.data.course : 'quarter', { onDone: s => this._ran(s), random: o.random });
    this.rival = null; this.rivalBusy = false;
    this.last = null;               // the run just made, as the store keeps it
    this.note = null; this.busy = {}; this.stamp = 0;
    this.listed = null;
    this.demo = null;
    this.unit = ''; this.unitTries = 0; this.whoAt = 0; this.whoWaits = null;
    this.internet = { state: 'checking', text: 'Checking internet…' };
    this.healthAt = 0; this.healthBusy = false; this.nameRetrying = false;
    this.usage = new Usage(o.dataDir, this.online, this.now);
    this.healthEnabled = !!o.health;
  }

  open() {
    if (this.healthEnabled) this.checkInternet();
    this._list(Online.stockHere([this.o.dataDir, this.o.appDir], d => new Cars(d)));
    this._keep();
    if (this.o.signals) {
      const handlers = { statusCarSpeed2: (v) => { try { this._speed(v && v.speedVehicleCentreOfGravity); } catch (e) { this._complain('speed', e); } } };
      Promise.resolve(this.o.signals.watch(VEHICLE, '1', handlers, this.o.log)).then((s) => { this.sub = s; }, e => this._complain('speed signal', e));
    }
    this.online.stock(d => new Cars(d), (d) => { if (!this.stopped) { this._list(d); this._keep(); } });
    this.online.refresh(() => { this.stamp++; if (!this.rival) this._keep(); });
  }
  opened() {
    const enabled = this.setting('usage') === true, first = !this.usage.data;
    this.usage.opened(enabled);
    if (enabled && first && this.store.data.safe) this.say('One anonymous installation count. Turn it off in Settings.');
  }
  stop() { this.stopped = true; if (this.sub && this.sub.shutdown) { try { this.sub.shutdown(); } catch (e) { /* on the way out */ } } }
  _complain(what, e) { if (this.o.log) this.o.log.warn('ghost-race ' + what + ': ' + String(e && e.message || e).slice(0, 200)); }
  _list(data) { if (data) { this.cars = new Cars(data); this.stamp++; } }

  // ---- the car ----
  _speed(raw) {
    if (typeof raw !== 'number' || !isFinite(raw) || raw === 65535 || raw < 0) return;
    const t = this.now();
    this.speed = { kmh: raw * 0.015625, at: t };
    if (this.demo) return;
    if (this.armed(t)) this.race.feed(t, this.speed.kmh);
    else { this.race.last = { t, v: this.speed.kmh }; this.race.stillAt = null; }
  }
  // The clock is only for a race: it runs while the race page is on show, or once a race is under way. Driving about with
  // the app in the background times nothing and keeps nothing.
  arm(now) { if (this.store.data.safe) this.armedAt = now; }
  armed(now) { return now - this.armedAt < ARMED_MS || this.race.state === 'run'; }
  get connected() { return this.speed.kmh !== null || !!this.demo; }
  // The car's own speed, whatever a simulated run shows. One that stopped coming while moving is unknown and counts as moving.
  moving() { return this.speed.kmh !== null && this.speed.kmh > MOVING_KMH; }
  locked() { return this.moving() && this.setting('passenger') !== true; }

  tick() {
    if (this.stopped) return;
    const now = this.now();
    if (this.note && now > this.note.until) this.note = null;
    this.nights.tick(now);
    const calm = this.race.state !== 'run' && this.race.state !== 'lights';
    if (this.healthEnabled && calm && now >= this.healthAt && !this.healthBusy) this.checkInternet();
    this.usage.setEnabled(this.setting('usage') === true);
    if (calm) {
      this.usage.sync(this.internet.usage === true);
      const p = this.store.data.pendingName;
      if (this.healthEnabled && this.store.data.safe && this.internet.state === 'online' && p && !this.busy.name && p.nextAt <= this.wall()) {
        this._sendName(p, null, true);
      }
    }
    if (this.o.unit && now >= this.whoAt && this.store.data.safe && !this.store.data.linked && !this.whoWaits && !this.busy.name && this.race.state !== 'run' && this.race.state !== 'lights') this.who();
    if (this.healthEnabled && calm && this.store.data.safe && this.internet.state === 'online' && this.internet.runs && !this.busy.post) {
      const pending = this.store.data.runs.find(r => r.pending && !r.sent && r.pending.name === this.store.data.name && r.pending.nextAt <= this.wall() && !this.whyNot(r));
      if (pending) this.post(pending, true);
    }
    if (!this.armed(now)) { if (this.race.state === 'staged' || this.race.state === 'lights') this.race.reset(); return; }
    this._simulate(now);
    this.race.idle(now);
  }
  checkInternet() {
    if (this.stopped || this.healthBusy || typeof this.online.health !== 'function') return;
    if (this.race.state === 'run' || this.race.state === 'lights') return;
    this.healthBusy = true;
    const previous = this.internet.state;
    this.internet = { state: 'checking', text: 'Checking internet…' };
    this.online.health(r => {
      if (this.stopped) return;
      this.healthBusy = false;
      let state, text;
      if (r.ok && r.registration) { state = 'online'; text = r.runs ? 'Backend connected' : 'Registration online; leaderboard unavailable'; }
      else if (r.ok) { state = 'relay'; text = 'Backend reached; registration unavailable'; }
      else if (r.offline) { state = 'offline'; text = 'No internet — connect hotspot in MGU Store'; }
      else if (r.failure === 'dns') { state = 'dns'; text = 'DNS failed — check MGU Uplink'; }
      else if (r.failure === 'tls') { state = 'tls'; text = 'TLS/certificate failed — check head-unit clock'; }
      else { state = 'failed'; text = 'Backend unreachable — check internet'; }
      this.internet = { state, text, runs: r.ok && r.runs === true, usage: r.ok && r.usage === true };
      this.healthAt = this.now() + (state === 'online' ? 300000 : 30000);
      this.stamp++;
      if (state === 'online' && previous !== 'online') {
        if (this.store.data.safe && !this.store.data.linked) this.whoAt = 0;
        // If startup was offline, refresh online data without deleting local data.
        if (previous !== 'checking') {
          this.online.refresh(() => { this.stamp++; if (!this.rival) this._keep(); }, true);
          this.online.stock(d => new Cars(d), d => { if (!this.stopped) { this._list(d); this._keep(); } });
        }
        const p = this.store.data.pendingName;
        if (p && (p.offline || p.nextAt > this.wall() + 3600000)) { p.nextAt = this.wall(); this.store.save(); }
      }
      if (previous !== state && this.store.data.safe && !this.note && this.race.state !== 'run' && this.race.state !== 'lights') {
        const saved = this.store.data.runs.filter(run => !run.sent && !run.demo).length;
        this.say(state === 'online' && !this.store.data.name ? text + '. Choose a name in Driver.' : state === 'online' && saved ? text + '. Review ' + saved + ' unposted run(s) in My runs.' : text + (state === 'online' ? '.' : '. Offline racing still works.'), state !== 'online');
      }
    });
  }
  say(text, bad) { this.note = { text, bad: !!bad, until: this.now() + NOTE_MS }; }

  // ---- the race ----
  setCourse(c) {
    if (!RACES[c] || this.race.state === 'run' || this.race.state === 'lights') return;
    this.race.setCourse(c); this.last = null; this.store.set('course', c);
  }
  startLights() { return this.race.start(this.now()); }
  again() { this.race.again(); this.last = null; }
  _ran(slip) {
    if (this.demo) { this.last = { result: slip.result, trace: slip.trace, demo: true }; return; }
    this.last = this.store.addRun(slip, { rival: this.rival ? this.rival.title : null, at: this.wall() });
    if (this.store.problem) this.say('The run was not saved. ' + this.store.problem, true);
    this.stamp++;
    this.nights.ran();
  }
  slip() { return this.race.slip ? compare(this.race.slip.result, this.rival ? this.rival.result : null) : null; }
  best(kind) { const b = this.store.data.best[kind]; return b ? b.s : null; }

  // ---- the rival ----
  _take(rival, ref) {
    this.rival = Object.assign({ result: results(rival.trace) }, rival);
    this.race.setRival({ trace: rival.trace });
    if (this.race.state === 'done') this.again();
    this.rivalBusy = false;
    this.store.set('rival', ref);
  }
  clearRival() { this.rival = null; this.race.setRival(null); this.store.set('rival', null); }
  raceStock(i) { const c = this.cars.car(i); this._take({ type: 'stock', title: c.title, line: about(c), tested: c.tested, trace: this.cars.trace(i) }, { type: 'stock', key: this.cars.key(i) }); }
  raceOwn(id) { const r = this.store.run(id); if (r) this._take({ type: 'own', title: 'Your own run', line: r.car.model || 'your car', trace: r.trace }, { type: 'own', id }); return !!r; }
  raceBoard(line, cb) {
    if (this.rivalBusy) return;
    this.rivalBusy = true;
    this.online.trace(line.id, (r) => {
      this.rivalBusy = false;
      if (r.ok) this._take({ type: 'board', title: line.name, line: line.model, trace: r.trace }, { type: 'board', id: line.id, name: line.name, model: line.model });
      else this.say(r.why, true);
      if (cb) cb(r.ok);
    });
  }
  // Somebody's run in a race night. s: as the relay shows it, { run, name, model }.
  raceNight(code, s, cb) {
    if (this.rivalBusy) return;
    this.rivalBusy = true;
    this.online.nightTrace(code, s.run, (r) => {
      this.rivalBusy = false;
      if (r.ok) this._take({ type: 'night', title: s.name, line: s.model, trace: r.trace }, { type: 'night', code, id: s.run, name: s.name, model: s.model });
      else this.say(r.why, true);
      cb(r.ok);
    });
  }
  // The rival of the last time, once its list is there.
  _keep() {
    const ref = this.store.data.rival;
    if (this.rival || !ref || this.rivalBusy || this.race.state === 'run') return;
    if (ref.type === 'own') this.raceOwn(ref.id);
    else if (ref.type === 'board' && typeof ref.id === 'string') this.online.trace(ref.id, (r) => { if (r.ok && !this.rival) this._take({ type: 'board', title: String(ref.name), line: String(ref.model), trace: r.trace }, ref); });
    else if (ref.type === 'night' && /^[2-9A-Z]{6}$/.test(ref.code) && /^[0-9a-f]{32}$/.test(ref.id)) this.online.nightTrace(ref.code, ref.id, (r) => { if (r.ok && !this.rival) this._take({ type: 'night', title: String(ref.name), line: String(ref.model), trace: r.trace }, ref); });
    else if (ref.type === 'stock' && this.cars) for (let i = 0; i < this.cars.size; i++) if (this.cars.key(i) === ref.key) { this.raceStock(i); break; }
  }

  // ---- the filters: which rivals the list shows ----
  get filter() { return Object.assign({}, NONE, { within: 0 }, this.store.data.filter); }
  setFilter(change) {
    const f = Object.assign({}, this.store.data.filter, change);
    if ('make' in change) f.model = null;
    Object.keys(f).forEach((k) => { if (f[k] === null || f[k] === false || f[k] === '' || f[k] === 0) delete f[k]; });
    this.store.set('filter', f); this.stamp++;
  }
  clearFilter() { this.store.data.show = { stock: true, drivers: true, own: true }; this.store.set('filter', {}); this.stamp++; }
  show(what) { const s = Object.assign({}, this.store.data.show); s[what] = !s[what]; this.store.set('show', s); this.stamp++; }
  nextWithin() { this.setFilter({ within: WITHIN[(WITHIN.indexOf(this.filter.within) + 1) % WITHIN.length] }); }
  _query(kind) {
    const f = this.filter, best = this.best(kind);
    const g = f.group && !this.adding ? this.groups.set(f.group) : null;
    f.group = g ? f.group : null;
    f.keys = g ? g.cars : null;
    f.near = f.within && best ? { kind, s: best, within: f.within } : null;
    return f;
  }
  choices(what) { return this.cars ? this.cars.choices(what, this._query(this.race.course)) : []; }
  // All rivals that pass, in order: { type, s, ... }. kept until something changes.
  rivals() {
    const kind = this.race.course, key = this.stamp + kind;
    if (this.listed && this.listed.key === key) return this.listed;
    const f = this._query(kind), show = this.store.data.show, text = String(f.text || '').toLowerCase().split(/\s+/).filter(Boolean), out = [];
    // What only the stock list knows about a car (its year, its gearbox) leaves the drivers' runs out.
    const plain = f.year === null && f.kind === null && f.power === null && f.drive === null && f.gearbox === null && !f.tested, g = f.group ? this.groups.set(f.group) : null;
    const words = [f.make && f.model ? f.model : f.make].filter(Boolean).map(s => s.toLowerCase());
    const fits = (s, said) => { const t = said.toLowerCase(); return plain && words.concat(text).every(w => t.indexOf(w) >= 0) && (!f.near || Math.abs(s - f.near.s) <= f.near.within); };
    if (show.own && !g && !this.adding) this.store.data.runs.forEach((r) => { const s = r.result[kind]; if (s !== null && s !== undefined && fits(s, 'my own ' + r.car.model)) out.push({ type: 'own', s, run: r, name: 'My run' }); });
    const board = this.online.board;
    // (marking for a group: the racers come before the cars, they would be lost among thousands)
    if (show.drivers && this.adding) this.racers().sort((a, b) => (a.s === null ? 1e9 : a.s) - (b.s === null ? 1e9 : b.s)).forEach((e) => { if (fits(e.s, e.line.name + ' ' + e.line.model)) out.push(e); });
    else if (show.drivers && board) ['stock', 'tuned'].forEach(c => board[c][kind].forEach((l) => { if ((!g || g.racers.has(l.driver)) && fits(l.s, l.name + ' ' + l.model)) out.push({ type: 'board', s: l.s, line: l, cls: c, name: l.name }); }));
    const people = out.length;
    if (show.stock && this.cars) {
      const at = this.cars.at, R = this.cars.rows;
      this.cars.find(f, kind).forEach(i => out.push({ type: 'stock', s: R[i][at[kind]], i }));
    }
    if (people && f.sort === 'quick' && !this.adding) { out.forEach((e, n) => { e.n = n; }); const time = e => (e.s === null ? 1e9 : e.s); out.sort((a, b) => time(a) - time(b) || a.n - b.n); }
    this.listed = { key, list: out, stock: out.length - people, people, all: this.cars ? this.cars.size : 0 };
    return this.listed;
  }

  // ---- groups of cars and racers ----
  // Every racer on the leaderboard once, with the best time in the race that is chosen, or null.
  racers() {
    const b = this.online.board, kind = this.race.course, all = new Map();
    if (b) ORDER.forEach(k => ['stock', 'tuned'].forEach(cls => b[cls][k].forEach((line) => {
      const was = all.get(line.driver), s = k === kind ? line.s : null;
      if (/^[0-9a-f]{16}$/.test(line.driver || '') && (!was || (s !== null && (was.s === null || s < was.s)))) all.set(line.driver, { type: 'board', s, line, cls, name: line.name });
    })));
    return Array.from(all.values());
  }
  // What a row of a list is to a group; null for one's own runs.
  member(e) {
    if (!e) return null;
    if (e.type === 'stock') return { car: this.cars.key(e.i) };
    return e.type === 'board' && /^[0-9a-f]{16}$/.test(e.line.driver || '') ? { racer: e.line.driver, name: e.line.name } : null;
  }
  inGroup(id, e) { return this.groups.has(id, this.member(e)); }
  grouped(e) { return this.groups.any(this.member(e)); }
  _groupsDid(why) { if (why || this.store.problem) this.say(why || 'The group was not saved. ' + this.store.problem, true); this.stamp++; }
  toggle(id, e) { const m = this.member(e); this._groupsDid(this.groups.put(id, m, !this.groups.has(id, m))); }
  take(id, m) { this._groupsDid(this.groups.put(id, m, false)); }
  // A new group with e in it, or an empty one. Returns its id, or '' when there are too many.
  newGroup(e) {
    const g = this.groups.create(), m = this.member(e);
    if (g && m) this.groups.put(g.id, m, true);
    this._groupsDid(g ? '' : 'That is the most groups there can be.');
    return g ? g.id : '';
  }
  dropGroup(id) { this.groups.remove(id); if (this.filter.group === id) this.setFilter({ group: null }); this._groupsDid(''); }
  // The cars and racers of a group for the race that is chosen, quickest first. m: what the group knows them by.
  members(id) {
    const g = this.groups.get(id), kind = this.race.course, key = this.stamp + kind + id;
    if (!g) return [];
    if (this.grouping && this.grouping.key === key) return this.grouping.list;
    const on = new Map(this.racers().map(e => [e.line.driver, e])), at = this.cars && this.cars.at[kind];
    const list = g.cars.map((car) => {
      const i = this.cars ? this.cars.find1(car) : -1, m = { car };
      return i >= 0 ? { type: 'stock', id: 's' + i, i, s: this.cars.rows[i][at], m } : { type: 'gone', id: 'c' + car, name: car.split('|').slice(0, 2).join(' '), s: null, m };
    }).concat(g.racers.map((r) => {
      const e = on.get(r.id), m = { racer: r.id, name: r.name };
      return e && e.s !== null ? Object.assign({ id: 'b' + r.id, m }, e) : { type: 'racer', id: 'b' + r.id, name: e ? e.line.name : r.name, model: e ? e.line.model : '', s: null, m };
    }));
    list.forEach((e, n) => { e.n = n; });
    list.sort((a, b) => (a.s === null ? 1e9 : a.s) - (b.s === null ? 1e9 : b.s) || a.n - b.n);
    this.grouping = { key, list };
    return list;
  }
  namesIn(g, most) {
    const names = g.racers.map(r => r.name).concat(g.cars.map(k => k.split('|').slice(0, 2).join(' ')));
    return names.slice(0, most).join(',  ') + (names.length > most ? '  and ' + (names.length - most) + ' more' : '');
  }

  // ---- the leaderboard ----
  refresh(now) { this.busy.board = true; this.online.refresh((r) => { this.busy.board = false; this.stamp++; if (!r.ok && now) this.say(r.why, true); }, now); }
  // The lines of one list, with the stock cars between them where they would rank.
  // group: only its racers and cars.
  board(cls, kind, stock, group) {
    const key = this.stamp + cls + kind + stock + (group || ''), g = group ? this.groups.set(group) : null;
    if (this.boarded && this.boarded.key === key) return this.boarded.list;
    const b = this.online.board, list = (b ? b[cls][kind] : []).filter(l => !g || g.racers.has(l.driver)).map((line, n) => ({ type: 'board', rank: n + 1, s: line.s, line, cls }));
    if (stock && this.cars) { const at = this.cars.at[kind], R = this.cars.rows; this.cars.find(g ? { keys: g.cars } : {}, kind).forEach(i => list.push({ type: 'stock', rank: 9e9, s: R[i][at], i })); list.sort((a, b2) => a.s - b2.s || a.rank - b2.rank); }
    this.boarded = { key, list };
    return list;
  }
  mine(line) { return this.store.data.runs.some(r => r.id === line.id); }

  // Whose car it is. A reinstalled app has a new code; the head unit's number then brings the old name back. Asked after a
  // start until the relay has the two linked, and again once there is a name or another code. byCode: a code was typed.
  who(cb, byCode) {
    const done = cb || (() => {});
    if (this.whoWaits) { this.whoWaits.push(done); return; }
    this.whoWaits = [done];
    const secret = this.store.secret, end = (r, next) => { const all = this.whoWaits; this.whoWaits = null; this.whoAt = next ? this.now() + WHO_MS : Infinity; all.forEach(f => f(r)); };
    this._unit((unit, more) => {
      if (this.stopped) return;
      if (!unit && !byCode) { end({ ok: true, name: null, linked: false }, more); return; }
      this.online.who(secret, unit, (r) => {
        if (secret !== this.store.secret) { const all = this.whoWaits; this.whoWaits = null; all.forEach(f => this.who(f, true)); return; }
        if (r.ok) {
          const d = this.store.data, back = r.name && r.name !== d.name;
          d.linked = r.linked; if (r.name) d.name = r.name;
          this.store.save(); this.stamp++;
          if (back) this.say('Welcome back, ' + r.name + '.');
        }
        end(r, r.ok ? !unit && more : r.again);
      });
    });
  }
  _unit(cb) {
    if (this.unit || !this.o.unit || this.unitTries >= UNIT_TRIES) { cb(this.unit, false); return; }
    this.unitTries++;
    const got = (u) => { this.unit = u || ''; cb(this.unit, this.unitTries < UNIT_TRIES); };
    this.o.unit().then(got, () => got(''));
  }
  // The car's old name comes first: a name taken before it is known would make this somebody new.
  // Persist a name only after an explicit Take this name action. No name is
  // considered registered until the relay confirms it. Retrying never steals
  // an existing name or silently replaces a recovered driver's identity.
  takeName(name, cb) {
    if (this.busy.name) return;
    const d = this.store.data;
    d.pendingName = { name, previous: d.name || null, attempts: 0, nextAt: this.wall(), offline: false };
    if (this.store.save()) { d.pendingName = null; cb({ ok: false, why: 'Could not save name request. Try again.' }); return; }
    this._sendName(d.pendingName, cb, false);
  }
  cancelName() {
    if (this.busy.name || !this.store.data.pendingName) return;
    this.store.data.pendingName = null; this.store.save(); this.stamp++;
    this.say('Queued registration canceled.');
  }
  _sendName(p, callback, automatic) {
    if (this.stopped || this.busy.name || this.store.data.pendingName !== p) return;
    const d = this.store.data, secret = this.store.secret;
    const cb = callback || (() => {});
    this.busy.name = true; this.nameRetrying = automatic;
    p.attempts = Math.min(1000000, p.attempts + 1);
    p.nextAt = this.wall() + 60000;
    this.store.save();
    const end = r => {
      this.busy.name = false; this.nameRetrying = false;
      if (this.stopped || secret !== this.store.secret || d.pendingName !== p) return;
      if (r.ok) {
        d.pendingName = null; d.name = r.name;
        d.runs.forEach(run => { if (run.pending && run.pending.name !== d.name) delete run.pending; });
        this.store.save(); if (!d.linked) this.whoAt = 0;
        this.say('Registered: ' + r.name + '.');
      } else if (r.again) {
        p.offline = r.offline === true;
        p.nextAt = this.wall() + 1000 * Math.max(Math.min(3600, r.retryAfter || 0), Math.min(3600, 5 * Math.pow(2, Math.min(p.attempts - 1, 10))));
        this.store.save();
        r = { ok: false, queued: true, why: 'Name saved locally. Will register automatically online.' };
      } else {
        d.pendingName = null; this.store.save();
        this.say(r.why || 'Registration was refused. Choose a name again.', true);
      }
      this.stamp++; cb(r);
    };
    if (this.online.offline) { end({ ok: false, offline: true, again: true }); return; }
    const take = () => {
      if (secret !== this.store.secret || d.pendingName !== p || this.stopped) { end({ ok: false, why: 'Driver changed.' }); return; }
      // A recovered identity must not be silently renamed by a queued request.
      if (automatic && !p.previous && d.name && d.name.toLowerCase() !== p.name.toLowerCase()) {
        end({ ok: false, why: 'Recovered ' + d.name + '. Confirm a new name if you want to change it.' }); return;
      }
      this.online.takeName(secret, p.name, end);
    };
    if (!this.o.unit || d.linked || d.name) take();
    else this.who(r => { if (!r.ok) end(r); else take(); });
  }
  // Becomes the driver of a typed code. Returns why not; else cb hears whose it is.
  useCode(text, cb) {
    const why = this.store.useCode(text);
    if (!why) this.who(cb, true);
    return why;
  }
  // Why a run cannot be posted now; '' when it can.
  whyNot(run) {
    if (!run || run.demo) return 'A simulated run is not posted.';
    if (run.sent) return 'Posted';
    if (!this.store.data.name) return 'Choose a name first.';
    if (!this.store.data.car.model && !run.car.model) return 'Say what you drive first.';
    return '';
  }
  // A run is queued only on explicit confirmation. Private saved runs never
  // become pending by themselves, and a different driver cannot inherit consent.
  post(run, retry) {
    if (this.busy.post || this.whyNot(run)) return;
    if (!run.car.model) run.car = Object.assign({}, this.store.data.car);
    const name = this.store.data.name, secret = this.store.secret;
    if (retry && (!run.pending || run.pending.name !== name)) return;
    if (!retry) run.pending = { name, attempts: 0, nextAt: this.wall() };
    run.pending.attempts++;
    run.pending.nextAt = this.wall() + 60000; // recover if power is lost during the request
    if (this.store.save()) { delete run.pending; this.say('Could not save the post request. Try again.', true); return; }
    this.busy.post = run.id;
    this.online.postRun(secret, run, this.version, (r) => {
      this.busy.post = null;
      if (r.ok) {
        delete run.pending; run.sent = { entry: r.entry, at: this.wall() }; this.store.save(); this.say('Posted. It is on the leaderboard in about a minute.');
      } else if (r.again && run.pending && run.pending.attempts < 6 && this.store.secret === secret && this.store.data.name === name) {
        const delay = Math.max(r.retryAfter || 0, Math.min(900, 30 * Math.pow(2, run.pending.attempts - 1)));
        run.pending.nextAt = this.wall() + delay * 1000;
        this.store.save(); this.say('Post queued. It will retry online; cancel in My runs.', true);
      } else {
        delete run.pending;
        if (r.error === 'no_name' && this.store.secret === secret) this.store.data.name = null;
        this.store.save(); this.say((r.why || 'Post failed.') + ' Run is still saved in My runs.', true);
      }
      this.stamp++;
    });
  }
  cancelPost(run) {
    if (!run || !run.pending || this.busy.post === run.id) return;
    delete run.pending; this.store.save(); this.stamp++; this.say('Queued post canceled. The run is still saved.');
  }
  removeRun(id) { this.store.removeRun(id); if (this.last && this.last.id === id) this.last = null; this.stamp++; }

  // ---- a simulated run, to try the app in the garage. It is never saved or posted. ----
  _simulate(now) {
    const on = this.setting('simulate') === true && !this.moving();
    if (!on) { if (this.demo) { this.demo = null; this.race.reset(); this.race.last = null; this.last = null; } return; }
    if (!this.demo) { this.demo = { from: now, phase: 'stand', at: -1e9, drive: null }; this.race.reset(); this.race.last = null; }
    const d = this.demo, race = this.race;
    if (now - d.at < 100) return;
    d.at = now;
    const s = (now - d.from) / 1000, go = (phase) => { d.phase = phase; d.from = now; };
    if (d.phase === 'stand') {
      race.feed(now, race.rolling ? 60 : 0);
      const l = race.lights;
      if (l ? now >= l.green + 320 : s > (race.rolling ? 3 : 12)) { d.drive = this._pretend(race.rolling); go('run'); }
      return;
    }
    if (d.phase === 'run') {
      const v = d.drive(s);
      if (v === null || race.state === 'done') { d.top = race.last ? race.last.v : 0; go('slow'); return; }
      if (v > 0) race.feed(now, v);
      return;
    }
    if (race.state === 'done') return;                       // the slip stays until "Race again"
    race.last = null; go('stand');
  }
  _pretend(rolling) {
    let trace = [[0, 0], [2000, 45], [4600, 97], [9000, 145], [13500, 180], [20000, 210], [26000, 222]];
    if (this.rival) trace = this.rival.trace;
    const off = 0.955 + (this.o.random || Math.random)() * 0.09, start = rolling ? trace.filter(p => p[1] < 92).slice(-1)[0][0] / 1000 : 0;
    return (s) => {
      const t = (s * off + start) * 1000;
      for (let i = 1; i < trace.length; i++) if (trace[i][0] >= t) { const a = trace[i - 1], b = trace[i]; return a[1] + (b[1] - a[1]) * (t - a[0]) / (b[0] - a[0]); }
      return null;
    };
  }
}
module.exports = { World, WITHIN, VEHICLE };
