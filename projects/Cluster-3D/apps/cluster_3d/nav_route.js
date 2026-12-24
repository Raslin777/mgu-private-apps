'use strict';
// The guided way ahead, from the head unit's map service. After Road Sight 0.9.8
// (ahead.js and mapask.js).
//
// The service sends the road the car is expected to take as a chain of map links
// (MapData, field mpp, some three kilometres). The shape of a link has to be asked
// for: getDataAttributesForLinks, attribute 7. That call reads the navigation's
// map. It changes nothing and goes to the head unit's own program. The service's
// other method, configureMpp, is never called.
//
// Seen on a car: the chain, and answered questions. Not seen yet: the points
// themselves, and that the chain follows a route BMW guides. Where nothing usable
// comes, there is no blue line and the map works without it.
const SHAPE = 7;
const LINKS = 24;            // links of the chain looked at
const PER_ASK = 4;
const GAP_MS = 1500;         // at most one question in this time
const CALL_MS = 4000;
const RETRY_MS = 30000;      // a link that brought nothing is asked about again after this
const REST_MS = 60000;       // after three questions in a row without an answer
const KEEP = 120;            // links remembered
const JOIN = 80;             // metres two links may be apart and still count as joined

const list = (v) => (Array.isArray(v) ? v : []);
const num = (v) => (typeof v === 'number' && isFinite(v) ? v : null);
const hop = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
// The object that holds a member, wherever the binding wrapped it.
function holding(v, key, depth) {
  if (!v || typeof v !== 'object' || (depth || 0) > 3) return null;
  if (!Array.isArray(v) && v[key] !== undefined) return v;
  const keys = Object.keys(v);
  for (let i = 0; i < keys.length && i < 8; i++) {
    const found = holding(v[keys[i]], key, (depth || 0) + 1);
    if (found) return found;
  }
  return null;
}
// The links the car is expected to take, the current one first.
function pathOf(value) {
  const v = holding(value, 'mainPathLinks');
  return v ? list(v.mainPathLinks).filter((l) => l && typeof l === 'object' && l.linkDescriptor).slice(0, LINKS) : [];
}
// A link's name inside this app. Never shown.
function idOf(descriptor) {
  const d = descriptor && typeof descriptor === 'object' ? descriptor : {}, t = d.tileDescriptor || {};
  return [t.productId, t.tileId, t.updateRegionId, d.linkId].join('/');
}
// The map of attribute number to values may arrive as an object, a Map or a list of pairs.
function pairs(map) {
  if (!map || typeof map !== 'object') return [];
  if (!Array.isArray(map) && typeof map.forEach === 'function' && typeof map.get === 'function') {
    const out = [];
    map.forEach((v, k) => out.push([k, v]));
    return out;
  }
  if (Array.isArray(map)) return map.map((e) => (Array.isArray(e) ? e : e && typeof e === 'object' ? [e.key !== undefined ? e.key : e.first, e.value !== undefined ? e.value : e.second] : []));
  return Object.keys(map).map((k) => [k, map[k]]);
}
// One link's shape as [longitude, latitude], or null.
function shapeOf(entry) {
  let best = null;
  pairs(entry && entry.attributeMap).forEach((p) => {
    if (Number(p[0]) !== SHAPE) return;
    list(Array.isArray(p[1]) ? p[1] : [p[1]]).forEach((a) => {
      const v = a && typeof a === 'object' ? a.value : null;
      const points = list(Array.isArray(v) ? v : v && v.coordinateListValue)
        .filter((q) => q && q.coordinatesValid !== false && num(q.latitude) !== null && num(q.longitude) !== null && Math.abs(q.latitude) <= 90 && Math.abs(q.longitude) <= 180 && (q.latitude || q.longitude))
        .map((q) => [q.longitude, q.latitude]);
      if (points.length > 1 && (!best || points.length > best.length)) best = points;
    });
  });
  return best;
}
// The links put end to end in driving order. Each is turned round where that joins
// it to its neighbour. Ends at the first link without a shape or without a join.
function lineOf(links) {
  const out = [];
  for (let i = 0; i < links.length; i++) {
    const pts = links[i].pts;
    if (!pts || pts.length < 2) break;
    let use = pts;
    if (!i) {
      const next = links[1] && links[1].pts;
      const near = (q) => Math.min(hop(q, next[0]), hop(q, next[next.length - 1]));
      if (next ? near(pts[0]) < near(pts[pts.length - 1]) : !links[0].forward) use = pts.slice().reverse();
    } else {
      const end = out[out.length - 1];
      if (hop(pts[pts.length - 1], end) < hop(pts[0], end)) use = pts.slice().reverse();
      if (hop(use[0], end) > JOIN) break;
    }
    use.forEach((p) => { if (!out.length || hop(out[out.length - 1], p) > 0.5) out.push(p); });
  }
  return out.length > 1 ? out : null;
}

