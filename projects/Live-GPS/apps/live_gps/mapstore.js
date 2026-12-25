'use strict';
// The downloaded roads on the head unit: one small packed file for each square, in a folder of the app's own data.
//
// A square stays for good: over every start of the app, and also where no server answers. The map keeps to MOST_BYTES.
// When a square does not fit, squares further from the car than it are removed, the furthest first. So the saved map is
// always the squares nearest the car.
//
// A square's file is named after the square, and that says roughly where the car has been: the folder is closed to
// others, and no error in here holds a file's name.
const crypto = require('crypto');
const path = require('path');
const osm = require('./osm');
const { NORTH, EAST } = require('./geo');

// Of the 100 MB that app.json asks the head unit for. The rest is for the app itself, and because a file takes up more room
// than it holds. A square of a big city takes 50 KB, one in the country a tenth of that.
const MOST_BYTES = 80 * 1024 * 1024;
const CUSHION = 1536 * 1024;            // left free for the app's settings where the head unit gives less room
const PART = 256 * 1024;                // the cushion is tried in parts of this size
const FULL = 'no room left for the map';
const END = '.json.gz';

// An error by its kind only.
function kind(e) {
  return String((e && (e.code || e.name)) || '').replace(/[^A-Za-z_]/g, '').slice(0, 24) || 'error';
}
// The head unit's quota for the app (-122, which Node has no name for) or its disk is used up.
function spent(e) {
  return !!e && (e.code === 'ENOSPC' || e.code === 'EDQUOT' || e.errno === -122 ||
    /system error -122\b/.test(String(e.code || e.message)));
}

class MapStore {
  // dir: the folder for the squares, made when the first is written. deps: { fs, zlib, most } for tests.
  constructor(dir, deps) {
    const d = deps || {};
    this.fs = d.fs || require('fs');
    this.zlib = d.zlib || require('zlib');
    this.dir = dir || null;
    this.limit = d.most || MOST_BYTES;
    this.most = this.limit;   // less once the head unit has shown that it gives less
    this.known = null;        // the squares there are: name and bytes,
    this.times = new Map();   // and when each was last the same as at the server
    this.bytes = 0;
    this.centre = null;       // the car's place, set by the owner
    this.checking = false;
    this.checked = null;      // the bytes of the map when the free space was looked at last
    this.error = '';
  }

  // The squares on the head unit, read once and kept up as squares are written. What an app that was stopped left half
  // written is removed.
  _list() {
    if (this.known) return this.known;
    this.known = new Map();
    this.bytes = 0;
    let names = [];
    try { names = this.dir ? this.fs.readdirSync(this.dir) : []; } catch (e) { names = []; }
    names.forEach((n) => {
      const file = path.join(this.dir, n);
      if (/\.tmp$/.test(n)) {
        try { this.fs.unlinkSync(file); } catch (e) { /* stays */ }
        return;
      }
      const key = n.slice(0, -END.length);
      if (key + END !== n || !osm.isKey(key)) return;
      let stat = null;
      try { stat = this.fs.statSync(file); } catch (e) { return; }
      this.known.set(key, stat.size);
      this.times.set(key, stat.mtimeMs);
      this.bytes += stat.size;
    });
    return this.known;
  }

  has(key) { return this._list().has(key); }
  count() { return this._list().size; }
  size() { this._list(); return this.bytes; }
  _file(key) { return path.join(this.dir, key + END); }

  // A square as osm.open gives it, or null where there is none. One that cannot be read is taken off, so that it can
  // be fetched again. Nothing is held here: whoever uses the roads keeps them.
  load(key) {
    if (!this.has(key)) return null;
    let tile = null;
    try {
      tile = osm.open(JSON.parse(this.zlib.gunzipSync(this.fs.readFileSync(this._file(key))).toString('utf8')));
    } catch (e) { tile = null; }
    if (tile && tile.key === key) return tile;
    this.error = 'a square could not be read';
    this._drop(key);
    return null;
  }

  // The square as it is saved, not opened, or null. Off the main thread: done(tile).
  read(key, done) {
    const bad = () => { this.error = 'a square could not be read'; this._drop(key); done(null); };
    if (!this.has(key)) { done(null); return; }
    this.fs.readFile(this._file(key), (err, packed) => {
      if (err) { bad(); return; }
      this.zlib.gunzip(packed, (e, text) => {
        let tile = null;
        try { tile = e ? null : JSON.parse(text.toString('utf8')); } catch (x) { tile = null; }
        if (tile && tile.key === key) done(tile); else bad();
      });
    });
  }

  // The square is as the server has it now. That is the time of its file, so it is known after the next start too.
  touch(key, now) {
    if (!this.has(key)) return;
    this.times.set(key, now);
    try { this.fs.utimesSync(this._file(key), now / 1000, now / 1000); } catch (e) { /* then it is asked about once more */ }
  }
  // Whether that is longer ago than `ms`, or nobody can say: the clock may have been wrong, then or now.
  aged(key, now, ms) {
    const at = this.has(key) ? this.times.get(key) : now;
    return !(at <= now && now - at < ms);
  }

