'use strict';
// A race: the car's own run as the speed readings come in, against a rival's. Times are worked out by rules.js from the
// readings alone, so the slip on the screen is what the leaderboard will say.
const { results } = require('./rules');

const MPH = 1.609344, FOOT = 0.3048, EIGHTH = 201.168, QUARTER = 402.336;
const STILL_KMH = 0.5, STILL_MS = 1000;       // standing: this slow for this long
const HOLD_MS = 300, LOST_MS = 1000;          // no reading: the speed has not changed; after the second one it is unknown
const LIFT_KMH = 5, CREEP_KMH = 5;
const MOST_MS = 59500, MOST_POINTS = 590, LEAST_GAP_MS = 45;
const COURSES = { sixty: { roll: false }, eighth: { roll: false }, quarter: { roll: false }, roll: { roll: true } };

// Readings as a drive one can ask: how far at a time, and when at a distance. Time zero is where the clock starts: a foot
// after the start, or at 60 mph of a rolling run.
class Drive {
  constructor(trace, rolling) {
    this.t = []; this.v = []; this.d = [];
    let far = 0;
    trace.forEach((p, i) => {
      const v = p[1] / 3.6;
      if (i) far += (v + this.v[i - 1]) / 2 * (p[0] / 1000 - this.t[i - 1]);
      this.t.push(p[0] / 1000); this.v.push(v); this.d.push(far);
    });
    this.zero = 0; this.from = 0;
    if (rolling) this.zero = this.whenAt(60 * MPH / 3.6); else { const z = this.whenFar(FOOT); this.zero = z === null ? 0 : z; }
    if (this.zero === null) { this.zero = 0; this.none = true; } else this.from = rolling ? this.farRaw(this.zero) : FOOT;
  }
  add(ms, kmh) {
    const n = this.t.length, v = kmh / 3.6, t = ms / 1000;
    this.d.push(this.d[n - 1] + (v + this.v[n - 1]) / 2 * (t - this.t[n - 1]));
    this.t.push(t); this.v.push(v);
  }
  _part(list, x) { let a = 0, b = list.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (list[m] <= x) a = m; else b = m; } return a; }
  farRaw(t) {
    const n = this.t.length;
    if (t <= this.t[0]) return 0;
    if (t >= this.t[n - 1]) return this.d[n - 1] + this.v[n - 1] * (t - this.t[n - 1]);      // it drives on as it was
    const i = this._part(this.t, t), dt = t - this.t[i], a = (this.v[i + 1] - this.v[i]) / (this.t[i + 1] - this.t[i]);
    return this.d[i] + this.v[i] * dt + a * dt * dt / 2;
  }
  whenFar(m) {
    const n = this.t.length;
    if (!(m <= this.d[n - 1])) return null;
    if (m <= 0) return this.t[0];
    let i = this._part(this.d, m);
    while (i < n - 2 && this.d[i + 1] < m) i++;
    const a = (this.v[i + 1] - this.v[i]) / (this.t[i + 1] - this.t[i]), rest = m - this.d[i];
    const under = this.v[i] + Math.sqrt(Math.max(0, this.v[i] * this.v[i] + 2 * a * rest));
    return this.t[i] + (under > 0 ? 2 * rest / under : 0);
  }
  whenAt(v) {
    for (let i = 1; i < this.t.length; i++) if (this.v[i - 1] < v && this.v[i] >= v) return this.t[i - 1] + (v - this.v[i - 1]) / (this.v[i] - this.v[i - 1]) * (this.t[i] - this.t[i - 1]);
    return null;
  }
  // By the clock: seconds since it started, metres since it started.
  far(s) { return Math.max(0, this.farRaw(this.zero + s) - this.from); }
  when(m) {
    const n = this.t.length, far = m + this.from, t = this.whenFar(far);
    return (t !== null ? t : this.t[n - 1] + (far - this.d[n - 1]) / Math.max(1, this.v[n - 1])) - this.zero;   // past its end it drives on as it was
  }
  speed(s) {
    const t = this.zero + s, n = this.t.length;
    if (t <= this.t[0]) return this.v[0] * 3.6;
    if (t >= this.t[n - 1]) return this.v[n - 1] * 3.6;
    const i = this._part(this.t, t);
    return (this.v[i] + (this.v[i + 1] - this.v[i]) * (t - this.t[i]) / (this.t[i + 1] - this.t[i])) * 3.6;
  }
}

