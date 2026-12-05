'use strict';
/**
 * mode.js - My Cluster: in which driving modes the layout may be on the cluster.
 *
 * The setting "Show in" says where: Comfort only (the default), Comfort and Adaptive, or any
 * mode. The car's mode is the catalog value vehicle.js keeps as drive.mode (signals.js
 * driveModeOf: COMFORT, SPORT, SPORT_PLUS, ECO_PRO, ADAPTIVE, TRACK). A car that has not named
 * its mode is in no mode: the layout stays off the cluster until it has, unless the setting is
 * "any".
 *
 * Node 8: CommonJS, no dependencies.
 */
const WHERE = {
  comfort: ['COMFORT'],
  'comfort-adaptive': ['COMFORT', 'ADAPTIVE'],
};

const NAMES = {
  COMFORT: 'Comfort',
  SPORT: 'Sport',
  SPORT_PLUS: 'Sport Plus',
  ECO_PRO: 'Eco Pro',
  ADAPTIVE: 'Adaptive',
  TRACK: 'Track',
};

/** The mode as the driver reads it. */
function nameOf(mode) {
  return Object.prototype.hasOwnProperty.call(NAMES, mode) ? NAMES[mode] : String(mode || '');
}

/** The setting in words. */
function wordsOf(setting) {
  return setting === 'any'
    ? 'Any driving mode'
    : setting === 'comfort-adaptive'
      ? 'Comfort and Adaptive'
      : 'Comfort only';
}

/**
 * Whether the layout may show. `setting`: the "Show in" setting; `signal`: the store's drive.mode
 * ({ value, valid }) or nothing. Returns { ok, mode (the car's, or ''), why ('' when ok, else
 * 'unknown' or 'mode') }. An unknown setting counts as Comfort only.
 */
function allowed(setting, signal) {
  const mode = signal && signal.valid && typeof signal.value === 'string' ? signal.value : '';
  if (setting === 'any') return { ok: true, mode, why: '' };
  if (!mode) return { ok: false, mode: '', why: 'unknown' };
  const list = Object.prototype.hasOwnProperty.call(WHERE, setting) ? WHERE[setting] : WHERE.comfort;
  return list.indexOf(mode) >= 0 ? { ok: true, mode, why: '' } : { ok: false, mode, why: 'mode' };
}

module.exports = { allowed, nameOf, wordsOf };