  _drop(key) {
    if (!this.has(key)) return;
    try { this.fs.unlinkSync(this._file(key)); } catch (e) { /* gone already */ }
    this.bytes -= this.known.get(key);
    this.known.delete(key);
    this.times.delete(key);
  }

  // Every saved square goes. Returns how many there were.
  clear() {
    const keys = Array.from(this._list().keys());
    keys.forEach(k => this._drop(k));
    this.most = this.limit;
    return keys.length;
  }

  // Metres from the car to the nearest edge of a square; 0 inside it. Small and big squares compare fairly that way.
  _far(key) {
    const box = osm.boxOf(key), lon = this.centre[0], lat = this.centre[1];
    const north = Math.max(box[0] - lat, lat - box[2], 0) * NORTH;
    const east = Math.max(box[1] - lon, lon - box[3], 0) * EAST * Math.cos(lat * Math.PI / 180);
    return Math.sqrt(north * north + east * east);
  }
  _placed() {
    const c = this.centre;
    return Array.isArray(c) && isFinite(c[0]) && isFinite(c[1]) && c[0] !== null && c[1] !== null;
  }
  // The squares further away than `metres`, the furthest first.
  _beyond(metres) {
    return Array.from(this._list().keys()).map(k => ({ key: k, far: this._far(k) })).filter(s => s.far > metres + 1)
      .sort((a, b) => b.far - a.far || (a.key < b.key ? -1 : 1));
  }
  _shrink(squares, bytes) {
    for (let i = 0; i < squares.length && this.bytes > bytes; i++) this._drop(squares[i].key);
  }

  // Would a square of this size find room, with those further away gone? One never drives out another that is nearer.
  could(key, size) {
    let free = this.most - this.size() + (this.known.get(key) || 0);
    if (size <= free) return true;
    if (!this._placed()) return false;
    const mine = this._far(key) + 1;
    this.known.forEach((bytes, k) => { if (this._far(k) > mine) free += bytes; });
    return size <= free;
  }

  // Is the cushion really there? The map may fit to the last byte, and then the app could save nothing any more. Node 8
  // cannot ask for the free space, so a file of that size is written and removed, off the main thread. What is missing,
  // the map gives back. Once at first, then whenever the map has grown by half of it: the head unit's memory wears out.
  check(done) {
    const over = done || (() => {});
    const enough = this.checked !== null && this.size() - this.checked < CUSHION / 2;
    if (this.checking || enough || !this.dir || !this.fs.open || !this.count()) { over(); return; }
    this.checking = true;
    const file = path.join(this.dir, 'room.tmp'), part = crypto.randomBytes(PART), held = this.bytes;
    let room = 0;
    const end = (e) => {
      this.checking = false;
      // Any other error says nothing about the room.
      if (room < CUSHION && (!e || spent(e))) {
        this.most = Math.max(0, Math.min(this.most, held - (CUSHION - room)));
        if (this._placed()) this._shrink(this._beyond(0), this.most);
      }
      this.checked = Math.min(this.bytes, held);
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

  // Writes a square as osm.slim gives it. Returns '' or why it was not written.
  save(key, tile) { return this.write(key, this.zlib.gzipSync(Buffer.from(JSON.stringify(tile), 'utf8'))); }

  // The same for a square that is packed already: the JSON text of what osm.slim gives, through gzip.
  write(key, packed, again) {
    if (!osm.isKey(key)) return 'not a square';
    if (!this.dir) return 'the app has no data folder';
    if (!this.could(key, packed.length)) return FULL;
    const before = this.known.get(key) || 0, grow = packed.length - before;
    if (this.bytes + grow > this.most) this._shrink(this._beyond(this._far(key)), this.most - grow);
    const file = this._file(key);
    try {
      // Only for the app itself: what is in here says where the car has been.
      try { this.fs.mkdirSync(this.dir, 0o700); } catch (e) { if (!e || e.code !== 'EEXIST') throw e; }
      this.fs.writeFileSync(file + '.tmp', packed);
      this.fs.renameSync(file + '.tmp', file);
    } catch (e) {
      try { this.fs.unlinkSync(file + '.tmp'); } catch (gone) { /* was never there */ }
      if (spent(e)) {
        if (again) return FULL;
        // Less room than hoped for. The map shrinks to what is left after a cushion: without it, the app could not even
        // save a setting.
        this.most = Math.max(0, this.bytes - CUSHION);
        if (this._placed()) this._shrink(this._beyond(0), this.most);
        return this.write(key, packed, true);
      }
      this.error = 'writing failed (' + kind(e) + ')';
      return this.error;
    }
    this.known.set(key, packed.length);
    this.bytes += grow;
    return '';
  }
}
module.exports = { MapStore, MOST_BYTES, CUSHION, FULL };