// States: 'drive' (the car moves, or its speed is not known), 'staged' (it stands and is ready), 'lights' (the lights
// count down), 'run', 'done' (the slip shows until the car stands again and another race is asked for).
class Race {
  constructor(course, opts) {
    const o = opts || {};
    this.onDone = o.onDone || (() => {});
    this.random = o.random || Math.random;
    this.setCourse(course || 'quarter');
  }
  setCourse(course) { if (!COURSES[course]) throw new Error('no such race'); this.course = course; this.rolling = COURSES[course].roll; this.reset(); }
  // rival: { trace } or null, to race the clock alone.
  setRival(rival) {
    this.rival = rival || null;
    this.ghost = null;
    if (rival) { const g = new Drive(rival.trace, this.rolling); if (!g.none) this.ghost = g; }
  }
  reset() {
    this.state = 'drive'; this.stillAt = null; this.trace = null; this.mine = null; this.slip = null; this.lights = null; this.reaction = null; this.early = false; this.why = null; this.top = 0;
    if (this.rival) this.setRival(this.rival);
  }

  // The lights: three ambers half a second apart, then green after a wait nobody can learn.
  start(now) {
    if (this.state !== 'staged' || this.rolling) return false;
    this.state = 'lights';
    const first = now + 1000 + Math.round(this.random() * 1500);
    this.lights = { first, green: first + 1500 };
    this.reaction = null; this.early = false; this.slip = null; this.why = null;
    return true;
  }
  // What the lights show: 0 to 3 ambers, 4 green; -1 for a start before green.
  light(now) { const l = this.lights; return !l ? 0 : this.early ? -1 : now >= l.green ? 4 : now < l.first ? 0 : Math.min(3, 1 + Math.floor((now - l.first) / 500)); }

  feed(t, kmh) {
    if (typeof kmh !== 'number' || !isFinite(kmh) || kmh < 0) return;
    const last = this.last;
    if (last && t <= last.t) return;
    this.last = { t, v: kmh };
    if (this.state === 'run') { this._step(t, kmh); return; }
    if (this.rolling) { this._roll(last, t, kmh); return; }
    if (kmh < STILL_KMH) { if (this.stillAt === null) this.stillAt = t; this._stand(t); return; }
    const stood = this.state === 'staged' || this.state === 'lights';
    this.stillAt = null;
    if (stood && last) this._launch(last, t, kmh); else if (this.state !== 'done') this.state = 'drive';
  }
  // Between readings, some twenty times a second: a car that stands, or whose speed stays the same, sends none.
  idle(now) {
    const last = this.last;
    if (!last || now <= last.t) return;
    if (this.state === 'run') {
      const quiet = now - this.heard;
      if (quiet > LOST_MS) this._end('The speed signal was lost'); else if (now - last.t >= HOLD_MS) { const heard = this.heard; this.feed(now, last.v); this.heard = heard; }
      return;
    }
    if (last.v < STILL_KMH && !this.rolling) { if (this.stillAt === null) this.stillAt = last.t; this.last = { t: now, v: last.v }; this._stand(now); }
  }
  _stand(t) { if (this.state === 'drive' && t - this.stillAt >= STILL_MS) this.state = 'staged'; }
  again() { if (this.state === 'done') { this.reset(); } }

