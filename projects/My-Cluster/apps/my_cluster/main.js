'use strict';
/**
 * My Cluster - your own idv7lol themes on the whole instrument cluster of a BMW iDrive 7 (MGU)
 * car, only in the driving modes you choose.
 *
 * The app runs on the head unit (Node 8). core.js does the work: it reads the car's signals,
 * loads a theme compiled by the idv7lol Studio and draws it through the cluster-render service
 * in the driving modes the driver gives a theme (Settings > Theme per driving mode; Comfort only
 * at first; since 0.2.2 each mode may have a theme of its own). It
 * starts with the head unit, with or without this screen. This file is the app's own page on the
 * central display (drawn by page.js): the themes in the car and the ones on offer online, the
 * libraries they come from, the theme page's address and code, the car's data and diagnostics.
 * Everything else is in the Settings the kit builds from app.json.
 *
 * Made on 2026-12-05 for My Cluster from main.js of idv7lol 0.2.34
 * (https://github.com/ALMSTRA/idv7lol, Copyright (C) 2026 idv7lol contributors,
 * GPL-3.0-or-later). What is different: the work moved to core.js so that it runs without the
 * screen; the online store, its tab and the classic text screen are gone; the Palette button is
 * the Theme page button (the palette stays in Settings).
 * Changed on 2026-12-06: the Themes tab goes through the themes in the car and then the ones the
 * libraries offer online (core.js online); while one of those is in the middle the Theme page
 * button is Install. The Libraries tab lists the libraries and takes the name of one more.
 * Changed on 2026-12-11 (0.2.2): two rows at the bottom of Settings, "Theme per driving mode"
 * (drive_themes.js) and "Theme options" (the options inside the theme on show and its readout
 * slots, options.js); the Themes tab steps through the Theme setting's theme.
 * Changed on 2026-12-12 (0.2.4): a third row there, "Theme", lists every theme in the car
 * (setting_theme.js); the kit's own Theme drop-down, with only the three that come with the app, is
 * gone (it put Night Minimal back at a start).
 * Changed on 2026-12-12 (0.2.5): in the Themes tab a theme of the car that was sent or downloaded
 * has a Delete button, pressed twice (Delete, then Yes, delete), as Install is for one on offer.
 * Changed on 2026-12-12 (0.2.6): how much room there is (space.js), in a Storage line on the
 * Status tab and a Storage row in Settings; in the Themes tab the room left beside a theme on
 * offer and what a theme of the car takes.
 *
 * Safety: off by default; see core.js. Nothing is written to the vehicle.
 */
const mgu = require('./kit/mgu');
const qr = require('./kit/qr');
const G = require('./kit/gauges');
const page = require('./page');
const driveMode = require('./mode');
const themeList = require('./setting_theme');
const { PREFIX } = require('./usb_themes');
const { bytes: spaceText } = require('./space');
const { makeCore, REDLINE } = require('./core');

const W = page.W,
  H = page.H;
const formatLabel = page.ascii;
const LIB_TAB = page.MODERN_TABS.indexOf('Libraries');
const UPLOAD_TAB = page.MODERN_TABS.indexOf('Theme page');
const DATA_TAB = page.MODERN_TABS.indexOf('Data');
// the two rows of this app at the bottom of Settings: added once, the kit keeps them
let rowsAdded = false;

