'use strict';
// Fetches missing squares of roads, one at a time, from OpenStreetMap's public
// Overpass servers. Only while the owner allows it (Settings > Crystal Deck Nav
// map > Download). A question names a square of about 5.5 by 4 km, never the
// car's place in it, and nothing about the car.
const zlib = require('zlib');
const net = require('./net');
const osm = require('./nav_osm');
const { FULL } = require('./nav_store');

// The second server is asked only after the first one failed.
const HOSTS = ['overpass-api.de', 'overpass.private.coffee'];
const MOST_BYTES = 6 * 1024 * 1024;    // central Chicago takes 1.2
const ANSWER_MS = 60000;               // a shared server: half a minute for a square has been seen
const PAUSE_MS = 1500;                 // between two squares
const WAIT_MS = [15000, 30000, 60000, 180000, 600000]; // after failures in a row
const OFFLINE_MS = 5000;               // how often the uplink is looked for

class NavFetch {
  constructor(store, o) {
    this.store = store;
    this.allowed = o.allowed;
    this.readLease = o.readLease || (() => null);
    this.get = o.get || net.get;
    this.now = o.now || Date.now;
    this.version = o.version || '0';
    this.busy = null;   // the square asked for
    this.ask = null;    // the question that is out
    this.handle = null;
    this.next = 0;
    this.row = 0;       // failures in a row
    this.done = 0;
    this.big = {};      // squares there was no room for, and their size
    this.state = 'idle'; // idle | loading | busy | offline | full
    this.stopped = false;
  }

  stop() {
    this.stopped = true;
    this._drop();
  }

  _drop() {
    const h = this.handle;
    this.ask = this.busy = this.handle = null;
    if (h && h.abort) h.abort();
  }

  // wanted: the squares the map needs, the most urgent first. Called about once a second.
  tick(wanted) {
    if (this.stopped) return;
    if (!this.allowed()) {
      if (this.busy) this._drop();
      this.state = 'idle';
      return;
    }
    const now = this.now();
    if (this.busy || this.store.checking || now < this.next) return;
    const missing = wanted.filter((k) => osm.isKey(k) && !this.store.has(k));
    // Not again what would find no room again: that would use up the car's data for nothing.
    const key = missing.filter((k) => !this.big[k] || this.store.could(k, this.big[k]))[0];
    if (!key) {
      this.state = missing.length ? 'full' : 'idle';
      this.row = 0;
      return;
    }
    const lease = this.readLease();
    if (!lease) {
      this.state = 'offline';
      this.next = now + OFFLINE_MS;
      return;
    }
    if (this.state !== 'busy') this.state = 'loading';
    this.busy = key;
    const host = HOSTS[this.row % HOSTS.length];
    const ask = this.ask = { handle: null };
    const handle = this.get('https://' + host + '/api/interpreter?data=' + encodeURIComponent(osm.query(key)), {
      hosts: [host], maxBytes: MOST_BYTES, dns: lease.dns, idleMs: ANSWER_MS,
      userAgent: 'Cluster3D/' + this.version + ' (iDrive app)',
    }, (err, body) => {
      if (!this._mine(ask)) return;
      const end = (error, packed) => { if (this._mine(ask)) this._end(error, key, packed); };
      // Plain text only, which net.js asks for. A packed answer could hold gigabytes,
      // and Node 8 has no safe way to stop unpacking one.
      if (err) end(err);
      else if (!Buffer.isBuffer(body) || body.length > MOST_BYTES || (body[0] === 0x1f && body[1] === 0x8b)) end(new Error('not a plain answer'));
      else this._read(ask, key, body, end);
    });
    ask.handle = handle;
    if (this._mine(ask)) this.handle = handle;
  }

  // Still the question that is out: not stopped, switched off or replaced meanwhile.
  _mine(ask) { return !this.stopped && this.ask === ask; }

  // The answer in short steps with the gauges in between, and packed off the main thread.
  _read(ask, key, plain, end) {
    const step = (fn) => setImmediate(() => {
      if (!this._mine(ask)) return;
      try { fn(); } catch (e) { end(e); }
    });
    step(() => {
      const reply = JSON.parse(plain.toString('utf8'));
      // A question the server could not finish comes back as a short answer with a remark.
      if (reply && /runtime error|timed out|out of memory/i.test(String(reply.remark || ''))) throw new Error('not finished');
      step(() => {
        const text = JSON.stringify(osm.slim(reply, key, Math.floor(this.now() / 86400000)));
        zlib.gzip(Buffer.from(text, 'utf8'), end);
      });
    });
  }

  _end(err, key, packed) {
    const at = this.now();
    this.ask = this.busy = this.handle = null;
    let refused = '';
    if (!err) { try { refused = this.store.write(key, packed); } catch (e) { err = e; } }
    if (err) {
      this.next = at + WAIT_MS[Math.min(this.row, WAIT_MS.length - 1)];
      this.row++;
      this.state = 'busy';
      return;
    }
    this.row = 0;
    if (refused) {
      if (refused === FULL) this.big[key] = packed.length;
      this.state = 'full';
      this.next = at + WAIT_MS[WAIT_MS.length - 1];
      return;
    }
    this.done++;
    this.store.check();
    this.state = 'idle';
    this.next = at + PAUSE_MS;
  }
}

module.exports = { NavFetch, HOSTS, PAUSE_MS, WAIT_MS };
