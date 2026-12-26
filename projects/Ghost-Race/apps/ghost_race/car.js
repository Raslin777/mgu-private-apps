'use strict';
// A car from above that drives to the right; its nose is at x, its middle at y, and it is w long.
function drawCar(cv, x, y, w, colour) {
  const h = w * 0.44, l = x - w, t = y - h / 2, glass = '#0b1118';
  [[0.13], [0.68]].forEach((p) => { cv.roundRect(l + w * p[0], t - h * 0.07, w * 0.19, h * 1.14, w * 0.03, '#05080b'); });
  cv.roundRect(l, t, w, h, h * 0.36, colour);
  cv.roundRect(l + w * 0.2, t + h * 0.12, w * 0.48, h * 0.76, h * 0.2, glass);
  cv.roundRect(l + w * 0.29, t + h * 0.15, w * 0.24, h * 0.7, h * 0.12, colour);
  cv.roundRect(l + w * 0.93, t + h * 0.1, w * 0.05, h * 0.2, w * 0.02, '#fff6d8');
  cv.roundRect(l + w * 0.93, t + h * 0.7, w * 0.05, h * 0.2, w * 0.02, '#fff6d8');
  cv.roundRect(l + w * 0.01, t + h * 0.12, w * 0.03, h * 0.2, w * 0.01, '#ff3b30');
  cv.roundRect(l + w * 0.01, t + h * 0.68, w * 0.03, h * 0.2, w * 0.01, '#ff3b30');
}
// The finish: a chequered strip.
function finish(cv, x, y, h, s) {
  for (let r = 0; r * s < h; r++) for (let c = 0; c < 2; c++) cv.fillRect(x + c * s, y + r * s, s, Math.min(s, h - r * s), (r + c) % 2 ? '#10161d' : '#e9eef4');
}
module.exports = { drawCar, finish };