class NavRoute {
  // ask(question, timeout): a promise of the answer, or null while the service is not there.
  constructor(o) {
    this.ask = o.ask;
    this.now = o.now || Date.now;
    this.path = [];
    this.shapes = new Map(); // link name -> { pts, tried, used }
    this.busy = false;
    this.last = -1e9;
    this.fails = 0;
    this.version = 0;        // changes when the line may have changed
    this.answered = 0;
    this.stopped = false;
  }

  // Every value of MapData.mpp.
  note(value) {
    const path = pathOf(value), key = (p) => p.map((l) => idOf(l.linkDescriptor)).join('|');
    if (key(path) !== key(this.path)) this.version++;
    this.path = path;
  }

  tick() {
    const now = this.now();
    if (this.stopped || this.busy || !this.path.length || now - this.last < (this.fails >= 3 ? REST_MS : GAP_MS)) return false;
    const links = this.path.filter((l) => {
      const e = this.shapes.get(idOf(l.linkDescriptor));
      return !e || (!e.pts && now - e.tried >= RETRY_MS);
    }).slice(0, PER_ASK);
    if (!links.length) return false;
    const pending = this.ask({
      linkFilter: links.map((l) => ({ linkDescriptor: l.linkDescriptor, hasRange: false, range: { start: 0, end: 0 }, isPositiveDirection: l.isPositiveDirection === true })),
      attributeFilter: [{ attributeId: SHAPE, liveLayerProductIds: [] }],
    }, CALL_MS);
    if (!pending) return false;
    this.busy = true;
    this.last = now;
    pending.then((answer) => {
      this.busy = false;
      if (this.stopped) return;
      this.fails = 0;
      this.answered++;
      const holder = holding(answer, 'linksAttributes'), entries = list(holder && holder.linksAttributes);
      const wanted = links.map((l) => idOf(l.linkDescriptor));
      const named = entries.map((e) => (e && e.linkDescriptor ? idOf(e.linkDescriptor) : ''));
      const byName = named.some((id) => wanted.indexOf(id) >= 0), at = this.now();
      wanted.forEach((id, i) => {
        const pts = shapeOf(entries[byName ? named.indexOf(id) : i]);
        this.shapes.set(id, { pts: pts, tried: at, used: at });
        if (pts) this.version++;
      });
      if (this.shapes.size > KEEP) {
        const on = this.path.map((l) => idOf(l.linkDescriptor));
        Array.from(this.shapes.keys()).filter((id) => on.indexOf(id) < 0).slice(0, this.shapes.size - KEEP).forEach((id) => this.shapes.delete(id));
      }
    }, () => {
      this.busy = false;
      this.fails++;
    });
    return true;
  }

  // The way ahead in metres. local([lon, lat]) lays a place out flat.
  line(local) {
    return lineOf(this.path.map((l) => {
      const e = this.shapes.get(idOf(l.linkDescriptor));
      return { pts: e && e.pts ? e.pts.map(local) : null, forward: l.isPositiveDirection === true };
    }));
  }

  stop() { this.stopped = true; }
}
module.exports = { NavRoute, pathOf, shapeOf, lineOf, SHAPE, GAP_MS, RETRY_MS };
