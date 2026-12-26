'use strict';
// main.js as the head unit runs it: the kit's own display and settings, with a stand-in for the renderer (which takes
// the pictures and sends touches and the controller) and for the car's interface. No network: the app finds no lease.
const fs = require('fs');
const net = require('net');
const path = require('path');
const Module = require('module');
const EventEmitter = require('events');
const { folder } = require('./temp.cjs');

const root = path.join(__dirname, '..'), app = path.join(root, 'apps', 'ghost_race'), runtime = path.join(root, '.cache', 'idrive-kit', 'kit', 'runtime');
const HERE = fs.existsSync(path.join(runtime, 'display.js'));
const FRAME = 7, PLACE = 2, CLAIM = 9, READY = 101, TICK = 102, TOUCH = 105, X_READY = 0x4d520101, X_STATE = 0x4d520102, X_CCU = 0x4d520103;
const sleep = ms => new Promise(done => setTimeout(done, ms));
const u32 = (...a) => Buffer.from(new Uint32Array(a).buffer);
function msg(type, p) {
  const b = Buffer.alloc(8 + p.length + ((4 - (p.length & 3)) & 3));
  b.writeUInt32LE(type, 0); b.writeUInt32LE(b.length - 8, 4); p.copy(b, 8);
  return b;
}

// A renderer that takes every picture at once. seen: how many, the largest in bytes, the last one, where it goes.
function renderer(address) {
  const seen = { frames: 0, most: 0, last: null, place: null, claims: 0, sock: null };
  const server = net.createServer((sock) => {
    let buf = Buffer.alloc(0);
    seen.sock = sock;
    const send = (t, p) => { if (!sock.destroyed) sock.write(msg(t, p)); };
    seen.send = send;
    send(X_READY, u32(1, 1, 7));
    send(READY, u32(4, 1920, 720, 1));
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 8) {
        const t = buf.readUInt32LE(0), n = buf.readUInt32LE(4);
        if (buf.length < 8 + n) break;
        const p = buf.slice(8, 8 + n);
        buf = buf.slice(8 + n);
        if (t === PLACE) seen.place = { x: p.readInt32LE(0), y: p.readInt32LE(4), scale: p.readFloatLE(16), ox: p.readFloatLE(20), oy: p.readFloatLE(24) };
        else if (t === CLAIM) seen.claims++;
        else if (t === FRAME) {
          if (!seen.frames) send(X_STATE, u32(1, 1, 1));
          seen.frames++; seen.most = Math.max(seen.most, n); seen.last = Buffer.from(p);
          send(TICK, u32(seen.frames, 0));
        }
      }
    });
    sock.on('error', () => {});
  });
  return new Promise(done => server.listen(address, () => done({ server, seen })));
}

