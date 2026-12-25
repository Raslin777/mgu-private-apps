'use strict';
// How every page of the app looks: the colours, and the few shapes that more
// than one page draws. Plain drawing calls of the app kit's canvas.
const C = {
  land: '#0d1319', landFar: '#131b23',         // the ground, near and far
  page: '#0a0e13',                              // behind a page without a map
  panel: '#141c25f0', panelEdge: '#ffffff1f',   // a card over the map
  line: '#ffffff1a',
  text: '#f3f6fa', dim: '#a3afbd', faint: '#6d7a89',
  blue: '#2f8cff', blueDark: '#0c4391', blueSoft: '#2f8cff38',
  good: '#37c871', warn: '#ffc21a', bad: '#ff4d4f',
  dark: '#11161c',
  small: '#26313d', street: '#364453', main: '#4a5c6f', big: '#6b7f95', freeway: '#8ea6c0', casing: '#0a0f14',
};
// What an alert is, by the kinds waze.js sorts them into.
const KIND = {
  police: { bg: '#2f7bff', fg: '#ffffff' },
  accident: { bg: '#e5383b', fg: '#ffffff' },
  hazard: { bg: '#ffc21a', fg: '#15181d' },
  works: { bg: '#ff8a1f', fg: '#15181d' },
  closed: { bg: '#d3222f', fg: '#ffffff' },
  jam: { bg: '#e8622c', fg: '#ffffff' },
  weather: { bg: '#59b6ff', fg: '#10151b' },
  camera: { bg: '#8b6cff', fg: '#ffffff' },
  other: { bg: '#7d8896', fg: '#ffffff' },
};
// A colour between two others.
function mix(from, to, part) {
  let out = '#';
  for (let i = 1; i < 7; i += 2) {
    const a = parseInt(from.slice(i, i + 2), 16), b = parseInt(to.slice(i, i + 2), 16);
    out += ('0' + Math.round(a + (b - a) * part).toString(16)).slice(-2);
  }
  return out;
}
// The kinds once more for the other side of the driver's road: there, but quieter than what lies ahead.
const DULL = {};
Object.keys(KIND).forEach((k) => { DULL[k] = { bg: mix(KIND[k].bg, '#1a232d', 0.52), fg: mix(KIND[k].fg, KIND[k].fg === '#ffffff' ? '#1a232d' : '#000000', 0.18) }; });
// Traffic, by Waze's level: 1 light, 4 standing still, 5 closed.
const JAM = ['#f3d34a', '#f3d34a', '#f7a325', '#ee5f22', '#d3202c', '#7d1020'];

// A text no wider than `width`: what does not fit is cut off with three dots.
function fit(cv, text, size, width, opts) {
  const s = String(text === null || text === undefined ? '' : text), o = Object.assign({ literal: true }, opts);
  if (!s || cv.textWidth(s, size, o) <= width) return s;
  let low = 0, high = s.length;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (cv.textWidth(s.slice(0, mid).replace(/\s+$/, '') + '…', size, o) <= width) low = mid; else high = mid - 1;
  }
  return low ? s.slice(0, low).replace(/\s+$/, '') + '…' : '';
}
// Text as it is, without the kit's translation. opts: font 'label' | 'bold' | 'light' | 'num', align, spacing,
// and width: the most room it may take.
function text(cv, str, x, y, size, colour, opts) {
  const o = Object.assign({ literal: true }, opts), width = o.width;
  delete o.width;
  return cv.text(width ? fit(cv, str, size, width, o) : String(str), x, y, size, colour, o);
}
function panel(cv, x, y, w, h, r) {
  const round = r === undefined ? 18 : r;
  cv.roundRect(x, y, w, h, round, C.panel);
  cv.strokeRoundRect(x, y, w, h, round, 1.5, C.panelEdge);
}
// Something to press: with a finger, or with the iDrive controller. `key` names it from picture to picture and is
// different for everything on a page. opts: main (the page's first choice), on (chosen now), off (cannot be
// pressed), size, r, colour, font.
function button(cv, x, y, w, h, label, run, key, opts) {
  const o = opts || {}, r = o.r === undefined ? Math.min(16, h / 2) : o.r, size = o.size || Math.min(26, h * 0.42);
  const fill = o.off ? '#ffffff0a' : o.main ? C.blue : o.on ? C.blueSoft : '#ffffff17';
  cv.roundRect(x, y, w, h, r, fill);
  if (!o.main) cv.strokeRoundRect(x, y, w, h, r, 1.5, o.on && !o.off ? C.blue : '#ffffff24');
  if (label) text(cv, label, x + w / 2, y + h / 2 + size * 0.36, size, o.off ? C.faint : o.colour || C.text, { align: 'center', font: o.font || 'bold', width: w - 12 });
  if (!o.off && run) cv.target(x, y, w, h, run, key, r);
}
module.exports = { C, KIND, DULL, mix, JAM, fit, text, panel, button };
