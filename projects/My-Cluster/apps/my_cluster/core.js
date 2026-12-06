'use strict';
/**
 * core.js - My Cluster: everything that goes on with or without the app's screen.
 *
 * The car's signals are read (vehicle.js), the chosen theme is loaded and drawn on the cluster
 * through the cluster-render service (engine.js), themes come in from the libraries the app
 * reads online when asked to (online.js) or from the theme page this app serves when asked to
 * (upload.js). main.js runs this once, when the head unit starts the app by itself or when the
 * app is opened, and draws the app's own page from what it returns.
 *
 * Made on 2026-12-05 for My Cluster from main.js of idv7lol 0.2.34
 * (https://github.com/ALMSTRA/idv7lol, Copyright (C) 2026 idv7lol contributors,
 * GPL-3.0-or-later), which did all of this inside the app's screen. What is different:
 *  - the layout shows only in the driving modes the setting "Show in" names (mode.js),
 *    Comfort only by default;
 *  - themes come from several libraries online (2026-12-06: the My Cluster library, libraries
 *    the driver adds, idv7lol.com) or from the theme page; a USB stick is not looked at;
 *  - the themes that come with the app keep their pictures packed (pictures.js);
 *  - the clock can follow the car's own clock (the kit's carclock.js).
 *
 * Safety, as in idv7lol: off by default. The layout exists only while "Show on the cluster" is
 * on, the car is in a mode the setting allows and car data is live; it is dropped (and the
 * factory cluster returns) when any of that stops, when the app stops or when the render
 * service dies. Nothing is written to the vehicle.
 *
 * Node 8: CommonJS, builtins and the app's own modules.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { ClusterRender } = require('./cluster_render_client');
const { ClusterEngine, STRIP_Y, SETTLE_MS } = require('./engine');
const tz = require('./tz');
const index = require('./themes_index');
const SHADERS = require('./shaders');
// (usb_themes.js is idv7lol's file as it is: the check of a theme package and the themes kept in
// the data folder. Its watcher for USB sticks is not used by this app.)
const { ThemeLibrary, PREFIX, LIMITS, gunzipCapped, readPackage } = require('./usb_themes');
const net = require('./net');
const { Online } = require('./online');
const { unitGroups, applyUnits } = require('./units');
const { ThemePage } = require('./upload');
const driveMode = require('./mode');
const pictures = require('./pictures');

/** The name the cluster-render service knows this app by. */
const APP_ID = 'my_cluster';
/**
 * The idv7lol version this app is made from. A theme package says which idv7lol it needs
 * ("minAppVersion"); that is compared with this, not with My Cluster's own version.
 */
const BASE_VERSION = '0.2.34';
const THEME = 'clusterTheme';
const REDLINE = 7000;
const FONTS = index.fonts.length ? index.fonts : ['sans'];

function loadFonts(theme) {
  const fonts = {};
  theme.fonts.forEach((fam) => {
    const metrics = require('./font_' + fam);
    const pixels = fs.readFileSync(path.join(__dirname, 'font_' + fam + '.wad'));
    fonts[fam] = { metrics, pixels };
  });
  return fonts;
}

/** A theme that comes with the app by id, or one that was sent or downloaded by its key. */
function loadTheme(key, library) {
  if (library && String(key).indexOf(PREFIX) === 0) {
    const got = library.load(key);
    return { key, theme: got.theme, fonts: loadFonts(got.theme), imageDir: got.imageDir };
  }
  const entry = index.themes.find((t) => t.id === key) || index.themes[0];
  if (!entry) throw new Error('no themes bundled');
  const theme = require('./' + entry.module);
  const loaded = { key: entry.id, theme, fonts: loadFonts(theme), imageDir: __dirname };
  // My Cluster: a theme that comes with the app keeps its pictures packed in one file (pictures.js)
  if (entry.pictures) loaded.picture = pictures.open(path.join(__dirname, entry.pictures));
  return loaded;
}

/**
 * Takes one theme package from the theme page. Its bytes are kept as they come, never more
 * than a package may have; once whole it is checked and installed (usb_themes.js readPackage
 * and ThemeLibrary.install), as a package from a library online is. `size` is what the sender
 * announced. Returns { write(chunk), end() -> a promise of { key, name, already }, abort() }.
 */
