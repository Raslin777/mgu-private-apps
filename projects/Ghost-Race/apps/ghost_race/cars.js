'use strict';
// The stock cars (the race repo's stock.json) and the ways to find one among thousands of them.
const { simulate } = require('./sim');

const GEARBOX = { A: 'automatic', D: 'automatic', CVT: 'automatic', EV: 'automatic', M: 'manual' };
const KINDS = ['sixty', 'eighth', 'quarter', 'roll'];
const NONE = Object.freeze({ make: null, model: null, year: null, kind: null, power: null, drive: null, gearbox: null, text: '', near: null, keys: null, tested: false, sort: 'quick' });
const flat = s => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '');

// What a car is listed under below its make: "F-150 Super Crew" and "F150 4x4" are one model.
function modelOf(make, name) {
  const words = name.replace(/^AMG\s+/i, '').split(/\s+/);
  let m = words[0];
  if (/^\d$/.test(m) && /^Series$/i.test(words[1] || '')) m += ' Series';
  if (/^(Model|Grand|Land|Range|Santa|Town|Crown|Monte|Aston|New|Super|Silverado)$/i.test(m) && words[1]) m += ' ' + words[1];
  return m.replace(/^([A-Za-z]{1,2})-?(\d)/, '$1$2').replace(/^(.)/, c => c.toUpperCase());
}

class Cars {
  // data: stock.json, parsed. Throws when it is not one this app can read.
  constructor(data) {
    if (!data || data.v !== 1 || !Array.isArray(data.fields) || !Array.isArray(data.cars) || !data.cars.length || !data.fit) throw new Error('not a list of stock cars');
    this.fit = data.fit;
    this.makes = data.makes;
    const at = this.at = {};
    data.fields.forEach((f, i) => { at[f] = i; });
    ['make', 'name', 'from', 'to', 'hp', 'gearbox', 'gears', 'drive', 'kind', 'power', 'weight', 'a', 'b', 'c', 'mid', 'kp', 'kg', 'tested'].concat(KINDS)
      .forEach((f) => { if (at[f] === undefined) throw new Error('the list has no ' + f); });
    this.rows = data.cars;
    this.models = this.rows.map(r => modelOf(this.makes[r[at.make]], r[at.name]));
    this.modelKeys = this.models.map(flat);
    this.words = this.rows.map(r => flat(this.makes[r[at.make]] + r[at.name]));
  }
  get size() { return this.rows.length; }

  // One car as the pages show it.
  car(i) {
    const r = this.rows[i], at = this.at, o = { i, stock: true, make: this.makes[r[at.make]], model: this.models[i] };
    ['name', 'from', 'to', 'hp', 'gearbox', 'gears', 'drive', 'kind', 'power', 'weight', 'sixty', 'eighth', 'eighthMph', 'quarter', 'quarterMph', 'roll'].forEach((f) => { o[f] = r[at[f]]; });
    o.tested = r[at.tested] === 1;
    o.years = o.from === o.to ? String(o.from) : o.from + '-' + o.to;
    o.title = o.make + ' ' + o.name;
    return o;
  }
  // The same car in a later list, where its number is another.
  key(i) { const r = this.rows[i], at = this.at; return [this.makes[r[at.make]], r[at.name], r[at.from], r[at.hp], r[at.gearbox], r[at.gears], r[at.drive], r[at.weight]].join('|'); }

  // Its number in this list, or -1.
  find1(key) {
    if (!this.numbers) { this.numbers = new Map(); for (let i = this.rows.length - 1; i >= 0; i--) this.numbers.set(this.key(i), i); }
    return this.numbers.has(key) ? this.numbers.get(key) : -1;
  }

  // The filter's choices. Each one is only offered values that leave a car, given the other choices.
  test(f, but) {
    const at = this.at, has = k => k !== but && f[k] !== null && f[k] !== undefined && f[k] !== '' && f[k] !== false;
    const parts = has('text') ? String(f.text).split(/\s+/).map(flat).filter(Boolean) : [], make = has('make') ? this.makes.indexOf(f.make) : -1, model = has('model') ? flat(f.model) : null;
    const near = has('near') && KINDS.indexOf(f.near.kind) >= 0 && f.near.s > 0 ? f.near : null;
    return (i) => {
      const r = this.rows[i];
      if (has('make') && r[at.make] !== make) return false;
      if (model !== null && this.modelKeys[i] !== model) return false;
      if (has('year') && (r[at.from] > f.year || r[at.to] < f.year)) return false;
      if (has('kind') && r[at.kind] !== f.kind) return false;
      if (has('power') && r[at.power] !== f.power) return false;
      if (has('drive') && r[at.drive] !== f.drive) return false;
      if (has('gearbox') && GEARBOX[r[at.gearbox]] !== f.gearbox) return false;
      if (has('tested') && r[at.tested] !== 1) return false;
      if (near && (r[at[near.kind]] === null || Math.abs(r[at[near.kind]] - near.s) > near.within)) return false;
      return parts.every(p => this.words[i].indexOf(p) >= 0) && (!has('keys') || f.keys.has(this.key(i)));
    };
  }
  // The numbers of the cars that pass, in order. by: which time the list is about.
  find(filter, by) {
    const f = Object.assign({}, NONE, filter), at = this.at, ok = this.test(f), out = [], time = at[KINDS.indexOf(by) >= 0 ? by : 'quarter'];
    for (let i = 0; i < this.rows.length; i++) if (ok(i) && (by !== 'roll' || this.rows[i][time] !== null)) out.push(i);
    const R = this.rows, quick = (a, b) => R[a][time] - R[b][time] || a - b;
    if (f.sort === 'quick') out.sort(quick);
    else if (f.sort === 'new') out.sort((a, b) => R[b][at.to] - R[a][at.to] || quick(a, b));
    else if (f.sort === 'power') out.sort((a, b) => R[b][at.hp] - R[a][at.hp] || quick(a, b));
    return out;                                            // 'name': the list is in that order already
  }
  choices(what, filter) {
    const f = Object.assign({}, NONE, filter), ok = this.test(f, what), at = this.at, seen = new Map();
    for (let i = 0; i < this.rows.length; i++) {
      if (!ok(i)) continue;
      const r = this.rows[i];
      if (what === 'year') { for (let y = r[at.from]; y <= r[at.to]; y++) seen.set(y, y); continue; }
      const v = what === 'make' ? this.makes[r[at.make]] : what === 'model' ? this.models[i] : what === 'gearbox' ? GEARBOX[r[at.gearbox]] : r[at[what]];
      const k = what === 'model' ? flat(v) : v;
      if (!seen.has(k)) seen.set(k, v);
    }
    const list = Array.from(seen.values());
    return what === 'year' ? list.sort((a, b) => b - a) : list.sort((a, b) => String(a).localeCompare(String(b), 'en', { numeric: true }));
  }
  // Its drive as readings of time and speed, worked out from the car's numbers.
  trace(i) {
    const r = this.rows[i], at = this.at;
    return simulate({ brand: this.makes[r[at.make]], hp: r[at.hp], etw: r[at.weight], trans: r[at.gearbox], gears: r[at.gears], drive: r[at.drive], kind: r[at.kind], mid: !!r[at.mid],
      road: r[at.a] === null ? null : [r[at.a], r[at.b], r[at.c]], kp: r[at.kp], kg: r[at.kg] }, this.fit);
  }
}
module.exports = { Cars, KINDS, NONE, modelOf };
