'use strict';

// Read-only decoders for Crystal Deck's road readouts. The payload shapes are
// the ones Road Sight 0.9.8 reads (scene.js there): the front camera's sign
// list, and the navigation's next junction. Neither has been seen from this
// app on a car, so anything unexpected yields null and the sign stays off.
const SPEED_LIMIT = 5;
const UNIT = { 1: 'km/h', 2: 'mph', KM_H: 'km/h', MPH: 'mph' };
const DISTANCE = { 1: 'km', 2: 'mi', 3: 'mi', 4: 'm', 5: 'yd', 6: 'ft', KM: 'km', MILE_UK: 'mi', MILE_US: 'mi', METER: 'm', YARD: 'yd', FEET: 'ft' };

// A field may arrive bare or wrapped once or twice.
function holder(v, key, depth) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  if (v[key] !== undefined) return v;
  if ((depth || 0) >= 2) return null;
  const keys = Object.keys(v);
  for (let i = 0; i < keys.length; i++) {
    const found = holder(v[keys[i]], key, (depth || 0) + 1);
    if (found) return found;
  }
  return null;
}

function limitOf(value) {
  const v = holder(value, 'trafficSign');
  if (!v || !Array.isArray(v.trafficSign)) return null;
  const head = v.trafficSignRecognition || {};
  const unit = UNIT[head.speedLimitUnit];
  const count = Number.isInteger(head.numberSigns) ? head.numberSigns : v.trafficSign.length;
  let best = null;
  v.trafficSign.slice(0, Math.min(count, 12)).forEach((s) => {
    if (!s || (s.type !== SPEED_LIMIT && s.type !== 'SPEED_LIMIT')) return;
    const n = Number(s.value);
    if (!(n > 0 && n <= 200)) return;
    const x = s.location && Number(s.location.x);
    const near = isFinite(x) && x > 0 ? x : 999;
    if (!best || near < best.near) best = { value: Math.round(n), near: near };
  });
  return best && unit ? { value: best.value, unit: unit } : null;
}

// The sign that lifts a limit. There is then no figure to show.
function limitEnds(value) {
  const v = holder(value, 'trafficSign');
  return !!v && Array.isArray(v.trafficSign) &&
    v.trafficSign.some((s) => s && /SPEED_LIMIT.*WITHDRAWAL|WITHDRAWAL.*SPEED_LIMIT/.test(String(s.type)));
}

function wording(value) {
  const d = holder(value, 'elements');
  if (!d || !Array.isArray(d.elements)) return '';
  return d.elements.map((e) => (e && typeof e.text === 'string' ? e.text : '')).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

function junctionOf(value) {
  const j = holder(value, 'intersection');
  if (!j) return null;
  const name = wording(j.intersection).slice(0, 40);
  const far = j.distance && typeof j.distance === 'object' ? j.distance : null;
  const shown = far && typeof far.distance === 'string' ? far.distance.trim() : '';
  const unit = far ? DISTANCE[far.unit] || '' : '';
  return name || shown ? { name: name, dist: shown ? shown + (unit ? ' ' + unit : '') : '' } : null;
}

// The arrow comes from the lane row: the direction of the lanes to take.
function turnOf(value) {
  const v = holder(value, 'rows');
  const row = v && Array.isArray(v.rows) && v.rows[0];
  if (!row || !Array.isArray(row.lanes)) return null;
  const take = [];
  row.lanes.forEach((l) => { if (l) take.push(l.directionToFollow, l.directionsToFollow); });
  const all = take.reduce((a, b) => a.concat(b), []).map(String).join(' ');
  if (/\b(2|3|4|9)\b|LEFT/.test(all)) return 'left';
  if (/\b(5|6|7|8)\b|RIGHT/.test(all)) return 'right';
  return /\b1\b|STRAIGHT/.test(all) ? 'straight' : null;
}

function guidingOf(value) {
  const v = value && typeof value === 'object' && value.value !== undefined ? value.value : value;
  return v === 2 || v === 'ACTIVE';
}

// CarPlay, Android Auto or another phone guides, not BMW (0: none of them).
function phoneGuides(value) {
  const v = value && typeof value === 'object' && value.value !== undefined ? value.value : value;
  return typeof v === 'number' ? v > 0 : typeof v === 'string' ? v !== 'NONE' && v !== '' : false;
}

module.exports = { phoneGuides, limitOf, limitEnds, junctionOf, turnOf, guidingOf, wording };
