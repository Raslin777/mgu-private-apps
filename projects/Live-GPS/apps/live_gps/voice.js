'use strict';
// Use the same shortlist and units as the HUD. Only fixed phrases and
// rounded distances ever reach BMW, never untrusted report text.
const { ranked, options } = require('./hud');
const { distance } = require('./words');

const SERVICE = 'de.bmw.infotainment.speech.readout2.ReadoutService2';
const INSTANCE = 'de.bmw.infotainment.speech.readout2.ReadoutInstance2';
const KEEP = 10 * 60000, WAIT = 25000, GAP = 5500;
const NAMES = {
  police: 'Police', camera: 'Camera', accident: 'Accident', jam: 'Traffic',
  closed: 'Road closure', hazard: 'Hazard', weather: 'Weather hazard', works: 'Road work'
};
function phrase(row, units) {
  const name = row.kind === 'jam' && row.heavy ? 'Heavy traffic' : NAMES[row.kind];
  const title = (name || 'Hazard') + ' reported';
  const parts = distance(row.metres, units).split(' '), n = Number(parts[0]);
  if (!n) return title + (row.ahead ? ' just ahead.' : ' nearby.');
  const names = { mi: 'mile', ft: 'foot', km: 'kilometer', m: 'meter' };
  const unit = names[parts[1]];
  const range = n === 0.5 && parts[1] === 'mi' ? 'half a mile' :
    (n === 1 ? 'one ' + unit : n + ' ' + (unit === 'foot' ? 'feet' : unit + 's'));
  return title + (row.ahead ? ' ahead in ' + range : ' in the area, ' + range + ' away') + '.';
}

function result(reply) {
  const code = reply && reply.ReadoutFeedbackCode;
  if (code === 0 || code === 'OK') return;
  const reasons = ['OK','FAILED','NO_INSTANCE_AVAILABLE','INVALID_TEXT','EMPTY_TEXT',
    'POPUP_NOT_AVAILABLE','NOT_ALLOWED','UUID_NOT_KNOWN'];
  const reason = typeof code === 'number' ? reasons[code] : code;
  const e = new Error('BMW voice · ' + (reasons.indexOf(reason) >= 0 ? reason : 'Unexpected reply'));
  e.feedback = true;
  throw e;
}

async function shutdown(p) {
  try { if (p && p.shutdown) await p.shutdown(); } catch (_) { /* already disconnected */ }
}

class Readout {
  constructor(signals) { this.signals = signals; }
  async open() {
    if (this.port) return;
    const s = this.signals;
    // The installed kit keeps RHMI resources above source/, the app
    // archive keeps them alongside javascript/.
    let desc;
    try { desc = require('../../rhmiData/application.json'); }
    catch (_) { desc = require('../rhmiData/application.json'); }
    this.uuid = desc.application.uuid;
    if (!this.uuid) throw new Error('Missing application UUID');
    this.service = await s.proxy(SERVICE, 'ReadoutServiceHMI');
    const reply = await s.call(this.service, 'registerReadoutClient', { uuid:this.uuid }, 1800);
    result(reply);
    this.registered = true;
    if (!/^Readout2Inst[1-9]\d*$/.test(reply.instanceName)) throw new Error('Invalid instance');
    this.port = await s.proxy(INSTANCE, reply.instanceName);
  }
  async ready() {
    const value = await this.port.getValue('currentStatus', 1200);
    const status = value && typeof value === 'object' ? value.value : value;
    return status === 2 || status === 'READY';
  }
  async say(text) {
    const readoutObject = { autoPlayNextElement:false, genre:'', nextElement:0, offboard:false,
      previousElement:0, text, textFromResource:0, textLanguage:3 }; // ENGLISCH__US
    result(await this.signals.call(this.port, 'startReadout', { readoutObject }, 1800));
  }
  async close() {
    const service = this.service, port = this.port, registered = this.registered;
    this.port = this.service = null;
    this.registered = false;
    if (registered) {
      try { await this.signals.call(service, 'unregisterReadoutClient', { uuid:this.uuid }, 1200); }
      catch (_) { /* provider may already be gone at shutdown */ }
    }
    await shutdown(port);
    await shutdown(service);
  }
}

function enabled(w) { return !w.stopped && w.setting('hudSpeech') === true && !w.demo; }
function live(w) { return enabled(w) && w.active() && w.setting('hudEnabled') === true; }
function parked(w, now) { return enabled(w) && w.setting('hudEnabled') === true && w.shown && now - w.hudPageAt <= 800 && w.carKmh(now) === 0; }

