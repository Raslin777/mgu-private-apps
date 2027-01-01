'use strict';
// The HUD consumes the same reports and classifications as the Alerts page.
const { GROUPS } = require('./alertspage');
const { distance } = require('./words');
const { KIND, text } = require('./look');
const { ClusterRender } = require('./cluster_render_client');

const FILTERS = ['hudPolice', 'hudAccidents', 'hudHazards', 'hudTraffic'];
const TITLES = { police: 'Police', camera: 'Camera', accident: 'Accident', hazard: 'Hazard', works: 'Work',
  closed: 'Closed', weather: 'Weather', jam: 'Traffic', other: 'Hazard' };
const W = 228, H = 26;
const clamp = (x, fallback) => Number.isFinite(x) ? Math.min(100, Math.max(0, x)) : fallback;

function options(get) {
  return {
    enabled: get('hudEnabled') === true, background: get('background') === true,
    rows: [1, 2, 3].indexOf(get('hudRows')) >= 0 ? get('hudRows') : 2,
    range: [1, 3, 5, 10].indexOf(get('hudRange')) >= 0 ? get('hudRange') : 3,
    units: get('units') === 'km' ? 'km' : 'mi', area: get('hudArea') !== false,
    filters: FILTERS.map(k => get(k) !== false), x: clamp(get('hudX'), 100), y: clamp(get('hudY'), 5),
  };
}

// Traffic flow comes as lines, without reliable direction. Show the nearest point
// on a congested segment only as an area report, never as a route warning.
function trafficDistance(j, at) {
  let best = Infinity;
  for (let i = 1; i < j.pts.length; i++) {
    const a = j.pts[i - 1], b = j.pts[i], dx = b[0] - a[0], dy = b[1] - a[1];
    const x = at[0] - a[0], y = at[1] - a[1];
    const t = Math.min(1, Math.max(0, (x * dx + y * dy) / (dx * dx + dy * dy || 1)));
    const e = x - t * dx, n = y - t * dy;
    best = Math.min(best, e * e + n * n);
  }
  return Math.sqrt(best);
}

function ranked(world, cfg, now) {
  if (!world.here || world.demo || !world.keys.get() || world.keyState === 'refused' ||
      now - world.seenAt > 3000 || !Number.isFinite(world.fixAt) || now - world.fixAt > 15000 ||
      now - world.sortAt > 2000) return [];
  const limit = cfg.range * (cfg.units === 'km' ? 1000 : 1609.344);
  const due = world.reportLifetime();
  const choices = [];
  if (now - world.alertsAt <= due) world.items.forEach(item => {
    const ahead = item.on === 'road' || item.on === 'route';
    if (!ahead && (!cfg.area || (item.on !== 'near' && item.on !== 'far'))) return;
    if (!(item.metres >= 0 && item.metres <= limit)) return;
    const group = GROUPS.findIndex(g => g.kinds && g.kinds.indexOf(item.kind) >= 0);
    if (group < 1 || !cfg.filters[group - 1]) return;
    choices.push({ id: 'alert/' + item.id, kind: item.kind,
      heavy: item.title === 'Heavy traffic' || item.title === 'Standstill traffic', metres: item.metres, ahead });
  });
  if (cfg.filters[3] && cfg.area && world.at && now - world.jamsAt <= due &&
      !choices.some(c => c.kind === 'jam' || c.kind === 'closed')) {
    let nearest = null;
    world.jams.forEach(j => {
      if (j.level < 2) return;
      const metres = trafficDistance(j, world.at);
      if (metres <= limit && (!nearest || metres < nearest.metres)) nearest = { id: 'line/' + j.id, heavy: j.level >= 3, kind: j.closed ? 'closed' : 'jam', metres, ahead: false };
    });
    if (nearest) choices.push(nearest);
  }
  choices.sort((a, b) => Number(b.ahead) - Number(a.ahead) || a.metres - b.metres);
  return choices.slice(0, cfg.rows);
}

function displayRows(choices, cfg) {
  return choices.map(c => ({
    kind: c.kind, range: distance(c.metres, cfg.units), where: c.ahead ? 'Ahead' : 'Area',
  }));
}

function rowsFor(world, cfg, now) { return displayRows(ranked(world, cfg, now), cfg); }

function layout(targets, cfg) {
  const found = /(?:^|[,;\s])hud:(\d+)x(\d+)(?:$|[,;\s])/.exec(String(targets || ''));
  if (!found) return null;
  const width = +found[1], height = +found[2];
  if (width < 200 || width > 1920 || height < 120 || height > 1080) return null;
  // Reserve the height of the whole list so the first row never jumps.
  const k = Math.min(width / 800, height / 480);
  const w = Math.round(W * k), h = Math.round(H * k * cfg.rows);
  const x = Math.round(width * 0.15 + (width * 0.70 - w) * cfg.x / 100);
  const y = Math.round(height * 0.25 + (height * 0.50 - h) * cfg.y / 100);
  return { width, height, x, y, w, h };
}

function drawRows(cv, rows, x, y, k) {
  rows.forEach((row, i) => {
    const top = y + i * H * k, base = top + 20 * k, colour = KIND[row.kind].bg;
    cv.roundRect(x, top + 4 * k, 4 * k, 18 * k, 2 * k, colour);
    text(cv, TITLES[row.kind], x + 10 * k, base, 19 * k, '#ffffff', { font: 'bold', width: 78 * k });
    text(cv, row.range, x + 160 * k, base, 19 * k, '#ffffff', { align: 'right', font: 'bold', width: 70 * k });
    text(cv, row.where, x + 226 * k, base, 17 * k, row.where === 'Area' ? '#bfcbda' : '#77e6ff', { align: 'right' });
  });
}

