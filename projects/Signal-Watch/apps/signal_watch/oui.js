'use strict';

const fs = require('fs');
const path = require('path');
const net = require('net');
const SOCKET = '/run/raslin777-mgu-uplink/status.sock';
const MAX = 32;

function validSignal(n) {
    return Number.isSafeInteger(n) && n < 0;
}

function normalize(s) {
    if (typeof s !== 'string' || !/^(?:[0-9a-f]{6}|[0-9a-f]{2}([:-])[0-9a-f]{2}\1[0-9a-f]{2})$/i.test(s.trim())) return null;
    const digits = s.trim().replace(/[:-]/g, '').toUpperCase();
    return (parseInt(digits.slice(0,2),16) & 1) ? null : digits.match(/../g).join(':');
}

function enrich(result, reply) {
    if (!reply || reply.schema !== 1 || reply.available !== true || !Array.isArray(reply.points)) return result;
    const byName = new Map(result.rows.map(r => [r.name,r]));
    const points = new Map();
    for (const p of reply.points) {
        if (!p || typeof p.bssid !== 'string' || !/^([a-f0-9]{2}:){5}[a-f0-9]{2}$/i.test(p.bssid) ||
            p.bssid === '00:00:00:00:00:00') continue;
        const ssid = p.ssid == null ? '' : p.ssid;
        if (typeof ssid !== 'string' || ssid.length > 64) continue;
        const name = /^[\x00\s]*$/.test(ssid) ? '' : ssid;
        const db = validSignal(p.signal) ? p.signal : null;
        if (db === null && (name || (p.signal != null && p.signal !== 0))) continue;
        const row = byName.get(name);
        const prefix = normalize(p.bssid.slice(0,8));
        if (!prefix) continue;
        const address = p.bssid.toUpperCase();
        const previous = points.get(address);
        if (previous && (db === null || (previous.db !== null && previous.db >= db))) continue;
        const age = Number.isSafeInteger(p.age) && p.age >= 0 && p.age <= 4294967295 ? p.age : null;
        points.set(address,{name, db, address, prefix, age, saved: !!(row && row.saved)});
    }
    // The Store's joined flag identifies an SSID, not a particular radio.
    const addressed = new Set();
    for (const point of points.values()) addressed.add(point.name);
    result.rows = result.rows.filter(r => !addressed.has(r.name)).concat(Array.from(points.values()));
    result.rows.sort((a,b) => Number(a.db === null) - Number(b.db === null) ||
        b.db - a.db || (a.address || a.name).localeCompare(b.address || b.name));
    result.feed = true;
    return result;
}

function readPoints(socketPath) {
    return new Promise(resolve => {
        const client = net.createConnection(socketPath || SOCKET);
        const timer = setTimeout(() => finish(null), 5000);
        let data = '', done = false;
        function finish(reply) {
            if (done) return;
            done = true;
            clearTimeout(timer);
            client.destroy();
            resolve(reply);
        }
        client.setEncoding('utf8');
        client.on('data', chunk => {
            data += chunk;
            // Bound malformed responses independently of the number or strength of APs.
            if (data.length > 4 * 1024 * 1024) return finish(null);
            if (data.indexOf('\n') >= 0) {
                try { finish(JSON.parse(data)); } catch (e) { finish(null); }
            }
        });
        client.on('error', () => finish(null));
        client.on('close', () => finish(null));
    });
}

class Rules {
    constructor(dir) {
        this.file = dir && path.join(dir,'oui-watch.json');
        this.list = [];
        this.index = 0;
        this.page = '';
        this.note = '';
        this.digits = '000000';
        this.pos = 0;
        this.error = false;
        if (!this.file) return;
        try {
            const stored = JSON.parse(fs.readFileSync(this.file,'utf8'));
            this.list = Array.from(new Set(stored.map(normalize).filter(Boolean))).slice(0,MAX);
        } catch (e) {
            if (e.code !== 'ENOENT') this.error = true;
        }
    }
    save(list) {
        if (this.error) return false;
        if (this.file) {
            try {
                fs.writeFileSync(this.file+'.tmp',JSON.stringify(list),{mode:384});
                fs.renameSync(this.file+'.tmp',this.file);
            } catch (e) { this.note = 'Could not save. Check app storage.'; return false; }
        }
        this.list = list;
        this.page = 'list';
        this.index = 0;
        return true;
    }
    add(value) {
        const oui = normalize(value);
        if (!oui) { this.note = 'Use a unicast prefix. The second digit must be even.'; return; }
        if (this.list.indexOf(oui) >= 0) { this.note = 'Already on the list'; return; }
        if (this.list.length >= MAX) { this.note = 'List full. Remove a prefix first.'; return; }
        if (this.save([oui].concat(this.list))) this.note = 'Prefix added';
    }
    open(aps, masked) {
        this.page = 'list';
        this.masked = masked;
        this.suggestions = Array.from(new Set((aps || []).map(p => p.prefix)));
        const suggested = this.suggestions[0];
        const pos = suggested && this.items().findIndex(item => item.value === suggested);
        this.index = pos > 0 ? pos : 0;
        this.note = '';
    }
    items() {
        return [{name:'Enter a custom OUI', action:'New'}].concat(
            this.suggestions.filter(p => this.list.indexOf(p) < 0).map((p,i) => ({
                name:this.masked ? 'Selected prefix ' + (i+1) : p, value:p, action:'Add'
            })),
            this.list.map((p,i) => ({name:this.masked ? 'Rule ' + (i+1) : p, value:p, action:'Remove'}))
        );
    }
    press(key) {
        this.note = '';
        if (key === 'OUIS') { this.page = this.page === 'list' ? '' : 'list'; return; }
        if (this.page === 'confirm') {
            if (key === 'WATCH' && this.save(this.list.filter(v => v !== this.remove))) this.note = 'Prefix removed';
            return;
        }
        if (this.page === 'edit') {
            if (key === 'NEXT' || key === 'PREV') this.pos = (this.pos + (key === 'NEXT' ? 1 : 5)) % 6;
            if (key === 'PAUSE') {
                const n = (parseInt(this.digits[this.pos],16)+1)%16;
                this.digits = this.digits.slice(0,this.pos)+n.toString(16).toUpperCase()+this.digits.slice(this.pos+1);
            }
            if (key === 'WATCH') this.add(this.digits);
            return;
        }
        const items = this.items();
        if (key === 'NEXT' || key === 'PREV') {
            this.index = (this.index + items.length + (key === 'NEXT' ? 1 : -1)) % items.length;
        }
        if (key !== 'WATCH') return;
        const item = items[this.index];
        if (item.action === 'New') {this.page='edit'; this.pos=0; this.digits='000000';}
        else if (item.action === 'Add') this.add(item.value);
        else {this.remove=item.value; this.page='confirm';}
    }
}

module.exports = { normalize, Rules, readPoints, enrich, validSignal };
