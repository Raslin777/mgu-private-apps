'use strict';
// The race on the instrument cluster: both cars on a small strip, and the gap in large digits. Shown only while a race is
// being got ready, runs, or has just ended. Plain pictures, no shaders of our own: the strip is sent once, the two cars are
// moved, and the small picture with the digits goes out when they change, ten times a second at the most.
const { Canvas } = require('./kit/canvas');
const { C, text } = require('./look');
const { RACES, number, sec, gap } = require('./words');
const { drawCar, finish } = require('./car');

const W = 640, H = 236, CARW = 92, CARH = 44, FROM = 206, TO = W - 34, TEXTH = 84, LANE = 58, TOP = 92;
const PLACES = { top: 70, middle: 242, bottom: 430 }, FPS = 10, AFTER_MS = 15000;
const LAMP = { off: '#1b232d', amber: '#ffb21a', green: '#37d871', red: '#ff3b3d' };
const bytes = cv => Buffer.from(cv.d.buffer, cv.d.byteOffset, cv.d.length);

function strip(names) {
  const cv = new Canvas(W, H);
  cv.clear([0, 0, 0, 0]);
  cv.roundRect(0, 0, W, H, 22, '#0a0e13f2');
  cv.strokeRoundRect(1, 1, W - 2, H - 2, 21, 2, '#ffffff2b');
  for (let r = 0; r < 2; r++) {
    cv.roundRect(12, TOP + r * (LANE + 6), W - 24, LANE, 12, C.road);
    text(cv, names[r], 24, TOP + r * (LANE + 6) + LANE / 2 + 7, 20, r ? C.them : C.you, { font: 'bold', width: 86 });
  }
  finish(cv, TO, TOP + 2, LANE * 2 + 2, 9);
  return cv;
}
function car(colour) { const cv = new Canvas(CARW, CARH); cv.clear([0, 0, 0, 0]); drawCar(cv, CARW - 1, CARH / 2, CARW - 2, colour); return cv; }

class ClusterView {
  constructor(factory, log) { this.factory = factory; this.log = log; this.client = null; this.refs = {}; this.sent = {}; this.link = 'off'; this.state = ''; this.blocked = false; this.doneAt = null; this.at = -1e9; }
  // For the settings line: what the driver can do when nothing shows.
  get says() { return this.blocked ? 'refused: ' + this.why : this.link === 'on' ? this.state || 'ready' : this.link; }
  _connect() {
    if (this.client) return;
    let cr;
    try { cr = this.factory(); } catch (e) { this.blocked = true; this.why = String(e.message || e); return; }
    this.client = cr; this.link = 'waiting for Cluster renderer';
    cr.on('ready', () => { this.link = 'on'; this.sent = {}; });
    cr.on('disconnected', () => { this._drop(); this.link = 'waiting for Cluster renderer'; });
    cr.on('error', () => { this.link = 'Cluster renderer is not there'; });
    cr.on('target', (name, state, holder, reason, guide, disabled) => { if (name === 'panel') this.state = disabled ? 'the cluster is locked' : state + (reason ? ': ' + reason : ''); });
    cr.on('refused', (op, ref, reason) => { this._refused(reason); });
    cr.on('layer', (ref, state, reason) => { if (state === 'error') this._refused(reason); });
    cr.connect();
  }
  _refused(reason) { if (this.blocked) return; this.blocked = true; this.why = String(reason || 'no reason given').slice(0, 120); this.log.warn('ghost-race cluster: ' + this.why); this._drop(); }
  _drop() { if (this.client) Object.keys(this.refs).forEach((k) => { this.client.drop(this.refs[k]); }); this.refs = {}; this.sent = {}; }
  close() { this._drop(); if (this.client) { this.client.removeAllListeners(); this.client.on('error', () => {}); this.client.close(); this.client = null; } this.link = 'off'; this.state = ''; this.blocked = false; }

