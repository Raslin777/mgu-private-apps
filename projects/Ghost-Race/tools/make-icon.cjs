'use strict';
// The app's tile: a car from above and its ghost beside it, white and blue on nothing, 140 x 140, as the head unit's own.
const fs = require('fs');
const path = require('path');
const { Canvas } = require(path.join(__dirname, '..', '.cache', 'idrive-kit', 'kit', 'runtime', 'canvas'));
const W = '#ffffff', B = '#2a8cff', c = new Canvas(140, 140);
const car = (x, y, col) => { c.strokeRoundRect(x, y, 38, 76, 15, 6, col); c.line(x + 9, y + 26, x + 29, y + 26, 6, col); c.line(x + 9, y + 56, x + 29, y + 56, 6, col); };
car(25, 20, W); car(77, 36, B);
[[44, 108, 122, W], [96, 124, 132, B]].forEach(l => c.line(l[0], l[1], l[0], l[2], 6, l[3]));
fs.writeFileSync(path.join(__dirname, '..', 'apps', 'ghost_race', 'icon.png'), c.png());
