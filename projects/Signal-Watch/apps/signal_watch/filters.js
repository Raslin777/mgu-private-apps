'use strict';

const fs = require('fs');
const path = require('path');

function valid(item) {
    if (!item || typeof item.value !== 'string') return false;
    if (item.kind === 'SSID') return item.value.length > 0 && item.value.length <= 64;
    return item.kind === 'BSSID' && /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(item.value);
}

class Filters {
    constructor(dir) {
        this.file = dir && path.join(dir,'network-filters.json');
        this.list = [];
        this.page = false;
        this.note = '';
        this.index = 0;
        if (this.file) {
            try {
                const saved = JSON.parse(fs.readFileSync(this.file,'utf8'));
                if (!Array.isArray(saved) || !saved.every(valid)) throw Error('Invalid filters');
                this.list = saved;
            } catch (e) {
                if (e.code !== 'ENOENT') this.error = 'Could not read saved filters. Editing is disabled.';
            }
        }
        this.reindex();
    }
    reindex() {
        this.names = new Set();
        this.addresses = new Set();
        for (const item of this.list) {
            (item.kind === 'SSID' ? this.names : this.addresses).add(item.value);
        }
    }
    hides(row) {
        return this.names.has(row.name) || this.addresses.has(row.address);
    }
    open(row) {
        this.page = true;
        this.index = 0;
        this.note = '';
        this.options = [];
        if (row && row.address) this.options.push({kind:'BSSID',value:row.address});
        if (row && row.name) this.options.push({kind:'SSID',value:row.name});
    }
    items(config) {
        return this.options.concat(this.list).map((item,i) => {
            const address = item.kind === 'BSSID';
            const restore = i >= this.options.length;
            const mask = address ? config.maskAddresses : config.maskNames;
            const label = mask ? (restore ? 'Saved filter '+(i-this.options.length+1) : 'Selected network') :
                item.value.replace(/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g,'?');
            return {label,kind:item.kind,restore};
        });
    }
    press(key) {
        if (key === 'FILTERS') { this.page = false; return false; }
        const count = this.options.length + this.list.length;
        if (!count || this.error) return false;
        if (key === 'NEXT' || key === 'PREV') {
            this.index = (this.index + (key === 'NEXT' ? 1 : -1) + count) % count;
            return false;
        }
        if (key !== 'WATCH') return false;
        const item = this.options[this.index];
        const next = item ? [item].concat(this.list) :
            this.list.filter((_,i) => i !== this.index-this.options.length);
        if (this.file) {
            try {
                fs.writeFileSync(this.file+'.tmp',JSON.stringify(next),{mode:384});
                fs.renameSync(this.file+'.tmp',this.file);
            } catch (e) { this.note = 'Could not save filters. Check app storage.'; return false; }
        }
        this.list = next;
        this.reindex();
        this.page = false;
        return true;
    }
}

module.exports = { Filters };