// opts: settings, software (no renderer), feed, serial (what the head unit says when asked for its serial number). Gives { ctx, world, seen, display, tap, turn, press, push, frames, end }.
async function headUnit(opts) {
  const o = opts || {}, dataDir = o.dataDir || folder('hu');
  const address = process.platform === 'win32' ? '\\\\.\\pipe\\ghost-race-' + process.pid + '-' + Math.random().toString(36).slice(2) : path.join(dataDir, 'render.sock');
  const draws = o.software ? null : await renderer(address);
  process.env.MGU_RENDERD_SOCKET = address;
  ['MGU_RENDERER', 'MGU_RENDERD_FILE', 'MGU_RENDERD_PROTO', 'MGU_NO_GRAB'].forEach((k) => { delete process.env[k]; });
  if (o.software) process.env.MGU_RENDERER = 'software';
  const stat = fs.statSync;
  fs.statSync = function (p) { return p === address ? { isSocket: () => true } : stat.apply(fs, arguments); };

  // The kit's modules: the ones that draw are its own, the one that needs the car's software is this stand-in.
  let impl = null;
  const load = Module._load;
  Module._load = function (name, parent) {
    if (parent && path.dirname(parent.filename || '') === app && name.indexOf('./kit/') === 0) {
      if (name === './kit/mgu') return { run: (i) => { impl = i; } };
      return load.call(this, path.join(runtime, name.slice(6)), parent);
    }
    return load.apply(this, arguments);
  };
  const cached = Object.keys(require.cache).filter(k => k.indexOf(runtime) === 0 || path.dirname(k) === app);
  cached.forEach((k) => { delete require.cache[k]; });
  require(path.join(app, 'main.js'));
  Module._load = load;
  const { Display } = require(path.join(runtime, 'display')), themes = require(path.join(runtime, 'themes'));

  const spec = JSON.parse(fs.readFileSync(path.join(app, 'app.json'), 'utf8'));
  const lines = [], put = level => (...a) => lines.push(level + ' ' + a.map(x => String((x && x.stack) || x)).join(' '));
  const log = { info: put('info'), warn: put('warn'), error: put('error'), debug() {}, lines };
  // The kit's own settings, cut out of its mgu.js, which cannot be loaded without the car's software.
  if (o.settings) fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify(o.settings));
  const mgu = fs.readFileSync(path.join(runtime, 'mgu.js'), 'utf8'), cut = mgu.slice(mgu.indexOf('class Settings {'), mgu.indexOf('/* ---------------- UI wrapper'));
  const Settings = new Function('fs', 'path', 'DATA_DIR', 'log', cut + '\nreturn Settings;')(fs, path, dataDir, log);
  const settings = new Settings(spec.settings), values = settings.values;
  const comps = {}, comp = n => comps[n] || (comps[n] = new EventEmitter()), subs = {}, vis = {}, visH = [], names = {}, soft = { images: 0, last: null };
  const setVisible = (n, on) => { vis[n] = on; visH.forEach(f => f(n, on)); };
  const ui = {
    rhmi: { getByName: comp }, comp, onVisible: f => visH.push(f), isVisible: n => !!vis[n], hasFocus: () => true, onFocus() {}, _invalidate() {},
    onClick: (n, f) => comp(n).on('action', () => Promise.resolve().then(() => f({})).catch(e => log.error('click ' + n, e))),
    text(n, t) { names[n] = t; display.label(n, t); return Promise.resolve(); }, visible: () => Promise.resolve(), close: () => { setVisible('MAIN', false); return Promise.resolve(); },
    open: (n) => { setVisible(n, true); return Promise.resolve(); },
    image: (n, cv) => display.present(n, cv, (name, c) => { soft.images++; soft.last = c; return Promise.resolve(); }),
  };
  const display = new Display(ui, log, spec, settings, () => themes.theme(settings.get('theme')));
  const signals = { watch(iface, instance, h) { (subs[iface] = subs[iface] || []).push(h); return Promise.resolve({ iface, available: true, shutdown() {} }); } };
  let hear = null; const asked = [];
  if (o.serial) Object.assign(signals, { proxy: i => (/InternalTasu$/.test(i) ? Promise.resolve({}) : Promise.reject(new Error('not here'))), on: (p, n, f) => { hear = f; return Promise.resolve(); }, onAvailable: (p, f) => { f(true); return Promise.resolve(); },
    call: (p, n, a) => { asked.push([a.targetAddress, a.serviceID].concat(Array.from(a.udsData))); setImmediate(() => hear({ udsResponse: Buffer.from([0, 0, 0, 0, 0, 0, a.targetAddress, 0, 0, 0x62, 0xF1, 0x8C].concat(Array.from(Buffer.from(o.serial)))) })); return Promise.resolve('NO_ERROR'); } });
  const bus = new EventEmitter(), spent = [];
  const background = await impl.background({ app: bus, log, settings, signals, spec, dataDir });
  let timer = null, running = false, ended = false;
  const ctx = {
    app: bus, ui, settings, log, spec, dataDir, display, background, signals, theme: () => themes.theme(settings.get('theme')),
    onTab(f) { display.onTab = f; }, onTap(f) { display.onTap = f; }, onScroll(f) { display.onScroll = f; }, onLayout(f) { display.onLayout(f); },
    hideButton(id) { display.hideButton(id); }, canvas: (w, h) => display.canvas(w, h),
    // As the kit's own loop: with the renderer once for each tick of it, else `fps` times a second.
    loop(name, fps, fn) {
      const plan = () => { if (!ended && timer === null && !running) timer = setTimeout(tick, display.active(name) ? (display.gpu.waiting ? 250 : 16) : 1000 / fps); };
      const tick = async () => {
        timer = null;
        if (ended || running || !vis[name]) { plan(); return; }
        running = true;
        const t = process.hrtime();
        try { await fn(); } catch (e) { log.error('loop ' + name, e); }
        const d = process.hrtime(t);
        spent.push(d[0] * 1e3 + d[1] / 1e6);
        running = false;
        plan();
      };
      display.onTick(() => { if (ended || running) return; if (timer !== null) { clearTimeout(timer); timer = null; } if (display.active(name)) tick(); else plan(); });
      plan();
    },
  };
  // The settings page of the kit, as its mgu.js opens it.
  const { listSheet } = require(path.join(runtime, 'sheet'));
  ui.onClick('BTN_SETTINGS', () => { if (display.sheet) { display.closeSheet(); return; } const sh = listSheet(settings, null, { version: spec.version }); sh.settings = true; display.openSheet(sh); });
  await impl.start(ctx);
  setVisible('MAIN', true);

  const seen = draws ? draws.seen : null;
  const touch = (phase, x, y) => { const b = Buffer.alloc(12); b.writeUInt32LE(phase, 0); b.writeFloatLE(x, 4); b.writeFloatLE(y, 8); seen.send(TOUCH, b); };
  let knob = 0;
  const ccu = (press, tilt) => { const b = Buffer.alloc(5); b.writeUInt16BE(knob & 0xffff, 1); b[3] = press; b[4] = tilt; seen.send(X_CCU, b); };
  const unit = {
    ctx, world: background, seen, display, soft, log, values, names, spent, subs, dataDir, setVisible, asked,
    async tap(x, y) { touch(1, x, y); await sleep(20); touch(3, x, y); await sleep(60); },
    async drag(x, y, to) { touch(1, x, y); for (let i = 1; i <= 8; i++) { touch(2, x, y + (to - y) * i / 8); await sleep(12); } touch(3, x, to); await sleep(60); },
    async press(key) { const t = (display.pageTargets || []).filter(q => q.key === key)[0]; if (!t) throw new Error('nothing named ' + key + ' on the page: ' + (display.pageTargets || []).map(q => q.key).join(' ')); await unit.tap(t.x + t.w / 2, t.y + t.h / 2); },
    async tab(i) { const t = (display.tabs || []).filter(q => q.i === i)[0]; if (!t) throw new Error('no tab ' + i); await unit.tap(t.x + t.w / 2, t.y + t.h / 2); },
    async turn(n) { ccu(0, 0); await sleep(15); knob += n; ccu(0, 0); await sleep(60); },
    async push(way) { ccu(0, { N: 1, E: 4, S: 7, W: 10 }[way]); await sleep(20); ccu(0, 0); await sleep(60); },
    async click() { ccu(1, 0); await sleep(20); ccu(0, 0); await sleep(60); },
    async until(fn, ms) { for (let t = 0; t < (ms || 4000); t += 20) { if (fn()) return true; await sleep(20); } return false; },
    async end() {
      ended = true;
      clearTimeout(timer);
      bus.emit('shutdown');
      display.closeSheet();
      if (display.gpu) display.gpu.close();
      clearInterval(display.poll); clearInterval(display.keepTimer);
      if (draws) draws.server.close();
      fs.statSync = stat;
      await sleep(30);
    },
  };
  if (seen) await unit.until(() => display.own() && display.active('MAIN') && seen.frames > 2);
  return unit;
}
module.exports = { headUnit, HERE, sleep, msg };
