'use strict';
// The strip on the instrument cluster, against a stand-in for the renderer's client.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');
const EventEmitter = require('events');
const { fakeCar } = require('./fake-car.cjs');
const root = path.join(__dirname, '..'), kit = path.join(root, '.cache', 'idrive-kit', 'kit', 'runtime');
const skip = !fs.existsSync(path.join(kit, 'canvas.js')) && 'the app kit is not here (tools/build.py fetches it)';
let ClusterView = null;
if (!skip) {
  const load = Module._load;
  Module._load = function (name, parent) { return name === './kit/canvas' ? load.call(this, path.join(kit, 'canvas'), parent) : load.apply(this, arguments); };
  ClusterView = require(path.join(root, 'apps', 'ghost_race', 'cluster')).ClusterView;
  Module._load = load;
}
class Renderer extends EventEmitter {
  constructor() { super(); this.layers = {}; this.n = 0; this.bytes = 0; this.pictures = 0; this.ready = false; this.closed = false; }
  connect() { this.ready = true; this.emit('ready'); }
  close() { this.closed = true; this.ready = false; }
  image(o) { this.layers[++this.n] = Object.assign({}, o); return this.n; }
  drop(r) { assert.ok(this.layers[r], 'dropped twice'); delete this.layers[r]; }
  pixels(r, rects, px) { const l = this.layers[r]; assert.ok(Buffer.isBuffer(px) && px.length === l.iw * l.ih * 4, 'the whole picture'); this.bytes += px.length; this.pictures++; }
  set(r, o) { Object.assign(this.layers[r], o); }
  get shown() { return Object.keys(this.layers).filter(k => this.layers[k].visible).length; }
}
function make(settings) {
  const c = fakeCar({ settings }), made = [], lines = [], view = new ClusterView(() => { const r = new Renderer(); made.push(r); return r; }, { warn: s => lines.push(s) });
  const go = (ms, f, show) => { for (let i = 0; i < ms; i += 50) { c.run(50, f ? () => f(i / 1000) : null, show); view.update(c.world, c.t.now); } };
  return { c, view, made, go, lines };
}

test('it shows only around a race, moves the cars, and sends little', { skip }, () => {
  const { c, made, go, lines } = make();
  c.world.raceStock(300);
  go(800, () => 0); assert.strictEqual(made.length, 0, 'nothing before the car stands ready');
  go(1500, () => 0); const r = made[0]; assert.strictEqual(made.length, 1); assert.strictEqual(r.shown, 4);
  Object.keys(r.layers).forEach((k) => { const l = r.layers[k]; assert.strictEqual(l.target, 'panel'); assert.strictEqual(l.klass, 'overlay'); assert.strictEqual(l.exclusive, false); assert.strictEqual(l.contend, false); assert.ok(l.x >= 0 && l.y >= 0 && l.x + l.w <= 1920 && l.y + l.h <= 720); });
  const x0 = r.layers[2].x; r.bytes = 0; r.pictures = 0;
  const drive = c.launch(1); go(8000, drive);
  assert.ok(r.layers[2].x > x0 + 100, 'the car moves');
  assert.ok(r.bytes / 8 < 2.2e6, 'bytes a second: ' + r.bytes / 8); assert.ok(r.pictures <= 82, 'pictures in 8 s: ' + r.pictures);
  go(8000, s => (s < 6 ? drive(s + 8) : 0)); assert.strictEqual(c.world.race.state, 'done'); assert.strictEqual(r.shown, 4);
  go(16000, () => 0); assert.strictEqual(Object.keys(r.layers).length, 0, 'the result goes by itself');
  assert.deepStrictEqual(lines, []);
});

test('another page, or the setting, takes it away', { skip }, () => {
  const { c, made, go } = make({}); go(2500, () => 0); assert.strictEqual(made[0].shown, 3, 'no rival, no second car');
  c.pages.open(4); go(4000); assert.strictEqual(Object.keys(made[0].layers).length, 0);
  c.pages.open(0); go(2500, () => 0); assert.ok(made[0].shown);
  c.settings.cluster = 'off'; go(200); assert.ok(made[0].closed); assert.strictEqual(Object.keys(made[0].layers).length, 0);
  c.settings.cluster = 'on'; go(500, () => 0); assert.strictEqual(made.length, 2);
});

test('a renderer that refuses, or goes away, does no harm', { skip }, () => {
  const { c, made, go, lines, view } = make(); go(2500, () => 0);
  made[0].ready = false; made[0].emit('disconnected'); go(500, () => 0); assert.strictEqual(view.says, 'waiting for Cluster renderer');
  made[0].ready = true; made[0].emit('ready'); go(500, () => 0); assert.ok(made[0].shown);
  made[0].emit('refused', 'layer', 1, 'too many layers'); go(2000, () => 0); assert.strictEqual(Object.keys(made[0].layers).length, 0); assert.strictEqual(lines.length, 1); assert.match(view.says, /too many layers/);
  const b = fakeCar(), broken = new ClusterView(() => { throw new Error('none'); }, { warn() {} }); b.run(2500, () => 0); broken.update(b.world, b.t.now); assert.match(broken.says, /none/);
});
