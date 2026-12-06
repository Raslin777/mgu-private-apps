'use strict';
/**
 * My Cluster - your own idv7lol themes on the whole instrument cluster of a BMW iDrive 7 (MGU)
 * car, only in the driving modes you choose.
 *
 * The app runs on the head unit (Node 8). core.js does the work: it reads the car's signals,
 * loads a theme compiled by the idv7lol Studio and draws it through the cluster-render service
 * while the car is in a driving mode the setting "Show in" allows (Comfort only by default). It
 * starts with the head unit, with or without this screen. This file is the app's own page on the
 * central display (drawn by page.js): the themes, the theme page's address and code, the car's
 * data and diagnostics. Everything else is in the Settings the kit builds from app.json.
 *
 * Made on 2026-12-05 for My Cluster from main.js of idv7lol 0.2.34
 * (https://github.com/ALMSTRA/idv7lol, Copyright (C) 2026 idv7lol contributors,
 * GPL-3.0-or-later). What is different: the work moved to core.js so that it runs without the
 * screen; the online store, its tab and the classic text screen are gone; the Palette button is
 * the Theme page button (the palette stays in Settings).
 *
 * Safety: off by default; see core.js. Nothing is written to the vehicle.
 */
const mgu = require('./kit/mgu');
const qr = require('./kit/qr');
const G = require('./kit/gauges');
const page = require('./page');
const driveMode = require('./mode');
const { makeCore, REDLINE } = require('./core');

const W = page.W,
  H = page.H;
const formatLabel = page.ascii;
const UPLOAD_TAB = page.MODERN_TABS.indexOf('Theme page');
const DATA_TAB = page.MODERN_TABS.indexOf('Data');

