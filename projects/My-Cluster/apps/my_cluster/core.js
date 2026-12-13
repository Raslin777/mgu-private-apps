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
 *  - the clock can follow the car's own clock (the kit's carclock.js);
 *  - since 0.2.2 (2026-12-11), as idv7lol 0.2.35 has them: a theme or "Off" for each driving
 *    mode, Adaptive included (drive_themes.js, My Cluster's own rule), the options inside a theme
 *    and its readout slots (options.js), and the area of BMW's Check Control pop-ups kept free
 *    while one shows (check_control.js, a cluster-render cut-out);
 *  - since 0.2.4 (2026-12-12) the Theme setting is the app's own row in Settings with every
 *    theme in the car (setting_theme.js), hidden from the kit, whose drop-down had only the three
 *    that come with the app and put the first of them back at a start; a change of the setting
 *    and the theme it holds at the start go to the log;
 *  - since 0.2.6 (2026-12-12) a theme that was sent or downloaded keeps its pictures packed as
 *    well (usb_themes.js): the ones kept loose before are packed one at a time while the car
 *    stands still, what a failed install left goes at the start, and the room on the head unit
 *    and the app's own disk quota are asked (space.js) for the page and the log.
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
const themeList = require('./setting_theme');
const SHADERS = require('./shaders');
// (usb_themes.js is idv7lol's file as it is: the check of a theme package and the themes kept in
// the data folder. Its watcher for USB sticks is not used by this app.)
const { ThemeLibrary, PREFIX, LIMITS, gunzipCapped, readPackage } = require('./usb_themes');
const { Space } = require('./space');
const net = require('./net');
const { Online } = require('./online');
const { unitGroups, applyUnits } = require('./units');
const { ThemePage } = require('./upload');
const driveMode = require('./mode');
const pictures = require('./pictures');
const driveThemes = require('./drive_themes');
const themeOptions = require('./options');
const checkControl = require('./check_control');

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
    // its pictures from its pictures.wad, or loose for one not packed yet (usb_themes.js load)
    return {
      key,
      theme: got.theme,
      fonts: loadFonts(got.theme),
      imageDir: got.imageDir,
      picture: got.picture,
    };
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
  // the room on the head unit and My Cluster's own (space.js); made with the theme library below
  let space = null;
  let spaceSoon = null;
  /** The data folder changed: counted again now, df and quota asked again in a moment. */
  const roomChanged = () => {
    if (!space) return;
    space.count();
    if (spaceSoon) return;
    spaceSoon = setTimeout(() => {
      spaceSoon = null;
      space.refresh(true, () => changed('space'));
    }, 2000);
  };
  /** Tell the page (main.js) that something it shows changed. */
  const changed = (what) => {
    if (what === 'themes') roomChanged();
    listeners.forEach((fn) => {
      try {
        fn(what);
      } catch (e) {
        log.warn('page: ' + ((e && e.stack) || e));
      }
    });
  };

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
  const clock = d.now || (() => Date.now());
  // BMW's Check Control pop-ups: their area is kept free while one shows (check_control.js)
  const ccWindow = new checkControl.CheckControlWindow();
  const vehicle = startVehicle(ctx, {
    redline: REDLINE,
    onCheckControl: (v) => ccWindow.feed(v, clock()),
  });

  /** Parked: no speed known (a bench), or one under walking pace. */
  const moving = () => {
    const v = vehicle.store.number('vehicle.speed');
    return typeof v === 'number' && isFinite(v) && v > 3;
  };

  const library = new ThemeLibrary({ dataDir, log });
  space = new Space({ dataDir, themesDir: library.dir, log, run: d.spaceRun });
  // the themes sent or fetched, read from the data folder at most every 5 s (asked several times a second)
  let libraryKeys = null;
  let libraryKeysAt = 0;
  const installedKeys = () => {
    const now = Date.now();
    if (!libraryKeys || now - libraryKeysAt > 5000 || now < libraryKeysAt) {
      libraryKeys = library.list().map((t) => t.key);
      libraryKeysAt = now;
    }
    return libraryKeys;
  };
  const themeKeys = () => index.themes.map((t) => t.id).concat(installedKeys());
  /** A theme key the car has (one that comes with the app, or one sent or fetched). */
  const knownKey = (k) => typeof k === 'string' && themeKeys().indexOf(k) >= 0;
  /** The Theme setting's theme: what a mode set to "Same as Theme" shows. */
  const pickedKey = () => (knownKey(settings.get(THEME)) ? settings.get(THEME) : index.themes[0].id);
  /**
   * What the driving mode wants now (drive_themes.js): { ok, key, mode, why, from }. ok false is
   * the factory cluster, at once: a mode set to Off, or a car that has not named its mode.
   */
  const modeNow = () => {
    const m = vehicle.store.get('drive.mode');
    const mode = m && m.valid && typeof m.value === 'string' ? m.value : '';
    return driveThemes.choose(settings, mode, pickedKey(), knownKey);
  };
  let current;
  try {
    current = loadTheme(settings.get(THEME), library);
  } catch (e) {
    log.warn('theme ' + settings.get(THEME) + ' failed, using the first bundled one: ' + e);
    current = loadTheme(index.themes[0].id);
  }
  log.info(
    'theme at start: ' +
      settings.get(THEME) +
      (current.key !== settings.get(THEME) ? ', on show ' + current.key : ''),
  );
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
  /**
   * The theme on show in the driver's units (the theme's own pieces where it has no others), with
   * the options the driver chose inside it and its readout slots (options.js).
   */
  const themeShown = () =>
    themeOptions.applyOptions(
      applyUnits(current.theme, groups()),
      themeOptions.choicesFor(settings, current.key, current.theme),
      groups(),
    );

  const client = d.client || new ClusterRender(APP_ID);
  const engine = new ClusterEngine({
    client,
    log,
    target: 'panel',
    theme: themeShown(),
    fonts: current.fonts,
    paletteId,
    // My Cluster: also only in a driving mode whose choice is a theme (drive_themes.js); Off at once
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
  // A theme per driving mode (drive_themes.js): followChoice() loads the theme the mode wants into
  // `current`. Whether the layout is on follows the car's mode at once (modeNow, so Off is never
  // held); which theme follows it through ModeFilter, which waits while a layout is on the cluster.
  const modeFilter = new driveThemes.ModeFilter();
  let loadError = ''; // why the theme the mode wants could not be loaded, for the page
  let failedKey = null; // that theme: not tried again until a setting changes
  function followChoice() {
    const now = modeNow();
    const counted = modeFilter.update(now.mode, engine.shown && now.ok, clock());
    const want = counted ? driveThemes.choose(settings, counted, pickedKey(), knownKey) : now;
    const key = want.key;
    if (key === null || key === current.key) {
      if (key === current.key) loadError = '';
      return;
    }
    if (key === failedKey) return;
    try {
      const next = loadTheme(key, library);
      if (next.key !== key) throw new Error('not in the car');
      current = next;
      loadError = '';
      engine.setTheme(themeShown(), current.fonts);
      log.info(
        'theme: ' +
          current.theme.id +
          (want.from === 'mode' ? ' (' + driveThemes.modeName(want.mode) + ' mode)' : ''),
      );
      changed('theme');
    } catch (e) {
      failedKey = key;
      loadError = key + ' could not be loaded (' + e.message + '); ' + current.theme.name + ' shows.';
      log.warn('theme load failed: ' + key + ': ' + e);
    }
  }
  // the driving mode's verdict, for the log: one line each time it changes
  let modeTold = null;
  const followMode = () => {
    followChoice();
    const m = modeNow();
    const now = (m.ok ? 'shown' : 'hidden') + ' in ' + (m.mode || 'no mode yet');
    if (now === modeTold) return;
    // another mode, or another choice for it: a layout held down after flashing may be tried again
    if (modeTold !== null) engine.release();
    modeTold = now;
    log.info(
      'driving mode: ' +
        (m.mode ? driveMode.nameOf(m.mode) : 'not named by the car yet') +
        ', layout ' +
        (m.ok ? 'on' : 'off') +
        ' (theme per mode: ' +
        driveThemes.summary(settings, nameOf) +
        ')',
    );
    changed('mode');
  };
  // The cut-out over the Check Control pop-ups' area (cluster-render 0.8.15 or newer).
  let cutOpen = false;
  const followCheckControl = () => {
    const want = settings.get('checkControl') !== 'off' && ccWindow.tick(clock());
    if (want === cutOpen) return;
    cutOpen = want;
    client.cutout('panel', want ? checkControl.WINDOW : null, checkControl.CUTOUT_ID);
    log.info(
      'check control window ' +
        (want ? 'open (' + ccWindow.why + ')' : 'closed') +
        (client.cuts ? '' : '; this cluster-render takes no cut-outs'),
    );
    changed('checkControl');
  };
  const timers = [
    setInterval(() => {
      if (engine.shown) client.status();
      followUnits();
    }, 5000),
    setInterval(followMode, 1000),
    setInterval(() => {
      followChoice();
      followCheckControl();
    }, 250),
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
  const forgetSketches = () => {
    libraryKeys = null; // the themes in the car changed: knownKey reads them again
    Object.keys(sketches).forEach((k) => {
      if (k.indexOf(PREFIX) === 0) delete sketches[k];
    });
  };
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
    // the Theme setting's: it goes to the theme that comes with the app first
    if (key === settings.get(THEME)) settings.set(THEME, index.themes[0].id);
    library.remove(key);
    forgetSketches();
    online.forget();
    storage = library.storage();
    packSkip = {}; // room was made: a theme that could not be packed is tried again
    // a mode that had it shows the Theme setting's theme now (drive_themes.js choose)
    failedKey = null;
    followChoice();
    note = 'Removed ' + listed.name + '.';
    log.info('themes: removed ' + key);
    changed('themes');
    return '';
  }

  // The kit tells every setting it is given, the same value too (picked again in the HMI). Only a
  // real change rebuilds the layout: a rebuild that changes nothing still flashes the cluster.
  const last = {
    theme: settings.get(THEME),
    bottomStrip: settings.get('bottomStrip'),
    modes: settings.get(driveThemes.KEY),
    options: settings.get(themeOptions.KEY),
  };
  settings.onChange((k) => {
    // (which theme the setting held and holds now: a change nobody made shows in the log)
    if (k === THEME && settings.get(THEME) !== last.theme)
      log.info('theme setting: ' + last.theme + ' -> ' + settings.get(THEME));
    // the Theme setting, or the theme per driving mode: the cluster follows (followChoice)
    if (
      (k === THEME && settings.get(THEME) !== last.theme) ||
      (k === driveThemes.KEY && settings.get(driveThemes.KEY) !== last.modes)
    ) {
      last.theme = settings.get(THEME);
      last.modes = settings.get(driveThemes.KEY);
      failedKey = null;
      followMode();
    }
    // a choice inside the theme (options.js): the layout is drawn again once
    if (k === themeOptions.KEY && settings.get(themeOptions.KEY) !== last.options) {
      last.options = settings.get(themeOptions.KEY);
      log.info(
        'theme options: ' +
          JSON.stringify(themeOptions.choicesFor(settings, current.key, current.theme)),
      );
      engine.setTheme(themeShown(), current.fonts);
    }
    if (k === 'bottomStrip' && settings.get('bottomStrip') !== last.bottomStrip) {
      last.bottomStrip = settings.get('bottomStrip');
      engine.setTheme(themeShown(), current.fonts);
    }
    if (k === 'units') followUnits();
    if (k === 'palette') engine.recolour();
    if (k === 'showIn') followMode();
    if (k === 'checkControl') followCheckControl();
    // Show pressed or another theme picked: a layout held down after flashing is tried again
    if (k === 'show' || k === THEME || k === driveThemes.KEY) engine.release();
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
    const i = Math.max(0, ids.indexOf(pickedKey()));
    note = '';
    settings.set(THEME, ids[(i + step + ids.length) % ids.length]);
  }

  /* ---------- the theme page (upload.js): off until the driver switches it on ---------- */
  const STILL = 'The car is moving. The theme page takes changes only while the car stands still.';
  function nameOf(key) {
    const entry = index.themes.find((t) => t.id === key);
    if (entry) return entry.name;
    const got = library.list().filter((t) => t.key === key)[0];
    return got ? got.name : key;
  }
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
      packSkip = {};
      // a new copy of the theme on show replaced its files
      if (meta.key === current.key) reload();
      changed('themes');
    },
  });
  // a car that moves off ends a download, whatever is on screen by then
  timers.push(setInterval(() => online.tick(), 1000));

  /*
   * Room in the data folder (0.2.6). The head unit gives each app only so much; themes installed
   * before 0.2.6 keep their pictures unpacked, 4 to 11 MB each, and once the room is used up an
   * install fails with "Unknown system error -122" (disk quota). What a failed install left goes
   * at once; from a little after the start the themes still unpacked are packed one at a time
   * (usb_themes.js packOne), only while the car stands still, since packing one holds the app
   * (and the cluster's needles) for a moment. One that could not be packed waits until another
   * was packed or a theme was removed or installed.
   */
  library.tidy();
  let packSkip = {};
  const packNext = () => {
    if (moving()) return false;
    const next = library.unpacked().filter((t) => !packSkip[t.id])[0];
    if (!next) return false;
    try {
      library.packOne(next.id);
      packSkip = {};
      storage = library.storage();
      roomChanged();
    } catch (e) {
      packSkip[next.id] = true;
      log.warn('themes: could not pack ' + next.id + ': ' + ((e && e.message) || e));
    }
    return true;
  };
  timers.push(
    setTimeout(
      () => timers.push(setInterval(packNext, d.packEveryMs || 3000)),
      d.packAfterMs === undefined ? 20000 : d.packAfterMs,
    ),
  );
  // what room there is, asked once a little after the start (and written to the log)
  timers.push(
    setTimeout(
      () => space.refresh(true, () => changed('space')),
      d.spaceAfterMs === undefined ? 8000 : d.spaceAfterMs,
    ),
  );
  // the theme the driving mode wants, from the start
  followChoice();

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
    /** What the 1 s timer does: the theme the mode wants, one log line when it changed (tests call it). */
    followMode,
    /** What the 250 ms timer does (tests call them). */
    followChoice,
    followCheckControl,
    /** What the packing timer does: one theme still unpacked packed; false when nothing was tried (tests call it). */
    packNext,
    /** The room on the head unit and My Cluster's own (space.js). */
    space,
    /** df and quota asked again (at most every 30 s unless forced); the page hears 'space' when they answered. */
    refreshSpace: (force) => space.refresh(!!force, () => changed('space')),
    /** The Check Control area kept free now (a cut-out is open). */
    checkControlOpen: () => cutOpen,
    /** Why the theme a mode wants could not be loaded, or ''. */
    loadError: () => loadError,
    /** A driving mode waiting to count for the theme: { mode, inMs } or null. */
    waiting: () => modeFilter.waiting(clock()),
    pickedKey,
    nameOf,
    /** The Theme setting as a list the kit's settings sheet draws, every theme in the car (setting_theme.js). */
    themeSheet: () =>
      themeList.settingsOf({
        key: THEME,
        fallback: index.themes[0].id,
        themes: () => themeKeys().map((k) => [k, nameOf(k)]),
        picked: pickedKey,
        choose: chooseTheme,
        nameOf,
      }),
    /** The per-mode choices as a list the kit's settings sheet draws (drive_themes.js). */
    modeSheet: () =>
      driveThemes.sheetSettings({
        settings,
        themes: () => themeKeys().map((k) => [k, nameOf(k)]),
        changed: () => {},
      }),
    /** The options inside the theme on show as a list the kit's settings sheet draws (options.js). */
    optionSheet: () =>
      themeOptions.sheetSettings({ settings, current: () => current, changed: () => {} }),
    /** The options inside the theme on show, in short. */
    optionSummary: () =>
      themeOptions.summary(
        current.theme,
        themeOptions.choicesFor(settings, current.key, current.theme),
      ),
    modeSummary: () => driveThemes.summary(settings, nameOf),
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
      // Node 8's clearInterval leaves a setTimeout running (it looks for _repeat): both
      timers.forEach((t) => {
        clearInterval(t);
        clearTimeout(t);
      });
      if (spaceSoon) clearTimeout(spaceSoon);
      spaceSoon = null;
      online.cancel();
      if (themePage.running) themePage.stop('');
      engine.stop();
    },
  };
}

module.exports = { makeCore, receiver, loadTheme, APP_ID, BASE_VERSION, THEME, REDLINE };
