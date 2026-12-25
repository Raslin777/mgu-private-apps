'use strict';
// A route on its way: where along it the car is, what is left of it, and whether the car has left it.
const { measure, nearest } = require('./line');

const OFF = 60;             // metres beside the route from which the car is off it,
const OFF_MS = 8000;        // once that has lasted this long
const DONE = 40;            // metres from the end where the car has arrived
const LAST = 150;           // of the route: only on this last part can that be across a corner. A route may pass its
                            // end on the other side of the street and go round the block to it
// The car is looked for near its last place, and on all of the route only when it is lost there. A route can cross
// itself, or turn round and come back along the same street: there the nearest place is not always the right one.
const BACK = 100;           // metres of the route behind the last place,
const AHEAD = 1500;         // and ahead of it
const SKIP = 40;            // so many metres of the route left out count like one metre further beside the car,
const AGAINST = 12;         // and a part that runs against the way the car moves like so many
const MOVED = 30;           // metres that show the way. The positions of a car that stands wander about by less

class Route {
  // pts: flat points. metres, seconds: the length and the time of all of it, as the server gave them.
  constructor(o) {
    const given = o || {};
    this.line = measure(given.pts);
    this.metres = given.metres > 0 && isFinite(given.metres) ? given.metres : this.line.length;
    this.seconds = given.seconds > 0 && isFinite(given.seconds) ? given.seconds : 0;
    this.s = 0;             // the car's place: metres from the start,
    this.i = 0;             // and the piece of the line
    this.apart = 0;
    this.way = [0, 0];      // the direction the car moved in last,
    this.from = null;       // and from where on it is looked at next
    this.begun = false;     // the car has been on the route
    this.least = Infinity;  // and until then: the nearest it has come to it
    this.since = null;      // when it was first seen beside the route
    this.arrived = false;
  }

  _move(p) {
    if (this.from) {
      const x = p[0] - this.from[0], y = p[1] - this.from[1], d = Math.sqrt(x * x + y * y);
      if (d < MOVED) return;
      this.way = [x / d, y / d];
    }
    this.from = [p[0], p[1]];
  }

  // The best place for the car between two metres of the route: { s, i, apart, cost }.
  _look(p, from, to) {
    const pts = this.line.pts, at = this.line.at, way = this.way, last = this.s;
    let i = this.i, best = null;
    while (i > 0 && at[i] > from) i--;
    for (; i < pts.length - 1 && at[i] <= to; i++) {
      const len = at[i + 1] - at[i];
      if (at[i + 1] < from || !(len > 0)) continue;
      const a = pts[i], x = (pts[i + 1][0] - a[0]) / len, y = (pts[i + 1][1] - a[1]) / len;
      const t = Math.max(0, from - at[i], Math.min(len, to - at[i], (p[0] - a[0]) * x + (p[1] - a[1]) * y));
      const e = a[0] + x * t - p[0], n = a[1] + y * t - p[1], apart = Math.sqrt(e * e + n * n);
      const against = AGAINST / 2 * (1 - x * way[0] - y * way[1]);
      // Where the car is off the route only the distance counts, and any place on it is better.
      const cost = apart > OFF ? 1000 + apart : apart + against + Math.abs(at[i] + t - last) / SKIP;
      if (!best || cost < best.cost) best = { s: at[i] + t, i, apart, cost };
    }
    return best;
  }
  _find(p) {
    if (!(this.line.length > 0)) return nearest(this.line, p);
    const found = this._look(p, this.s - BACK, this.s + AHEAD);
    return found.apart <= OFF ? found : this._look(p, 0, Infinity);
  }

  // at: the car, flat; now in ms. metres and seconds in the answer are what is left.
  update(at, now) {
    const good = !!at && Number.isFinite(at[0]) && Number.isFinite(at[1]);
    if (good) this._move(at);
    const found = good ? this._find(at) : null;
    if (found) {
      this.apart = found.apart;
      if (found.apart <= OFF) { this.begun = true; this.s = found.s; this.i = found.i; }
      if (!this.begun) this.least = Math.min(this.least, found.apart);
      this._arrive(at, found);
      // The way to a street from a car park is no part of the route. Until the car has been on it, it is off only
      // when it drives further away.
      if (this.arrived || found.apart <= (this.begun ? OFF : this.least + OFF)) this.since = null;
      else if (this.since === null || now < this.since) this.since = now;
    }
    const off = this.since !== null && now - this.since >= OFF_MS;
    const left = this.line.length > 0 ? 1 - this.s / this.line.length : 0;
    const { s, apart, arrived } = this;
    return { s, metres: this.metres * left, seconds: this.seconds * left, apart, off, done: arrived };
  }

  // Once there it stays there, also while the car looks for a place to park.
  _arrive(p, found) {
    const line = this.line, end = line.pts[line.pts.length - 1], left = line.length - this.s;
    const x = end[0] - p[0], y = end[1] - p[1], near = Math.sqrt(x * x + y * y) <= DONE;
    if (near ? left <= LAST : found.apart <= OFF && left <= DONE && line.length > 0) this.arrived = true;
  }
}

module.exports = { Route };
