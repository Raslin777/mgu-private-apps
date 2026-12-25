'use strict';
// A canvas that draws nothing and checks what it is asked to draw: every coordinate a finite number, every colour a
// hex colour, every text a string. It has only what the head unit's drawing surface has.
function stubCanvas(own) {
  const calls = [], texts = [], colours = [], targets = [];
  const finite = (what, values) => values.forEach((v) => { if (typeof v !== 'number' || !isFinite(v)) throw new Error(what + ' got ' + String(v)); });
  const colour = (what, c) => { if (typeof c !== 'string' || !/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(c)) throw new Error(what + ' colour ' + String(c)); };
  const shape = (what, numbers, c) => { finite(what, numbers); colour(what, c); calls.push([what].concat(numbers)); colours.push(c); return cv; };
  const points = (what, pts) => { if (!Array.isArray(pts)) throw new Error(what + ' needs points'); return pts.reduce((all, p) => all.concat([p[0], p[1]]), []); };
  const cv = {
    w: 1600, h: 520, own: own !== false, calls, texts, colours, targets,
    clear(c) { colour('clear', c); calls.push(['clear']); colours.push(c); return cv; },
    fillRect(x, y, w, h, c) { return shape('fillRect', [x, y, w, h], c); },
    gradientRect(x, y, w, h, stops) {
      stops.forEach((s) => { finite('gradient stop', [s[0]]); colour('gradient stop', s[1]); });
      return shape('gradientRect', [x, y, w, h], stops[0][1]);
    },
    roundRect(x, y, w, h, r, c) { return shape('roundRect', [x, y, w, h, r], c); },
    strokeRoundRect(x, y, w, h, r, width, c) { return shape('strokeRoundRect', [x, y, w, h, r, width], c); },
    circle(x, y, r, c) { return shape('circle', [x, y, r], c); },
    arc(cx, cy, r0, r1, a0, a1, c) { return shape('arc', [cx, cy, r0, r1, a0, a1], c); },
    line(xa, ya, xb, yb, width, c) { return shape('line', [xa, ya, xb, yb, width], c); },
    polyline(pts, width, c) { return shape('polyline', points('polyline', pts).concat(width), c); },
    quad(pts, c) {
      if (!Array.isArray(pts) || pts.length !== 4) throw new Error('quad needs four corners');
      return shape('quad', points('quad', pts), c);
    },
    text(str, x, y, size, c, opts) {
      if (typeof str !== 'string') throw new Error('text got ' + typeof str);
      finite('text', [x, y, size]); colour('text', c);
      texts.push({ text: str, x, y, size, opts: opts || {} });
      calls.push(['text', x, y, size]); colours.push(c);
      return str.length * size * 0.5;
    },
    textWidth(str, size) { return String(str).length * size * 0.5; },
    clip(x, y, w, h) { finite('clip', [x, y, w, h]); return cv; },
    noclip() { return cv; },
    alpha(a) { finite('alpha', [a]); return cv; },
    target(x, y, w, h, run, key, r) {
      finite('target', [x, y, w, h]);
      if (typeof run !== 'function' || typeof key !== 'string' || !key) throw new Error('target needs a function and a name');
      if (targets.some((t) => t.key === key)) throw new Error('two targets are named ' + key);
      targets.push({ x, y, w, h, run, key, r });
      return cv;
    },
  };
  return cv;
}
module.exports = { stubCanvas };
