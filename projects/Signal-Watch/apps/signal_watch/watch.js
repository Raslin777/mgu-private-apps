'use strict';

const fs = require('fs');
const { readPoints, enrich, validSignal } = require('./oui');
const STATUS = '/run/mgu-uplink/status.json';

function readStatus() {
    return new Promise(resolve => {
        fs.readFile(STATUS, 'utf8', (err, data) => {
            if (err) return resolve({ issue: err.code === 'ENOENT' ? 'missing' : 'unreadable' });
            try {
                const result = parseStatus(JSON.parse(data));
                if (result.issue || result.suspended) return resolve(result);
                readPoints().then(reply => resolve(enrich(result,reply)), () => resolve(result));
            } catch (e) {
                resolve({ issue: 'unreadable' });
            }
        });
    });
}

function parseStatus(data) {
    const w = data && data.wifi;
    if (!w || typeof w.enabled !== 'boolean') return { issue: 'unsupported' };
    if (!w.enabled || w.link === 'off') return { issue: 'off' };
    if (w.link === 'unavailable' || w.link === 'failed') return { issue: w.link };
    const joined = w.link === 'connected' || w.link === 'online';
    const byName = new Map();
    for (const item of (Array.isArray(w.networks) ? w.networks : [])) {
        if (!item || typeof item.ssid !== 'string' || !item.ssid.length || item.ssid.length > 64) continue;
        if (!validSignal(item.signal)) continue;
        const prev = byName.get(item.ssid);
        if (prev && prev.db >= item.signal) continue;
        byName.set(item.ssid, {
            name: item.ssid, db: item.signal, saved: !!item.saved,
            current: !!item.current || (joined && item.ssid === w.ssid)
        });
    }
    if (joined && typeof w.ssid === 'string' && w.ssid && w.ssid.length <= 64 && validSignal(w.signal)) {
        byName.set(w.ssid, { name: w.ssid, db: w.signal, current: true, saved: true });
    }
    const rows = Array.from(byName.values()).sort((a, b) => b.db - a.db || a.name.localeCompare(b.name));
    return { rows, scanning: !!w.scanning, error: !!w.error, suspended: !!w.paused };
}

function clean(name) {
    return name.replace(/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, '?').trim() || '(unnamed)';
}

// Keep distinct histories for radios with the same name or no name.
class Watch {
    constructor() {
        this.rows = [];
        this.history = new Map();
        this.selected = null;
        this.watched = null;
        this.issue = 'loading';
        this.changed = null;
        this.previous = null;
        this.nextId = 1;
        this.paused = false;
        this.scanning = false;
        this.error = false;
    }

    update(result, now) {
        if (this.paused) return;
        this.issue = result.issue;
        this.scanning = !!result.scanning;
        this.suspended = !!result.suspended;
        this.error = !!result.error;
        this.rows = (result.rows || []).map(r => Object.assign({},r,{
            key:r.address ? 'ap:' + r.address : 'name:' + r.name
        }));
        const key = JSON.stringify(this.rows.map(r => [r.key, r.name, r.db]));
        if (this.issue || this.previous === null) this.changed = null;
        else if (this.previous !== key) this.changed = now;
        this.previous = this.issue ? null : key;
        const keep = new Set(this.rows.map(r => r.key));
        if (this.watched) keep.add('name:' + this.watched);
        for (const name of this.history.keys()) {
            if (!keep.has(name)) this.history.delete(name);
        }
        if (!this.selection()) {
            this.selected = this.rows.length ? this.rows[0].key : null;
        }
        for (const r of this.rows) {
            if (!this.history.has(r.key)) this.history.set(r.key, { id: this.nextId++, samples: [] });
            const h = this.history.get(r.key);
            if (h.absent) h.samples = [];
            h.absent = false;
            h.samples.push(r.db);
            if (h.samples.length > 32) h.samples.shift();
        }
        const watched = this.history.get('name:' + this.watched);
        if (this.watched && watched && !this.rows.some(r => r.key === 'name:' + this.watched)) watched.absent = true;
    }

    selection() { return this.rows.find(r => r.key === this.selected); }

    move(step) {
        if (!this.rows.length) return;
        const i = this.rows.findIndex(r => r.key === this.selected);
        this.selected = this.rows[(i + step + this.rows.length) % this.rows.length].key;
    }

    toggle() {
        const row = this.selection();
        this.watched = this.watched ? null : (row && row.name || null);
    }

    model(now, config) {
        const rows = this.rows.map(r => {
            const h = this.history.get(r.key);
            return {
                id:h.id, label:config.mask ? 'Network ' + h.id : r.name ? clean(r.name) : 'Hidden network',
                db:r.db, current:r.current, saved:r.saved, selected:r.key === this.selected,
                watched:r.name === this.watched, samples:h.samples.slice()
            };
        });
        const target = rows.find(r => r.watched);
        const prefixes = config.prefixes || [];
        const hits = [];
        let available = false;
        // -110 is the existing stored option for "When listed", not an RSSI floor.
        const enabled = !this.paused && !this.suspended && config.threshold !== null;
        const alertsAt = db => enabled && (config.threshold === -110 || db >= config.threshold);
        this.rows.forEach((r,i) => {
            if (!r.address) return;
            available = true;
            rows[i].address = config.mask ? 'BSSID masked' : r.address;
            const index = prefixes.indexOf(r.prefix);
            rows[i].matched = index >= 0;
            if (index < 0 || !alertsAt(r.db)) return;
            rows[i].hit = true;
            hits.push({label:rows[i].label, db:r.db, prefix:config.mask ? 'Rule ' + (1+index) : r.prefix});
        });
        hits.sort((a,b) => b.db-a.db);
        return {
            hits, available, rules:prefixes.length, suspended:this.suspended,
            rows, issue: this.issue, scanning: this.scanning, error: this.error,
            paused: this.paused, interval: config.interval, masked: config.mask,
            age: this.changed === null ? null : Math.max(0, Math.floor((now - this.changed) / 1000)),
            watch: this.watched && (target ? target.label : config.mask ? 'Masked network' : clean(this.watched)), target, threshold: config.threshold,
            alert: !!target && alertsAt(target.db)
        };
    }
}

module.exports = { readStatus, parseStatus, Watch };