function receiver(library, size) {
  if (size > LIMITS.fileBytes) throw new Error('file too large');
  let parts = [];
  let got = 0;
  let dead = false;
  return {
    write(chunk) {
      if (dead) return;
      got += chunk.length;
      if (got > LIMITS.fileBytes) {
        dead = true;
        parts = [];
        throw new Error('file too large');
      }
      parts.push(chunk);
    },
    abort() {
      dead = true;
      parts = [];
    },
    end() {
      return new Promise((resolve, reject) => {
        if (dead) return reject(new Error('nothing was kept'));
        const buf = Buffer.concat(parts, got);
        parts = [];
        dead = true;
        const hash = crypto.createHash('sha256').update(buf).digest('hex');
        const known = library.list().filter((t) => t.hash === hash)[0];
        if (known) return resolve({ key: known.key, name: known.name, already: true });
        return gunzipCapped(buf, LIMITS.jsonBytes, (err, json) => {
          if (err) return reject(new Error(err.message));
          try {
            const checked = readPackage(
              buf,
              { appVersion: BASE_VERSION, shaders: SHADERS, fonts: FONTS },
              json,
            );
            const meta = library.install(checked, hash, 'page');
            return resolve({ key: meta.key, name: meta.name, already: false });
          } catch (e) {
            return reject(new Error((e && e.message) || String(e)));
          }
        });
      });
    },
  };
}

/**
 * Start everything. `ctx`: what the kit hands an app ({ settings, log, signals, spec, dataDir,
 * onPanic }). `deps` (tests): { startVehicle(ctx, opts), client, carOffset(), pageOptions,
 * settleMs, now(), get(url, opts, cb), lease(), sources(added) } in place of the car, the render
 * service, the car's clock, the theme page's network, the engine's clock, and for the libraries
 * online the request, the head unit's internet and the list of libraries.
 */
