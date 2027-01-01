'use strict';
// Live GPS: a live map of the roads round the car with Waze's reports on it. This file joins the app to the kit: it
// opens the car's services, keeps the app's state going four times a second, and draws the page that shows.
//
// An error that reaches the head unit ends the app, and the platform then wipes the app's data. So nothing here lets one
// through: it is logged once a minute at most, and the next picture starts anew.
//
// The platform allows an app 192 MB. Left alone, Node lets its garbage pile up well beyond that; with these two options
// it clears up earlier. They have to be set before the app has filled its memory.
try { require('v8').setFlagsFromString('--optimize_for_size'); require('v8').setFlagsFromString('--semi_space_growth_factor=1'); } catch (e) { /* a Node that has them not */ }
const mgu = require('./kit/mgu');
const G = require('./kit/gauges');
const { Hud } = require('./hud');
const { Voice } = require('./voice');
const { HMI, FULL } = require('./kit/display');
const { Pages, World, TABS, BUTTONS } = require('./pages');
const { C, text } = require('./look');

const TICK_MS = 250;
const SMOOTH_MS = 31;          // between two pictures of the map where the head unit's renderer draws
const CALM_MS = 120;           // and of a page that does not move
const SOFT_FPS = 3;            // where the app draws every pixel itself
const JAMMED = 4 * 1024 * 1024;  // bytes of pictures that wait for the renderer: no more are made until it takes them

// A clock that never jumps: the head unit sets its own while the app runs.
const START = Date.now(), FROM = process.hrtime();
function clock() { const t = process.hrtime(FROM); return START + t[0] * 1000 + Math.round(t[1] / 1e6); }

// The part of the drawing the driver sees, in the drawing's own pixels.
function areaOf(cv) {
  const p = cv.place;
  if (!p || !p.full) return { x: 0, y: 38, w: 1600, h: 482 };
  if (!cv.own) return { x: 12, y: 38, w: 1576, h: 482 };
  // Reading `extra` tells the kit that this page reaches down to the screen's edge.
  const down = 520 + (cv.extra || 0), oy = typeof p.oyTop === 'number' ? p.oyTop : p.oy;
  const x = Math.ceil((HMI.left - p.ox) / p.scale), y = Math.ceil((FULL.headH - oy) / p.scale);
  return { x, y, w: Math.floor((p.w - p.ox) / p.scale) - x, h: Math.min(down, Math.floor((p.h - oy) / p.scale)) - y };
}

function careful(log) {
  let at = -1e9;
  return (what, e) => {
    const now = clock();
    if (now - at < 60000) return;
    at = now;
    log.warn('live-gps ' + what + ': ' + String(e && e.stack || e).split('\n').slice(0, 4).join(' | '));
  };
}