  update(world, now) {
    const on = world.setting('cluster') !== 'off';
    if (!on) { if (this.client) this.close(); return; }
    const state = world.race.state;
    if (state !== 'done') this.doneAt = null; else if (this.doneAt === null) this.doneAt = now;
    const show = world.armed(now) && world.store.data.safe && (state === 'staged' || state === 'lights' || state === 'run' || (state === 'done' && now - this.doneAt < AFTER_MS));
    if (!show) { if (Object.keys(this.refs).length) this._drop(); return; }
    this._connect();
    if (!this.client || !this.client.ready || this.blocked || now - this.at < 1000 / FPS - 5) return;
    this.at = now;
    const cr = this.client, y = PLACES[world.setting('clusterPlace')] || PLACES.top, x = (1920 - W) / 2;
    const image = (key, z, dx, dy, w, h) => {
      if (this.refs[key]) return true;
      const ref = cr.image({ target: 'panel', klass: 'overlay', z, x: x + dx, y: y + dy, w, h, iw: w, ih: h, fps: FPS, visible: false, exclusive: false, prewarm: false, contend: false, guide_hold: false });
      if (!ref) { this._refused('no layer for it'); return false; }
      this.refs[key] = ref;
      return true;
    };
    if (this.place !== y) { this._drop(); this.place = y; }
    if (!image('strip', 0, 0, 0, W, H) || !image('you', 1, FROM - CARW, TOP + 7, CARW, CARH) || !image('them', 1, FROM - CARW, TOP + LANE + 13, CARW, CARH) || !image('digits', 1, 0, 6, W, TEXTH)) return;
    const put = (key, stamp, make) => { if (this.sent[key] === stamp) return; const first = this.sent[key] === undefined; cr.pixels(this.refs[key], null, bytes(make())); this.sent[key] = stamp; if (first) cr.set(this.refs[key], { visible: true }); };
    const v = world.race.view(now), ghost = world.race.ghost, names = ['You', world.rival ? world.rival.title : 'No rival'];
    put('strip', names.join('|'), () => strip(names));
    put('you', 'you', () => car(C.you));
    if (ghost) put('them', 'them', () => car(C.them)); else if (this.sent.them) { cr.set(this.refs.them, { visible: false }); delete this.sent.them; }
    const move = (key, part) => { const to = x + Math.round(FROM + (TO - FROM) * part) - CARW + 2; if (this.sent[key + 'x'] !== to) { cr.set(this.refs[key], { x: to }); this.sent[key + 'x'] = to; } };
    move('you', v.p); if (ghost) move('them', v.q || 0);
    const d = this._digits(world, v, now);
    put('digits', JSON.stringify(d), () => this._draw(d));
  }
  // What stands above the cars.
  _digits(world, v, now) {
    const race = world.race, l = race.light(now);
    if (race.state === 'lights') return { lamps: l };
    if (race.state === 'staged') return { big: 'Ready', small: RACES[race.course], colour: C.good };
    if (race.state === 'done') {
      const slip = race.slip, r = slip ? world.slip().filter(q => q.kind === race.course)[0] : null;
      if (!r || r.mine === null) return { big: 'No time', small: RACES[race.course], colour: C.dim };
      return { big: sec(r.mine) + ' s', small: r.by === null ? RACES[race.course] : Math.abs(r.by) < 0.005 ? 'dead heat' : Math.abs(r.by).toFixed(2) + (r.by > 0 ? ' ahead' : ' behind'), colour: r.by === null ? C.text : r.by >= 0 ? C.good : C.them };
    }
    const by = v.seconds;
    return number(by) ? { big: gap(Math.round(by * 20) / 20), small: Math.abs(by) < 0.025 ? 'side by side' : by > 0 ? 'ahead' : 'behind', colour: by >= 0 ? C.good : C.them } : { big: v.s.toFixed(1) + ' s', small: RACES[race.course], colour: C.text };
  }
  _draw(d) {
    const cv = new Canvas(W, TEXTH);
    cv.clear([0, 0, 0, 0]);
    if (d.lamps !== undefined) {
      const l = d.lamps;
      for (let i = 0; i < 4; i++) cv.circle(W / 2 - 126 + i * 84, TEXTH / 2, 32, l === -1 ? (i === 3 ? LAMP.red : LAMP.off) : l === 4 ? (i === 3 ? LAMP.green : LAMP.off) : i < l && i < 3 ? LAMP.amber : LAMP.off);
      return cv;
    }
    text(cv, d.big, W / 2 + 10, 66, 68, d.colour, { font: 'bold', align: 'right' });
    text(cv, d.small, W / 2 + 32, 60, 32, C.text, { width: W / 2 - 60 });
    return cv;
  }
}
module.exports = { ClusterView, W, H };
