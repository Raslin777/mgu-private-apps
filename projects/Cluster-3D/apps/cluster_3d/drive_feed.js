'use strict';

// Chicane Pro's own readings: BMW's Assisted Driving scene, the front camera's
// lanes and road users, the cruise control's set speed and the tires. Read only.
//
// The camera sends some 17 messages a second, so its services are opened when
// the driving view comes up and closed again a while after it has gone.
const D = require('./drive_decode');
const { Gauge, scaleFor } = require('./drive_gauge');
const { Tires } = require('./tires');
const Drive = require('./bracket_drive');

const CAMERA = [
  ['SichtAbsicht', 'de.bmw.infotainment.navigation.sichtabsicht.SichtAbsicht', 'Main_Instance', ['cyclicSceneUpdate', 'configuration']],
  ['LaneBoundaries', 'de.bmw.environmentalmodel.LaneBoundaries', '1', ['LaneBoundaries']],
  [D.OBJECTS, 'de.bmw.environmentalmodel.ObjectRecognitionFrontCamera2', '1',
    ['ObjectPosition', 'ObjectRecognition', 'ObjectMovement', 'ObjectSensorSpecificFrontCamera', 'ObjectProbability']],
];
const TPMS = 'de.bmw.infotainment.vehicle.TPMS', UNITS = 'de.bmw.infotainment.vehicle.Vehicle';
const CRUISE = [['de.bmw.infotainment.displaydata.DisplayDataServer2', cruiseOf], ['de.bmw.infotainment.displaydataserver.DisplayDataServer', cruiseHudOf]];
const KEEP_MS = 45000; // the camera stays open this long after its last use
const LOOK_MS = 50; // at most one reading of the camera in this time
const isNum = (v) => typeof v === 'number' && isFinite(v);
const pick = (v, names) => (typeof v === 'string' ? names.indexOf(v) : isNum(v) ? v : -1);

// The set speed, as the cluster's own display gets it. Follows My Cluster (signals.js).
function cruiseOf(raw) {
  const s = raw && typeof raw === 'object' && raw.ldmSetSpeed;
  if (!s || typeof s !== 'object') return null;
  const c = pick(s.ldmSetSpeedColour, ['OFF', 'ACTIVE_GREEN', 'INACTIVE_GREY']), v = s.ldmSetSpeedValue;
  if (c < 0 || c > 2) return null;
  return { active: c === 1, speed: c !== 0 && isNum(v) && v > 0 && v < 400 ? v : null };
}
function cruiseHudOf(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const c = pick(raw.ldmSymColor, ['LDM_OFF', 'LDM_ACTIVE', 'LDM_UEBERTRETEN', 'LDM_STANDBY', 'LDM_CRITICAL', 'LDM_BRAKE_ONLY']), v = raw.cruiseCtrlSpeedHUD;
  if (c < 0 || c > 5) return null;
  return { active: c === 1 || c === 2, speed: c !== 0 && isNum(v) && v > 0 && v < 400 ? v : null };
}

class DriveFeed {
  constructor(o) {
    this.signals = o.signals || null;
    this.values = o.values || null; // the app's signal store
    this.log = o.log || { info() {}, warn() {} };
    this.now = o.now || Date.now;
    this.tires = new Tires(this.now);
    this.gauge = new Gauge();
    this.stopped = false;
    this.steadyOpen = false; // tires and cruise: a few messages a minute, kept open
    this.camera = null; // { subs, got }
    this.usedAt = -1e9;
    this.got = {};
    this.version = 0;
    this.last = null;
    this.cruises = [null, null];
    this.sources = [null, null];
  }

  _watch(iface, instance, handlers, opts) {
    const quiet = { info() {}, warn: (m) => this.log.warn(m) };
    return Promise.resolve().then(() => this.signals.watch(iface, instance, handlers, quiet, opts)).catch(() => null);
  }

  // Tires and set speed. Opened with the theme and never closed: they are quiet.
  open() {
    if (this.steadyOpen || this.stopped || !this.signals || !this.signals.watch) return;
    this.steadyOpen = true;
    this.steady = [];
    const keep = (p) => p.then((sub) => { if (sub && sub.shutdown) { if (this.stopped) sub.shutdown(); else this.steady.push(sub); } });
    keep(this._watch(TPMS, '1', this.tires.handlers(), { pollMs: 10000 }));
    keep(this._watch(UNITS, '1', { statusNewCurrentUnitsStatusExt: (v) => this.tires.setUnits(v) }));
    CRUISE.forEach(([iface, read], i) => keep(this._watch(iface, '1', { functionalLibraryData: (v) => { this.cruises[i] = read(v); } }).then((sub) => { this.sources[i] = sub; return sub; })));
  }

  _openCamera(now) {
    if (this.camera || this.stopped || !this.signals || !this.signals.watch) return;
    const mine = this.camera = { subs: [], closed: false };
    this.got = {};
    CAMERA.forEach(([name, iface, instance, members]) => {
      const handlers = {};
      members.forEach((m) => { handlers[m] = (value) => { if (!mine.closed) { this.got[name + '.' + m] = { at: this.now(), value: value }; this.version++; } }; });
      this._watch(iface, instance, handlers).then((sub) => {
        if (!sub) return;
        if (mine.closed) { if (sub.shutdown) sub.shutdown(); } else mine.subs.push(sub);
      });
    });
  }

