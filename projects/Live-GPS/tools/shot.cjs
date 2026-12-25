'use strict';
// Draws with the app kit's own canvas on the PC and writes a PNG.
const fs = require('fs');
const path = require('path');
const kit = path.join(__dirname, '..', '.cache', 'idrive-kit', 'kit', 'runtime');
const { Recorder, play } = require(path.join(kit, 'record'));
const { Canvas } = require(path.join(kit, 'canvas'));
// The part of the drawing the driver sees: where the head unit's renderer shows the app over the whole screen, and
// where the app draws its picture itself.
const FULL = { x: 11, y: 25, w: 1577, h: 545 };
const SMALL = { x: 0, y: 38, w: 1600, h: 482 };
// (the head unit's Node 8 knows no `recursive`)
function folder(dir) { if (!fs.existsSync(dir)) { folder(path.dirname(dir)); fs.mkdirSync(dir); } }
function shot(file, area, draw) {
  const r = new Recorder(1600, 520);
  r.own = area === FULL;
  draw(r);
  const cv = new Canvas(1600, area === FULL ? 570 : 520);
  cv.clear('#000000');
  play(r.words(), cv);
  folder(path.dirname(file));
  fs.writeFileSync(file, cv.png());
  return r;
}
module.exports = { shot, Recorder, FULL, SMALL };
