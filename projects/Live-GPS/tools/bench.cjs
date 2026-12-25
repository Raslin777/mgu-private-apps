'use strict';
// How long a picture of the map takes to describe, and how large it is, along the simulated drive. Run it with the head
// unit's Node (tools/check-node8.cjs finds it): .cache/node8.exe tools/bench.cjs. The car's processor is several times
// slower than a PC's: look at the numbers against each other, not at their size.
const path = require('path');
const root = path.join(__dirname, '..'), app = path.join(root, 'apps', 'live_gps');
const { Recorder, FULL } = require('./shot.cjs');
const { Pages } = require(path.join(app, 'pages'));
const { make } = require(path.join(root, 'tests', 'fake-world.cjs'));

(async () => {
  const w = make({ settings: { simulate: true } }), pages = new Pages(w.world), spent = [], size = [];
  const cv = new Recorder(1600, 520);
  cv.own = true;
  const draw = () => {
    if (cv.reset) cv.reset();
    const one = cv.reset ? cv : new Recorder(1600, 520);
    one.own = true;
    const t = process.hrtime();
    pages.draw(one, FULL, w.t.now, 33, true);
    const d = process.hrtime(t);
    spent.push(d[0] * 1e3 + d[1] / 1e6);
    size.push(one.words().length * 4);
  };
  await w.run(4000, draw);
  spent.length = size.length = 0;
  const demo = w.world.demo, long = demo.line.length;
  for (let i = 0; i < 40; i++) { demo.s = long * i / 40; await w.run(2500, draw); }
  const sorted = spent.slice().sort((a, b) => a - b), at = part => sorted[Math.floor((sorted.length - 1) * part)];
  const before = process.memoryUsage().heapUsed, n = 3000, t = process.hrtime();
  for (let i = 0; i < n; i++) { w.t.now += 33; draw(); }
  const d = process.hrtime(t);
  console.log('Node ' + process.version + ', ' + sorted.length + ' pictures along the drive: middle ' + at(0.5).toFixed(2) + ' ms, 95 % under ' + at(0.95).toFixed(2) + ' ms, longest ' + at(1).toFixed(2) + ' ms');
  console.log('largest picture ' + Math.round(Math.max(...size) / 1024) + ' KB; ' + n + ' pictures in a row: ' + ((d[0] * 1e3 + d[1] / 1e6) / n).toFixed(2) + ' ms each, heap ' +
    Math.round((process.memoryUsage().heapUsed - before) / 1024 / 1024) + ' MB more');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
