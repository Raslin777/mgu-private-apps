'use strict';
/**
 * check-node8.cjs - Runs under REAL Node v8.16.2 (MGU target runtime!) to syntax-check
 * every JS file in apps/cluster_3d and smoke-test mesh building, ClusterRender binary
 * framing, engine_3d ticks, BC stalk cycling, and iDrive canvas drawing.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

console.log('Node runtime:', process.version);
const appDir = path.resolve(__dirname, '..', 'apps', 'cluster_3d');
const files = fs.readdirSync(appDir).filter((f) => f.endsWith('.js'));
files.forEach((f) => {
  const src = fs.readFileSync(path.join(appDir, f), 'utf8');
  new vm.Script('(function(exports,require,module,__filename,__dirname){\n' + src + '\n})', { filename: f });
});
console.log('Syntax OK under', process.version, 'for', files.length, 'JS files');

const { ClusterRender } = require(path.join(appDir, 'cluster_render_client'));
const { Cluster3DEngine, BC_PAGES } = require(path.join(appDir, 'engine_3d'));
const { BUNDLED_THEMES } = require(path.join(appDir, 'themes'));
const { SignalStore } = require(path.join(appDir, 'signals'));
const { BcStalkTracker } = require(path.join(appDir, 'vehicle'));
const page = require(path.join(appDir, 'page'));

// Smoke-test full 3D engine build against real ClusterRender client (no socket needed)
const cr = new ClusterRender('cluster_3d');
const store = new SignalStore();
const now0 = 10000;
let fakeNow = now0;
store.set('vehicle.speed', 112, fakeNow);
store.set('engine.rpm', 4850, fakeNow);
store.set('engine.oil.temp', 98, fakeNow);
store.set('engine.coolant.temp', 90, fakeNow);
store.set('fuel.level', 68, fakeNow);
store.set('vehicle.range', 390, fakeNow);
store.set('vehicle.odometer', 21640, fakeNow);
store.set('transmission.gear', '4', fakeNow);
store.set('transmission.program', 'S', fakeNow);
store.set('vehicle.drive_mode', 'SPORT_PLUS', fakeNow);
store.set('light.indicators', 'both', fakeNow);
store.set('light.dipped.left', true, fakeNow);
store.set('light.dipped.right', true, fakeNow);
store.set('light.main', true, fakeNow);
store.set('chassis.steering.degrees', -55, fakeNow);
store.set('wiper.level', 1, fakeNow);

let bcIdx = 0;
const bc = new BcStalkTracker({
  now: () => fakeNow,
  onPress: () => { bcIdx = (bcIdx + 1) % BC_PAGES.length; },
});
assert.strictEqual(bc.feed(0x00), false); // baseline
fakeNow += 500;
assert.strictEqual(bc.feed(0x02), true);  // bit 1 press -> page 1
assert.strictEqual(bcIdx, 1);

const testedTheme = BUNDLED_THEMES.find((t) => t.id === (process.argv[2] || 'bmw-hyperion-3d'));
assert(testedTheme, 'Unknown theme');
const engine = new Cluster3DEngine({
  client: cr,
  log: { info: () => {}, warn: () => {} },
  signals: store,
  themeProvider: () => testedTheme,
  enabled: () => true,
  live: () => true,
  bcPageIndex: () => bcIdx,
  settleMs: 0,
  now: () => fakeNow,
});

engine.tick();
assert.strictEqual(engine.shown, true, 'Engine must build all 3D layers on first tick');
for (let i = 0; i < 6; i++) {
  fakeNow += 16;
  engine.tick();
}

const mem = engine.memoryStats();
assert(mem.layers < 64, 'Layers should stay tiny: ' + mem.layers);
assert(mem.rendererBytes < (testedTheme.id === 'pacific-gt-3d' ? 11.6 : 8) * 1024 * 1024, 'Renderer memory should stay well below 16 MiB cap: ' + mem.rendererBytes);
assert(mem.indices < mem.maxIndicesPerMesh, 'Total indices under mesh limit');

// Verify ClusterRender stored all parts with valid binary MESH_T geometry messages
const meshLayers = Array.from(cr.layers.values()).filter(l => l.kind === 'mesh');
assert.strictEqual(meshLayers.length, mem.meshLayers);
const ids = new Set();
meshLayers.forEach(layer => {
  assert(layer.parts.size > 0 && layer.parts.size <= 16, 'cluster-render accepts at most 16 parts per mesh');
  layer.parts.forEach((p, id) => {
    assert(!ids.has(id), 'Duplicate part ' + id);
    ids.add(id);
    assert(Buffer.isBuffer(p.geometry) && p.geometry.length > 22, 'Part ' + id + ' missing MESH_T geometry');
  });
});
assert.strictEqual(ids.size, mem.meshParts);
if (['alpine-gt-3d', 'pacific-gt-3d'].includes(testedTheme.id)) {
  assert.strictEqual(meshLayers.length, 1);
  assert.strictEqual(ids.size, testedTheme.id === 'alpine-gt-3d' ? 15 : 16);
  for (bcIdx = 0; bcIdx < BC_PAGES.length; bcIdx++) {
    fakeNow += 50;
    engine.tick();
    assert(engine.lastText.page.includes(engine.status().bcPage));
  }
} else if (testedTheme.id === 'crystal-3d') {
  // Drawn by one full-screen shader over baked light: no geometry at all.
  assert.strictEqual(meshLayers.length, 0);
  for (bcIdx = 0; bcIdx < BC_PAGES.length; bcIdx++) {
    fakeNow += 50;
    engine.tick();
    assert(engine.status().bcPage);
  }
} else if (testedTheme.id === 'classic-black-3d') {
  assert.strictEqual(meshLayers.length, 0);
  assert(engine.refs.dayAsset && engine.refs.litAsset);
  for (bcIdx = 0; bcIdx < BC_PAGES.length; bcIdx++) {
    fakeNow += 50;
    engine.tick();
    assert(engine.lastText.page.includes(engine.status().bcPage));
  }
} else assert.strictEqual(meshLayers.length, testedTheme.id === 'chicane-pro-3d' ? 3 : testedTheme.id === 'crystal-deck-3d' ? 1 : 2);

// Smoke-test iDrive canvas page draw
const ops = [];
const fakeCv = {
  clear: (c) => ops.push(['clear', c]),
  rrect: (...a) => ops.push(['rrect', a]),
  text: (...a) => ops.push(['text', a]),
};
page.drawPage(fakeCv, {
  version: '0.1.0',
  showing: true,
  engine: engine.status(),
  vehicle: { demo: false, bc: bc.status(), values: store.snapshot() },
});
assert(ops.length > 20, 'Page draw produced ops');

engine.setPerformanceMonitor(true);
cr.emit('ready');
cr.emit('target', 'panel', 'shown');
engine.tick();
fakeNow += 16;
engine.tick();
const monitored = engine.status();
assert(monitored.performance.rss > 0 && monitored.performance.heap > 0);
assert(monitored.performance.fps > 0 && monitored.performance.max > 0);
page.drawPage(fakeCv, { version: 'test', showing: true, tab: page.PERFORMANCE, engine: monitored });
assert(ops.some(op => op[0] === 'text' && op[1][0] === 'APP FPS'));

// Exercise the real canvas API as well as the PC preview's positional calls.
const kit = path.join(appDir, '../../.cache/idrive-kit/dist/cluster_3d/source/javascript/kit');
if (fs.existsSync(path.join(kit, 'record.js'))) {
  const { Recorder, play } = require(path.join(kit, 'record'));
  const { Canvas } = require(path.join(kit, 'canvas'));
  const recorder = new Recorder(page.W, page.H);
  page.drawPage(recorder, { version: 'test', showing: true, tab: page.PERFORMANCE, engine: monitored });
  assert(recorder.atlases.size >= 2);
  const canvas = play(recorder.words(), new Canvas(page.W, page.H));
  assert(canvas.png().length > 5000);
  console.log('MGU display recorder and software playback passed');
  const { RenderClient } = require(path.join(kit, 'renderd'));
  const packagedPage = require(path.join(kit, '../page'));
  const themes = BUNDLED_THEMES.map(t => Object.assign({}, t, {_bundled:true}));
  const state = {version:'test', tab:1, themes, engine:monitored};
  recorder.reset();
  const cards = packagedPage.drawPage(recorder, state);
  assert.strictEqual(recorder.images.size, 3);
  state.expanded = cards.hits.find(h => h.action === 'previewTheme').payload;
  recorder.reset();
  packagedPage.drawPage(recorder, state);
  assert.strictEqual(recorder.images.size, 1);
  const pixels = play(recorder.words(), new Canvas(page.W, page.H));
  assert(pixels.png().length > 90000);
  const original = new Uint32Array(recorder.words());
  for (const native of [false, true]) {
    const client = new RenderClient('cluster_3d');
    client.native = native;
    client.ready = true;
    client.placement = {};
    const packets = [];
    client._write = packet => packets.push(packet);
    client.frame(recorder);
    client.frame(recorder);
    const uploads = packets.filter(b => b.readUInt32LE(0) === (native ? 10 : 9));
    assert.strictEqual(uploads.length, 1);
    assert.strictEqual(uploads[0].length, 20 + 960 * 323 * 4);
    const id = uploads[0].readUInt32LE(8);
    const wire = packets[packets.length - 1];
    const pos = wire.indexOf(Buffer.from(Uint32Array.from(native ? [18,0x42500000] : [18,id]).buffer));
    assert(pos >= 8);
    assert.strictEqual(wire.readUInt32LE(pos + (native ? 24 : 4)), id);
    assert.strictEqual(wire.readFloatLE(pos + (native ? 12 : 20)), 960);
    assert.deepStrictEqual(recorder.words(), original);
  }
  console.log('Gallery detail, software playback and both GPU picture formats passed');
}

engine.stop();
console.log('Node 8 smoke test PASSED:', JSON.stringify({
  layers: mem.layers + '/' + mem.maxLayers,
  meshParts: mem.meshParts,
  vertices: mem.vertices,
  triangles: mem.triangles,
  geometryKB: Math.round(mem.geometryBytes / 1024),
  totalRendererMiB: Number((mem.rendererBytes / (1024 * 1024)).toFixed(2)),
}));
