'use strict';
// The downloaded map in the running app: which squares the path ahead lies in, fetching them
// when the owner asks or allows it, and what the map says along the path (mapmatch.js).
//
// Nothing is fetched unless "Allow map downloads" is on in the settings. Then a press on the Map
// data page fetches the squares round the car once; and, with a second setting, the squares the
// path leads into are fetched while driving. The question to the server names a square of the
// map, never the car's place in it. No place is ever written to the log or shown on a page.
const osm = require('./osm');
const { Store } = require('./mapstore');
const net = require('./mapnet');
const mm = require('./mapmatch');
// One press fetches the nearest squares that are not on the head unit yet: the car's own first, then outwards.
// Few at a time, because the public server can take half a minute for one; another press goes further out.
const AROUND = 12;            // squares fetched by one press
const REACH = 121;            // the squares a press chooses from: the car's own and five rings round it (about 55 km across)
const PATH_SQUARES = 6;       // squares one path may need
const FETCH_MS = 5000;        // how often the path is looked at for squares to fetch while driving
const REACH_MS = 60000;       // how often the server is tried while the Map data page is open
const CONFIRM_MS = 6000;      // a second press within this removes the map

class Maps {
    constructor(opts) {
        const o = opts || {};
        this.get = o.get || (() => undefined); this.log = o.log || { info() {}, warn() {} }; this.now = o.now || Date.now;
        this.store = o.store || new Store(o.dir, o.deps);
        this.net = Object.assign({ version: o.version || '0' }, o.net);
        this.reach = o.reach || net.reach; this.uplink = o.uplink || (() => net.uplink(net.LEASE, o.deps));
        this.down = new net.Downloader(this.store, { allowed: () => this.allowed(), log: this.log, net: this.net, now: this.now, fetch: o.fetch });
        this.laid = null;      // the roads of the squares in use, laid out flat: { id, roads }
        this.found = null;     // the path laid onto them: { key, id, result }
        this.saved = 0; this.fetchAt = 0; this.reached = null; this.reachAt = 0; this.trying = false;
        this.written = null; this.removeAt = 0; this.note = '';
    }
    allowed() { return this.get('mapOnline') === true; }
    // The path's places as [longitude, latitude], from the road ahead as ahead.read() gives it.
    _places(road) {
        if (!road || !road.line || !road.origin) return null;
        const o = road.origin, k = Math.cos(o[1] * Math.PI / 180);
        return road.line.pts.map(p => [o[0] + p[0] / (mm.EAST * k), o[1] + p[1] / mm.NORTH]);
    }
    // The squares the first kilometres of the path lie in, in driving order.
    _squares(road) {
        const places = this._places(road), keys = [];
        if (!places) return keys;
        for (let i = 0; i < places.length && keys.length < PATH_SQUARES; i++) {
            if (road.line.at[i] > 3000) break;
            const key = osm.keyOf(places[i][1], places[i][0]);
            if (keys.indexOf(key) < 0) keys.push(key);
        }
        return keys;
    }
    // Once a second, from the app's background part: moves the download on, and, where the owner has allowed it,
    // fetches the squares the path leads into.
    tick(road) {
        const now = this.now(), done = this.down.done;
        this.down.tick(now);
        if (this.down.done !== done) this.saved++;
        if (this.allowed() && this.get('mapFetch') === true && now - this.fetchAt >= FETCH_MS) {
            this.fetchAt = now;
            if (this.down.pending() < 4) this.down.add(this._squares(road).filter(k => !this.store.has(k)).slice(0, 4), false);
        }
    }
    // What the map says along this road, for the picture: mapmatch.view()'s { row, things, lanes }.
    look(road) {
        const keys = this._squares(road);
        if (!keys.length) { this.found = null; return mm.view(null); }
        const have = keys.filter(k => this.store.has(k));
        if (!have.length) { this.found = null; return mm.view(null); }
        const id = have.join('|') + '#' + this.saved;
        if (!this.laid || this.laid.id !== id) {
            this.laid = { id: id, roads: new mm.Roads(have.map(k => this.store.load(k)), road.origin) };
            this.found = null;
        }
        if (!this.found || this.found.key !== road.key || this.found.id !== id) {
            const places = this._places(road);
            this.found = { key: road.key, id: id, result: mm.match(this.laid.roads, mm.lineOf(this.laid.roads.lay(places))), squares: keys.length, have: have.length };
        }
        // the car's place on the road's own line, which is the measure the path was laid out in
        return mm.view(this.found.result, road.s === null || road.s === undefined ? null : road.s);
    }
    // The owner's press on the Map data page: fetches the squares round the car, or stops a download that runs.
    press(road) {
        if (this.down.pending()) { this.down.stop('stopped by you'); this.note = ''; return; }
        if (!this.allowed()) { this.note = 'Map downloads are switched off. Turn on "Allow map downloads from OpenStreetMap" in the settings first.'; return; }
        const keys = this._squares(road);
        if (!keys.length) { this.note = 'The car\'s place is not known yet: the navigation\'s map has sent no path with its line.'; return; }
        const missing = osm.around(keys[0], REACH).filter(k => !this.store.has(k)).slice(0, AROUND);
        const added = this.down.add(missing, true);
        this.note = added ? '' : 'Every square round here is on the head unit already.';
    }
    // The second button: a first press asks, a second within a few seconds removes every square.
    remove() {
        const now = this.now();
        if (this.down.pending()) this.down.stop('stopped');
        if (now - this.removeAt > CONFIRM_MS) { this.removeAt = now; this.note = 'Press again to remove the downloaded map from the head unit.'; return; }
        this.removeAt = 0;
        const gone = this.store.clear();
        this.saved++; this.laid = null; this.found = null; this.written = null;
        this.note = gone + (gone === 1 ? ' square' : ' squares') + ' removed.';
    }
    // While the Map data page is open: whether the server can be reached, tried now and then. Only where allowed.
    watch() {
        const now = this.now();
        if (this.written === null) this.written = this.store.test();
        if (!this.allowed() || this.trying || (this.reachAt && now - this.reachAt < REACH_MS)) return;
        this.trying = true; this.reachAt = now;
        this.reach(this.net, (error, r) => {
            this.trying = false;
            this.reached = error ? { ok: false, note: String(error.message || error).slice(0, 70) } : { ok: r.status === 200, note: r.status === 200 ? '' : 'the server answered ' + r.status, ms: r.ms };
        });
    }
    // Everything the Map data page shows. No place, and no square's name: both say where the car is.
    status(road) {
        const keys = this._squares(road), f = this.found && this.found.result, things = {};
        if (f) f.things.forEach(t => { things[t.kind] = (things[t.kind] || 0) + 1; });
        const withLanes = f ? f.stretches.reduce((n, s) => n + (s.lanes.n ? s.to - s.from : 0), 0) : 0;
        return { allowed: this.allowed(), fetch: this.get('mapFetch') === true, draw: this.get('osmDraw') !== false, uplink: this.uplink(), reached: this.reached, trying: this.trying,
            squares: this.store.count(), bytes: this.store.size(), written: this.written, storeError: this.store.error,
            down: this.down.status(), note: this.note,
            path: { line: !!(road && road.line), points: road && road.line ? road.line.pts.length : 0, placed: !!(road && road.s !== null && road.s !== undefined), need: keys.length, have: keys.filter(k => this.store.has(k)).length },
            match: f ? { matched: Math.round(f.matched), looked: Math.round(f.looked), lanes: Math.round(withLanes), arrows: f.stretches.filter(s => s.lanes.arrows).length, things: things } : null };
    }
    stop() { this.down.stop('the app is closing'); }
}
module.exports = { Maps, AROUND, REACH, CONFIRM_MS };
