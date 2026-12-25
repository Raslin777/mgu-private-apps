'use strict';
// A simulated drive through central Chicago, to see the app in a parked car or at a desk. The roads are
// OpenStreetMap's (demo.wad, made by tools/make-demo.cjs). Every report, the traffic and the route's times are
// invented. While it runs the app asks nobody for anything.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const geo = require('./geo');
const osm = require('./osm');
const { measure, pointAt, dirAt } = require('./line');
const { Route } = require('./route');

const PAUSE_MS = 6000;      // it stands at the end for a moment, then starts again

class Demo {
  constructor(now) {
    const data = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'demo.wad'))).toString('utf8'));
    this.ways = [];
    data.tiles.forEach((t) => { const tile = osm.open(t); if (tile) this.ways = this.ways.concat(tile.ways); });
    this.data = data;
    this.place = [data.drive[0][0], data.drive[0][1]];
    this.local = geo.flat(this.place);
    this.back = geo.unflat(this.place);
    this.line = measure(data.drive.map(this.local));
    this.at = now;
    this.s = 0;
    this.kmh = 0;
  }
  // How fast the drive goes at `s`: what the pack says for that stretch, slower towards a bend and the end.
  _pace(s) {
    const d = this.data.drive, at = this.line.at;
    let low = 0, high = at.length - 1;
    while (high - low > 1) { const mid = (low + high) >> 1; if (at[mid] <= s) low = mid; else high = mid; }
    const here = dirAt(this.line, s), soon = dirAt(this.line, Math.min(this.line.length, s + 25));
    const bend = Math.max(0, here[0] * soon[0] + here[1] * soon[1]);
    return Math.max(9, Math.min(d[low][2] * (0.25 + 0.75 * bend * bend), 12 + (this.line.length - s) * 0.6));
  }
  // The next position, in the form position.js gives one.
  step(now) {
    const dt = Math.max(0, Math.min(1000, now - this.at));
    this.at = now;
    if (this.s >= this.line.length) {
      this.kmh = 0;
      if (now - this.doneAt > PAUSE_MS) { this.s = 0; this.again = true; }
    } else {
      this.kmh += (this._pace(this.s) - this.kmh) * (1 - Math.exp(-dt / 1200));
      this.s = Math.min(this.line.length, this.s + this.kmh / 3.6 * dt / 1000);
      this.doneAt = now;
    }
    const p = this.back(pointAt(this.line, this.s)), dir = dirAt(this.line, this.s);
    return { lon: p[0], lat: p[1], at: now, heading: Math.atan2(dir[1], dir[0]), speed: this.kmh / 3.6, source: 'simulated' };
  }
  alerts(local, now) {
    return this.data.alerts.map((a, i) => ({ id: 'demo' + i, kind: a.kind, title: a.title, place: a.place, street: a.street, city: 'Chicago', at: now - a.age * 1000, up: a.up, trust: 5, at2: local(a.place), way: a.way || null }));
  }
  jams(local) {
    return this.data.jams.map((j, i) => {
      const pts = j.pts.map(local), e = pts.map(p => p[0]), n = pts.map(p => p[1]);
      return { id: 'demo' + i, level: j.level, closed: j.level >= 5, pts, box: [Math.min(...e), Math.min(...n), Math.max(...e), Math.max(...n)] };
    });
  }
  trip(local) {
    const places = this.data.drive.map(p => [p[0], p[1]]), all = { metres: this.line.length, seconds: this.data.seconds };
    return { id: 0, name: this.data.goal.name, address: this.data.goal.address, place: places[places.length - 1], state: 'on', text: '',
      route: new Route({ pts: places.map(local), metres: all.metres, seconds: all.seconds }), places, all, s: 0, metres: all.metres, seconds: all.seconds, askedAt: this.at };
  }
}
module.exports = { Demo };
