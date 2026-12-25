'use strict';
// Lines on the flat map: how long they are, where along them something lies, and parts of them.
// A line is { pts, at, length }: pts [[east, north], ...], at[i] the metres from its start to pts[i].

function usable(p) { return !!p && Number.isFinite(p[0]) && Number.isFinite(p[1]); }

// Points that are no points are left out. pts stays the list that was given where all of it is good.
function measure(pts) {
  let list = Array.isArray(pts) ? pts : [];
  if (!list.every(usable)) list = list.filter(usable);
  const at = [];
  let far = 0;
  for (let i = 0; i < list.length; i++) {
    if (i) {
      const x = list[i][0] - list[i - 1][0], y = list[i][1] - list[i - 1][1];
      far += Math.sqrt(x * x + y * y);
    }
    at.push(far);
  }
  return { pts: list, at, length: far };
}

// The piece that metre s lies on, by its first point. Where two meet it is the later one.
function pieceAt(line, s) {
  const at = line.at;
  let low = 0, high = at.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (at[mid] <= s) low = mid; else high = mid - 1;
  }
  return Math.max(0, Math.min(low, at.length - 2));
}

// The place on the line nearest to p, between the metres `from` and `to` (without them: on all of it).
// i: the piece it is on. side: 1 where p lies right of the line, seen along it, or on it; -1 left of it.
function nearest(line, p, from, to) {
  const pts = line.pts, at = line.at, end = pts.length - 1;
  const low = from > 0 ? from : 0, high = to < line.length ? to : line.length;
  if (end < 0 || low > high || !usable(p)) return null;
  let best = Infinity, s = 0, k = 0, x = pts[0][0], y = pts[0][1];
  if (!end) best = (x - p[0]) * (x - p[0]) + (y - p[1]) * (y - p[1]);
  for (let i = pieceAt(line, low); i < end && at[i] <= high; i++) {
    const a = pts[i], ux = pts[i + 1][0] - a[0], uy = pts[i + 1][1] - a[1], len = at[i + 1] - at[i];
    const least = at[i] < low ? (low - at[i]) / len : 0, most = at[i + 1] > high ? (high - at[i]) / len : 1;
    let t = len > 0 ? ((p[0] - a[0]) * ux + (p[1] - a[1]) * uy) / (len * len) : 0;
    t = t < least ? least : t > most ? most : t;
    const e = a[0] + ux * t, n = a[1] + uy * t, d = (e - p[0]) * (e - p[0]) + (n - p[1]) * (n - p[1]);
    if (d < best) { best = d; s = at[i] + len * t; k = i; x = e; y = n; }
  }
  if (best === Infinity) return null;
  return { s, apart: Math.sqrt(best), i: k, side: sideOf(line, k, s, p[0] - x, p[1] - y) };
}
// At a corner one piece alone can say the wrong side: there the two that meet count together.
function sideOf(line, i, s, x, y) {
  const at = line.at, d = pieceDir(line, i);
  if (!d) return 1;
  const other = s <= at[i] ? pieceDir(line, i - 1) : s >= at[i + 1] ? pieceDir(line, i + 1) : null;
  const e = d[0] + (other ? other[0] : 0), n = d[1] + (other ? other[1] : 0);
  return x * n - y * e < 0 ? -1 : 1;
}
function pieceDir(line, i) {
  const a = line.pts[i], b = line.pts[i + 1], len = line.at[i + 1] - line.at[i];
  return a && b && len > 0 ? [(b[0] - a[0]) / len, (b[1] - a[1]) / len] : null;
}

// Before the start it is the start, past the end the end. A line without points has none: null.
function pointAt(line, s) {
  const pts = line.pts, end = pts.length - 1;
  if (end < 0) return null;
  if (!(s > 0) || !end) return [pts[0][0], pts[0][1]];
  if (s >= line.length) return [pts[end][0], pts[end][1]];
  const i = pieceAt(line, s), a = pts[i], b = pts[i + 1], len = line.at[i + 1] - line.at[i];
  const t = len > 0 ? (s - line.at[i]) / len : 0;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

// Which way the line runs at metre s. North where it has no length.
function dirAt(line, s) {
  const i = pieceAt(line, s > 0 ? s : 0);
  for (let k = i; k < line.pts.length - 1; k++) { const d = pieceDir(line, k); if (d) return d; }
  for (let k = i - 1; k >= 0; k--) { const d = pieceDir(line, k); if (d) return d; }
  return [0, 1];
}

// The points of the line from metre s0 to metre s1. An empty list where nothing lies between them.
function slice(line, s0, s1) {
  const from = s0 > 0 ? s0 : 0, to = s1 < line.length ? s1 : line.length;
  if (!(to > from)) return [];
  const out = [pointAt(line, from)];
  let far = from;
  for (let i = pieceAt(line, from) + 1; i < line.pts.length && line.at[i] < to; i++) {
    if (line.at[i] > far) { out.push(line.pts[i]); far = line.at[i]; }
  }
  out.push(pointAt(line, to));
  return out;
}

module.exports = { measure, nearest, pointAt, dirAt, slice };
