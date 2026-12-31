'use strict';

// Tire pressures and temperatures, from BMW's tire service. Read only.
// The scaling follows the Redline app of the iDrive 7 App Kit (tyres.js, MIT):
// a pressure is a tenth of the raw number in the car's own unit, a temperature
// the raw number less 40. The unit is told from the car, or else from the value.
const CORNERS = ['FL', 'FR', 'RL', 'RR'];
const FIELD = { FL: 'FLH', FR: 'FRH', RL: 'RLH', RR: 'RRH' };
const PRESSURE = { 1: 'BAR', 2: 'KPA', 3: 'PSI' }, DEGREES = { 1: 'C', 2: 'F' };
const TO_BAR = { BAR: 1, KPA: 0.01, PSI: 1 / 14.5038 };
const STALE_MS = 10 * 60 * 1000; // parked cars send them rarely
const isNum = (v) => typeof v === 'number' && isFinite(v);
const unit = (map, v) => map[v] || (Object.keys(map).some((k) => map[k] === v) ? v : null);

class Tires {
  constructor(now) {
    this.now = now || Date.now;
    this.units = { pressure: null, degrees: null, psi: false };
    this.held = {};
  }

  pressure(raw) {
    if (!isNum(raw) || raw >= 65532) return null;
    const v = raw * 0.1, k = TO_BAR[this.units.pressure];
    let bar = null;
    if (k) bar = v * k;
    else if (v >= 0.5 && v <= 6) bar = v;
    else if (v >= 7 && v < 60) { this.units.psi = true; bar = v / 14.5038; }
    else if (v >= 60 && v <= 600) bar = v / 100;
    return bar !== null && bar >= 0.5 && bar <= 6 ? bar : null;
  }

  temperature(raw) {
    if (!isNum(raw) || raw === 65535) return null;
    const v = raw - 40, f = this.units.degrees ? this.units.degrees === 'F' : this.units.psi;
    const c = f ? ((v - 32) * 5) / 9 : v;
    return c >= -40 && c <= 150 ? c : null;
  }

  _take(kind, prefix, v, read) {
    if (!v || typeof v !== 'object') return;
    CORNERS.forEach((c) => {
      const x = read.call(this, v[prefix + FIELD[c]]);
      if (x !== null) this.held[kind + c] = { v: x, at: this.now() };
    });
  }

  handlers() {
    return {
      statusTyrePressure: (v) => this._take('p', 'actualValuePressureTyre', v, this.pressure),
      statusTargetTyrePressure: (v) => this._take('target', 'targetPressureTyre', v, this.pressure),
      statusTyreTemperature: (v) => this._take('t', 'actualValueTemperatureTyre', v, this.temperature),
    };
  }

  setUnits(v) {
    if (!v || typeof v !== 'object') return;
    this.units.pressure = unit(PRESSURE, v.unitOfMeasurementAirPressure);
    this.units.degrees = unit(DEGREES, v.unitOfMeasurementTemperature);
  }

  // { p, t, target } per corner in bar and C, or null without a recent pressure.
  value() {
    const now = this.now(), out = { p: {}, t: {}, target: {} };
    let any = false;
    ['p', 't', 'target'].forEach((k) => CORNERS.forEach((c) => {
      const e = this.held[k + c];
      out[k][c] = e && Math.abs(now - e.at) < STALE_MS ? e.v : null;
      if (k === 'p' && out[k][c] !== null) any = true;
    }));
    return any ? out : null;
  }
}

// 0 as it should be, 1 worth a look, 2 low. The bands are the app kit's.
function tone(p, target) {
  if (!isNum(p) || !isNum(target) || target <= 0) return 0;
  const r = p / target;
  return r < 0.85 ? 2 : r < 0.93 || r > 1.15 ? 1 : 0;
}

module.exports = { Tires, tone, CORNERS };
