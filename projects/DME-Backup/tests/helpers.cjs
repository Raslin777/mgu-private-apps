'use strict';
// Shared by the tests: a clock that only moves when told to, a stand-in for
// the head unit's signals module, and a made-up control unit memory.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const layout = require('../apps/dme_backup/layout');

function clock() {
    let now = 1000000, next = 0;
    const timers = new Map();
    return {
        now: () => now,
        setTimeout(fn, ms) { timers.set(++next, { at: now + ms, fn: fn }); return next; },
        clearTimeout(id) { timers.delete(id); },
        pending: () => timers.size,
        advance(ms) {
            const end = now + ms;
            for (;;) {
                let due = null;
                timers.forEach((timer, id) => { if (timer.at <= end && (!due || timer.at < due.timer.at)) due = { id: id, timer: timer }; });
                if (!due) break;
                timers.delete(due.id);
                now = due.timer.at;
                due.timer.fn();
            }
            now = end;
        }
    };
}

// onCall(args, fake) -> the head unit's verdict (or a promise of it).
function signals(onCall) {
    const fake = {
        handlers: {}, calls: [], closed: false,
        async proxy(iface, instance) { fake.iface = iface; fake.instance = instance; return { shutdown() { fake.closed = true; } }; },
        async on(proxy, name, fn) { fake.handlers[name] = fn; },
        async onAvailable(proxy, fn) { fake.setAvailable = fn; fn(true); },
        call(proxy, method, args, timeout) {
            fake.calls.push({ method: method, args: args, timeout: timeout });
            return onCall ? onCall(args, fake) : Promise.resolve('NO_ERROR');
        }
    };
    return fake;
}

// A frame as the head unit's diagnostic service hands it out: 9 header bytes, then the answer.
function frame(uds, unit, extra) {
    const body = Buffer.from(uds);
    const head = Buffer.from([0xF0, 0xF2, 0x71, 0x01, 0x0F, 0x0B, unit === undefined ? layout.DME : unit, body.length >> 8, body.length & 0xFF]);
    return Buffer.concat([head, body, Buffer.from(extra || [])]);
}
function relayReject(code) { return Buffer.from([0xF0, 0xF2, 0x7F, 0x31, code]); }

// What the made-up control unit holds at an address.
function byteAt(address) { return ((address * 7) ^ (address >>> 9) ^ (address >>> 17)) & 0xFF; }
function memory(address, size) {
    const data = Buffer.alloc(size);
    for (let i = 0; i < size; i++) data[i] = byteAt(address + i);
    return data;
}
// The whole image such a control unit should give: its memory where it can be read, filler elsewhere.
function image() {
    const all = Buffer.alloc(layout.IMAGE_SIZE, layout.FILL);
    layout.RANGES.forEach(range => {
        for (let address = range.start; address <= range.end; address++) all[address - layout.BASE] = byteAt(address);
    });
    return all;
}

function tempDir(name) { return fs.mkdtempSync(path.join(os.tmpdir(), 'dme-backup-' + name + '-')); }
function removeDir(dir) { fs.rmSync(dir, { recursive: true, force: true }); }

const quiet = { info() {}, warn() {}, error() {} };

module.exports = { clock, signals, frame, relayReject, byteAt, memory, image, tempDir, removeDir, quiet };
