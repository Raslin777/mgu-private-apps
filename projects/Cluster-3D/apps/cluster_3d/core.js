'use strict';
/**
 * core.js - Background service controller for Cluster 3D v0.2.0.
 *
 * Manages:
 *  - Dynamic 3D ThemeStore (bundled + downloaded repo themes)
 *  - Community GitHub RepoManager (official repo + user-added owner/repo sources)
 *  - Live 3D Cluster3DEngine over cluster-render cr.mesh()
 *  - Live read-only BMW SOME/IP signals + BC stalk button cycling
 */
const { ClusterRender } = require('./cluster_render_client');
const { Cluster3DEngine, CAMERAS } = require('./engine_3d');
const { DriveFeed } = require('./drive_feed');
const { startVehicle } = require('./vehicle');
const { panelMode } = require('./signals');
const { ThemeStore } = require('./themes');
const { RepoManager } = require('./repos');
const checkControl = require('./check_control');
const tz = require('./tz');
const net = require('./net');
const { NavMap } = require('./nav_map');

const APP_ID = 'cluster_3d';
const MODE_FAMILY = {
  SPORT: 'sport', SPORT_PLUS: 'sport', TRACK: 'sport',
  COMFORT: 'comfort', ECO_PRO: 'eco', ADAPTIVE: 'adaptive',
};
const CAMERA_KEYS = ['theme'].concat(Object.keys(CAMERAS));

