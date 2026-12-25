'use strict';
// Fetches missing squares of roads, one at a time, from OpenStreetMap's public Overpass servers. Only while the owner
// of this object allows it. A question names a square of the map, never the car's place in it, and nothing about the car.
//
// A square that is saved is used at once and stays. When nothing is missing, the saved squares round the car are looked
// after: each is asked about once after a start of the app, unless it was the same day. The question is what is new in
// it, and the answer takes a few KB. Until something better is there, and also where no server answers, the saved
// square stays as it is.
const zlib = require('zlib');
const net = require('./net');
const osm = require('./osm');
const { FULL } = require('./mapstore');

const HOSTS = ['overpass-api.de', 'overpass.private.coffee'];  // the next one is asked after a failure
const MOST_BYTES = 12 * 1024 * 1024;   // of an answer, unpacked. A big city's main roads take 5 MB; the app has 192 in all
const ANSWER_MS = 60000;               // a shared server: half a minute for a square has been seen
const PAUSE_MS = 1500;                 // between two squares
// After failures in a row, for all squares: the map stands still. The servers take turns, so each has longer than that.
// A busy one says so within half a second, and about every second time; then it helps to ask again soon.
const WAIT_MS = [3000, 6000, 12000, 25000, 60000, 120000];
const LONGEST_MS = 600000;             // no wait is longer, whatever a server or the clock says
const SLOW_MS = 180000;                // an answer that is not here by then would come drop by drop for ever
const OFFLINE_MS = 5000;               // how often the uplink is looked for, or room for another square
const LIKELY = 30000;                  // bytes a square takes, saved, when it is not known yet
const SAME_MS = 20 * 3600000;          // a saved square is not asked about again within this time
const SETTLE_MS = 20000;               // after the start, before the first saved square is asked about
const CALM_MS = 6000;                  // and between two such questions after one that failed: longer with each
const TRIES = 6;                       // then the square stays as it is until the next start

class MapFetch {
  // o: allowed() -> may it ask now ; readLease() -> net.readLease's answer ; version ; fresh(key): a saved square has
  // other roads now ; and for tests get, now
  constructor(store, o) {
    this.store = store;
    this.allowed = o.allowed;
    this.readLease = o.readLease || (() => null);
    this.get = o.get || net.get;
    this.now = o.now || Date.now;
    this.version = o.version || '0';
    this.fresh = o.fresh || (() => {});
    this.state = 'idle'; // idle | loading | busy | offline | full
    this.busy = null;    // the square asked for,
    this.since = 0;      // and when
    this.ask = null;     // the question that is out
    this.handle = null;
    this.next = 0;       // not before this time
    this.row = 0;        // failures in a row
    this.host = 0;       // the server to ask next,
    this.rest = HOSTS.map(() => 0);    // and until when each wants to be left alone, as it said itself
    this.done = 0;
    this.sizes = {};     // of the squares that were fetched, as saved
    this.late = {};      // squares whose answer was of no use, and how often; without end for one too large to take
    this.review = null;  // the question is about a square that is saved: { tile, whole }
    this.calm = null;    // not before this time is the next such question
    this.tired = 0;      // such questions that failed in a row
    this.seen = {};      // the squares that need no such question any more,
    this.tries = {};     // how often it failed for the others,
    this.whole = {};     // and those of which not only the news are needed
    this.checked = this.renewed = 0;   // squares found to be the same, and squares with other roads
    this.stopped = false;
  }

  stop() {
    this.stopped = true;
    this._drop();
  }

  _drop() {
    const h = this.handle;
    this._over();
    if (h && h.abort) h.abort();
  }
  _over() { this.ask = this.busy = this.handle = this.review = null; }

