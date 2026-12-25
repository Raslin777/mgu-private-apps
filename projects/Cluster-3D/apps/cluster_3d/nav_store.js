'use strict';
// The downloaded roads on the head unit: one small packed file for each square,
// in the app's own data folder. After Road Sight 0.9.8 (mapstore.js).
//
// The map keeps to MOST_BYTES. When a square does not fit, squares further from
// the car than it are removed, the furthest first. So the saved map is always the
// squares nearest the car.
const crypto = require('crypto');
const path = require('path');
const osm = require('./nav_osm');
const KEEP = 1;                         // squares held open. nav_map.js keeps its own copies.
const MOST_BYTES = 20 * 1024 * 1024;    // of the 100 MB app.json asks for. The installed app takes up to 21.
const CUSHION = 1536 * 1024;            // left free for the app's settings and themes where the head unit gives less
const PART = 256 * 1024;                // the cushion is tried in parts of this size
const FULL = 'no room left for the map';
const NAME = /^(-?\d{1,4}_-?\d{1,4})\.json\.gz$/;
// An error by its kind only. Its text would hold the file's path, and a square's
// file is named after the square: that would say where the car is.
function kind(e) { return String((e && (e.code || e.name)) || 'error').replace(/[^A-Za-z_]/g, '').slice(0, 24) || 'error'; }

// The head unit's quota for the app (-122) or its disk is used up.
function spent(e) { return !!e && (e.code === 'ENOSPC' || e.code === 'EDQUOT' || e.errno === -122 || /system error -122\b/.test(String(e.code || e.message))); }

class NavStore {
  constructor(dir, deps) {
    const d = deps || {};
    this.fs = d.fs || require('fs');
    this.zlib = d.zlib || require('zlib');
    this.dir = dir ? path.join(dir, 'nav-map') : null;
    this.most = d.most || MOST_BYTES;
    this.known = null;
    this.bytes = 0;
    this.open = {};
    this.order = [];
    this.centre = null; // the square the car is in, once known
    this.checking = false;
    this.error = '';
  }

  // The squares on the head unit, read once and kept up as squares are written.
  // What an app that was stopped left half written is removed.
  _list() {
    if (this.known) return this.known;
    this.known = {};
    this.bytes = 0;
    let names = [];
    try { names = this.dir ? this.fs.readdirSync(this.dir) : []; } catch (e) { names = []; }
    names.forEach((n) => {
      if (/\.tmp$/.test(n)) {
        try { this.fs.unlinkSync(path.join(this.dir, n)); } catch (e) { /* stays */ }
        return;
      }
      const m = NAME.exec(n);
      if (!m) return;
      try { this.known[m[1]] = this.fs.statSync(path.join(this.dir, n)).size; } catch (e) { return; }
      this.bytes += this.known[m[1]];
    });
    return this.known;
  }

  has(key) { return this._list()[key] !== undefined; }
  count() { return Object.keys(this._list()).length; }
  size() { this._list(); return this.bytes; }
  _file(key) { return path.join(this.dir, key + '.json.gz'); }

  // A square as nav_osm.open gives it, or null where there is none or it cannot be read.
  load(key) {
    if (this.open[key] !== undefined) return this.open[key];
    let tile = null;
    if (this.has(key)) {
      try {
        tile = osm.open(JSON.parse(this.zlib.gunzipSync(this.fs.readFileSync(this._file(key))).toString('utf8')));
      } catch (e) { tile = null; }
      // Unreadable: take it off, so that it can be fetched again.
      if (!tile) { this.error = 'a square could not be read'; this.drop(key); return null; }
    }
    this.open[key] = tile;
    this.order.push(key);
    while (this.order.length > KEEP) delete this.open[this.order.shift()];
    return tile;
  }

  // How far a square is from the car's, in squares.
  _far(key) {
    const p = key.split('_').map(Number), c = this.centre.split('_').map(Number);
    const k = Math.cos((c[0] + 0.5) * osm.TILE * Math.PI / 180);
    return Math.sqrt(Math.pow(p[0] - c[0], 2) + Math.pow((p[1] - c[1]) * k, 2));
  }