class Voice {
  constructor(signals, client) {
    this.client = client || new Readout(signals);
    this.seen = new Map();
    this.pending = new Map();
    this.status = '';
    this.next = this.testUntil = 0;
    this.epoch = 0;
  }
  test(w) {
    const now = w.now();
    if (!parked(w, now) || this.running || this.testUntil > now) return;
    this.testUntil = now + 12000;
    this.status = 'Voice test queued';
    if (this.failed) this.next = now;
  }
  stop() {
    this.epoch++;
    this.pending.clear();
    this.testUntil = 0;
    this.status = '';
    this.cancel = true;
    if (!this.running && this.connected) this.release();
  }
  async release() {
    this.connected = false;
    this.running = true;
    try { await this.client.close(); } catch (_) { /* best effort */ }
    this.running = false;
  }
  update(w, now) {
    if (this.testUntil && (!parked(w, now) || now >= this.testUntil)) {
      this.testUntil = 0;
      this.status = 'Voice test expired';
    }
    if (!live(w) && !this.testUntil) {
      if (!this.cancel) this.stop();
      return;
    }
    if (this.cancel && this.running) return;
    this.cancel = false;
    const rows = live(w) ? w.hudDisplay.reports().slice(0, 3) : [];
    // No FIFO of old messages. Re-evaluate priority on every tick. Remember
    // spoken IDs across distance changes, row shuffles and brief GPS gaps.
    for (const [id, at] of this.seen) if (now - at > KEEP) this.seen.delete(id);
    for (const id of this.pending.keys()) if (!rows.some(r => r.id === id)) this.pending.delete(id);
    for (const r of rows) {
      if (this.seen.has(r.id)) this.seen.set(r.id, now);
      else if (!this.pending.has(r.id)) this.pending.set(r.id, now);
      else if (now - this.pending.get(r.id) > WAIT) {
        this.pending.delete(r.id);
        this.seen.set(r.id, now);
      }
    }
    if (this.running || now < this.next) return;
    if (!this.testUntil && !this.pending.size) {
      if (!this.failed && this.status !== 'Test sent to BMW') this.status = '';
      return;
    }
    this.running = true;
    this.send(w, this.epoch, !!this.testUntil).catch(() => { this.status = 'Voice unavailable'; })
      .then(() => { this.running = false; if (this.cancel) this.release(); });
  }
  async send(w, epoch, test) {
    let stage = 'BMW voice unavailable', submitted;
    try {
      this.connected = true;
      this.status = 'Checking BMW voice';
      this.next = w.now() + 1000;
      await this.client.open();
      if (epoch !== this.epoch) return;
      stage = 'Cannot read BMW voice status';
      const ready = await this.client.ready();
      if (epoch !== this.epoch) return;
      const now = w.now();
      if (!ready) { this.status = 'Waiting for BMW voice'; this.next = now + 1200; return; }
      let text, id;
      if (test) {
        if (!parked(w, now) || now >= this.testUntil) return;
        text = 'Live GPS voice alerts are on.';
        this.testUntil = 0;
      } else {
        if (!live(w)) return;
        // A filter, fix, direction or report can change while registration
        // or the ready check is outstanding. Never speak the old snapshot.
        const cfg = options(w.setting), visible = w.hudDisplay.reports();
        const row = ranked(w, cfg, now).find(r => this.pending.has(r.id) &&
          now - this.pending.get(r.id) <= WAIT && visible.some(v => v.id === r.id));
        if (!row) return;
        id = row.id;
        text = phrase(row, cfg.units);
      }
      stage = 'BMW voice request failed';
      submitted = id;
      await this.client.say(text);
      if (id) { this.seen.set(id, w.now()); this.pending.delete(id); }
      this.next = w.now() + GAP;
      this.failed = false;
      if (epoch === this.epoch) this.status = test ? 'Test sent to BMW' : 'Alert sent to BMW';
    } catch (e) {
      this.testUntil = 0;
      if (submitted) { this.seen.set(submitted, w.now()); this.pending.delete(submitted); }
      // Back off after an explicit refusal. Retry transient setup failures
      // while an alert is relevant, never replay an ambiguous submission.
      this.next = w.now() + ((e && e.feedback) || submitted ? 30000 : 7000);
      this.failed = true;
      if (epoch === this.epoch) this.status = e && e.feedback ? e.message : stage;
      this.connected = false;
      await this.client.close();
    }
  }
}
module.exports = { Voice, Readout, phrase };