  // The square to ask for: the most urgent one that is missing and would find room. One that neither server gave a good
  // answer for waits until the others have had their turn: a single square never keeps the rest of the map away.
  _choose(missing) {
    let key = null, turn = Infinity;
    for (let i = 0; i < missing.length && turn > 0; i++) {
      const k = missing[i], late = Math.floor((this.late[k] || 0) / 2);
      if (late < turn && this.store.could(k, this.sizes[k] || LIKELY)) { key = k; turn = late; }
    }
    return key;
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
    // The head unit's clock may be put back by days. No wait is longer than the longest.
    if (this.next - now > LONGEST_MS) this.next = now;
    if (this.calm === null || this.calm - now > LONGEST_MS) this.calm = now + SETTLE_MS;
    if (this.busy && now < this.since) this.since = now;
    if (this.busy && now - this.since > SLOW_MS) { const h = this.handle; this._failed(this.busy, new Error('too slow')); if (h && h.abort) h.abort(); }
    const missing = wanted.filter(k => osm.isKey(k) && !this.store.has(k) && this.late[k] !== Infinity);
    // A square that is not there at all is worth more than news about another.
    if (this.review && missing.length) { this._drop(); this.next = Math.max(this.next, now + PAUSE_MS); }
    if (this.busy || this.store.checking || now < this.next) return;
    const key = this._choose(missing);
    if (!key) {
      // Asked for nothing: what would find no room would only use up the car's data.
      this.state = missing.length ? 'full' : 'idle';
      this.row = 0;
      if (missing.length) this.next = now + OFFLINE_MS; else this._look(wanted, now);
      return;
    }
    const lease = this.readLease();
    if (!lease) {
      this.state = 'offline';
      this.next = now + OFFLINE_MS;
      return;
    }
    // After a failure it goes on saying so until a square has come.
    if (!this.row) this.state = 'loading';
    this._send(key, lease);
  }

  // The next saved square that is to be asked about.
  _look(wanted, now) {
    if (now < this.calm) return;
    const key = wanted.filter(k => !this.seen[k] && this.store.aged(k, now, SAME_MS))[0];
    if (!key) return;
    const lease = this.readLease();
    if (!lease) { this.calm = now + OFFLINE_MS; return; }
    const ask = this.ask = {};
    this.busy = key;
    this.since = now;
    this.review = { tile: null, whole: true };
    this.store.read(key, (tile) => {
      if (!this._mine(ask)) return;
      if (!tile) { this._over(); return; }           // it was damaged and is gone: it is fetched like any that is missing
      // (one from the app's first days does not say what time it is of)
      this.review = { tile, whole: this.whole[key] === true || !tile.base || !(tile.count >= 0) };
      this._send(key, lease);
    });
  }

  _send(key, lease) {
    const host = HOSTS[this.host], ask = this.ask = {}, news = !!this.review && !this.review.whole;
    const question = news ? osm.newsQuery(key, this.review.tile.base) : osm.query(key);
    this.busy = key;
    this.since = this.now();
    const handle = this.get('https://' + host + '/api/interpreter?data=' + encodeURIComponent(question), {
      hosts: [host], maxBytes: MOST_BYTES, dns: lease.dns, idleMs: ANSWER_MS, gzip: true,
      userAgent: 'LiveGPS/' + this.version + ' (iDrive app)',
    }, (err, body) => {
      if (!this._mine(ask)) return;
      if (err) this._failed(key, err);
      else if (!Buffer.isBuffer(body) || body.length > MOST_BYTES) this._failed(key, new Error('not an answer'));
      else this._read(ask, key, body, news);
    });
    // It may have been answered on the spot.
    if (this._mine(ask)) this.handle = handle;
  }

  // Still the question that is out: not stopped, switched off or replaced meanwhile.
  _mine(ask) { return !this.stopped && this.ask === ask; }

