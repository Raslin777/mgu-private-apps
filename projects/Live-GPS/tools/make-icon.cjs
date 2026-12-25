'use strict';
// The app's tile: white lines on nothing, one blue accent, 140 x 140, as the head unit's own tiles are drawn.
const fs = require('fs');
const path = require('path');
const { Canvas } = require(path.join(__dirname, '..', '.cache', 'idrive-kit', 'kit', 'runtime', 'canvas'));
const W = '#ffffff', B = '#2a8cff', c = new Canvas(140, 140), cx = 70, cy = 58, r = 33, open = 125;
const at = (deg, d) => [cx + Math.sin(deg * Math.PI / 180) * d, cy - Math.cos(deg * Math.PI / 180) * d];
const tip = [cx, cy + r / Math.cos((180 - open) * Math.PI / 180)];
c.arc(cx, cy, r - 4, r + 4, -open, open, W, { round: true });
[-open, open].forEach((a) => { const p = at(a, r); c.line(p[0], p[1], tip[0], tip[1], 8, W); });
c.circle(cx, cy, 12, B);
[[-118, -62], [62, 118]].forEach((a) => c.arc(cx, cy, 49, 55, a[0], a[1], B, { round: true }));
fs.writeFileSync(path.join(__dirname, '..', 'apps', 'live_gps', 'icon.png'), c.png());
console.log('icon.png written');
