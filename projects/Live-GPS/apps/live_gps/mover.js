'use strict';
// The car between two positions. The head unit gives one now and then, and the map has to glide: the car runs on at its
// speed and leans toward each new position. From Crystal Deck Nav (crystal_nav.js).
const TURN = 2 * Math.PI;
const JUMP = 150;          // metres: a position further off than this is taken at once
const HOLD = 3;            // seconds the car runs on without a fresh position
const STILL = 0.4;         // metres a second: slower than this the car stands
const WANDER = 8;          // metres: so far a position may stray while it stands
const TURNS_MS = 420;      // how soon the map has turned to a new direction
const LEANS_MS = 650;      // and moved to a new place

function real(v) { return typeof v === 'number' && isFinite(v); }

class Mover {
  constructor() {
    this.at = null;
    this.h = null;         // direction in radians: 0 north, clockwise
    this.fix = null;
    this.still = false;
  }

  // A position in metres, dir: [sin, cos] or null where it is not known, t: its time in ms.
  set(e, n, dir, t) {
    if (!real(e) || !real(n)) return;
    const old = this.fix;
    // The map keeps still while the car stands, though its positions wander.
    if (this.still && old && Math.hypot(e - old.e, n - old.n) < WANDER) { e = old.e; n = old.n; }
    const h = dir && real(dir[0]) && real(dir[1]) && (dir[0] || dir[1]) ? Math.atan2(dir[0], dir[1]) : null;
    this.fix = { e, n, h, t: real(t) ? t : 0 };
    if (!this.at || Math.hypot(e - this.at[0], n - this.at[1]) > JUMP) {
      this.at = [e, n];
      if (h !== null) this.h = h;
    }
    if (this.h === null) this.h = h;
  }

  // The car at the time t, dt ms after the picture before, at mps metres a second. Null before the first position.
  step(t, dt, mps) {
    if (!this.at) return null;
    const speed = Number(mps), v = speed > STILL ? Math.min(speed, 100) : 0, f = this.fix;
    const ms = real(dt) && dt > 0 ? Math.min(dt, 2000) : 0;
    this.still = v === 0;
    // A car that stands turns nowhere: a direction it reports then is noise.
    if (f.h !== null && (!this.still || this.h === null)) {
      let d = f.h - (this.h === null ? f.h : this.h);
      d -= Math.round(d / TURN) * TURN;
      this.h = (this.h === null ? f.h : this.h) + d * (1 - Math.exp(-ms / TURNS_MS));
      this.h -= Math.round(this.h / TURN) * TURN;
    }
    const h = this.h || 0, sin = Math.sin(h), cos = Math.cos(h);
    const age = real(t) ? Math.max(0, t - f.t) / 1000 : 0, lead = Math.min(age, HOLD) * v;
    const toward = 1 - Math.exp(-ms / LEANS_MS);
    if (age < HOLD) { this.at[0] += sin * v * ms / 1000; this.at[1] += cos * v * ms / 1000; }
    this.at[0] += (f.e + sin * lead - this.at[0]) * toward;
    this.at[1] += (f.n + cos * lead - this.at[1]) * toward;
    return { at: [this.at[0], this.at[1]], sin, cos };
  }
}
module.exports = { Mover };