mgu.run({
  async background(bg) {
    const complain = careful(bg.log);
    const world = new World({
      dataDir: bg.dataDir, version: bg.spec && bg.spec.version, signals: bg.signals, log: bg.log, now: clock,
      get: key => bg.settings.get(key), set: (key, value) => bg.settings.set(key, value),
    });
    const hud = world.hudDisplay = new Hud();
    const voice = world.voice = new Voice(bg.signals);
    let timer = null;
    const tick = () => {
      try {
        world.tick();
        hud.update(world, clock());
      } catch (e) {
        hud.close('Update error');
        complain('tick', e);
        return;
      }
      try { voice.update(world, clock()); } catch (e) { complain('speech', e); }
    };
    // The Store starts the package at boot. With background updates off, wait
    // for a visible page before starting the timer and reading vehicle data.
    world.wake = () => {
      if (timer || world.stopped) return;
      timer = setInterval(tick, TICK_MS);
      try { world.open(); } catch (e) { complain('open', e); }
    };
    const stop = () => { clearInterval(timer); voice.stop(); hud.close(); try { world.stop(); } catch (e) { /* on the way out */ } };
    bg.app.on('shutdown', stop);
    process.once('exit', stop);
    if (world.setting('background') === true && world.keys.get()) world.wake();
    return world;
  },

  async start(ctx) {
    const world = ctx.background, complain = careful(ctx.log);
    if (!world) { ctx.log.warn('live-gps: the background did not start'); return; }
    const pages = new Pages(world);
    // Where the last finger came down, in the drawing's own pixels.
    pages.key.finger = () => (ctx.display && ctx.display.downAt) || null;
    // The first thing the app needs is its key. The simulated drive needs none.
    if (!world.keys.get() && ctx.settings.get('simulate') !== true) pages.open(TABS.indexOf('API key'));
    const run = (what, fn) => { try { return fn(); } catch (e) { complain(what, e); return undefined; } };

    ctx.ui.onClick('BTN_PAGE', () => run('button', () => pages.open((pages.page + 1) % TABS.length)));
    BUTTONS.forEach((id, i) => {
      ctx.ui.onClick(id, () => run('button', () => pages.bar(i)));
      if (ctx.hideButton) ctx.hideButton(id);
    });
    if (ctx.onTab) ctx.onTab(i => run('tab', () => pages.open(i)));
    if (ctx.onTap) ctx.onTap((x, y) => run('tap', () => pages.tap(x, y)));
    if (ctx.onScroll) ctx.onScroll(dy => run('scroll', () => pages.scroll(dy)) === true);

    // The bar's buttons change their names with the page. Only the head unit's own bar shows them.
    let named = -1;
    const names = () => {
      if (named === pages.page) return;
      named = pages.page;
      pages.names().forEach((label, i) => { try { Promise.resolve(ctx.ui.text(BUTTONS[i], label)).catch(() => {}); } catch (e) { /* the old name stays */ } });
    };

    // What the controller is on can go away under it: Stop ends the trip, a row leaves the list. The nearest one left
    // takes its place, and on another page that page's tab. With nothing there, a push to the left closes the app.
    const at = { page: -1, x: 0, y: 0 };
    const hold = (targets) => {
      const d = ctx.display, key = d && !d.sheet && typeof d._focus === 'function' ? String(d.focusKey || '') : '';
      if (key.slice(0, 4) !== 'tgt:') return;
      let best = null, far = Infinity;
      for (let i = 0; i < targets.length; i++) {
        const t = targets[i], x = t.x + t.w / 2, y = t.y + t.h / 2, m = Math.hypot(x - at.x, y - at.y);
        if ('tgt:' + t.key === key) { at.page = pages.page; at.x = x; at.y = y; return; }
        if (m < far) { far = m; best = t; }
      }
      if (at.page !== pages.page) d._focus({ k: 'tab:' + pages.page, tab: pages.page });
      else if (best) d._focus({ k: 'tgt:' + best.key, tgt: best });
    };

    let drawnAt = -1e9;
    ctx.loop('MAIN', SOFT_FPS, () => {
      world.wake();
      const now = clock(), smooth = !!(ctx.display && ctx.display.active && ctx.display.active('MAIN'));
      if (smooth && !pages.fresh && now - drawnAt < (pages.page === 0 ? SMOOTH_MS : CALM_MS)) return undefined;
      const gpu = smooth && ctx.display.gpu, wire = gpu && gpu.sock;
      if (wire && wire.bufferSize > JAMMED) return undefined;
      const dt = Math.max(0, Math.min(1000, now - drawnAt)), cv = ctx.canvas(1600, 520), area = areaOf(cv);
      drawnAt = now;
      try {
        pages.draw(cv, area, now, dt, smooth);
      } catch (e) {
        complain('picture', e);
        cv.fillRect(0, 0, 1600, 600, C.page);
        text(cv, 'This page could not be drawn. The app tries again.', 800, 300, 30, C.dim, { align: 'center' });
      }
      G.frame(cv, ctx.theme(), TABS, pages.page, world.demo ? [{ text: 'SIMULATED', color: C.warn }] : []);
      names();
      run('controller', () => hold(cv.targets));
      return ctx.ui.image('MAIN_GFX', cv);
    });
  },
});
