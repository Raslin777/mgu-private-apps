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
assert(mem.rendererBytes < 8 * 1024 * 1024, 'Renderer memory should stay well below 16 MiB cap: ' + mem.rendererBytes);
assert(mem.indices < mem.maxIndicesPerMesh, 'Total indices under mesh limit');

// Verify ClusterRender stored all parts with valid binary MESH_T geometry messages
const meshLayer = cr.layers.get(engine.refs.mesh);
assert(meshLayer && meshLayer.kind === 'mesh');
assert.strictEqual(meshLayer.parts.size, mem.meshParts, 'Expected all ' + mem.meshParts + ' 3D parts inside 1 single mesh layer');
if (testedTheme.id === 'alpine-gt-3d') {
  assert.strictEqual(meshLayer.parts.size, 15);
  for (bcIdx = 0; bcIdx < BC_PAGES.length; bcIdx++) {
    fakeNow += 50;
    engine.tick();
    assert(engine.lastText.page.includes(engine.status().bcPage));
  }
} else assert(meshLayer.parts.size >= 17, 'Expected at least 17 3D parts');
meshLayer.parts.forEach((p, id) => {
  assert(Buffer.isBuffer(p.geometry) && p.geometry.length > 22, 'Part ' + id + ' missing MESH_T geometry');
});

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
