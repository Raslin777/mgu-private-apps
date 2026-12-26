'use strict';
// Groups the driver puts together: stock cars, and racers from the leaderboard. A car is kept by its key, a racer by the
// leaderboard's id, so both stay the same when a new list comes or a racer takes another name.
const crypto = require('crypto');

const MOST = 20, EACH = 200, LONG = 20;
const same = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '');

class Groups {
  constructor(store) { this.store = store; this.sets = null; this.of = null; }
  get list() { return this.store.data.groups; }
  get(id) { return this.list.filter(g => g.id === id)[0] || null; }
  _changed() { this.sets = null; return this.store.save(); }
  // What is in a group, quick to ask for thousands of cars.
  set(id) {
    if (!this.sets || this.of !== this.list) { this.of = this.list; this.sets = new Map(this.list.map(g => [g.id, { cars: new Set(g.cars), racers: new Set(g.racers.map(r => r.id)) }])); }
    return this.sets.get(id) || null;
  }
  // m: { car: key } or { racer: id, name }
  has(id, m) { const s = this.set(id); return !!s && !!m && (m.car ? s.cars.has(m.car) : s.racers.has(m.racer)); }
  any(m) { return this.list.some(g => this.has(g.id, m)); }
  // Without a name it is called "Group 2", "Group 3" and so on. null: there are too many.
  create() {
    if (this.list.length >= MOST) return null;
    let n = this.list.length + 1;
    while (this.list.some(g => same(g.name) === 'group' + n)) n++;
    const g = { id: crypto.randomBytes(6).toString('hex'), name: 'Group ' + n, cars: [], racers: [] };
    this.list.push(g); this._changed();
    return g;
  }
  // '' or why not.
  rename(id, name) {
    const g = this.get(id), s = String(name).trim().slice(0, LONG);
    if (!g || !same(s)) return 'Type a name first.';
    if (this.list.some(q => q !== g && same(q.name) === same(s))) return 'You have a group of that name.';
    g.name = s; this._changed();
    return '';
  }
  remove(id) { this.store.data.groups = this.list.filter(g => g.id !== id); this._changed(); }
  // Puts it in or takes it out. '' or why not.
  put(id, m, on) {
    const g = this.get(id);
    if (!g || !m) return 'That cannot be in a group.';
    if (on && this.has(id, m)) return '';
    if (on && g.cars.length + g.racers.length >= EACH) return 'A group holds ' + EACH + ' at most.';
    if (m.car) { g.cars = g.cars.filter(k => k !== m.car); if (on) g.cars.push(m.car); }
    else { g.racers = g.racers.filter(r => r.id !== m.racer); if (on) g.racers.push({ id: m.racer, name: String(m.name) }); }
    this._changed();
    return '';
  }
}
// What was read from the file, without what is not a group.
function clean(list) {
  return list.filter(g => g && typeof g.id === 'string' && g.id && typeof g.name === 'string' && Array.isArray(g.cars) && Array.isArray(g.racers)).slice(0, MOST)
    .map(g => ({ id: g.id, name: g.name.slice(0, LONG), cars: g.cars.filter(k => typeof k === 'string').slice(0, EACH), racers: g.racers.filter(r => r && /^[0-9a-f]{16}$/.test(r.id)).map(r => ({ id: r.id, name: String(r.name) })).slice(0, EACH) }));
}
const first = () => [{ id: 'favorites', name: 'Favorites', cars: [], racers: [] }];
const count = (n, one) => n + ' ' + one + (n === 1 ? '' : 's');
const holds = g => (g.cars.length || g.racers.length ? [g.cars.length ? count(g.cars.length, 'car') : '', g.racers.length ? count(g.racers.length, 'racer') : ''].filter(Boolean).join(', ') : 'empty');
module.exports = { Groups, clean, first, holds, MOST, EACH, LONG };