  _closeCamera() {
    const c = this.camera;
    if (!c) return;
    c.closed = true;
    this.camera = null;
    this.got = {};
    this.last = null;
    this.gauge.pause();
    c.subs.forEach((s) => { if (s.shutdown) Promise.resolve().then(() => s.shutdown()).catch(() => {}); });
  }

  _snapshot(now) {
    return CAMERA.map(([name, , , members]) => ({
      name: name,
      members: members.map((m) => { const g = this.got[name + '.' + m]; return { name: m, count: g ? 1 : 0, age: g ? Math.max(0, now - g.at) : null, value: g ? g.value : undefined }; }),
    }));
  }

  /**
   * One picture's road, for bracket_drive.js, or null. Call it only while the
   * driving view shows. t, dt in ms, kmh the car's speed or null.
   */
  look(t, dt, kmh) {
    const now = this.now(), demo = this.values && this.values.get('source.demo');
    this.usedAt = now;
    if (demo && demo.value === true) return { seen: Drive.demo(t), note: '', own: null };
    this._openCamera(now);
    if (!this.camera) return { seen: null, note: 'off', own: null };
    const l = this.last;
    if (!l || Math.abs(now - l.at) >= LOOK_MS) this.last = this._read(now, l ? Math.min(1, Math.abs(now - l.at) / 1000) : 0, kmh, !l || l.version !== this.version);
    return this.last;
  }

  _read(now, seconds, kmh, fresh) {
    const snap = this._snapshot(now), car = D.ownCar(snap), own = { len: car.len, wid: car.wid };
    const bmw = D.bmwScene(snap), lanes = D.lanes(snap, car.wid / 2), curve = D.bend(lanes.lines);
    const k = scaleFor('auto', this.gauge.value(), null).k;
    const camera = D.objects(snap, car, k);
    this.gauge.note(camera, isNum(kmh) ? kmh / 3.6 : null, now, seconds, fresh);
    const users = D.mergeUsers(camera, bmw, curve), lead = D.leadOf(users);
    const active = !!bmw && bmw.acc === 'ACTIVE', warn = !!bmw && /TAKE_OVER/.test(bmw.acc + bmw.following);
    // The order the car lists its lines in, turned into left to right.
    const place = [1, 2, 0, 3], hands = !!bmw && bmw.hands === 'ACTIVE';
    const lines = lanes.lines.filter((l) => l.slot < 4).map((l) => {
      const word = bmw ? (l.slot === 0 ? bmw.left : l.slot === 1 ? bmw.right : '') : '';
      const tone = /WARNING/.test(word) || l.state === 'on' ? 2 : l.state === 'near' ? 1 : hands && l.slot < 2 ? 3 : 0;
      return { slot: place[l.slot], off: -(l.y0 - l.a * l.x0), kind: /DASH|DOTTED|UNKNOWN/.test(l.type) ? 1 : 2, tone: tone, bend: [-l.a, -l.c / 2, -l.k1 / 6] };
    });
    const has = (side) => lines.some((l) => l.slot === side);
    const beside = (sign) => !!bmw && bmw.lanes.some((l) => sign * l.y > 2 && Math.abs(l.y) < 5.5);
    const seen = {
      lines: lines, width: lanes.width, sides: [has(0) || beside(1), has(3) || beside(-1)],
      users: users.filter((u) => u.x < Drive.REACH && u.x > -12 && !(u.predicted && u.sure !== null && u.sure < 0.4)).map((u) => ({
        id: (u.scene ? 'b' : 'c') + (u.id === null ? Math.round(u.x) + '/' + Math.round(u.y) : u.id), kind: u.kind, x: -u.y, s: u.x, turn: -u.yaw,
        len: u.len, wid: u.wid, hgt: u.hgt, brake: u.brake, flash: u.flash, mark: u.mark === 'WARNING' ? 'warn' : u.mark === 'FOLLOWING' || (active && u === lead) ? 'lead' : '',
      })),
      lead: lead ? { s: Math.max(1, lead.x - lead.len / 2), on: active || lead.mark === 'FOLLOWING', warn: warn || lead.mark === 'WARNING' } : null,
    };
    const empty = !lines.length && !seen.users.length;
    const any = Object.keys(this.got).some((key) => now - this.got[key].at < 5000);
    return { at: now, version: this.version, seen: empty ? null : seen, note: !empty ? '' : any ? 'clear' : 'camera', own: own };
  }

  // Called with every picture, whatever shows.
  tick() {
    if (this.camera && Math.abs(this.now() - this.usedAt) > KEEP_MS) this._closeCamera();
  }

  // The set speed in the car's own unit, or null when it is off or its source has gone.
  cruise() {
    return this.cruises.filter((c, i) => c && c.speed !== null && this.sources[i] && this.sources[i].available !== false)[0] || null;
  }

  rest() { this._closeCamera(); }

  stop() {
    this.stopped = true;
    this._closeCamera();
    (this.steady || []).forEach((s) => Promise.resolve().then(() => s.shutdown()).catch(() => {}));
    this.steady = [];
  }
}

const NOTES = {
  off: ['No camera data in this session', ''],
  camera: ['Waiting for the camera', 'Lanes show while driving'],
  clear: ['', ''],
};
module.exports = { DriveFeed, NOTES, cruiseOf, cruiseHudOf, CAMERA, TPMS, CRUISE, KEEP_MS };
