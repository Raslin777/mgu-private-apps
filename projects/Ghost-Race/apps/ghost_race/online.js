'use strict';
// The relay (names, runs) and the race repo (the leaderboard, the runs on it, the stock cars). Every answer comes back as
// { ok: true, ... } or { ok: false, why: words for the page, again: worth another try }. Nothing here is logged.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const net = require('./net');

const RELAY = 'https://ghost-race-relay.raslin777.workers.dev', REPO = 'https://raw.githubusercontent.com/Raslin777/Ghost-Race-Times/main';
const HOSTS = ['ghost-race-relay.raslin777.workers.dev', 'raw.githubusercontent.com'];
const BOARD_MS = 2 * 60000, STOCK_MS = 7 * 86400000;
const OFFLINE = 'No internet. Switch on the hotspot of your phone.';
const SAYS = {
  name_taken: 'That name is taken. Try another one.', too_many_names: 'You have used your three names. Take one of them again.', no_name: 'Choose a name first.',
  too_many: 'Too many tries. Wait a minute.', busy: 'The leaderboard is busy. Try again in two minutes.', paused: 'The leaderboard is paused.',
  // race nights
  not_found: 'Race nights are not online yet. Try again later.', no_such_night: 'There is no night with this code.', no_such_run: 'That run is no longer there.',
  night_over: 'This night is over.', night_full: 'This night is full.', already_drawn: 'The bracket is drawn already.', removed: 'The host took you out of this night.', wrong_class: 'Your car is not of the kind this night is for.',
  not_in: 'You are not in this night.', not_started: 'This night has not started yet.', out: 'You are out of this one.', through: 'You have won this round already.', no_runs_left: 'You have made your three runs.',
  no_prediction: 'Say your time first.', prediction_locked: 'You have made a run, so your time stays.', bad_prediction: 'That time cannot be right.', too_old: 'This run was made before the round began, or before you said your time.',
  no_time: 'This run has no time in that race.', too_many_nights: 'You have five nights open. End one first.', nobody_in: 'Nobody is in yet.', not_the_host: 'Only the host can do that.', too_long: 'It cannot go on any longer.',
  not_ready: 'The leaderboard is not ready. Try again later.', github_busy: 'The leaderboard is busy. Try again in a quarter of an hour.',
};

class Online {
  // o: dataDir, version, get and readLease (tests), now.
  constructor(o) {
    this.dir = o.dataDir; this.now = o.now || Date.now; this.get = o.get || net.get; this.fs = o.fs || fs;
    this.readLease = o.readLease || (() => net.readLease(this.dir));
    this.racing = o.racing || (() => false);
    this.agent = 'GhostRace/' + (o.version || '0');
    this.board = this._saved('board.json'); this.boardAt = -Infinity; this.boardBusy = null; this.boardWhy = '';
    this.traces = new Map();
  }
  get offline() { return !this.readLease(); }

  _ask(url, opts, cb) {
    const lease = this.readLease();
    if (!lease) { setImmediate(() => cb({ ok: false, why: OFFLINE, again: true, offline: true })); return; }
    this.get(url, Object.assign({ hosts: HOSTS, dns: lease.dns, dnsSource: lease.dnsSource, userAgent: this.agent, maxBytes: 64 * 1024 }, opts), (err, body, info) => {
      if (!err) { cb({ ok: true, body, info }); return; }
      let said = {};
      try { said = JSON.parse(err.body || '{}') || {}; } catch (e) { said = {}; }
      const s = err.status || 0;
      const retry = Number(err.headers && err.headers['retry-after']);
      const failure = /certificate refused/.test(err.message) ? 'tls' : /^(ENOTFOUND|ENODATA|EAI_AGAIN|ETIMEOUT|ESERVFAIL|EBADRESP)$/.test(err.code || '') ? 'dns' : !s ? 'connection' : 'http';
      cb({ ok: false, status: s, failure, retryAfter: isFinite(retry) && retry > 0 ? retry : 0, error: said.error || '', field: said.field || '', again: !s || s === 429 || s >= 500,
        why: SAYS[said.error] || (!s ? 'The server did not answer. Try again.' : s >= 500 || s === 429 ? 'The server has a problem. Try again later.' : '') });
    });
  }
  _json(url, opts, cb) {
    this._ask(url, opts, (r) => {
      if (r.ok) { try { r.data = JSON.parse(r.body.toString('utf8')); } catch (e) { cb({ ok: false, why: 'The answer could not be read. Try again.', again: true }); return; } }
      cb(r);
    });
  }

