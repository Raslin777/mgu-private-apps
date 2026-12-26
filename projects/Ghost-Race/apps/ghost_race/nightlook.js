'use strict';
// The shapes that only race nights have: the crown, a badge, a match of the bracket, the code for a phone.
const { C, text, panel } = require('./look');
const { sec, gap } = require('./words');

const GOLD = '#ffcb45', DULL = '#6b5a2a', YOU = '#7fbcff';
const bold = (cv, s, x, y, size, colour, o) => text(cv, s, x, y, size, colour || C.text, Object.assign({ font: 'bold' }, o));

// The canvas has no triangle: four corners, one of them halfway along a side.
const spike = (cv, a, b, c, colour) => cv.quad([a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], b, c], colour);
// x, y: the middle of its foot; w wide.
function crown(cv, x, y, w, colour) {
  const c = colour || GOLD, h = w * 0.72, l = x - w / 2, r = x + w / 2, t = y - h, b = y - h * 0.24;
  spike(cv, [l, t + h * 0.12], [l + w * 0.06, b], [l + w * 0.5, b], c);
  spike(cv, [x, t - h * 0.06], [l + w * 0.2, b], [r - w * 0.2, b], c);
  spike(cv, [r, t + h * 0.12], [r - w * 0.06, b], [r - w * 0.5, b], c);
  cv.fillRect(l + w * 0.06, b - 1, w * 0.88, h * 0.25, c);
  [[l, t + h * 0.1], [x, t - h * 0.1], [r, t + h * 0.1]].forEach(p => cv.circle(p[0], p[1], w * 0.06, c));
}
// right: x is its right end. Returns how wide it is.
function badge(cv, x, y, label, colour, right) {
  const w = Math.ceil(cv.textWidth(label, 19, { font: 'bold', literal: true })) + 26, l = right ? x - w : x;
  cv.roundRect(l, y, w, 32, 16, colour + '30');
  cv.strokeRoundRect(l, y, w, 32, 16, 1.5, colour);
  bold(cv, label, l + w / 2, y + 23, 19, colour, { align: 'center' });
  return w;
}
// What a side of a match shows as its time: in a night for the closest prediction how far off it was.
const shown = (s, near) => (s.s === null ? '' : near && s.call !== null ? gap(s.s - s.call).replace(/^(\+|-)?/, q => (s.s - s.call > 0.004 ? '+' : q === '-' ? '-' : '')) : sec(s.s));
// sides: two of the relay's, or { wait: what to say } where nobody is known yet. o: near, open.
function match(cv, x, y, w, h, sides, o) {
  const mine = sides.some(s => s && s.you), big = Math.min(25, h * 0.27);
  panel(cv, x, y, w, h, 14);
  if (mine) { cv.roundRect(x, y, w, h, 14, '#2f8cff20'); cv.strokeRoundRect(x, y, w, h, 14, 2.5, o.open ? C.warn : C.blue); }
  cv.fillRect(x + 12, y + h / 2, w - 24, 1, C.line);
  sides.forEach((s, i) => {
    const mid = y + (i + 0.5) * h / 2, base = mid + big * 0.36;
    if (!s || s.wait) { text(cv, s ? s.wait : 'nobody', x + 50, base, big - 2, C.faint, { width: w - 70 }); return; }
    const lost = !o.open && !s.won, time = shown(s, o.near), wide = time ? cv.textWidth(time, big + 2, { font: 'bold', literal: true }) : 90;
    if (s.stock) cv.circle(x + 26, mid, 6, C.dim); else if (s.seed) text(cv, String(s.seed), x + 26, base - 1, 22, C.faint, { align: 'center' });
    text(cv, s.name + (s.you ? ' (you)' : ''), x + 50, base, big, lost ? C.faint : s.you ? YOU : C.text, { font: lost ? 'label' : 'bold', width: w - 50 - wide - 32 });
    if (time) bold(cv, time, x + w - 18, base + 1, big + 2, lost ? C.faint : s.won ? C.good : C.text, { align: 'right' });
    else text(cv, s.gone ? 'left' : 'no run', x + w - 18, base, 21, C.faint, { align: 'right' });
  });
}

// The code a phone scans. It is worked out once for a text; dark squares side by side are one stroke.
let last = null;
function strokes(address) {
  if (last && last.address === address) return last;
  const { QrCode } = require('./qrcodegen'), q = QrCode.encodeText(address, QrCode.Ecc.MEDIUM), list = [];
  for (let r = 0; r < q.size; r++) for (let c = 0; c < q.size; c++) { if (!q.getModule(c, r)) continue; const from = c; while (c + 1 < q.size && q.getModule(c + 1, r)) c++; list.push([from, r, c + 1 - from]); }
  last = { address, size: q.size, list };
  return last;
}
function qr(cv, x, y, size, address) {
  const q = strokes(address), s = Math.floor(size / (q.size + 6)), o = Math.round((size - s * q.size) / 2);
  cv.roundRect(x, y, size, size, 14, '#ffffff');
  q.list.forEach(l => cv.fillRect(x + o + l[0] * s, y + o + l[1] * s, l[2] * s, s, '#000000'));
}
module.exports = { GOLD, DULL, YOU, bold, crown, badge, match, shown, qr };
