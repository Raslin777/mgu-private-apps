'use strict';
// One count per installation that opens the app. The random ID is unrelated
// to the driver, car or head unit. No launch history, dates, or run data.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

class Usage {
  constructor(dir, online, now) {
    this.file = path.join(dir, 'usage.json'); this.online = online;
    this.now = now || Date.now; this.busy = false; this.nextAt = 0;
    this.tries = 0; this.createAt = 0; this.openedOnce = false; this.enabled = false;
    try {
      const d = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (!d || d.v !== 1 || !/^[0-9a-f]{32}$/.test(d.id) || typeof d.reported !== 'boolean') throw new Error('invalid state');
      this.data = { v: 1, id: d.id, reported: d.reported };
    } catch (e) { this.data = null; }
  }
  save() {
    const temp = this.file + '.tmp';
    try { fs.writeFileSync(temp, JSON.stringify(this.data), { mode: 0o600 }); fs.renameSync(temp, this.file); return true; }
    catch (e) { try { fs.unlinkSync(temp); } catch (x) {} return false; }
  }
  // Called on visible-app activation, not when the background service loads.
  opened(enabled) { this.openedOnce = true; this.setEnabled(enabled); if (this.data && !this.data.reported) this.nextAt = Math.max(this.nextAt, this.now() + 10000); }
  setEnabled(enabled) {
    this.enabled = enabled === true;
    if (!this.enabled || !this.openedOnce || this.data || this.now() < this.createAt) return;
    this.data = { v: 1, id: crypto.randomBytes(16).toString('hex'), reported: false };
    if (!this.save()) { this.data = null; this.createAt = this.now() + 30000; }
  }
  sync(connected) {
    if (!this.enabled || !connected || !this.data || this.data.reported || this.busy || this.now() < this.nextAt || typeof this.online.usage !== 'function') return;
    this.busy = true;
    this.online.usage(this.data.id, r => {
      this.busy = false;
      if (r.ok) {
        this.data.reported = true; this.save(); this.tries = 0; this.nextAt = 0;
      } else {
        this.tries++;
        this.nextAt = this.now() + 1000 * Math.max(r.retryAfter || 0, Math.min(3600, 30 * Math.pow(2, Math.min(this.tries - 1, 7))));
      }
    });
  }
}
module.exports = { Usage };
