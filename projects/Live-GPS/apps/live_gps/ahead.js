'use strict';
// Which alerts lie on the driver's way, and how far it is to each.

const BESIDE = 45;          // metres an alert may lie beside a line and still be on it
const ACROSS = 70;          // and one for the other side of the road: 97 % of the motorways in five cities are no wider
const NEAR = 1500;          // metres as the crow flies
const AHEAD = 0.5;          // cosine of the widest angle to the car's direction that is still ahead (60 degrees)
const FAR = 40000;          // metres from the car after which an alert is left out
const SAME = 0.5;           // cosine of the widest angle between the driver's way and that of an alert on it (60 degrees)
// Where an alert does not say which way of travel it is for, the road next to it has to do:
const AGAINST = -0.8;       // cosine between the driver's way and traffic that comes the other way,
const NEARER = 4;           // and how many metres nearer than the driver's way its road has to be to the alert
const PIECES = 24;          // pieces of a line that share a box

function finite(p) { return !!p && Number.isFinite(p[0]) && Number.isFinite(p[1]); }

// The boxes of a line, ACROSS metres wider than it. A route keeps its line for the whole drive, so they are kept.
const kept = new WeakMap();
function boxesOf(line) {
  let boxes = kept.get(line);
  if (boxes) return boxes;
  boxes = [];
  for (let i = 0; i < line.pts.length - 1; i += PIECES) {
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    for (let k = i; k <= i + PIECES && k < line.pts.length; k++) {
      const p = line.pts[k];
      b[0] = Math.min(b[0], p[0] - ACROSS); b[1] = Math.min(b[1], p[1] - ACROSS);
      b[2] = Math.max(b[2], p[0] + ACROSS); b[3] = Math.max(b[3], p[1] + ACROSS);
    }
    boxes.push(b);
  }
  kept.set(line, boxes);
  return boxes;
}

// How far it is along the line, from metre `from` on, to where it first comes past p. -1: it does not.
// Where the car's own place is the nearest one, p lies behind the car. The line may still come back to it later.
// way: the way of travel that the alert at p is for, or null: only where the line goes that way too is p on it.
// flow: which way the traffic runs at p (Roads.flow), or null. The two sides of a divided road lie closer together than
// an alert may lie beside its road: one on the other side is not on this line.
// other: the other way round. Then only an alert for those who come the other way counts, on this road or its other side.
function along(line, from, p, way, flow, other) {
  const pts = line.pts, at = line.at, end = pts.length - 1, boxes = boxesOf(line), reach = other && way ? ACROSS : BESIDE;
  let best = Infinity, s = from;
  for (let b = 0; b < boxes.length; b++) {
    const stop = Math.min(end, (b + 1) * PIECES), box = boxes[b];
    if (at[stop] < from) continue;
    const out = p[0] < box[0] || p[1] < box[1] || p[0] > box[2] || p[1] > box[3];
    for (let i = b * PIECES; i < stop; i++) {
      if (at[i + 1] < from) continue;
      let d = Infinity, t = 0;
      const len = at[i + 1] - at[i];
      if (!out && len > 0) {
        const a = pts[i], x = pts[i + 1][0] - a[0], y = pts[i + 1][1] - a[1], low = Math.max(0, (from - at[i]) / len);
        t = Math.max(low, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / (len * len)));
        const e = a[0] + x * t - p[0], n = a[1] + y * t - p[1];
        d = Math.sqrt(e * e + n * n);
        const runs = way || flow, same = runs ? (x * runs[0] + y * runs[1]) / len : 1;
        const against = way ? same <= -SAME : same < AGAINST && d > flow[2] + NEARER;
        if (other ? !against : way ? same < SAME : against) d = Infinity;
      } else if (!out) continue;
      if (d <= reach) {
        if (d < best) { best = d; s = at[i] + len * t; }
      } else if (best < Infinity) {
        // The line leaves p behind here.
        if (s > from + 0.5) return s - from;
        best = Infinity;
      }
      if (out) break;
    }
  }
  return best < Infinity && s > from + 0.5 ? s - from : -1;
}

function lineOf(o) { const line = o && o.line; return line && line.pts && line.pts.length > 1 ? line : null; }

// The alerts with where they lie: [{ alert, metres, on }]. on: 'route' and 'road' (on the line, ahead of the car; metres
// along it), 'other' (the same, but for those who come the other way: the other side of the driver's road), 'near' (within
// NEAR metres and ahead; without a direction, all round), 'back' (behind the car) or 'far' (the rest; metres as the crow
// flies for these three). First what the car comes to and what is near, then the others, each the nearest first. alert.at2: its place, flat. alert.way: the way of travel it is for, [east, north] of length 1, or
// null. alert.flow: Roads.flow() there, for one that does not say. road: Roads.ahead() or null.
// route: { line, s } or null.
function order(alerts, o) {
  const at = o && o.at;
  if (!Array.isArray(alerts) || !finite(at)) return [];
  const road = lineOf(o.road), route = lineOf(o.route), from = route && o.route.s > 0 ? o.route.s : 0;
  const size = finite(o.dir) ? Math.sqrt(o.dir[0] * o.dir[0] + o.dir[1] * o.dir[1]) : 0, out = [];
  for (let i = 0; i < alerts.length; i++) {
    const alert = alerts[i], p = alert && alert.at2;
    if (!finite(p)) continue;
    const e = p[0] - at[0], n = p[1] - at[1], d = Math.sqrt(e * e + n * n);
    if (d > FAR) continue;
    const way = finite(alert.way) && (alert.way[0] || alert.way[1]) ? alert.way : null, flow = Array.isArray(alert.flow) ? alert.flow : null;
    let metres = route ? along(route, from, p, way, flow) : -1, on = 'route';
    if (metres < 0 && road) { metres = along(road, 0, p, way, flow); on = 'road'; }
    if (metres < 0 && (way || flow)) {
      if (route) metres = along(route, from, p, way, flow, true);
      if (metres < 0 && road) metres = along(road, 0, p, way, flow, true);
      on = 'other';
    }
    if (metres < 0) {
      const front = size ? (e * o.dir[0] + n * o.dir[1]) / size : d;
      const runs = way || flow, against = !!runs && size > 0 && runs[0] * o.dir[0] + runs[1] * o.dir[1] < (way ? -SAME : AGAINST) * size;
      metres = d;
      // Where no line is known yet, the road goes straight on for as far as that is likely.
      const facing = against && !route && !road && d <= NEAR && front > 0 && d * d - front * front <= BESIDE * BESIDE;
      on = facing ? 'other' : d <= NEAR && front >= d * AHEAD && !against ? 'near' : front < 0 ? 'back' : 'far';
    }
    out.push({ alert, metres, on });
  }
  return out.sort((a, b) => aside(a) - aside(b) || a.metres - b.metres || byName(a.alert.id, b.alert.id));
}
function aside(o) { return o.on === 'far' || o.on === 'back' ? 1 : 0; }
// The same order every second also for alerts in one place.
function byName(a, b) { return a < b ? -1 : a > b ? 1 : 0; }

// The one to tell the driver about: the first on the way within `most` metres. Else the first that is near, or on the other
// side of the road within as many metres. Else null.
function next(ordered, most) {
  let second = null;
  for (let i = 0; ordered && i < ordered.length; i++) {
    const o = ordered[i], way = o.on === 'route' || o.on === 'road';
    if (way && !(o.metres > most)) return o;
    if (!second && (o.on === 'near' || o.on === 'other' && !(o.metres > most))) second = o;
  }
  return second;
}

module.exports = { order, next };