  _launch(p, t, kmh) {
    this.t0 = p.t;                                         // the last moment it was known to stand
    if (this.lights) { this.early = p.t < this.lights.green; this.reaction = (p.t - this.lights.green) / 1000; }
    this._begin([[0, 0]], t, kmh);
  }
  _roll(p, t, kmh) {
    const v60 = 60 * MPH;
    if (this.state === 'done') return;
    this.state = 'drive';
    if (!p || p.v >= v60 || kmh < v60 || t - p.t > 500) return;
    this.t0 = p.t;
    this._begin([[0, Math.round(p.v * 10) / 10]], t, kmh);
  }
  _begin(trace, t, kmh) {
    this.state = 'run'; this.trace = trace; this.top = 0; this.slip = null; this.why = null;
    this.mine = new Drive(trace.concat([[t - this.t0, kmh]]), false);
    this.mine.zero = null;
    this._note(t, kmh);
  }
  _note(t, kmh) {
    this.heard = t; this.top = Math.max(this.top, kmh);
    this.trace.push([Math.round(t - this.t0), Math.round(kmh * 10) / 10]);
    const m = this.mine;
    if (m.zero === null) {
      const z = this.rolling ? m.whenAt(60 * MPH / 3.6) : m.whenFar(FOOT);
      if (z !== null) { m.zero = z; m.from = this.rolling ? m.farRaw(z) : FOOT; }
    }
  }
  _step(t, kmh) {
    const ms = t - this.t0, last = this.trace[this.trace.length - 1];
    if (kmh < STILL_KMH) { if (this.top < CREEP_KMH) { this.reset(); this.last = { t, v: kmh }; this.stillAt = t; } else this._end('The car stopped'); return; }
    if (ms - last[0] < LEAST_GAP_MS) { this.heard = t; this.top = Math.max(this.top, kmh); return; }
    this.mine.add(ms, kmh);
    this._note(t, kmh);
    if (this.trace.length > MOST_POINTS) this.trace = this.trace.filter((p, i) => i === 0 || i % 2 === 1 || i === this.trace.length - 1);
    if (kmh < this.top - LIFT_KMH || ms > MOST_MS) { this._end(null); return; }
    const m = this.mine;
    const over = this.course === 'roll' ? kmh >= 130 * MPH : m.zero !== null && m.d[m.d.length - 1] - m.from >= QUARTER && (kmh >= 130 * MPH || ms > 30000);
    if (over) this._end(null);
  }
  _end(why) {
    let n = 0;
    this.trace.forEach((p, i) => { if (p[1] >= this.trace[n][1]) n = i; });
    const trace = this.trace.slice(0, n + 1), r = trace.length > 1 ? results(trace) : null;
    this.state = 'done'; this.lights = null; this.stillAt = null;
    const any = r && ['sixty', 'eighth', 'quarter', 'roll'].some(k => r[k] !== null);
    if (!any) { this.why = why || (this.rolling ? 'The run ended before 130 mph' : 'The run ended before 60 mph'); this.slip = null; return; }
    this.trace = trace;
    this.slip = { result: r, trace, reaction: this.reaction, early: this.early, top: this.top, note: why };
    this.onDone(this.slip);
  }

  // Both cars now: seconds on the clock, metres from the start, speeds, and the gap: metres and seconds the driver is
  // ahead (behind: below zero).
  view(now) {
    const m = this.mine, g = this.ghost, out = { state: this.state, s: 0, mine: 0, kmh: this.last ? this.last.v : null, ghost: 0, ghostKmh: 0, metres: 0, seconds: null, p: 0, q: null };
    if (!m || m.zero === null || (this.state !== 'run' && this.state !== 'done')) return out;
    const end = this.trace[this.trace.length - 1][0] / 1000;
    out.s = Math.max(0, (this.state === 'run' ? (now - this.t0) / 1000 : end) - m.zero);
    out.mine = m.far(out.s);
    // How much of the race is done (p: the driver, q: the rival, 0 to 1): the way there, or the speed there.
    const far = this.course === 'quarter' ? QUARTER : this.course === 'eighth' ? EIGHTH : 0, low = this.rolling ? 60 * MPH : 0, high = (this.rolling ? 130 : 60) * MPH;
    const part = (d, v) => Math.max(0, Math.min(1, far ? d / far : (v - low) / (high - low)));
    const top = this.state === 'run' && this.last ? Math.max(this.top, this.last.v) : this.top;
    out.p = part(out.mine, top);
    if (!g) return out;
    out.ghost = g.far(out.s); out.ghostKmh = g.speed(out.s); out.metres = out.mine - out.ghost;
    out.q = part(out.ghost, out.ghostKmh);
    if (far) {
      const back = Math.min(out.mine, out.ghost, far);
      if (back > 1) out.seconds = g.when(back) - m.when(back);
    } else {
      // A race to a speed: who was at this speed first.
      const back = Math.min(top, out.ghostKmh, high), a = m.whenAt(back / 3.6), b = g.whenAt(back / 3.6);
      if (back > low + 3 && a !== null && b !== null) out.seconds = (b - g.zero) - (a - m.zero);
    }
    return out;
  }
}

// Who was ahead at each mark: [{ kind, mine, theirs, won }], for the marks both have.
function compare(mine, theirs) {
  return ['sixty', 'eighth', 'quarter', 'roll'].map((k) => {
    const a = mine ? mine[k] : null, b = theirs ? theirs[k] : null, both = typeof a === 'number' && typeof b === 'number';
    return { kind: k, mine: typeof a === 'number' ? a : null, theirs: typeof b === 'number' ? b : null, by: both ? Math.round((b - a) * 100) / 100 : null };
  });
}
module.exports = { Race, Drive, compare, COURSES, EIGHTH, QUARTER };
