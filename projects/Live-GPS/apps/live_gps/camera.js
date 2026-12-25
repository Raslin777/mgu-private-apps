'use strict';
// How the map is seen: from places on the ground (flat points, in metres) to places in the picture, and back.
//
// `a` metres ahead of the car and `r` metres to its right land at
//   w = 1 / (1 + a * q)      size against the car's place
//   x = cx + k * r * w
//   y = cy - t * a * w
// with q = cos(pitch) * k / FOCAL and t = k * sin(pitch). From straight above q is 0 and t is k. A straight road stays
// straight in the picture, and w grows evenly with y: mapview.js builds on both.
const STEPS = [2.2, 1.4, 0.9, 0.55, 0.33, 0.2];   // pixels to a metre at the car
const FOCAL = 800;                                // px: how fast things get smaller further off
const PITCH = 42 * Math.PI / 180;                 // how steeply the tilted view looks down
const STAND = 0.78;                               // where the car stands, as a part of the area's height
const BEHIND = 0.35;                              // 1 / w: below this a place counts as behind the camera
const SKY = 0.97;                                 // back(): the highest place that is still ground, against the horizon

// Speeds in km/h at which the zoom by itself goes one step out, and those at which it comes back in. The gaps are
// wide: a car that rolls between two traffic lights keeps its picture.
const OUT = [48, 75, 100, 135], IN = [32, 56, 82, 114];

function autoStep(kmh, before) {
  const v = Number(kmh), speed = v > 0 ? v : 0;
  let i = 0;
  if (typeof before === 'number' && before >= 0) {
    i = Math.min(Math.floor(before), OUT.length);
    while (i > 0 && speed < IN[i - 1]) i--;
  }
  while (i < OUT.length && speed > OUT[i]) i++;
  return i;
}

function real(v) { return typeof v === 'number' && isFinite(v); }

class Camera {
  constructor() {
    this.mode = '';
    this.k = 0;
    this.area = { x: 0, y: 0, w: 0, h: 0 };
    this.e = this.n = 0;                 // the car's place
    this.dirSin = 0; this.dirCos = 1;    // the car's direction as last known
    this.sin = 0; this.cos = 1;          // what is up in the picture
    this.placed = false;
    this.x = this.y = 0; this.w = 1;     // what to() found
    this.set('tilt', STEPS[1], { x: 0, y: 38, w: 1600, h: 482 });
  }

  set(mode, k, area) {
    const m = mode === 'flat' || mode === 'north' ? mode : 'tilt', zoom = real(k) && k > 0 ? k : this.k || STEPS[1];
    const a = area && real(area.x) && real(area.y) && area.w > 0 && area.h > 0 ? area : this.area, b = this.area;
    if (m === this.mode && zoom === this.k && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h) return this;
    this.mode = m;
    this.k = zoom;
    this.area = { x: a.x, y: a.y, w: a.w, h: a.h };
    this.cx = a.x + a.w / 2;
    this.cy = a.y + a.h * (m === 'north' ? 0.5 : STAND);
    this.q = m === 'tilt' ? Math.cos(PITCH) * zoom / FOCAL : 0;
    this.t = m === 'tilt' ? Math.sin(PITCH) * zoom : zoom;
    // The furthest corner of the ground in the picture. The car always stands at the same place in it, so this does
    // not change while it drives.
    let far = 0;
    for (let i = 0; i < 4; i++) {
      const p = this._ground(i & 1 ? a.x + a.w : a.x, i & 2 ? a.y + a.h : a.y);
      far = Math.max(far, Math.sqrt(p[0] * p[0] + p[1] * p[1]));
    }
    this.far = far;
    this._up();
    return this;
  }

  // car: { at: [e, n], sin, cos }. Without a direction the last one stays; before there is any, north is up.
  place(car) {
    const at = car && car.at;
    if (!at || !real(at[0]) || !real(at[1])) return this;
    this.e = at[0];
    this.n = at[1];
    const size = real(car.sin) && real(car.cos) ? Math.sqrt(car.sin * car.sin + car.cos * car.cos) : 0;
    if (size > 0.01) { this.dirSin = car.sin / size; this.dirCos = car.cos / size; }
    this.placed = true;
    this._up();
    return this;
  }
  _up() {
    const north = this.mode === 'north';
    this.sin = north ? 0 : this.dirSin;
    this.cos = north ? 1 : this.dirCos;
  }

  // Where a place is in the picture: this.x, this.y, and this.w for its size. False: behind the camera, or no place.
  to(e, n) {
    const de = e - this.e, dn = n - this.n, ahead = de * this.sin + dn * this.cos, right = de * this.cos - dn * this.sin;
    const deep = 1 + ahead * this.q;
    if (!(deep >= BEHIND) || !(right - right === 0)) { this.w = 0; return false; }
    const w = 1 / deep;
    this.w = w;
    this.x = this.cx + this.k * right * w;
    this.y = this.cy - this.t * ahead * w;
    return true;
  }

  // Everything in the picture lies within this many metres of the car.
  reach() { return this.far; }

  // Metres to the right of the car and ahead of it, for a place in the picture. What lies above the horizon is taken
  // for the furthest ground below it.
  _ground(x, y) {
    let up = this.cy - y;
    if (this.q > 0) up = Math.min(up, SKY * this.t / this.q);
    const ahead = up / (this.t - up * this.q);
    return [(x - this.cx) / this.k * (1 + ahead * this.q), ahead];
  }
  // The place on the ground that shows at x, y: the way back from to().
  back(x, y) {
    const p = this._ground(x, y);
    return [this.e + p[0] * this.cos + p[1] * this.sin, this.n - p[0] * this.sin + p[1] * this.cos];
  }
}
module.exports = { STEPS, FOCAL, PITCH, STAND, BEHIND, autoStep, Camera };
