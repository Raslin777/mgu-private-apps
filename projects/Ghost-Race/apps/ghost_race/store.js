'use strict';
// What the app keeps on the head unit: who the driver is, the car, the filters, the groups and the last runs. One small
// file, written whole or not at all; a broken one is put aside, not wiped.
//
// The driver is a code of 16 characters made up on the first start. The secret the relay knows a driver by is worked out
// from it. When the head unit loses the app's data, its serial number gives the driver the name back (unit.js), and on
// another head unit typing the code does. linked: the relay knows this head unit as this driver's. nights: this driver has been in a race night.
const crypto = require('crypto');
const path = require('path');
const { clean, first } = require('./groups');

const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';      // none that look alike: no 0 O 1 I L
const CODE = 16, RUNS = 30, PENDING = 30;
const EMPTY = () => ({ v: 1, code: null, name: null, pendingName: null, car: { model: '', class: 'stock' }, filter: {}, show: { stock: true, drivers: true, own: true }, groups: first(), runs: [], best: {}, course: 'quarter', rival: null, safe: false, board: 'stock', linked: false, nights: false });

function newCode(random) {
  const from = random || crypto.randomBytes;
  let out = '';
  while (out.length < CODE) for (const b of from(32)) if (b < 248 && out.length < CODE) out += LETTERS[b % LETTERS.length];   // 248 = 8 x 31
  return out;
}
const cleanCode = (text) => { const s = String(text || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return s.length === CODE && s.split('').every(c => LETTERS.indexOf(c) >= 0) ? s : ''; };
const secretOf = code => crypto.createHash('sha256').update('ghost-race code ' + code).digest('hex');
const spaced = code => String(code).replace(/(.{4})(?=.)/g, '$1 ');

class Store {
  constructor(dir, deps) {
    const d = deps || {};
    this.fs = d.fs || require('fs');
    this.file = path.join(dir, 'ghost_race.json');
    this.problem = '';
    this.data = this._read();
    if (!this.data.code) { this.data.code = newCode(d.random); this.save(); }
  }
  _read() {
    let text;
    try { text = this.fs.readFileSync(this.file, 'utf8'); } catch (e) { return EMPTY(); }
    try {
      const o = JSON.parse(text), out = EMPTY();
      if (!o || o.v !== 1) throw new Error('not one of ours');
      Object.keys(out).forEach((k) => { if (o[k] !== undefined && (out[k] === null || Array.isArray(out[k]) === Array.isArray(o[k]) && typeof out[k] === typeof o[k])) out[k] = o[k]; });
      out.code = cleanCode(out.code) || null;
      if (out.pendingName && (typeof out.pendingName.name !== 'string' || out.pendingName.name.length < 2 || out.pendingName.name.length > 20 || !Number.isFinite(out.pendingName.nextAt) || !Number.isInteger(out.pendingName.attempts) || out.pendingName.attempts < 0 || out.pendingName.attempts > 1000000)) out.pendingName = null;
      out.groups = clean(out.groups);
      out.show = Object.assign(EMPTY().show, out.show);
      out.runs = out.runs.filter(r => r && r.result && Array.isArray(r.trace)).slice(0, RUNS + PENDING + 4);
      out.runs.forEach(r => { if (r.pending && (r.sent || typeof r.pending.name !== 'string' || !Number.isFinite(r.pending.nextAt) || !Number.isInteger(r.pending.attempts) || r.pending.attempts < 1 || r.pending.attempts > 6)) delete r.pending; });     // and the best of each kind
      return out;
    } catch (e) {
      try { this.fs.renameSync(this.file, this.file + '.broken'); } catch (x) { /* it stays */ }
      return EMPTY();
    }
  }
  // Returns '' or why it was not saved.
  save() {
    const beside = this.file + '.tmp';
    try {
      this.fs.writeFileSync(beside, JSON.stringify(this.data), { mode: 0o600 });
      this.fs.renameSync(beside, this.file);
      this.problem = '';
    } catch (e) {
      try { this.fs.unlinkSync(beside); } catch (x) { /* none there */ }
      const full = e && (e.code === 'ENOSPC' || e.code === 'EDQUOT' || e.errno === -122);
      this.problem = full ? 'There is no room left on the head unit.' : 'The head unit did not take the file.';
    }
    return this.problem;
  }
  set(key, value) { this.data[key] = value; return this.save(); }

  get secret() { return secretOf(this.data.code); }
  get codeShown() { return spaced(this.data.code); }
  // Becomes the driver of that code. The name is the relay's to say again.
  useCode(text) {
    const code = cleanCode(text);
    if (!code) return 'A code has 16 letters and digits.';
    if (code !== this.data.code) { this.data.code = code; this.data.name = null; this.data.pendingName = null; this.data.linked = false; this.data.runs.forEach(r => { delete r.pending; }); }
    return this.save();
  }

  addRun(slip, about) {
    const run = Object.assign({ id: crypto.randomBytes(16).toString('hex'), at: Date.now(), car: Object.assign({}, this.data.car), result: slip.result, trace: slip.trace, reaction: slip.reaction, early: slip.early, sent: null }, about);
    this.data.runs.unshift(run);
    ['sixty', 'eighth', 'quarter', 'roll'].forEach((k) => {
      const s = run.result[k], b = this.data.best[k];
      if (s !== null && !(b && b.s <= s)) this.data.best[k] = { s, id: run.id };
    });
    // The best runs stay, however old they are.
    const keep = new Set(Object.keys(this.data.best).map(k => this.data.best[k].id));
    let room = RUNS, queued = PENDING;
    this.data.runs = this.data.runs.filter(r => keep.has(r.id) || (r.pending && queued-- > 0) || room-- > 0);
    this.save();
    return run;
  }
  run(id) { return this.data.runs.filter(r => r.id === id)[0] || null; }
  removeRun(id) {
    this.data.runs = this.data.runs.filter(r => r.id !== id);
    this.data.best = {};
    this.data.runs.forEach(r => ['sixty', 'eighth', 'quarter', 'roll'].forEach((k) => { const s = r.result[k], b = this.data.best[k]; if (s !== null && !(b && b.s <= s)) this.data.best[k] = { s, id: r.id }; }));
    return this.save();
  }
}
module.exports = { Store, cleanCode, secretOf, newCode, spaced, CODE, RUNS };