function pixels(rows, count, guide) {
  const { Canvas } = require('./kit/canvas');
  const cv = new Canvas(W, count * H);
  if (guide) {
    cv.strokeRoundRect(1, 1, W - 2, cv.h - 2, 6, 2, '#77e6ff');
    text(cv, 'HUD POSITION', W / 2, cv.h / 2 + 6, 17, '#ffffff', { align: 'center', font: 'bold' });
  } else drawRows(cv, rows, 0, 0, 1);
  return Buffer.from(cv.d.buffer);
}

class Hud {
  constructor(factory, paint) {
    this.factory = factory || (() => new ClusterRender('live_gps'));
    this.paint = paint || pixels;
    this.status = 'Off';
  }
  clear(reason) {
    if (reason && this.layer && this.signature && this.signature !== 'guide') this.lastGap = reason;
    this.layerState = '';
    if (this.layer) this.client.drop(this.layer);
    this.layer = this.signature = this.geometry = null;
  }
  close(reason) {
    this.clear(reason);
    if (this.client) { this.client.close(); this.client = null; }
    this.blocked = false;
    this.key = null;
    this.status = 'Off';
  }
  connect() {
    const c = this.client = this.factory();
    this.status = 'Connecting to Cluster renderer';
    c.on('ready', () => { this.blocked = false; this.status = 'Connected'; });
    c.on('error', () => { this.status = 'Renderer unavailable'; });
    c.on('disconnected', () => { this.clear('Renderer disconnected'); this.status = 'Reconnecting'; });
    const block = msg => { this.blocked = true; this.clear(msg); this.status = msg; };
    c.on('refused', () => { if (!this.blocked) block('Layer refused. Toggle HUD to retry.'); });
    c.on('target', (name, state, holder, reason, guideDisabled, disabled) => {
      if (name === 'hud' && disabled) block('HUD disabled by renderer');
    });
    c.on('layer', (ref, state) => {
      if (!this.layer || ref !== this.layer) return;
      if (state === 'error') return block('HUD layer error');
      if (state === 'shown') this.layerState = 'shown';
      else if (['suspended', 'stalled', 'waiting', 'hidden'].indexOf(state) >= 0) {
        if (this.layerState === 'shown' && this.signature !== 'guide') this.lastGap = 'Renderer ' + state;
        this.layerState = state;
      }
    });
    c.connect();
  }
  reports() {
    if (!this.layer || !this.signature || this.signature === 'guide' ||
        (this.layerState && this.layerState !== 'shown')) return [];
    return this.ranked || [];
  }
  update(world, now) {
    const cfg = options(world.setting);
    if (!cfg.enabled || world.stopped) { this.close(); this.lastGap = ''; return; }
    if (!world.active()) { this.close(!world.keys.get() ? 'Missing key' : 'Background inactive'); return; }
    if (!this.client) this.connect();
    const c = this.client;
    if (!c.ready || this.blocked) return;
    const box = layout(c.targets, cfg);
    if (!box) { this.clear('No HUD target'); this.status = 'No HUD target'; return; }
    if (world.carKmh(now) !== 0 || now - world.hudPageAt > 800 || !world.shown) world.guideUntil = 0;
    const guide = world.guideUntil > now;
    // Traffic lines are unchanged between sorts. Never scan them on every display frame.
    const key = [world.sortAt, world.alertsAt, world.jamsAt, world.keyState, JSON.stringify(cfg), Math.floor(now / 1000)].join('/');
    if (this.key !== key) {
      this.ranked = ranked(world, cfg, now);
      this.rows = displayRows(this.ranked, cfg);
      this.key = key;
    }
    if (!guide && (!this.rows.length || !world.here || !world.keys.get() || world.demo)) {
      this.status = world.demo ? 'Simulation hidden' : !world.keys.get() ? 'Add your API key' :
        !world.here || !Number.isFinite(world.fixAt) || now - world.fixAt > 15000 || now - world.seenAt > 3000 ? 'Waiting for GPS' :
        world.keyState === 'refused' ? 'API key refused' :
        now - world.sortAt > 2000 ? 'Updating distances' :
        now - Math.max(world.alertsAt, world.jamsAt) > world.reportLifetime() ? 'Waiting for reports' :
        !world.items.length && !world.jams.length ? 'No reports in search' : 'No matching alerts';
      this.clear(this.status);
      return;
    }
    const geometry = JSON.stringify(box);
    if (this.geometry !== geometry) {
      this.clear();
      this.layer = c.image({ target: 'hud', klass: 'overlay', z: 0, x: box.x, y: box.y, w: box.w, h: box.h,
        iw: W, ih: H * cfg.rows, fps: 4, opacity: 0.86, visible: false, exclusive: false, prewarm: false, contend: false, guide_hold: false });
      if (!this.layer) { this.blocked = true; this.status = 'HUD layer refused'; return; }
      this.geometry = geometry;
    }
    const signature = guide ? 'guide' : JSON.stringify(this.rows);
    if (signature !== this.signature) {
      if (!c.pixels(this.layer, null, this.paint(this.rows, cfg.rows, guide))) { this.clear('HUD upload failed'); this.status = 'HUD upload failed'; return; }
      c.set(this.layer, { visible: true });
      this.signature = signature;
    }
    this.status = guide ? 'Position guide' : this.layerState ? 'Renderer ' + this.layerState : 'Sending alerts';
  }
}
module.exports = { Hud, options, ranked, rowsFor, layout, drawRows, pixels, FILTERS, H, W };