  drop(key) {
    if (this._list()[key] === undefined) return;
    try { this.fs.unlinkSync(this._file(key)); } catch (e) { /* gone already */ }
    this.bytes -= this.known[key];
    delete this.known[key];
    delete this.open[key];
    this.order = this.order.filter((k) => k !== key);
  }

  // Makes room for `grow` more bytes. A square never drives out one that is nearer.
  _fit(grow, key) {
    if (this.bytes + grow <= this.most) return true;
    if (!this.centre || !osm.isKey(this.centre)) return false;
    const mine = this._far(key);
    while (this.bytes + grow > this.most) {
      let worst = null, far = mine + 1e-9;
      Object.keys(this.known).forEach((k) => { const f = this._far(k); if (f > far) { far = f; worst = k; } });
      if (!worst) return false;
      this.drop(worst);
    }
    return true;
  }

  // Would a square of this size find room, with those further away gone?
  could(key, size) {
    const list = this._list();
    let kept = this.bytes;
    if (kept + size <= this.most) return true;
    if (!this.centre || !osm.isKey(this.centre)) return false;
    const mine = this._far(key);
    Object.keys(list).forEach((k) => { if (this._far(k) > mine + 1e-9) kept -= list[k]; });
    return kept + size <= this.most;
  }

  // Is the cushion really there? The map may fit to the last byte, and then the
  // app could save nothing any more. Node 8 cannot ask for the free space, so a
  // file of that size is written and removed, off the main thread. What is
  // missing, the map gives back.
  check(done) {
    const over = done || (() => {});
    if (this.checking || !this.dir || !this.fs.open || !this.count()) { over(); return; }
    this.checking = true;
    const file = path.join(this.dir, 'room.tmp'), part = crypto.randomBytes(PART);
    let room = 0;
    const end = (e) => {
      this.checking = false;
      // Any other error says nothing about the room.
      if (room < CUSHION && (!e || spent(e))) {
        this.most = Math.max(0, Math.min(this.most, this.bytes - (CUSHION - room)));
        this._fit(0, this.centre || Object.keys(this.known)[0]);
      }
      over();
    };
    this.fs.open(file, 'w', (err, fd) => {
      if (err) { end(err); return; }
      const next = () => this.fs.write(fd, part, 0, PART, null, (e, n) => {
        if (!e) room += n;
        if (!e && n === PART && room < CUSHION) { next(); return; }
        this.fs.close(fd, () => this.fs.unlink(file, () => end(e)));
      });
      next();
    });
  }

  // Writes a slim square. Returns '' or why it was not written.
  save(key, tile) { return this.write(key, this.zlib.gzipSync(Buffer.from(JSON.stringify(tile), 'utf8'))); }

  // The same for a square that is packed already.
  write(key, packed, again) {
    if (!osm.isKey(key)) return 'not a square';
    if (!this.dir) return 'the app has no data folder';
    const before = this._list()[key] || 0;
    if (!this._fit(packed.length - before, key)) return FULL;
    const file = this._file(key);
    try {
      try { this.fs.mkdirSync(this.dir); } catch (e) { if (!e || e.code !== 'EEXIST') throw e; }
      this.fs.writeFileSync(file + '.tmp', packed);
      this.fs.renameSync(file + '.tmp', file);
    } catch (e) {
      try { this.fs.unlinkSync(file + '.tmp'); } catch (gone) { /* was never there */ }
      if (spent(e)) {
        if (again) return FULL;
        // Less room than hoped for. The map shrinks to what is left after a cushion:
        // without it, the app could not even save a setting.
        this.most = Math.max(0, this.bytes - CUSHION);
        this._fit(0, this.centre || key);
        return this.write(key, packed, true);
      }
      this.error = 'writing failed (' + kind(e) + ')';
      return this.error;
    }
    this.known[key] = packed.length;
    this.bytes += packed.length - before;
    delete this.open[key];
    this.order = this.order.filter((k) => k !== key);
    return '';
  }
}
module.exports = { NavStore, MOST_BYTES, CUSHION, FULL };