  // Read-only startup probe: no driver code, serial, name or run is sent.
  health(cb) {
    this._json(RELAY + '/', { connectMs: 8000, idleMs: 8000 }, r => {
      if (!r.ok) { cb(r); return; }
      const d = r.data || {};
      if (d.ok !== true || d.service !== 'ghost-race-relay') { cb({ ok: false, failure: 'http', again: true }); return; }
      const registration = typeof d.registrationReady === 'boolean' ? d.registrationReady : d.ready === true;
      cb({ ok: true, registration, runs: d.ready === true, usage: d.usageReady === true });
    });
  }

  usage(id, cb) {
    this._json(RELAY + '/v1/usage', { json: { v: 1, install: id }, connectMs: 8000, idleMs: 8000 }, r => {
      if (r.ok && r.data && r.data.ok === true) cb({ ok: true });
      else cb(r.ok ? { ok: false, again: true } : r);
    });
  }

  takeName(secret, name, cb) {
    this._json(RELAY + '/v1/names', { json: { v: 1, driver: secret, name } }, (r) => {
      if (r.ok && r.data && typeof r.data.name === 'string' && r.data.name.length <= 20) cb({ ok: true, name: r.data.name });
      else if (r.ok) cb({ ok: false, why: 'The name was not confirmed. Try again.', again: true });
      else cb(Object.assign(r, { why: r.why || 'That name cannot be used. Use 2 to 20 letters and digits.' }));
    });
  }
  // Whose car this is: the name that belongs to the head unit's number (unit.js, '' without one) or to the code.
  who(secret, unit, cb) {
    this._json(RELAY + '/v1/drivers', { json: Object.assign({ v: 1, driver: secret }, unit ? { unit } : {}) }, (r) => {
      const d = r.data || {};
      if (r.ok) cb({ ok: true, name: typeof d.name === 'string' && d.name.length <= 20 ? d.name : null, linked: d.linked === true });
      else cb(Object.assign(r, { why: r.why || 'The name could not be looked up.' }));
    });
  }
  // run: one of the store's. Sending it twice is harmless: the leaderboard counts an id once.
  postRun(secret, run, version, cb) {
    const json = { v: 1, id: run.id, driver: secret, car: { model: run.car.model, class: run.car.class }, app: version, trace: run.trace };
    this._json(RELAY + '/v1/runs', { json, idleMs: 20000 }, (r) => {
      if (r.ok) cb({ ok: true, entry: r.data.entry, result: r.data.result });
      else cb(Object.assign(r, { why: r.why || (r.field.indexOf('car') === 0 ? 'Type your car\'s model first.' : 'The leaderboard did not take this run.') }));
    });
  }