  // The answer in short steps with the pictures in between, and packed off the main thread.
  _read(ask, key, body, news) {
    const day = Math.floor(this.now() / 86400000);
    let answer = null;
    const step = () => setImmediate(() => {
      if (!this._mine(ask)) return;
      let done = false;
      try {
        if (!answer) answer = news ? new osm.News(this.review.tile, body, day) : new osm.Answer(body, key, day);
        done = answer.step();
        // The servers do not all have the same data: none takes the place of newer data.
        if (done && !news && this.review && answer.tile.base < (this.review.tile.base || '')) throw new Error('older than what is saved');
      } catch (e) {
        if (!this.review) this.late[key] = (this.late[key] || 0) + 1;
        this._failed(key, e);
        return;
      }
      if (!done) { step(); return; }
      if (news && answer.whole) { this.whole[key] = true; this._over(); this.next = this.now() + PAUSE_MS; return; }
      if (news && !answer.tile) { this._save(key, null, true); return; }
      zlib.gzip(Buffer.from(JSON.stringify(answer.tile), 'utf8'), { level: 9 }, (err, packed) => {
        if (!this._mine(ask)) return;
        if (err) this._failed(key, err); else this._save(key, packed, news && answer.same);
      });
    });
    step();
  }

  _failed(key, err) {
    const e = err || {}, now = this.now(), review = this.review;
    this._over();
    if (review) {
      // Nothing is lost: the square is there. The map does not say that anything failed.
      this.tries[key] = (this.tries[key] || 0) + (e.unreached ? 0 : 1);
      if (this.tries[key] >= TRIES || e.message === 'too large') this.seen[key] = true;
      this.calm = this._turn(now + Math.min(LONGEST_MS, CALM_MS * ++this.tired), e);
      this.next = Math.max(now + PAUSE_MS, this.rest[this.host]);
      return;
    }
    // Asking for the same again would not make it smaller.
    if (e.message === 'too large') this.late[key] = Infinity;
    // Where no server was reached, none needs sparing: the phone may be back in a minute.
    if (e.unreached) this.row = Math.min(this.row, 2);
    this.next = this._turn(now + WAIT_MS[Math.min(this.row, WAIT_MS.length - 1)], e);
    this.row++;
    this.state = e.unreached ? 'offline' : 'busy';
  }

  // Which server is asked next, after an error of the last one, and when: not before `from`.
  _turn(from, e) {
    const now = this.now(), last = this.host, asked = Number(e.headers && e.headers['retry-after']) * 1000;
    this.rest[last] = asked > 0 ? now + Math.min(LONGEST_MS, asked) : 0;
    // The next server in turn, or the one that may be asked first. (None rests for longer, whatever the clock says.)
    let next = Infinity;
    for (let i = 1; i <= HOSTS.length; i++) {
      const h = (last + i) % HOSTS.length, rest = this.rest[h] - now > LONGEST_MS ? 0 : this.rest[h], at = Math.max(from, rest);
      if (at < next) { next = at; this.host = h; }
    }
    return next;
  }

  // packed: the square, or null where the saved one is as it should be. same: the roads are those that were saved.
  _save(key, packed, same) {
    const now = this.now(), review = this.review;
    this._over();
    let refused = '';
    if (packed) {
      this.sizes[key] = packed.length;
      try { refused = this.store.write(key, packed); } catch (e) { refused = 'error'; }
    }
    if (review) {
      this.seen[key] = true;
      this.next = this.calm = now + PAUSE_MS;
      this.tired = 0;
      if (refused) return;                      // no room for it: the saved one stays
      this.store.touch(key, now);
      if (same) this.checked++; else { this.renewed++; this.fresh(key); }
      if (packed) this.store.check();
      return;
    }
    this.row = 0;
    if (refused) {
      this.state = 'full';
      // Another square may still find room. Where nothing can be written at all, trying again soon is of no use.
      this.next = now + (refused === FULL ? PAUSE_MS : LONGEST_MS);
      return;
    }
    delete this.late[key];
    this.store.touch(key, now);
    this.done++;
    this.store.check();
    this.state = 'idle';
    this.next = now + PAUSE_MS;
  }
}

module.exports = { MapFetch, HOSTS, MOST_BYTES, PAUSE_MS, WAIT_MS, SLOW_MS, SAME_MS, SETTLE_MS, CALM_MS, TRIES };
