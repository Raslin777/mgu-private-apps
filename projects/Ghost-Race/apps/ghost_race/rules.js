'use strict';
// Made by tools/sync.cjs from the race repo's tools/run.js. Change it there.
// What a run is, and what it is worth. The relay uses this before it posts a run; the race repo's job can use the same
// file. A run is refused when a field is unknown, so nothing else (a location, a VIN) can travel along with it.
//
//   { v: 1, id: 32 hex, driver: 64 hex (the car's secret), car: { model, class: 'stock' | 'tuned' },
//     app: '0.1.0', slope?: percent, spin?: boolean, trace: [[ms, kmh], ...] }
//
// A standing start: the trace begins with the last reading at a standstill, [0, 0]. The clock starts once the car has
// moved one foot, as on a drag strip and in magazine tests. A rolling start: the trace begins at [0, less than 60 mph],
// and only 60-130 mph counts.
// Results are worked out from the trace; the car's own times are not asked for.

const LIMITS = {
  points: 600, durationMs: 60000, gapMs: 500, topKmh: 420,
  windowMs: 500, g: 2.0,             // the hardest pull or braking over half a second
  sixty: 1.6, eighth: 4.8, quarter: 7.5, roll: 2.8,   // seconds; quicker than any road car
};
const MPH = 1.609344;
const KINDS = ['sixty', 'eighth', 'quarter', 'roll'];
const ROLLOUT_M = 0.3048, EIGHTH_M = 201.168, QUARTER_M = 402.336;

class BadRun extends Error {
  constructor(field, why) { super(field + ': ' + why); this.field = field; }
}
const need = (ok, field, why) => { if (!ok) throw new BadRun(field, why); };

function only(o, field, allowed) {
  need(o !== null && typeof o === 'object' && !Array.isArray(o), field, 'must be an object');
  for (const k of Object.keys(o)) need(allowed.includes(k), field, 'has an unknown field');
}
const match = (s, re, field, why) => { need(typeof s === 'string' && re.test(s), field, why); return s; };
const finite = x => typeof x === 'number' && Number.isFinite(x);

function readTrace(raw) {
  need(Array.isArray(raw), 'trace', 'must be a list');
  need(raw.length >= 10 && raw.length <= LIMITS.points, 'trace', 'must have 10 to ' + LIMITS.points + ' readings');
  const trace = raw.map(p => {
    need(Array.isArray(p) && p.length === 2 && finite(p[0]) && finite(p[1]), 'trace', 'readings must be [ms, km/h]');
    return [Math.round(p[0]), Math.round(p[1] * 10) / 10];
  });
  need(trace[0][0] === 0 && trace[0][1] >= 0 && trace[0][1] < 60 * MPH, 'trace', 'must start at a standstill or below 60 mph');
  for (let i = 1; i < trace.length; i++) {
    const dt = trace[i][0] - trace[i - 1][0];
    need(dt > 0, 'trace', 'time must go forward');
    need(dt <= LIMITS.gapMs, 'trace', 'readings are missing');
    need(trace[i][1] > 0, 'trace', 'the car stopped again');
    need(trace[i][1] <= LIMITS.topKmh, 'trace', 'that speed is not possible');
  }
  need(trace[trace.length - 1][0] <= LIMITS.durationMs, 'trace', 'is too long');
  // Over at least half a second: single readings are too coarse to judge.
  for (let i = 0, j = 0; j < trace.length; j++) {
    while (i + 1 < j && trace[j][0] - trace[i + 1][0] >= LIMITS.windowMs) i++;
    const s = (trace[j][0] - trace[i][0]) / 1000;
    if (s * 1000 < LIMITS.windowMs) continue;
    need(Math.abs(trace[j][1] - trace[i][1]) / 3.6 / s <= LIMITS.g * 9.80665, 'trace', 'that acceleration is not possible');
  }
  return trace;
}

const cents = x => Math.round(x * 100) / 100;

