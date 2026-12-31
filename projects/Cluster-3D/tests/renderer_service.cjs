'use strict';
// Runs the engine against the real cluster-render service. The app's client
// does not know every rule of the service, so only this shows whether a scene
// is accepted, and what is left for the other apps on the cluster.
//
// Build the service's host version from robertnisipeanu/idrive-apps with
// "make build/host/host_service" in native/cluster-render, then:
//   CLUSTER_RENDER_HOST=.../build/host/host_service node tests/renderer_service.cjs
// Optional: CLUSTER_3D_APP, the folder of an unpacked release.
const assert = require('assert');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const host = process.env.CLUSTER_RENDER_HOST;
const app = path.resolve(process.env.CLUSTER_3D_APP || path.join(__dirname, '..', 'apps', 'cluster_3d'));
if (!host) {
  console.log('SKIP: set CLUSTER_RENDER_HOST to the host_service of cluster-render');
  process.exit(0);
}
const { ClusterRender } = require(path.join(app, 'cluster_render_client'));
const { Cluster3DEngine } = require(path.join(app, 'engine_3d'));
const { SignalStore } = require(path.join(app, 'signals'));
const { BUNDLED_THEMES } = require(path.join(app, 'themes'));
const { NavMap } = require(path.join(app, 'nav_map'));