function makeCore(ctx, deps) {
  const d = deps || {};
  const settings = ctx.settings;
  const log = ctx.log || console;
  const version = (ctx.spec && ctx.spec.version) || '0.2.0';
  const dataDir = ctx.dataDir || process.cwd();
  log.info('Cluster 3D ' + version + ' starting');

  let stopAll = false;
  if (ctx.onPanic) {
    ctx.onPanic((on) => { stopAll = !!on; });
  }

  const bcAt = {}; // the page of each set the BC button goes through
  const listeners = [];
  const notify = (what) => {
    listeners.forEach((fn) => {
      try { fn(what); } catch (e) { log.warn('Cluster 3D listener: ' + String(e)); }
    });
  };

  const themeStore = new ThemeStore(dataDir, log);
  const repos = new RepoManager({
    dataDir: dataDir,
    themeStore: themeStore,
    version: version,
    log: log,
    get: d.get,
    readLease: d.readLease,
    onChange: (what) => notify(what),
  });

  const activeThemeId = () => settings.get('themeId') || 'cyber-crimson-3d';
  const activeTheme = () => themeStore.get(activeThemeId());

  const ccWindow = new checkControl.CheckControlWindow();

  const bcPageIndex = () => bcAt[engine.bcPages().key] || 0;
  const cycleBcPage = () => {
    const set = engine.bcPages();
    bcAt[set.key] = ((bcAt[set.key] || 0) + 1) % set.count;
    notify('bc');
  };

  const cycleCamera = () => {
    const cur = settings.get('cameraPreset') || 'theme';
    const idx = CAMERA_KEYS.indexOf(cur);
    const next = CAMERA_KEYS[(idx < 0 ? 0 : idx + 1) % CAMERA_KEYS.length];
    settings.set('cameraPreset', next);
    notify('camera');
  };

  const cycleTheme = () => {
    const list = themeStore.list();
    if (!list.length) return;
    const cur = activeThemeId();
    const idx = list.findIndex((t) => t.id === cur);
    const next = list[(idx < 0 ? 0 : idx + 1) % list.length];
    settings.set('themeId', next.id);
    notify('themes');
  };

  const selectTheme = (id) => {
    settings.set('themeId', id);
    notify('themes');
  };

  const handleBcButton = () => {
    const action = settings.get('bcAction') || 'page';
    if (action === 'page') cycleBcPage();
    else if (action === 'camera') cycleCamera();
    else if (action === 'palette') cycleTheme();
  };

  const vehicle = (d.startVehicle || startVehicle)(ctx, {
    bcBitFilter: () => settings.get('bcBit') || 'auto',
    onBcPress: handleBcButton,
    onCheckControl: (v) => ccWindow.feed(v, Date.now()),
  });

  // FES notifies on change. Keep the selection across quiet periods, but
  // never grant a filtered display from a demo value or lost provider.
  function selectedModes() {
    const key = settings.get('showInModes') || 'all';
    return key === 'all' ? null : key.split('+');
  }
  let modes = selectedModes();
  const currentMode = () => {
    const entry = vehicle.store.get('vehicle.drive_mode');
    return entry && entry.valid && !entry.demo ? entry.value : null;
  };
  function handoffReason() {
    const policy = settings.get('mTrackHandoff');
    if (!policy || policy === 'auto') return '';
    const mode = panelMode(vehicle.store);
    if (!mode || !currentMode()) return 'Waiting for drive mode';
    if (mode === 'COMFORT_PLUS') return 'BMW in Comfort Plus';
    if (policy === 'sportPlusComfort' && mode === 'SPORT') return 'BMW in Sport';
    return '';
  }
  const modeAllowed = () => (!modes || modes.indexOf(MODE_FAMILY[currentMode()]) !== -1) && !handoffReason();
  const alpineSensitivity = () => {
    const value = Number(settings.get('alpineSensitivity'));
    return value >= 50 && value <= 150 ? value : 100;
  };
  const displaySettings = () => {
    const labels = { sport: 'Sport', comfort: 'Comfort', eco: 'Eco Pro', adaptive: 'Adaptive' };
    return {
      allowed: modeAllowed(),
      handoff: handoffReason(),
      mode: currentMode(),
      modeLabel: panelMode(vehicle.store) === 'COMFORT_PLUS' ? 'COMFORT PLUS' : currentMode(),
      label: modes ? modes.map(key => labels[key]).join(' + ') : 'All modes',
      sensitivity: alpineSensitivity(),
      panelTest: engine.panelTest.status(),
    };
  };

  const moving = () => {
    const v = vehicle.store.number('vehicle.speed');
    return typeof v === 'number' && isFinite(v) && v > 3;
  };

  const carOffset = d.carOffset || (() => vehicle.store.number('clock.offsetMinutes', null));
  const utcOffsetMinutes = (ms) => {
    const zone = settings.get('timeZone') || 'car';
    if (zone === 'car') return carOffset();
    return tz.offsetMinutes(zone, ms == null ? Date.now() : ms, 0);
  };

  // Crystal Deck Nav's live map. It subscribes to nothing before that theme shows.
  const navMap = d.navMap || new NavMap({
    dataDir: ctx.dataDir || null, values: vehicle.store, signals: ctx.signals, log: log, version: version,
    mode: () => settings.get('navMap') || 'saved',
    readLease: d.readLease || (() => net.readLease(dataDir)), get: d.get, now: d.now,
  });

  // Chicane Pro's camera scene, tires and set speed. Silent before it shows, too.
  const driveFeed = d.driveFeed || new DriveFeed({ values: vehicle.store, signals: ctx.signals, log: log, now: d.now });

  const client = d.client || new ClusterRender(APP_ID);
  let restoring = false;
  const engine = new Cluster3DEngine({
    client: client,
    log: log,
    target: 'panel',
    panelContend: settings.get('panelContend') !== 'off',
    panelDiagnostics: settings.get('panelDiagnostics') === 'on',
    signals: vehicle.store,
    navMap: navMap,
    enabled: () => !stopAll && settings.get('show') === 'on' && modeAllowed(),
    alpineVehicle: () => settings.get('alpineVehicle'),
    pacificVehicle: () => settings.get('pacificVehicle'),
    vehiclePaint: require('./paint').connect(settings),
    alpineSensitivity: alpineSensitivity,
    live: () => vehicle.live(),
    hold: () => vehicle.hold(),
    themeProvider: activeTheme,
    onReject: (prior) => {
      const available = themeStore.get(prior.id);
      if (available.id !== prior.id || available.version !== prior.version) return;
      restoring = true;
      try { settings.set('themeId', prior.id); } finally { restoring = false; }
      notify('restored');
    },
    cameraKey: () => settings.get('cameraPreset') || 'theme',
    units: () => {
      const u = settings.get('units') || 'auto';
      if (u === 'mph' || u === 'kmh') return u;
      const cu = vehicle.carUnits();
      return cu && cu.speed === 'kmh' ? 'kmh' : 'mph';
    },
    bottomStrip: () => settings.get('bottomStrip') || 'car',
    panelFit: () => settings.get('panelFit') || 'protected',
    bcPageIndex: bcPageIndex,
    driveFeed: driveFeed,
    utcOffsetMinutes: utcOffsetMinutes,
    alpineDaylight: () => settings.get('alpineDaylight') || 'north',
    crystalColor: () => settings.get('crystalColor') || 'ice',
    clockFormat: () => settings.get('clockFormat') || 'auto',
    ccWindow: ccWindow,
    settleMs: d.settleMs,
    now: d.now,
  });

  // The car can start moving before the uplink is ready. Wait for a stop
  // and allow two retries for a late connection. Never auto-install themes.
  let stopped = false;
  let refreshTimer;
  function scheduleCheck(delay, attempt) {
    clearTimeout(refreshTimer);
    if (stopped || settings.get('onlineRepos') === 'off') return;
    refreshTimer = setTimeout(() => {
      if (moving() || repos.busy) return scheduleCheck(15000, attempt);
      if (repos.listRepos()[0].state === 'ok') return;
      repos.refreshAll().then(() => {
        if (attempt < 2 && repos.listRepos()[0].state === 'error') {
          scheduleCheck(attempt === 0 ? 30000 : 90000, attempt + 1);
        }
      });
    }, delay);
  }

  const PanelTest = require('./panel_test').PanelTest;
  engine.panelTest = new PanelTest(engine, vehicle, settings);
  engine.setPerformanceMonitor(settings.get('performanceMonitor') === 'on');
  settings.onChange((key, value) => {
    if (key === 'themeId' || key === 'showInModes' || key === 'mTrackHandoff' || key === 'panelFit' || (key === 'show' && value !== 'on'))
      engine.panelTest.cancel('Display changed');
    if (!restoring && (key === 'themeId' || (key === 'show' && value === 'on'))) engine.retryRender();
    if (key === 'onlineRepos') scheduleCheck(0, 0);
    if (key === 'panelTakeOverStock') engine.panelTest.select(value === 'on');
    else if (key === 'steeringFormat') vehicle.setSteeringFormat(value);
    else if (key === 'showInModes') modes = selectedModes();
    else if (key === 'panelContend') engine.setPanelContend(value !== 'off');
    else if (key === 'panelDiagnostics') engine.setPanelDiagnostics(value === 'on');
    else if (key === 'performanceMonitor') engine.setPerformanceMonitor(value === 'on');
    else if (key === 'alpineVehicle' || key === 'pacificVehicle') {
      engine.panelTest.cancel('Vehicle changed');
      engine.retryRender();
    }
    else if (key !== 'alpinePaint' && key !== 'pacificPaint' && key !== 'alpineSensitivity' && key !== 'panelFit' && key !== 'mTrackHandoff') return;
    if (key === 'panelContend' && !engine.panelContend) engine.panelTest.cancel('Contend off');
    notify(key);
  });
  engine.start();

  scheduleCheck(4000, 0);
  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(refreshTimer);
    engine.stop();
    navMap.stop();
    driveFeed.stop();
    vehicle.stop();
  };
  if (ctx.app && ctx.app.on) ctx.app.on('shutdown', stop);
  process.once('exit', stop);

  return {
    version: version,
    vehicle: vehicle,
    engine: engine,
    themeStore: themeStore,
    repos: repos,
    moving: moving,
    showing: () => settings.get('show') === 'on',
    displaySettings: displaySettings,
    activeTheme: activeTheme,
    toggleShow: () => {
      const next = settings.get('show') === 'on' ? 'off' : 'on';
      if (next === 'on') engine.releaseHold();
      settings.set('show', next);
      notify('show');
    },
    cycleBcPage: cycleBcPage,
    cycleCamera: cycleCamera,
    cycleTheme: cycleTheme,
    selectTheme: selectTheme,
    bcPageIndex: bcPageIndex,
    onChange: (fn) => listeners.push(fn),
    stop: stop,
  };
}

module.exports = { makeCore, APP_ID };