/** { sixty, eighth, eighthMph, quarter, quarterMph, roll } in seconds and mph; roll is 60-130 mph. null: not reached. */
function results(trace) {
  const out = { sixty: null, eighth: null, eighthMph: null, quarter: null, quarterMph: null, roll: null };
  const standing = trace[0][1] === 0;
  let far = 0, at60 = null, start = null;
  for (let i = 1; i < trace.length; i++) {
    const t0 = trace[i - 1][0] / 1000, dt = trace[i][0] / 1000 - t0;
    const v0 = trace[i - 1][1] / 3.6, v1 = trace[i][1] / 3.6, a = (v1 - v0) / dt;
    const reach = mph => { const v = mph * MPH / 3.6; return v0 < v && v1 >= v ? t0 + (v - v0) / a : null; };
    const t60 = reach(60), t130 = reach(130);
    if (t60 !== null && at60 === null) at60 = t60;
    if (t130 !== null && out.roll === null) out.roll = cents(t130 - at60);
    if (!standing) continue;
    const step = (v0 + v1) / 2 * dt;
    const pass = m => {                                        // seconds into this step at which it is m from the start
      const rest = m - far;                                    // rest = v0*t + a*t*t/2, solved without dividing by a
      return far <= m && far + step > m ? 2 * rest / (v0 + Math.sqrt(Math.max(0, v0 * v0 + 2 * a * rest))) : null;
    };
    if (start === null) { const t = pass(ROLLOUT_M); if (t !== null) start = t0 + t; }
    for (const [name, m] of [['eighth', EIGHTH_M], ['quarter', QUARTER_M]]) {
      const t = out[name] === null ? pass(ROLLOUT_M + m) : null;
      if (t === null) continue;
      out[name] = cents(t0 + t - start);
      out[name + 'Mph'] = cents((v0 + a * t) * 3.6 / MPH);
    }
    far += step;
  }
  if (standing && at60 !== null) out.sixty = cents(at60 - start);
  return out;
}

// Letters and digits with single spaces, _ or - between. No dot, @, # or slash: GitHub would make a link or a mention.
const NAME = /^(?=.{2,20}$)[A-Za-z0-9À-ÖØ-öø-ÿ]+(?:[ _-][A-Za-z0-9À-ÖØ-öø-ÿ]+)*$/;
const RESERVED = ['admin', 'ghostrace', 'moderator', 'owner', 'relay', 'stock', 'system'];
const PLAIN = { ß: 'ss', æ: 'ae', ø: 'o', ð: 'd', þ: 'th' };

/** What makes two names the same: "Test Driver", "test_driver" and "Tést-Driver" are one name. */
const nameKey = name => name.toLowerCase().replace(/[ßæøðþ]/g, c => PLAIN[c]).normalize('NFKD').replace(/[^a-z0-9]/g, '');

/** { driver, name } of a driver who picks a name; throws BadRun. */
function readName(raw) {
  only(raw, 'request', ['v', 'driver', 'name']);
  need(raw.v === 1, 'v', 'must be 1');
  const name = match(raw.name, NAME, 'name', 'must be 2 to 20 letters or digits');
  need(nameKey(name).length >= 2 && !RESERVED.includes(nameKey(name)), 'name', 'cannot be used');
  return { driver: match(raw.driver, /^[0-9a-f]{64}$/, 'driver', 'must be 64 hex digits'), name };
}

/** The run with its results, cleaned; throws BadRun. `driver` is still the car's secret here: never publish it. */
function readRun(raw) {
  only(raw, 'run', ['v', 'id', 'driver', 'car', 'app', 'slope', 'spin', 'trace']);
  need(raw.v === 1, 'v', 'must be 1');
  only(raw.car, 'car', ['model', 'class']);
  const run = {
    id: match(raw.id, /^[0-9a-f]{32}$/, 'id', 'must be 32 hex digits'),
    driver: match(raw.driver, /^[0-9a-f]{64}$/, 'driver', 'must be 64 hex digits'),
    car: {
      model: match(raw.car.model, /^(?=.{1,24}$)[A-Za-z0-9]+(?:[ -][A-Za-z0-9]+)*$/, 'car.model',
        'must be 1 to 24 letters or digits'),
      class: match(raw.car.class, /^(stock|tuned)$/, 'car.class', 'must be stock or tuned'),
    },
    app: match(raw.app, /^\d{1,3}\.\d{1,3}\.\d{1,3}$/, 'app', 'must be a version'),
  };
  if (raw.slope !== undefined) {
    need(finite(raw.slope) && Math.abs(raw.slope) <= 20, 'slope', 'must be -20 to 20 percent');
    run.slope = Math.round(raw.slope * 10) / 10;
  }
  if (raw.spin !== undefined) { need(typeof raw.spin === 'boolean', 'spin', 'must be true or false'); run.spin = raw.spin; }
  run.trace = readTrace(raw.trace);
  run.result = results(run.trace);
  need(KINDS.some(k => run.result[k] !== null), 'trace', 'did not reach ' + (run.trace[0][1] ? 130 : 60) + ' mph');
  for (const k of KINDS) need(run.result[k] === null || run.result[k] >= LIMITS[k], 'trace', 'that time is not possible');
  return run;
}
module.exports = { LIMITS, KINDS, BadRun, results, nameKey, readName, readRun };