mgu.run({
  /** With or without the screen: the head unit starts the app by itself (app.json "autostart"). */
  async background(bg) {
    return makeCore(bg);
  },

  async start(ctx) {
    const { ui, settings, log } = ctx;
    // (no background: a start in the kit's safe mode, where Show is off)
    const core = ctx.background || makeCore(ctx);
    const { vehicle, engine, library, themePage, online } = core;
    const version = core.version;
    // At the bottom of Settings, where the kit draws its own rows: the Theme setting with every
    // theme in the car, a theme (or Off) for each driving mode, and the options inside the theme
    // on show with its readout slots.
    if (ctx.settingsRow && !rowsAdded) {
      rowsAdded = true;
      const sheet = require('./kit/sheet');
      ctx.settingsRow({
        label: 'Theme',
        value: () => core.nameOf(core.pickedKey()),
        open: () => themeList.sheetOf(sheet, core.themeSheet()),
      });
      ctx.settingsRow({
        label: 'Theme per driving mode',
        value: () => core.modeSummary(),
        open: () => sheet.listSheet(core.modeSheet(), 'Theme per driving mode'),
      });
      ctx.settingsRow({
        label: 'Theme options',
        value: () => core.optionSummary(),
        open: () =>
          require('./options').optionsOf(core.current().theme).length
            ? sheet.listSheet(core.optionSheet(), 'Theme options')
            : null,
      });
      // 0.2.6: the room My Cluster has left and the head unit's free space (space.js); a press asks again
      ctx.settingsRow({
        label: 'Storage',
        value: () => core.space.short(),
        open: () => {
          core.refreshSpace(true);
          return null;
        },
      });
    }

    let tab = 0; // index into page.MODERN_TABS
    let drawn = null; // what the last frame showed: the page is drawn again only when it changes
    let dragX = 0; // Themes tab: how far a finger has pulled the sketches sideways (page px)
    let touchDown = null; // where that finger went down
    let dragBusy = false; // a frame of that pull is being drawn
    let browse = null; // Themes tab: the theme on offer online that is in the middle (its key), or null: the theme on show
    let armed = false; // Install was pressed once: the next press installs
    let delArmed = null; // the key of the theme Delete was pressed on once: the next press deletes it
    let delNote = ''; // why a theme could not be deleted, until the Themes tab moves on
    let wasOnline = false; // a tab with online themes was the one on show at the last frame
    let typing = null; // Libraries tab: the name of a library as typed so far, or null
    let libArmed = ''; // the id of the library Remove was pressed on once
    let libNote = '';
    let libBad = false;
    const redraw = () => {
      drawn = null;
    };

    const modeModel = () => {
      const m = core.modeNow();
      return {
        ok: m.ok,
        why: m.why,
        name: m.mode ? driveMode.nameOf(m.mode) : '',
        where: core.modeSummary(),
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
      'Theme per mode: ' +
      core.modeSummary() +
      '   ·   Bottom strip: ' +
      (settings.get('bottomStrip') === 'layout'
        ? 'covered by the layout'
        : "the car's own (no black boxes)") +
      '   ·   Theme page: ' +
      (themePage.running ? 'on' : 'off') +
      '   ·   Online themes: ' +
      (core.onlineOn() ? 'on' : 'off');

    /* ---------- the Themes tab: the themes in the car, then the ones on offer online ---------- */
    const picker = () => {
      const keys = core.themeKeys();
      const offers = core.onlineOn() ? online.entries() : [];
      const items = keys
        .map((key) => ({ key }))
        .concat(offers.map((entry) => ({ key: 'online:' + entry.key, entry })));
      let at = browse ? items.findIndex((it) => it.key === browse) : -1;
      if (at < 0) {
        // (the theme that was on offer is in the car now, or its library is gone)
        browse = null;
        armed = false;
        at = Math.max(0, keys.indexOf(core.pickedKey()));
      }
      return { items, at, keys };
    };
    /** The groups the Themes tab goes through: the car's themes, then each library with an offer. */
    const groupsOf = (p) => {
      const groups = [{ id: '', name: 'In the car', first: -1, count: p.keys.length }];
      p.items.forEach((it, i) => {
        if (!it.entry) return;
        const last = groups[groups.length - 1];
        if (last.id === it.entry.source.id) last.count++;
        else groups.push({ id: it.entry.source.id, name: it.entry.source.name, first: i, count: 1 });
      });
      return groups;
    };
    const groupAt = (p, groups) => {
      const it = p.items[p.at];
      return it && it.entry ? Math.max(0, groups.findIndex((g) => g.id === it.entry.source.id)) : 0;
    };

    /* ---------- the Theme page tab ---------- */
    const codes = {};
    /** An address as a QR code, the smallest that holds it (kept: there are two of them at most). */
    const pageCode = (url) => {
      if (!codes[url]) {
        const bytes = Buffer.from(url, 'utf8');
        let v = 1;
        while (v < 40 && qr.capacity(v, 'M') < bytes.length) v++;
        codes[url] = qr.encode(bytes, { version: v, ecl: 'M' });
      }
      return codes[url];
    };

    /* ---------- the Libraries tab ---------- */
    const STANDING = 'A library is added or removed only while the car stands still.';
    const librariesModel = () => {
      const on = core.onlineOn();
      const say = (text, bad) => {
        libNote = text;
        libBad = !!bad;
        return show();
      };
      return {
        format: formatLabel,
        on,
        blocked: on ? online.blocked() : '',
        libraries: online.summary(),
        // idv7lol.com's page for this car: its code is made the first time it is shown
        qr: on && typing === null && online.phoneUrl() ? pageCode(online.phoneUrl()) : null,
        note: libNote || (on ? online.note : ''),
        bad: libBad,
        armed: libArmed,
        add: () => {
          libArmed = '';
          if (core.moving()) return say(STANDING, true);
          typing = '';
          return say('');
        },
        remove: (id) => {
          if (core.moving()) return say(STANDING, true);
          if (libArmed !== id) {
            libArmed = id;
            return say('Take it off the list? Its themes in the car stay. Press Yes, remove.');
          }
          libArmed = '';
          const why = online.remove(id);
          return say(why || 'Taken off the list.', !!why);
        },
        typing:
          typing === null
            ? null
            : {
                text: typing,
                key: (ch) => {
                  if (typing !== null && typing.length < 141) typing += ch;
                  return say('');
                },
                back: () => {
                  if (typing) typing = typing.slice(0, -1);
                  return say('');
                },
                cancel: () => {
                  typing = null;
                  return say('');
                },
                done: () => {
                  if (core.moving()) {
                    typing = null;
                    return say(STANDING, true);
                  }
                  const why = online.add(typing || '');
                  if (why) return say(why, true);
                  typing = null;
                  return say(
                    'Added. Its themes show in the Themes tab once its list has come.' +
                      (on ? '' : ' Online themes are off (Settings).'),
                  );
                },
              },
      };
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
        const p = picker();
        const n = p.items.length;
        const sketch = (it) => {
          if (it.entry) return { theme: it.entry.item.theme, palette: 'store' };
          if (it.key === current.key) return { theme: current.theme, palette: pid };
          const th = core.sketchOf(it.key);
          return th ? { theme: th, palette: th.paletteSelection.default } : null;
        };
        const side = (step) => {
          if (n < 2 || (n === 2 && step < 0)) return null;
          return sketch(p.items[(p.at + step + n) % n]);
        };
        const here = p.items[p.at];
        const groups = groupsOf(p);
        const next = groups[(groupAt(p, groups) + 1) % groups.length];
        const m = {
          format: formatLabel,
          themes: [side(-1), sketch(here), side(1)],
          state,
          layers: current.theme.layers,
          paletteName: settings.get('palette') === 'auto' ? 'Auto (' + pid + ')' : pid,
          note: delNote || core.note() || (core.onlineOn() ? online.note : ''),
          line: settingsLine(),
          count: n,
          at: p.at + 1,
          dx: dragX,
          go: stepTheme,
          jump: groups.length > 1 ? { label: next.name + ' (' + next.count + ')', run: jumpGroup } : null,
          // a long list (a library may offer dozens): ten at a time too
          skip: n > page.THEMES.long ? stepTheme : null,
          // a theme of the car that a library lists too is not offered again: say where it is
          alsoIn: !here.entry && core.onlineOn() ? online.alsoIn(here.key) : null,
        };
        if (here.entry) {
          const e = here.entry;
          const wrong = e.store.error || online.blocked();
          m.layers = e.item.layers;
          const room = core.space.room();
          m.offer = {
            source: e.source.name,
            unchecked: !!e.source.added,
            author: e.item.author,
            version: e.item.version,
            size: e.item.size,
            // what My Cluster may still write (space.js room), shown next to the theme's size
            room: room === null ? '' : spaceText(room) + ' free',
            status: e.status,
            progress: online.progressOf(e),
            bad: !!wrong,
          };
          m.note =
            wrong ||
            (armed
              ? (e.status === 'other'
                  ? 'This takes the place of the theme with the same id that is in the car. '
                  : 'Install ' + e.item.name + '? ') + 'Press Yes, install. Theme leaves it.'
              : e.status === 'update'
                ? 'Another version of this theme is in the car. Install fetches this one.'
                : 'Install fetches this theme and puts it on show. Theme goes to the next one.');
          m.act = {
            label: armed ? 'Yes, install' : 'Install',
            run: installOffer,
            primary: true,
            busy: online.busy,
          };
        } else if (deletable(here.key)) {
          // a theme of the car that was sent or downloaded: what it takes (Delete gives it back)
          m.size = spaceText(library.bytesOf(here.key)) + ' in the car';
          // Delete, pressed twice
          const sure = delArmed === here.key;
          if (sure)
            m.note =
              'Delete ' + core.nameOf(here.key) + ' from the car? Press Yes, delete. Theme leaves it.';
          m.act = { label: sure ? 'Yes, delete' : 'Delete', run: deleteHere, danger: true };
        }
        page.themesPage(cv, t, m);
      } else if (tab === LIB_TAB) {
        page.librariesPage(cv, t, librariesModel());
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
            (st.textLayers ? '  ·  text layers: ' + st.textLayers : '') +
            (st.connected ? '  ·  cut-outs: ' + (core.client.cuts ? 'yes' : 'no') : '') +
            (core.checkControlOpen() ? ' (Check Control area free)' : ''),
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
            '  ·  layout for it: ' +
            (core.modeNow().ok ? core.current().theme.name : 'Off (factory cluster)') +
            (core.loadError() ? '  ·  ' + core.loadError() : '') +
            '  ·  shift programme ' +
            (text('transmission.mode') || '-'),
          fuel: [vs.fuel, settings.get('engineUnit') === 'on' ? '' : 'the engine unit is not asked (Settings)']
            .filter(Boolean)
            .join('  ·  '),
          providers: vs.providers,
          spaceLine: core.space.line(),
          themesLine:
            library.list().length +
            ' sent or downloaded  ·  ' +
            (core.note() ||
              (storage
                ? 'Themes cannot be saved: ' + storage
                : core.onlineOn()
                  ? 'Online themes: ' + (online.blocked() || online.firstError() || 'on')
                  : 'Online themes are off (Settings). The Theme page tab takes themes too.')),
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
      if (tab === 0) {
        const p = picker();
        const e = p.items[p.at].entry;
        const far = e ? online.progressOf(e) : null;
        parts.push(
          p.items.length,
          p.at,
          browse,
          armed,
          settingsLine(),
          online.note,
          online.busy,
          e ? e.status + '|' + e.store.error + '|' + online.blocked() : '',
          far === null ? '' : Math.round(far * 20),
          core.space.short(),
        );
      } else if (tab === LIB_TAB)
        parts.push(
          JSON.stringify(online.summary()),
          typing,
          libArmed,
          libNote,
          core.onlineOn(),
          online.blocked(),
          online.note,
          core.moving(),
        );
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

    // While a theme on offer is in the middle of the Themes tab, the bar's Theme page button
    // installs it.
    let barShown = '';
    const offering = () => {
      if (tab !== 0) return false;
      const p = picker();
      return !!p.items[p.at].entry;
    };
    const syncBar = () => {
      const want = offering() ? (armed ? 'armed' : 'offer') : 'main';
      if (want === barShown) return;
      barShown = want;
      if (!ui.text) return;
      const words = want === 'main' ? 'Theme page' : want === 'armed' ? 'Yes, install' : 'Install';
      Promise.resolve(ui.text('BTN_UPLOAD', words)).catch((e) => log.warn('bar: ' + e));
    };

    function render(force) {
      // the room there is, asked again while the Themes or Status tab is up (at most every 30 s)
      if (tab === 0 || tab === page.TEXT_TABS_FROM) core.refreshSpace(false);
      // the libraries are asked only while a tab that shows their themes is up (online.js look)
      const onlineTab = (tab === 0 || tab === LIB_TAB) && core.onlineOn();
      if (onlineTab) online.look(!wasOnline);
      wasOnline = onlineTab;
      // away from the Themes tab: back there, the theme on show is in the middle again
      if (tab !== 0) {
        armed = false;
        browse = null;
      }
      if (tab !== LIB_TAB) {
        typing = null;
        libArmed = '';
        libNote = '';
      }
      syncBar();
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
    /** The theme `step` places on, round the themes in the car and the ones on offer. */
    function stepTheme(step) {
      const p = picker();
      armed = false;
      delArmed = null;
      delNote = '';
      online.note = '';
      const n = p.items.length;
      if (n < 2) return show();
      const next = p.items[(p.at + step + n) % n];
      if (next.entry) browse = next.key;
      else {
        // a theme of the car in the middle is the theme on show
        browse = null;
        if (next.key !== core.current().key) core.chooseTheme(next.key);
      }
      return show();
    }
    /** The first theme of the next group: the car's own, then each library with themes on offer. */
    function jumpGroup() {
      const p = picker();
      const groups = groupsOf(p);
      if (groups.length < 2) return show();
      const next = groups[(groupAt(p, groups) + 1) % groups.length];
      armed = false;
      delArmed = null;
      delNote = '';
      online.note = '';
      browse = next.first < 0 ? null : p.items[next.first].key;
      return show();
    }
    /** A theme of the car that can be deleted: one that was sent or downloaded, not one of the app's own. */
    function deletable(key) {
      return String(key).indexOf(PREFIX) === 0;
    }
    /**
     * Delete the theme of the car in the middle of the Themes tab: asked once more first. The
     * Theme setting and a driving mode that had it go to another theme (core.js removeTheme).
     */
    function deleteHere() {
      const p = picker();
      const it = p.items[p.at];
      if (!it || it.entry || !deletable(it.key)) return show();
      if (delArmed !== it.key) {
        delArmed = it.key;
        delNote = '';
        return show();
      }
      delArmed = null;
      delNote = core.removeTheme(it.key);
      return show();
    }
    /** Install the theme on offer in the middle: asked once more first, then fetched and put on show. */
    function installOffer() {
      const p = picker();
      const it = p.items[p.at];
      if (!it.entry || online.busy) return show();
      if (!armed) {
        armed = true;
        return show();
      }
      armed = false;
      online.install(it.entry, (err, meta) => {
        if (!err && meta) {
          browse = null;
          if (meta.key !== core.current().key) core.chooseTheme(meta.key);
        }
        show();
      });
      return show();
    }
    ui.onClick('BTN_THEME', () => stepTheme(1));
    // Theme page: on (and its tab comes up), or off again. With a theme on offer in the middle
    // of the Themes tab the button is Install.
    ui.onClick('BTN_UPLOAD', () => {
      if (offering()) return installOffer();
      return core.togglePage().then(() => {
        if (themePage.running) tab = UPLOAD_TAB;
        return show();
      });
    });
    // Themes tab, where the kit hands the page a finger's whole gesture: the sketches follow it,
    // far enough sideways is the next theme (to the left) or the one before, and a tap on a
    // neighbour's sketch is that theme. Anywhere else the kit keeps the touch.
    if (ctx.onTouch)
      ctx.onTouch((phase, x, y) => {
        if (phase === 1) {
          touchDown = null;
          if (tab !== 0 || y < page.TOP || y > page.BOTTOM) return false;
          // the tab's two buttons are the kit's to press
          if (page.themeButtonAt(x, y)) return false;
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
      if (name !== 'MAIN') return;
      // the screen comes up again: the libraries are asked as when a tab opens
      wasOnline = false;
      if (on) redraw();
    });
    if (ui.onFocus)
      ui.onFocus((name, on) => {
        if (name === 'MAIN' && on) redraw();
      });

    ctx.loop('MAIN', 2, () => render(false));
    show();
  },
});