function makeCore(ctx, deps) {
  const d = deps || {};
  const settings = ctx.settings;
  const log = ctx.log;
  const version = (ctx.spec && ctx.spec.version) || '0.0.0';
  const dataDir = ctx.dataDir || process.cwd();
  log.info(
    'My Cluster ' +
      version +
      ' (from idv7lol ' +
      BASE_VERSION +
      ') starting; themes: ' +
      index.themes.map((t) => t.id).join(', '),
  );

  const listeners = [];
  /** Tell the page (main.js) that something it shows changed. */
  const changed = (what) =>
    listeners.forEach((fn) => {
      try {
        fn(what);
      } catch (e) {
        log.warn('page: ' + ((e && e.stack) || e));
      }
    });

  const showing = () => settings.get('show') === 'on';
  // Stop all (the kit's settings, in any app): the cluster goes back to the car until it ends
  let stopAll = false;
  if (ctx.onPanic)
    ctx.onPanic((on) => {
      stopAll = !!on;
    });

  // The kit is next to this file only in the built app (kit/tools/build.py copies it in).
  const startVehicle = d.startVehicle || require('./vehicle').startVehicle;
  const carOffset =
    d.carOffset ||
    (() => {
      try {
        return require('./kit/carclock').offset();
      } catch (_e) {
        return null;
      }
    });
  // The Time zone setting: the car's own clock, a zone with its daylight saving (tz.js), or the
  // fixed Clock offset, which is also what the car's clock falls back to until it has been read.
  const utcOffset = () => {
    const zone = settings.get('timeZone');
    const fixed = Number(settings.get('utcOffset')) || 0;
    if (zone === 'car') {
      const car = carOffset();
      return typeof car === 'number' && isFinite(car) ? car : fixed;
    }
    return tz.offsetMinutes(zone, Date.now(), fixed);
  };
  const vehicle = startVehicle(ctx, { redline: REDLINE });

  /** Whether the car's driving mode lets the layout show (mode.js): { ok, mode, why }. */
  const modeNow = () => driveMode.allowed(settings.get('showIn'), vehicle.store.get('drive.mode'));
  /** Parked: no speed known (a bench), or one under walking pace. */
  const moving = () => {
    const v = vehicle.store.number('vehicle.speed');
    return typeof v === 'number' && isFinite(v) && v > 3;
  };

  const library = new ThemeLibrary({ dataDir, log });
  const themeKeys = () => index.themes.map((t) => t.id).concat(library.list().map((t) => t.key));
  let current;
  try {
    current = loadTheme(settings.get(THEME), library);
  } catch (e) {
    log.warn('theme ' + settings.get(THEME) + ' failed, using the first bundled one: ' + e);
    current = loadTheme(index.themes[0].id);
  }
  let note = '';
  // '' or why a theme could not be saved here (Status page)
  let storage = library.storage();
  if (storage) log.warn('themes: ' + storage);

  const paletteId = () => {
    const manual = settings.get('palette');
    const sel = current.theme.paletteSelection;
    if (manual && manual !== 'auto' && sel.allowManual && current.theme.palettes[manual])
      return manual;
    const mode = vehicle.store.get('drive.mode');
    if (
      mode &&
      mode.valid &&
      sel.byDriveMode &&
      sel.byDriveMode[mode.value] &&
      current.theme.palettes[sel.byDriveMode[mode.value]]
    )
      return sel.byDriveMode[mode.value];
    return sel.default;
  };

  // Units: the Units setting, or with Auto the car's own (its board computer names them a
  // little after the start, so what it said last time is kept for the next start).
  const carUnits = () => {
    const now = vehicle.carUnits();
    if (now) {
      const text = now.speed + ',' + (now.consumption || '');
      if (settings.get('_carUnits') !== text) settings.set('_carUnits', text);
      return now;
    }
    const kept = String(settings.get('_carUnits') || '').split(',');
    return kept[0] ? { speed: kept[0], consumption: kept[1] || null } : null;
  };
  const groups = () => unitGroups(settings.get('units') || 'auto', carUnits());
  /** The theme on show in the driver's units (the theme's own pieces where it has no others). */
  const themeShown = () => applyUnits(current.theme, groups());

  const client = d.client || new ClusterRender(APP_ID);
  const engine = new ClusterEngine({
    client,
    log,
    target: 'panel',
    theme: themeShown(),
    fonts: current.fonts,
    paletteId,
    // My Cluster: also only in a driving mode the setting "Show in" allows
    enabled: () => showing() && !stopAll && modeNow().ok,
    live: vehicle.live,
    signals: vehicle.store,
    loadImage: (img) =>
      current.picture
        ? current.picture(img.file)
        : fs.readFileSync(path.join(current.imageDir, img.file)),
    sweep: () => settings.get('sweep') !== 'off',
    // a theme's map window shows the map another app draws, unless switched off
    map: () => settings.get('map') !== 'off',
    // plain lines of text as the renderer's text layers, where it has them (cluster-render 0.8.11)
    textLayers: () => settings.get('textLayers') === 'on',
    utcOffsetMinutes: utcOffset,
    // The layout ends above the cluster's own bottom strip unless the setting says otherwise:
    // drawn over it, some KOMBIs leave black boxes until the head unit restarts.
    stripY: () => (settings.get('bottomStrip') === 'layout' ? null : STRIP_Y),
    hold: vehicle.hold,
    settleMs: d.settleMs === undefined ? SETTLE_MS : d.settleMs,
    flapHoldMs: d.flapHoldMs,
    now: d.now,
  });
  client.on('ready', () =>
    log.info('cluster-render connected: ' + client.backend + ' ' + client.targets),
  );
  client.on('disconnected', () => log.warn('cluster-render disconnected'));
  client.on('budget', (cap, max, reason) =>
    log.info('upload budget ' + cap + ' / ' + max + ' KB/s' + (reason ? ' (' + reason + ')' : '')),
  );
  client.connect();
  engine.start();

  let unitsShown = groups().join(',');
  /** Draw the layout again when the units changed, and only then: a rebuild flashes the cluster. */
  const followUnits = () => {
    const now = groups().join(',');
    if (now === unitsShown) return;
    unitsShown = now;
    log.info('units: ' + (now || 'as drawn'));
    engine.setTheme(themeShown(), current.fonts);
  };
  // the driving mode's verdict, for the log: one line each time it changes
  let modeTold = null;
  const followMode = () => {
    const m = modeNow();
    const now = (m.ok ? 'shown' : 'hidden') + ' in ' + (m.mode || 'no mode yet');
    if (now === modeTold) return;
    // another mode, or another "Show in": a layout held down after flashing may be tried again
    if (modeTold !== null) engine.release();
    modeTold = now;
    log.info(
      'driving mode: ' +
        (m.mode ? driveMode.nameOf(m.mode) : 'not named by the car yet') +
        ', layout ' +
        (m.ok ? 'allowed' : 'hidden') +
        ' (Show in: ' +
        driveMode.wordsOf(settings.get('showIn')) +
        ')',
    );
    changed('mode');
  };
  const timers = [
    setInterval(() => {
      if (engine.shown) client.status();
      followUnits();
    }, 5000),
    setInterval(followMode, 1000),
  ];

  // A theme's data for its sketch, without its fonts and pictures (kept: the page shows three).
  const sketches = {};
  const sketchOf = (key) => {
    if (key === current.key) return current.theme;
    if (!sketches[key]) {
      try {
        if (String(key).indexOf(PREFIX) === 0) sketches[key] = library.load(key).theme;
        else {
          const entry = index.themes.find((t) => t.id === key);
          sketches[key] = entry ? require('./' + entry.module) : null;
        }
      } catch (e) {
        log.warn('sketch of ' + key + ': ' + e);
        sketches[key] = null;
      }
    }
    return sketches[key];
  };
  const forgetSketches = () =>
    Object.keys(sketches).forEach((k) => {
      if (k.indexOf(PREFIX) === 0) delete sketches[k];
    });
  /** The theme on show again from its files: a new copy of it replaced them. */
  const reload = () => {
    try {
      current = loadTheme(current.key, library);
      engine.setTheme(themeShown(), current.fonts);
    } catch (e) {
      log.warn('theme reload failed: ' + e);
    }
  };

  /** Take a theme that was sent or downloaded out of the car; '' or why not. */
  function removeTheme(key) {
    if (String(key).indexOf(PREFIX) !== 0)
      return 'This theme comes with the app and cannot be removed.';
    const listed = library.list().filter((t) => t.key === key)[0];
    if (!listed) return 'That theme is not in the car any more.';
    // the one on show: the cluster goes to the theme that comes with the app first
    if (key === current.key) settings.set(THEME, index.themes[0].id);
    library.remove(key);
    forgetSketches();
    online.forget();
    storage = library.storage();
    note = 'Removed ' + listed.name + '.';
    log.info('themes: removed ' + key);
    changed('themes');
    return '';
  }

  // The kit tells every setting it is given, the same value too (picked again in the HMI). Only a
  // real change rebuilds the layout: a rebuild that changes nothing still flashes the cluster.
  const last = { theme: settings.get(THEME), bottomStrip: settings.get('bottomStrip') };
  settings.onChange((k) => {
    if (k === THEME) {
      if (settings.get(THEME) !== last.theme) {
        last.theme = settings.get(THEME);
        try {
          current = loadTheme(settings.get(THEME), library);
          engine.setTheme(themeShown(), current.fonts);
          log.info('theme: ' + current.theme.id);
        } catch (e) {
          log.warn('theme load failed: ' + e);
        }
      }
    }
    if (k === 'bottomStrip' && settings.get('bottomStrip') !== last.bottomStrip) {
      last.bottomStrip = settings.get('bottomStrip');
      engine.setTheme(themeShown(), current.fonts);
    }
    if (k === 'units') followUnits();
    if (k === 'palette') engine.recolour();
    if (k === 'showIn') followMode();
    // Show pressed or another theme picked: a layout held down after flashing is tried again
    if (k === 'show' || k === THEME) engine.release();
    // "Theme on show > Remove it from the car" is a one-off: it goes back to Keep
    if (k === 'themeRemove' && settings.get('themeRemove') === 'remove') {
      const why = removeTheme(current.key);
      if (why) note = why;
      settings.set('themeRemove', 'keep');
    }
    // online themes switched off: nothing more is asked, a download under way ends
    if (k === 'online' && !onlineOn()) online.cancel();
    changed('settings');
  });

  /** Put a theme of the car on show by its key (themeKeys). */
  function chooseTheme(key) {
    if (themeKeys().indexOf(key) < 0) return;
    note = '';
    settings.set(THEME, key);
  }

  /** The theme d places on (1: the next, -1: the one before), round the list. */
  function stepTheme(step) {
    const ids = themeKeys();
    if (ids.length < 2) return;
    const i = Math.max(0, ids.indexOf(current.key));
    note = '';
    settings.set(THEME, ids[(i + step + ids.length) % ids.length]);
  }

  /* ---------- the theme page (upload.js): off until the driver switches it on ---------- */
  const STILL = 'The car is moving. The theme page takes changes only while the car stands still.';
  const nameOf = (key) => {
    const entry = index.themes.find((t) => t.id === key);
    if (entry) return entry.name;
    const got = library.list().filter((t) => t.key === key)[0];
    return got ? got.name : key;
  };
  const themePage = new ThemePage(
    Object.assign(
      {
        maxBytes: LIMITS.fileBytes,
        onChange: () => changed('page'),
        handlers: {
          state: () => {
            const m = modeNow();
            return {
              status:
                (showing() ? (engine.shown ? 'On the cluster' : 'Not on the cluster now') : 'Off') +
                ' · ' +
                current.theme.name +
                (m.mode ? ' · the car is in ' + driveMode.nameOf(m.mode) : ''),
              themes: themeKeys().map((key) => ({
                key,
                name: nameOf(key),
                uploaded: key.indexOf(PREFIX) === 0,
                current: key === current.key,
              })),
            };
          },
          allowed: () => {
            if (moving()) return STILL;
            storage = library.storage();
            return storage ? 'Themes cannot be saved: ' + storage : '';
          },
          receive: (_name, size) => {
            const r = receiver(library, size);
            return {
              write: r.write,
              abort: r.abort,
              end: () =>
                r.end().then((got) => {
                  forgetSketches();
                  online.forget();
                  storage = library.storage();
                  // a new copy of the theme on show replaced its files
                  if (got.key === current.key && !got.already) reload();
                  note = got.already
                    ? got.name + ' is in the car already. Press Theme to pick it.'
                    : 'Sent from the theme page: ' + got.name + '. Press Theme to pick it.';
                  log.info('themes: ' + (got.already ? 'already here ' : 'installed ') + got.key);
                  changed('themes');
                  return got;
                }),
            };
          },
          choose: (key) => {
            if (moving()) return STILL;
            if (themeKeys().indexOf(key) < 0) return 'That theme is not in the car any more.';
            note = '';
            settings.set(THEME, key);
            return '';
          },
          remove: (key) => (moving() ? STILL : removeTheme(key)),
        },
      },
      d.pageOptions || {},
    ),
  );
  let pageError = '';
  /** Switch the theme page on, or off when it is on. Returns a promise that never rejects. */
  function togglePage() {
    pageError = '';
    if (themePage.running) {
      themePage.stop('');
      log.info('theme page: off');
      return Promise.resolve();
    }
    return themePage.start().then(
      () => log.info('theme page: on, port ' + themePage.port),
      (e) => {
        pageError = (e && e.message) || String(e);
        log.warn('theme page: ' + pageError);
        changed('page');
      },
    );
  }

  /* ---------- themes online (online.js): off until the driver switches them on ---------- */
  const onlineOn = () => settings.get('online') === 'on';
  // the uplink's lease, read once a second at most
  let leaseRead = { at: 0, lease: null };
  const online = new Online({
    dataDir,
    library,
    log,
    // a package says which idv7lol it needs: that is what it is measured against
    appVersion: BASE_VERSION,
    // what a library sees of this app: its name and version, and that it is not idv7lol's own
    userAgent: 'My-Cluster/' + version + ' (from idv7lol ' + BASE_VERSION + ')',
    shaders: SHADERS,
    fonts: FONTS,
    get: d.get || net.get,
    lease:
      d.lease ||
      (() => {
        const now = Date.now();
        if (now - leaseRead.at > 1000 || now < leaseRead.at)
          leaseRead = { at: now, lease: net.readLease(dataDir) };
        return leaseRead.lease;
      }),
    moving,
    bundled: index.themes.map((t) => t.id),
    enabled: onlineOn,
    sources: d.sources,
    onChange: () => changed('online'),
    onInstalled: (meta) => {
      forgetSketches();
      storage = library.storage();
      // a new copy of the theme on show replaced its files
      if (meta.key === current.key) reload();
      changed('themes');
    },
  });
  // a car that moves off ends a download, whatever is on screen by then
  timers.push(setInterval(() => online.tick(), 1000));

  return {
    version,
    baseVersion: BASE_VERSION,
    settings,
    vehicle,
    engine,
    client,
    library,
    themePage,
    online,
    onlineOn,
    showing,
    modeNow,
    /** What the 1 s timer does: one log line when the mode or "Show in" changed (tests call it). */
    followMode,
    moving,
    paletteId,
    groups,
    themeKeys,
    sketchOf,
    chooseTheme,
    stepTheme,
    removeTheme,
    togglePage,
    current: () => current,
    note: () => note,
    storage: () => storage,
    pageError: () => pageError,
    /** fn(what) whenever something the app's page shows has changed. */
    onChange: (fn) => listeners.push(fn),
    /** Tests: everything stopped. */
    stop: () => {
      timers.forEach(clearInterval);
      online.cancel();
      if (themePage.running) themePage.stop('');
      engine.stop();
    },
  };
}

module.exports = { makeCore, receiver, loadTheme, APP_ID, BASE_VERSION, THEME, REDLINE };