const PACIFIC = 'pacific-gt-3d';
// Pictures as the map, camera and HUD programs ask for them.
const OTHERS = {
  map: { target: 'map', x: 0, y: 0, w: 1088, h: 480, vw: 1088, vh: 480, pan_blocks: 1 },
  hud: { target: 'hud', x: 0, y: 0, w: 800, h: 480, vw: 800, vh: 480, pan_blocks: 1 },
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const byId = (id) => BUNDLED_THEMES.find((t) => t.id === id);
let run = 0;

async function session(work) {
  const socket = path.join(os.tmpdir(), 'c3d-service-' + process.pid + '-' + run++ + '.sock');
  const service = spawn(host, [socket], { stdio: ['pipe', 'pipe', 'ignore'] });
  await new Promise((done, fail) => { service.stdout.once('data', done); service.once('exit', () => fail(new Error('service did not start'))); });
  service.stdout.resume();
  const refused = [], warnings = [], clients = [], signals = new SignalStore();
  const connect = (name) => {
    const cr = new ClusterRender(name, socket);
    cr.on('error', () => {});
    cr.on('refused', (op, ref, reason) => refused.push(name + ' ' + op + ': ' + reason));
    cr.on('layer', (ref, state, reason) => { if (state === 'error') refused.push(name + ' layer: ' + reason); });
    clients.push(cr);
    return cr;
  };
  const s = { theme: byId(PACIFIC), refused, warnings, signals };
  // Without it Crystal Deck Nav sends no roads, and nothing about them is tested.
  s.map = new NavMap({ values: signals, dataDir: null });
  s.engine = new Cluster3DEngine({
    client: connect('cluster_3d'), signals, navMap: s.map, driveFeed: new (require(path.join(app, 'drive_feed')).DriveFeed)({ values: signals }), themeProvider: () => s.theme, enabled: () => true, live: () => true, settleMs: 0,
    log: { info() {}, warn: (m) => warnings.push(m) },
  });
  s.shown = async (limit) => {
    for (const until = Date.now() + (limit || 12000); Date.now() < until; await sleep(20)) {
      if (s.engine.failed) throw new Error('refused: ' + s.engine.renderError);
      if (s.engine.mountedTheme && s.engine.mountedTheme.id === s.theme.id && s.engine.shownMeshes.has(s.engine.refs.mesh || s.engine.refs.backdrop)) return;
    }
    throw new Error(s.theme.id + ' never appeared');
  };
  s.others = async (names) => {
    const cr = connect('other');
    cr.connect();
    await sleep(300);
    names.forEach((name) => {
      cr.video(OTHERS[name]);
      // The map program also sends changed parts only. That keeps three banks
      // and two tables more, 914,432 bytes, which this client cannot ask for.
      if (name === 'map') cr.asset({ target: 'map', format: 'r8', w: 736, h: 622 });
    });
    await sleep(500);
  };
  const feed = setInterval(() => {
    const now = Date.now();
    signals.set('vehicle.speed', 90, now);
    signals.set('transmission.gear', '4', now);
    signals.set('engine.rpm', 3000 + 500 * Math.sin(now / 900), now);
    signals.set('chassis.steering.degrees', 40 * Math.sin(now / 1500), now);
    signals.set('source.demo', !!s.demo, now);
  }, 50);
  try {
    s.service = service;
    await work(s);
  } finally {
    clearInterval(feed);
    s.engine.stop();
    s.map.stop();
    clients.forEach((cr) => cr.close());
    service.kill();
  }
}

// A theme that is a download, when its repository is beside this one.
const repo = require('./theme_repo.cjs');
const cases = {
  'every theme is accepted, and switching to Pacific GT and back too': async (s) => {
    s.engine.start();
    await s.shown();
    for (const t of BUNDLED_THEMES.filter((x) => x.id !== PACIFIC)) {
      for (const next of [t, byId(PACIFIC)]) {
        await sleep(1500); // the flap guard allows five changes in five seconds
        s.theme = next;
        await sleep(60);
        await s.shown();
      }
    }
    assert.deepStrictEqual(s.refused, []);
    assert.deepStrictEqual(s.warnings, []);
  },
  'Chicane Pro is accepted in both units and both heights and leaves cleanly': async (s) => {
    s.engine.start();
    await s.shown();
    s.theme = byId('chicane-pro-3d');
    for (const [units, strip] of [['mph', 'car'], ['kmh', 'car'], ['kmh', 'layout']]) {
      s.engine.units = () => units;
      s.engine.bottomStrip = () => strip;
      await sleep(1600);
      await s.shown();
      await sleep(600);
      assert(!s.engine.failed && s.engine.mountedTheme.id === 'chicane-pro-3d' && s.engine.refs.sign, s.engine.renderError);
    }
    // Map, road and the M view with their demo data, one after the other.
    s.demo = true;
    for (const [mode, page] of [['COMFORT', 4], ['COMFORT', 5], ['SPORT', 0], ['COMFORT', 5]]) {
      s.signals.set('vehicle.drive_mode', mode, Date.now());
      s.engine.bcPageIndex = () => page;
      await sleep(2600);
      await s.shown();
      assert(!s.engine.failed && s.engine.mountedTheme.id === 'chicane-pro-3d', s.engine.renderError);
    }
    s.theme = byId(PACIFIC);
    await sleep(1600);
    await s.shown();
    assert.deepStrictEqual(s.refused, []);
    assert.deepStrictEqual(s.warnings, []);
  },
};
if (repo.folder) {
  cases['Grand Touring, installed from the theme repository, is accepted in both units and leaves cleanly'] = async (s) => {
    const theme = await repo.install(app, 'grand-touring-3d');
    s.engine.start();
    await s.shown();
    for (const units of ['mph', 'kmh']) {
      s.engine.units = () => units;
      s.theme = theme;
      await sleep(1500);
      await s.shown();
      await sleep(1500);
      assert(!s.engine.failed && s.engine.mountedTheme.id === theme.id && s.engine.refs.dialAsset, s.engine.renderError);
    }
    await sleep(3000);
    s.theme = byId(PACIFIC);
    await sleep(1500);
    await s.shown();
    assert.deepStrictEqual(s.refused, []);
    assert.deepStrictEqual(s.warnings, []);
  };
}
[['without a position', false], ['with roads and a route', true]].forEach(([name, demo]) => {
  cases['Crystal Deck Nav stays on the panel ' + name] = async (s) => {
    s.demo = demo;
    s.engine.start();
    await s.shown();
    s.theme = byId('crystal-deck-nav');
    await sleep(60);
    await s.shown();
    await sleep(9000);
    assert(!s.engine.failed && s.engine.mountedTheme.id === 'crystal-deck-nav', s.engine.renderError);
    assert(!demo || s.map.roads.parts.vertices > 1000);
    assert.deepStrictEqual(s.refused, []);
  };
});
cases['Crystal Deck Nav gets over a renderer that stalls while it loads'] = async (s) => {
  s.demo = true;
  s.theme = byId('crystal-deck-nav');
  s.engine.start();
  for (const until = Date.now() + 5000; !s.engine.refs.deck && Date.now() < until;) await sleep(5);
  s.service.kill('SIGSTOP');
  await sleep(2500);
  s.service.kill('SIGCONT');
  await s.shown();
  await sleep(3000);
  // Both lots of roads arrived at once. The second was refused and sent again.
  assert(s.refused.length === 5 && s.refused.every((r) => /once a second/.test(r)), s.refused.join('\n'));
  assert(!s.engine.failed && s.engine.refs.deck.want.every((w) => !w) && s.engine.refs.deck.sent.every((p) => p.shape));
};
['map', 'hud'].forEach((name) => {
  cases['a ' + name + ' video fits beside the full scene, whichever comes first'] = async (s) => {
    s.engine.start();
    await s.shown();
    await s.others([name]);
    await sleep(800);
    assert.deepStrictEqual(s.refused, []);
    assert(!s.engine.memoryStats().compact);
  };
  cases['the full scene appears after a ' + name + ' video'] = async (s) => {
    await s.others([name]);
    s.engine.start();
    await s.shown();
    assert.deepStrictEqual(s.refused, []);
    assert(!s.engine.memoryStats().compact);
  };
});
cases['with map and HUD videos up first, the scene appears with lighter textures'] = async (s) => {
  await s.others(['map', 'hud']);
  s.engine.start();
  await s.shown();
  assert(!s.engine.failed && s.engine.memoryStats().compact);
  assert(s.refused.length && s.refused.every((r) => /^cluster_3d .*memory is full|no such|not one of/.test(r)), s.refused.join('\n'));
};

(async () => {
  for (const name of Object.keys(cases)) {
    try {
      await session(cases[name]);
      console.log('PASS:', name);
    } catch (e) {
      console.error('FAIL:', name, '\n', e.stack || e);
      process.exitCode = 1;
    }
  }
  process.exit();
})();