mgu.run({
  /** With or without the screen: the head unit starts the app by itself (app.json "autostart"). */
  async background(bg) {
    return makeCore(bg);
  },

  async start(ctx) {
    const { ui, settings, log } = ctx;
    // (no background: a start in the kit's safe mode, where Show is off)
    const core = ctx.background || makeCore(ctx);
    const { vehicle, engine, library, themePage } = core;
    const version = core.version;

    let tab = 0; // index into page.MODERN_TABS
    let drawn = null; // what the last frame showed: the page is drawn again only when it changes
    let dragX = 0; // Themes tab: how far a finger has pulled the sketches sideways (page px)
    let touchDown = null; // where that finger went down
    let dragBusy = false; // a frame of that pull is being drawn
    const redraw = () => {
      drawn = null;
    };

    const modeModel = () => {
      const m = core.modeNow();
      return {
        ok: m.ok,
        why: m.why,
        name: m.mode ? driveMode.nameOf(m.mode) : '',
        where: driveMode.wordsOf(settings.get('showIn')),
      };
    };
    const stateNow = () => {
      const st = engine.status();
      const vs = vehicle.status();
      return page.stateOf({
        showing: core.showing(),
        connected: st.connected,
        failed: st.failed,
        shown: st.shown,
        hold: vehicle.hold(),
        held: st.held,
        demo: vs.demo,
        theme: core.current().theme.name,
        palette: st.palette,
        mode: modeModel(),
      });
    };
    const text = (id) => {
      const s = vehicle.store.get(id);
      return s && s.value !== undefined && s.value !== null ? String(s.value) : '';
    };
    /** The settings that decide what shows, in one line (Themes tab). */
    const settingsLine = () =>
      driveMode.wordsOf(settings.get('showIn')) +
      '   ·   Bottom strip: ' +
      (settings.get('bottomStrip') === 'layout'
        ? 'covered by the layout'
        : "the car's own (no black boxes)") +
      '   ·   Theme page: ' +
      (themePage.running ? 'on' : 'off');

    /* ---------- the Theme page tab ---------- */
    let codeFor = '';
    let codeQr = null;
    /** The page's address with its code as a QR code, the smallest that holds it. */
    const pageCode = (url) => {
      if (url !== codeFor) {
        const bytes = Buffer.from(url, 'utf8');
        let v = 1;
        while (v < 40 && qr.capacity(v, 'M') < bytes.length) v++;
        codeQr = qr.encode(bytes, { version: v, ecl: 'M' });
        codeFor = url;
      }
      return codeQr;
    };
    const uploadModel = () => {
      const info = themePage.info();
      const m = {
        format: formatLabel,
        on: info.running,
        qr: null,
        address: '',
        code: info.code,
        paired: info.paired,
        lines: null,
        note: '',
        bad: false,
        hint: '',
      };
      if (!info.running) {
        m.lines = [
          'The theme page is off',
          'Press Theme page to switch it on.',
          "A phone or PC on the car's Wi-Fi hotspot can then send a theme from idv7lol Studio to this app,",
          'pick the theme on show and remove a theme you sent. Nothing leaves the car.',
          'The page takes a theme file (.idv7theme) or a compiled theme (.idv7pkg).',
          'Themes also install from a USB stick: copy them to idv7lol/themes and plug it in.',
        ];
        m.note = core.pageError() || info.note || '';
        m.bad = !!core.pageError();
        return m;
      }
      if (info.url) {
        m.qr = pageCode(info.url);
        m.address = info.shown;
      } else m.address = "No network address yet: switch the car's hotspot on";
      m.note = core.moving()
        ? 'The car is moving: the page takes changes only while the car stands still.'
        : core.note();
      m.hint = 'Theme page: switch the page off again';
      return m;
    };

    function draw() {
      const t = ctx.theme();
      const cv = ctx.canvas(W, H).clear(t.bg);
      const st = engine.status();
      const vs = vehicle.status();
      const state = stateNow();
      const signals = vehicle.store;
      const current = core.current();
      const pid = core.paletteId();
      if (tab === 0) {
        const keys = core.themeKeys();
        const i = Math.max(0, keys.indexOf(current.key));
        const side = (step) => {
          if (keys.length < 2 || (keys.length === 2 && step < 0)) return null;
          const th = core.sketchOf(keys[(i + step + keys.length) % keys.length]);
          return th ? { theme: th, palette: th.paletteSelection.default } : null;
        };
        page.themesPage(cv, t, {
          format: formatLabel,
          themes: [side(-1), { theme: current.theme, palette: pid }, side(1)],
          state,
          layers: current.theme.layers,
          paletteName: settings.get('palette') === 'auto' ? 'Auto (' + pid + ')' : pid,
          note: core.note(),
          line: settingsLine(),
          count: keys.length,
          at: i + 1,
          dx: dragX,
          go: stepTheme,
        });
      } else if (tab === UPLOAD_TAB) {
        page.uploadPage(cv, t, uploadModel());
      } else if (tab === DATA_TAB) {
        const litres = signals.number('fuel.volume');
        const range = signals.number('vehicle.range');
        page.dataPage(cv, t, {
          format: formatLabel,
          theme: { theme: current.theme, palette: pid },
          state,
          mode: text('drive.mode'),
          source: vs.demo ? 'Demo' : vehicle.live() ? 'Live' : 'Not live',
          speed: signals.number('vehicle.speed'),
          mph: core.groups().indexOf('speed') >= 0,
          rpm: signals.number('engine.rpm'),
          redline: REDLINE,
          gear: text('transmission.gear'),
          programme: text('transmission.mode'),
          fuelPct: signals.number('fuel.level'),
          fuelText:
            (page.isNum(litres) ? page.fmt(litres) + ' l' : '') +
            (page.isNum(litres) && page.isNum(range) ? '  ·  ' : '') +
            (page.isNum(range) ? page.fmt(range) + ' km' : ''),
          oil: signals.number('engine.oil.temp'),
          coolant: signals.number('engine.coolant.temp'),
        });
      } else {
        const now = Date.now();
        const storage = core.storage();
        page.textPage(cv, t, tab - page.TEXT_TABS_FROM, {
          format: formatLabel,
          version,
          state,
          themeLine:
            current.theme.name +
            '  ·  ' +
            current.theme.layers +
            ' layers  ·  ' +
            current.theme.compiledWith,
          rendererLine:
            (st.connected ? 'connected (' + st.backend + ')' : 'not connected') +
            '  ·  panel: ' +
            st.target +
            '  ·  refused ops: ' +
            st.refused +
            (st.map ? '  ·  map: ' + String(st.map).slice(0, 48) : '') +
            (st.textLayers ? '  ·  text layers: ' + st.textLayers : ''),
          carLine:
            (vs.demo ? 'DEMO' : vehicle.live() ? 'live' : 'not live') +
            '  ·  ' +
            page.fmt(signals.number('vehicle.speed')) +
            ' km/h  ·  ' +
            page.fmt(signals.number('engine.rpm')) +
            ' rpm  ·  gear ' +
            (text('transmission.gear') || '-') +
            '  ·  oil ' +
            page.fmt(signals.number('engine.oil.temp')) +
            '°  ·  coolant ' +
            page.fmt(signals.number('engine.coolant.temp')) +
            '°',
          modeLine:
            (text('drive.mode') || 'not named by the car yet') +
            '  ·  Show in: ' +
            driveMode.wordsOf(settings.get('showIn')) +
            '  ·  shift programme ' +
            (text('transmission.mode') || '-'),
          fuel: [vs.fuel, settings.get('engineUnit') === 'on' ? '' : 'the engine unit is not asked (Settings)']
            .filter(Boolean)
            .join('  ·  '),
          providers: vs.providers,
          usb:
            library.list().length +
            ' sent or from USB  ·  ' +
            (core.note() ||
              (storage
                ? 'Themes cannot be saved: ' + storage
                : 'Send themes with the Theme page tab, or copy them to idv7lol/themes on a USB stick.')),
          demo: vs.demo,
          signals: signals
            .ids()
            .sort()
            .map((id) => {
              const s = signals.get(id);
              const v = typeof s.value === 'number' ? Math.round(s.value * 100) / 100 : s.value;
              return {
                text: id + '  =  ' + v + '   (' + Math.round((now - s.at) / 100) / 10 + ' s)',
                fresh: s.valid && now - s.at < 3000,
              };
            }),
          raw: Object.keys(vs.raw).map((k) => k + ': ' + vs.raw[k]),
          connected: st.connected,
          lines: (engine.rendererStatus || 'open this page with the layout showing')
            .split('\n')
            .filter((l) => !/effect of my_cluster/.test(l)),
          footer:
            'messages sent: ' +
            st.messages +
            '   layers: ' +
            st.layers +
            '   targets: ' +
            st.targets,
          versions:
            'Versions: app ' +
            version +
            '  ·  made from idv7lol ' +
            core.baseVersion +
            '  ·  theme ' +
            current.theme.version +
            '  ·  compiler ' +
            current.theme.compiledWith,
        });
      }
      G.frame(cv, t, page.MODERN_TABS, tab, [vs.demo && { text: 'DEMO' }]);
      return cv;
    }

    /** What the page shows now, as one string: it is drawn again only when this changes. */
    function shownNow() {
      const signals = vehicle.store;
      const state = stateNow();
      const parts = [
        'm' + tab,
        state.label,
        state.detail,
        core.current().key,
        core.paletteId(),
        settings.get('palette'),
        core.note(),
        ctx.theme().name,
        Math.round(dragX / 4),
        core.groups().join(','),
      ];
      const n = (id, step) => {
        const v = signals.number(id);
        return page.isNum(v) ? Math.round(v / step) * step : '-';
      };
      if (tab === 0) parts.push(core.themeKeys().length, settingsLine());
      else if (tab === UPLOAD_TAB) {
        const info = themePage.info();
        parts.push(
          info.running,
          info.paired,
          info.code,
          info.shown,
          info.note,
          core.pageError(),
          core.moving(),
        );
      } else if (tab === DATA_TAB)
        parts.push(
          n('vehicle.speed', 1),
          n('engine.rpm', 20),
          text('transmission.gear'),
          text('transmission.mode'),
          text('drive.mode'),
          n('fuel.level', 1),
          n('fuel.volume', 1),
          n('vehicle.range', 1),
          n('engine.oil.temp', 1),
          n('engine.coolant.temp', 1),
          vehicle.status().demo,
          vehicle.live(),
        );
      // the text pages show values and their ages: twice a second (About: never by itself)
      else if (tab - page.TEXT_TABS_FROM !== 3) parts.push(Math.floor(Date.now() / 500));
      return parts.join('|');
    }

    function render(force) {
      const now = shownNow();
      if (!force && now === drawn) return Promise.resolve();
      drawn = now;
      return ui.image('MAIN_GFX', draw());
    }
    // A button's own frame at once; a failure there is logged, never thrown at the kit.
    const show = () => render(true).catch((e) => log.warn('page: ' + ((e && e.stack) || e)));
    // a theme that arrived, the theme page going on or off, the driving mode: the next frame shows it
    core.onChange(redraw);

    ui.onClick('BTN_SHOW', () => {
      settings.set('show', core.showing() ? 'off' : 'on');
      return show();
    });
    function stepTheme(step) {
      core.stepTheme(step);
      return show();
    }
    ui.onClick('BTN_THEME', () => stepTheme(1));
    // Theme page: on (and its tab comes up), or off again
    ui.onClick('BTN_UPLOAD', () =>
      core.togglePage().then(() => {
        if (themePage.running) tab = UPLOAD_TAB;
        return show();
      }),
    );
    // Themes tab, where the kit hands the page a finger's whole gesture: the sketches follow it,
    // far enough sideways is the next theme (to the left) or the one before, and a tap on a
    // neighbour's sketch is that theme. Anywhere else the kit keeps the touch.
    if (ctx.onTouch)
      ctx.onTouch((phase, x, y) => {
        if (phase === 1) {
          touchDown = null;
          if (tab !== 0 || y < page.TOP || y > page.BOTTOM) return false;
          touchDown = { x, y, far: 0 };
          return true;
        }
        if (!touchDown) return false;
        const dx = x - touchDown.x;
        touchDown.far = Math.max(touchDown.far, Math.abs(dx), Math.abs(y - touchDown.y));
        if (phase === 2) {
          dragX = Math.abs(dx) < 12 ? 0 : dx;
          // a frame per move, one at a time (the page's own loop runs twice a second)
          if (!dragBusy) {
            dragBusy = true;
            const done = () => {
              dragBusy = false;
            };
            render(true).then(done, done);
          }
          return true;
        }
        const down = touchDown;
        touchDown = null;
        dragX = 0;
        if (Math.abs(dx) >= page.THEMES.swipe) stepTheme(dx < 0 ? 1 : -1);
        else if (down.far < 30 && page.themeAt(x, y)) stepTheme(page.themeAt(x, y));
        else show();
        return true;
      });
    // Page: the next tab (the kit leaves this button out where its tabs can be tapped)
    ui.onClick('BTN_PAGE', () => {
      tab = (tab + 1) % page.MODERN_TABS.length;
      return show();
    });
    ctx.onTab((i) => {
      if (i === tab || i < 0 || i >= page.MODERN_TABS.length) return;
      tab = i;
      show();
    });
    if (ctx.onLayout) ctx.onLayout(redraw);
    ui.onVisible((name, on) => {
      if (name === 'MAIN' && on) redraw();
    });
    if (ui.onFocus)
      ui.onFocus((name, on) => {
        if (name === 'MAIN' && on) redraw();
      });

    ctx.loop('MAIN', 2, () => render(false));
    show();
  },
});