  // The leaderboard: the saved one at once (this.board), a new one when that is old. cb(r) once.
  refresh(cb, now) {
    const done = cb || (() => {});
    if (!now && this.board && this.now() - this.boardAt < BOARD_MS) { done({ ok: true, board: this.board }); return; }
    if (this.boardBusy) { this.boardBusy.push(done); return; }
    this.boardBusy = [done];
    this._json(REPO + '/board.json', { gzip: true, maxBytes: 512 * 1024 }, (r) => {
      const waiting = this.boardBusy; this.boardBusy = null;
      let out = r;
      if (r.ok && !goodBoard(r.data)) out = { ok: false, why: 'The leaderboard could not be read.', again: true };
      if (out.ok) { this.board = r.data; this.boardAt = this.now(); this._save('board.json', JSON.stringify(r.data)); out = { ok: true, board: this.board }; }
      this.boardWhy = out.ok ? '' : out.why;
      waiting.forEach(f => f(out));
    });
  }
  // The readings of a run on the leaderboard, to race against it.
  trace(id, cb) {
    if (!/^[0-9a-f]{32}$/.test(id)) { cb({ ok: false, why: 'That is no run.' }); return; }
    if (this.traces.has(id)) { cb({ ok: true, trace: this.traces.get(id) }); return; }
    this._json(REPO + '/runs/' + id + '.json', { gzip: true }, (r) => {
      if (!r.ok) { cb(Object.assign(r, { why: r.why || 'That run is no longer on the leaderboard.' })); return; }
      const t = r.data && r.data.trace;
      if (!goodTrace(t)) { cb({ ok: false, why: 'That run could not be read.' }); return; }
      if (this.traces.size > 20) this.traces.delete(this.traces.keys().next().value);
      this.traces.set(id, t);
      cb({ ok: true, trace: t });
    });
  }
  // ---- race nights ----
  _night(what, json, cb, other) { this._json(RELAY + '/v1/nights/' + what, { json, maxBytes: 128 * 1024, idleMs: 20000 }, (r) => { if (!r.ok && !r.why) r.why = String(r.field).indexOf('car') >= 0 ? 'Type your car\'s model on the Driver page first.' : other || 'That did not work. Is there an update of the app?'; cb(r); }); }
  nights(secret, show, cb) { this._night('list', { v: 1, driver: secret, show }, cb); }
  night(secret, code, cb) { this._night('see', { v: 1, driver: secret, code }, cb); }
  newNight(secret, o, cb) { this._night('new', Object.assign({ v: 1, driver: secret }, o), r => cb(r.field === 'name' ? Object.assign(r, { why: 'That name cannot be used. Use 2 to 28 letters and digits.' }) : r)); }
  nightAct(secret, code, act, more, cb) { this._night('act', Object.assign({ v: 1, driver: secret, code, act }, more), cb); }
  // ago: how long ago the run was made. Sending it twice is harmless: a night counts an id once.
  nightRun(secret, code, run, version, ago, cb) {
    this._night('run', { v: 1, driver: secret, code, ago, run: { v: 1, id: run.id, car: { model: run.car.model, class: run.car.class }, app: version, trace: run.trace } }, cb, 'The race night did not take this run.');
  }
  nightTrace(code, id, cb) {
    if (this.traces.has(id)) { cb({ ok: true, trace: this.traces.get(id) }); return; }
    this._json(RELAY + '/v1/nights/' + code + '/runs/' + id, {}, (r) => {
      const t = r.ok && r.data && r.data.trace;
      if (!r.ok || !goodTrace(t)) { cb({ ok: false, why: r.why || 'That run could not be read.' }); return; }
      if (this.traces.size > 20) this.traces.delete(this.traces.keys().next().value);
      this.traces.set(id, t);
      cb({ ok: true, trace: t });
    });
  }
  // A newer list of stock cars, looked for once a week. cb(data) only when there is one. check(data) throws for a bad one.
  // Reading it takes the head unit a moment, in which no speed reading gets its time: not while this.racing() says so.
  stock(check, cb) {
    const seen = this._saved('stock.about.json') || {}, now = this.now();
    if (this.stockAsked || (seen.at <= now && now - seen.at < STOCK_MS)) return;
    this.stockAsked = true;
    const headers = seen.etag ? { 'If-None-Match': seen.etag } : {};
    this._ask(REPO + '/stock.json', { gzip: true, maxBytes: 6 * 1024 * 1024, headers }, (r) => {
      if (!r.ok) { if (r.status === 304) this._save('stock.about.json', JSON.stringify({ at: now, etag: seen.etag })); else this.stockAsked = false; return; }
      this._calm(() => this._newStock(r, now, check, cb));
    });
  }
  _calm(work) {
    if (!this.racing()) { work(); return; }
    const t = setTimeout(() => this._calm(work), 1000);
    if (t.unref) t.unref();
  }
  _newStock(r, now, check, cb) {
    let data;
    try { data = JSON.parse(r.body.toString('utf8')); check(data); } catch (e) { return; }
    const etag = String((r.info && r.info.headers && r.info.headers.etag) || '');
    zlib.gzip(r.body, (err, packed) => {
      if (!err && this._save('stock.json.gz', packed)) this._save('stock.about.json', JSON.stringify({ at: now, etag: /^[\x21-\x7e]{1,100}$/.test(etag) ? etag : '' }));
      cb(data);
    });
  }
  // The list of stock cars: the one downloaded, or the one that came with the app.
  static stockHere(dirs, check, using) {
    const f = using || fs;
    // (the app's builder packs only a few kinds of files: the list that comes with the app is called stock.wad)
    for (const dir of dirs) for (const name of ['stock.json.gz', 'stock.wad']) {
      try { const d = JSON.parse(zlib.gunzipSync(f.readFileSync(path.join(dir, name))).toString('utf8')); check(d); return d; } catch (e) { /* the next one */ }
    }
    return null;
  }

  _saved(name) { try { const d = JSON.parse(this.fs.readFileSync(path.join(this.dir, name), 'utf8')); return name !== 'board.json' || goodBoard(d) ? d : null; } catch (e) { return null; } }
  _save(name, data) {
    const file = path.join(this.dir, name);
    try { this.fs.writeFileSync(file + '.tmp', data); this.fs.renameSync(file + '.tmp', file); return true; } catch (e) { try { this.fs.unlinkSync(file + '.tmp'); } catch (x) { /* none there */ } return false; }
  }
}
const goodTrace = t => Array.isArray(t) && t.length > 9 && t.length <= 600 && t.every((p, i) => Array.isArray(p) && isFinite(p[0]) && isFinite(p[1]) && p[1] >= 0 && p[1] < 500 && (!i || p[0] > t[i - 1][0]));
const goodBoard = b => !!b && b.v === 1 && ['stock', 'tuned'].every(c => b[c] && ['sixty', 'eighth', 'quarter', 'roll'].every(k => Array.isArray(b[c][k]) &&
  b[c][k].every(l => l && /^[0-9a-f]{32}$/.test(l.id) && typeof l.name === 'string' && typeof l.model === 'string' && typeof l.s === 'number' && isFinite(l.s))));
module.exports = { Online, goodBoard, RELAY, REPO, HOSTS, OFFLINE };
