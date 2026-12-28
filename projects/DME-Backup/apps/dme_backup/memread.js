'use strict';
// The one door from this app to the car.
//
// It sends a single kind of request: ReadMemoryByAddress (service 23) to the
// engine control unit, for an address range the control unit lets a client
// read. That request changes nothing in the control unit: it needs no
// diagnostic session and no security access, and it only copies bytes out.
// check() refuses everything else before it reaches the head unit's
// diagnostic service, and nothing else in this app talks to that service.
//
//   request : sendTasuRequest{ source F2, target 12, service 23,
//             data 24 AA AA AA AA SS SS }   (24 = 4 address bytes, 2 size bytes)
//   answer  : event sendTasuResponse{ udsResponse }. The frame has a 9-byte
//             header: byte 2 is 7F when the gateway's relay turned a request
//             away (its code in byte 4), byte 6 is the unit that answered,
//             bytes 7 and 8 are the length of the answer, which starts at
//             byte 9: 63 and then the bytes asked for.
//
// Every app on the head unit receives every answer, and an answer to 23 does
// not repeat the address. So an answer counts only when it comes from the
// engine control unit and holds exactly as many bytes as were asked for, and
// the caller never asks for the same size twice in a row (backup.js).
const layout = require('./layout');

const IFACE = 'com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu';
const INSTANCE = 'SystemFunctionsInternalTasuInst1';
const TESTER = 0xF2;
const SERVICE = 0x23;
const FORMAT = 0x24;

const TIMES = Object.freeze({
    call: 8000,        // for the head unit to take the request
    reply: 8000,       // for the answer, from when the head unit took the request
    pending: 10000,    // after the control unit said "wait" (7F 23 78)
    hard: 25000,       // for the whole read, whatever happens
    busyGrace: 3500,   // after the relay said "busy": it may have meant another app's request
    gaveUpGrace: 300   // after the relay said it got no answer
});

const NRC = Object.freeze({
    0x10: 'general rejection, reason unspecified',
    0x11: 'service not supported',
    0x12: 'sub-function not supported',
    0x13: 'incorrect length or format',
    0x14: 'answer too long',
    0x21: 'busy, repeat the request',
    0x22: 'conditions not correct',
    0x31: 'request out of range',
    0x33: 'security access denied',
    0x7E: 'not supported in this session',
    0x7F: 'not supported in this session'
});

function hex(n, width) { return ('00000000' + (n >>> 0).toString(16).toUpperCase()).slice(-(width || 2)); }
function isByte(b) { return Number.isInteger(b) && b >= 0 && b <= 0xFF; }

// Throws unless the request is one memory read of the engine control unit,
// wholly inside an address range it lets a client read. Returns what it reads.
function check(target, service, data) {
    if (target !== layout.DME) throw new Error('read-only: only the engine control unit (12) is addressed');
    if (service !== SERVICE) throw new Error('read-only: only service 23 (read memory) is sent');
    if (!Array.isArray(data) || data.length !== 7 || !Array.from(data).every(isByte)) throw new Error('read-only: a read is 24, four address bytes and two size bytes');
    if (data[0] !== FORMAT) throw new Error('read-only: unexpected format byte ' + hex(data[0]));
    const address = ((data[1] << 24) | (data[2] << 16) | (data[3] << 8) | data[4]) >>> 0;
    const size = (data[5] << 8) | data[6];
    if (size < 1 || size > layout.MAX_BLOCK) throw new Error('read-only: a block is 1 to ' + layout.MAX_BLOCK + ' bytes');
    if (layout.rangeOf(address, size) < 0) throw new Error('read-only: ' + hex(address, 8) + ' + ' + size + ' is outside the readable ranges');
    return { address: address, size: size };
}

// The bytes after the service byte for one read. Throws like check().
function request(address, size) {
    if (!Number.isInteger(address) || !Number.isInteger(size)) throw new Error('read-only: address and size must be whole numbers');
    const data = [FORMAT, (address >>> 24) & 0xFF, (address >>> 16) & 0xFF, (address >>> 8) & 0xFF, address & 0xFF, (size >>> 8) & 0xFF, size & 0xFF];
    const read = check(layout.DME, SERVICE, data);
    if (read.address !== address || read.size !== size) throw new Error('read-only: address or size does not fit the request');
    return data;
}

function bytes(value) {
    if (!value) return Buffer.alloc(0);
    if (Buffer.isBuffer(value)) return value;
    if (value instanceof Uint8Array) return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
    if (value.data && value.data !== value) value = value.data;
    if (typeof value !== 'object' || !Number.isInteger(value.length) || value.length < 0 || value.length > 65535)
        return Buffer.alloc(0);
    const array = Array.from(value);
    return array.every(isByte) ? Buffer.from(array) : Buffer.alloc(0);
}

// What the head unit said when it was handed the request.
function verdictOf(result) {
    const value = result && typeof result === 'object' ? result.TasuErrorEnum : result;
    const names = ['NO_ERROR', 'REQUEST_PENDING', 'TAS_CONNECTION_ERROR', 'TIMEOUT_ERROR',
        'DEACTIVATED', 'INVALID_REQUEST', 'INVALID_LENGTH', 'APP_REQUEST_TEMPORARILY_NOT_ACCEPTED',
        'INVALID_SESSION', 'EXCLUSIVE_MODE_REQUESTED', 'EXCLUSIVE_MODE_OCCUPIED',
        'EXCLUSIVE_MODE_ACTIVE', 'EXCLUSIVE_MODE_PENDING', 'WRONG_IDENTIFIER'];
    if (typeof value !== 'number' && typeof value !== 'string') return 'MISSING_VERDICT';
    return /^(?:[0-9]|1[0-3])$/.test(String(value)) ? names[Number(value)] : String(value);
}
function verdictOk(verdict) { return verdict === 'NO_ERROR' || verdict === 'REQUEST_PENDING' || verdict === '0' || verdict === '1'; }
function verdictBusy(verdict) { return verdict === 'APP_REQUEST_TEMPORARILY_NOT_ACCEPTED' || verdict === 'BUSY'; }

class MemoryReader {
    // signals: the app kit's signals module (proxy, on, onAvailable, call).
    constructor(signals, log, options) {
        const o = options || {};
        this.signals = signals;
        this.log = log;
        this.now = o.now || Date.now;
        this.setTimer = o.setTimeout || setTimeout;
        this.clearTimer = o.clearTimeout || clearTimeout;
        this.times = Object.assign({}, TIMES, o.times || {});
        this.proxy = null;
        this.available = false;
        this.error = null;
        this.pending = null;
        this.stats = { sent: 0, answered: 0, bytes: 0, timeouts: 0, busy: 0, refused: 0, stray: 0, lastMs: null, maxMs: 0 };
        this.trace = { tx: '', rx: '' };
    }

    async start() {
        try {
            this.proxy = await this.signals.proxy(IFACE, INSTANCE);
            await this.signals.on(this.proxy, 'sendTasuResponse', value => this.receive(value), this.log);
            await this.signals.onAvailable(this.proxy, available => { this.available = !!available; });
            this.log.info('diagnostic link ready (available=' + this.available + ')');
        } catch (e) {
            this.proxy = null;
            this.error = String(e && e.message || e);
            this.log.warn('diagnostic link: ' + this.error);
        }
        return this;
    }

    stop() {
        if (this.pending) this.pending.finish({ ok: false, kind: 'stopped', text: 'stopped' });
        const proxy = this.proxy;
        this.proxy = null;
        this.available = false;
        try { if (proxy && proxy.shutdown) proxy.shutdown(); } catch (e) { /* already gone */ }
    }

    // Reads size bytes at address. Resolves with
    //   { ok: true, data: Buffer, ms }
    //   { ok: false, kind: 'nrc', nrc, text }        the control unit refused
    //   { ok: false, kind: 'busy', text }            head unit or relay busy with another request
    //   { ok: false, kind: 'timeout', text, strayLength }   no answer of the right size
    //   { ok: false, kind: 'transport', text }       the head unit did not take the request
    //   { ok: false, kind: 'link', text }            no diagnostic link
    //   { ok: false, kind: 'stopped' }
    // Rejects only for a request check() does not allow, or a second read while one is open.
    read(address, size) {
        let data;
        try { data = request(address, size); } catch (e) { return Promise.reject(e); }
        if (this.pending) return Promise.reject(new Error('one read at a time'));
        if (!this.proxy) return Promise.resolve({ ok: false, kind: 'link', text: this.error || 'no diagnostic link' });
        return new Promise(resolve => {
            const pending = { address: address, size: size, started: this.now(), timer: null, hard: null, done: false, relayBusy: false, relayCode: null, note: '', strayLength: null };
            const lapse = () => {
                if (!pending.accepted) return { ok: false, kind: 'invalid', text: 'Gateway acceptance not confirmed' };
                if (pending.eventError) return { ok: false, kind: 'invalid', text: pending.eventError };
                if (pending.relayBusy) return { ok: false, kind: 'busy', text: 'the gateway\'s relay is busy with another request' };
                const why = pending.relayCode !== null ? 'the relay got no answer from the control unit (' + hex(pending.relayCode) + ')' :
                    pending.strayLength !== null ? 'an answer of ' + pending.strayLength + ' bytes came where ' + size + ' were asked for' :
                        pending.note || 'no answer';
                return { ok: false, kind: 'timeout', text: why, strayLength: pending.strayLength };
            };
            pending.finish = result => {
                if (pending.done) return;
                pending.done = true;
                this.clearTimer(pending.timer);
                this.clearTimer(pending.hard);
                if (this.pending === pending) this.pending = null;
                const ms = this.now() - pending.started;
                if (result.ok) {
                    result.ms = ms;
                    this.stats.answered++; this.stats.bytes += size; this.stats.lastMs = ms;
                    if (ms > this.stats.maxMs) this.stats.maxMs = ms;
                    this.trace.rx = '63 + ' + size + ' bytes, ' + ms + ' ms';
                } else {
                    if (result.kind === 'timeout') this.stats.timeouts++;
                    else if (result.kind === 'busy') this.stats.busy++;
                    else if (result.kind === 'nrc') this.stats.refused++;
                    this.trace.rx = result.kind === 'nrc' ? '7F 23 ' + hex(result.nrc) + ' (' + result.text + ')' : result.kind + ': ' + (result.text || '');
                }
                resolve(result);
            };
            pending.wait = ms => {
                this.clearTimer(pending.timer);
                pending.timer = this.setTimer(() => pending.finish(lapse()), ms);
            };
            this.pending = pending;
            pending.hard = this.setTimer(() => pending.finish(lapse()), this.times.hard);
            this.stats.sent++;
            this.trace.tx = '23 ' + data.map(b => hex(b)).join(' ');
            this.trace.rx = 'waiting';
            // A callback can run before the method resolves. A buffered event
            // must never override rejection of the method by the gateway.
            pending.accepted = false;
            pending.reply = result => {
                if (pending.accepted) return pending.finish(result);
                if (pending.early) return pending.finish({ ok: false, kind: 'invalid', text: 'Conflicting replies before gateway acceptance' });
                pending.early = result;
            };
            const dispatchFailed = () => pending.finish({ ok: false, kind: 'invalid', text: 'Gateway call failed. Delivery unknown.' });
            let call;
            try { call = this.send(data); }
            catch (e) { dispatchFailed(); return; }
            call.then(verdict => {
                if (pending.done) return;
                if (verdictOk(verdict)) {
                    pending.accepted = true;
                    if (pending.early) pending.finish(pending.early);
                    else if (pending.timer === null) pending.wait(this.times.reply);
                    return;
                }
                if (pending.early) { pending.finish({ ok: false, kind: 'invalid', text: 'Early reply conflicts with gateway verdict ' + verdict.slice(0, 60) }); return; }
                if (verdictBusy(verdict)) pending.finish({ ok: false, kind: 'busy', text: 'the head unit is busy with another request (' + verdict.slice(0, 60) + ')' });
                else pending.finish({ ok: false, kind: 'transport', terminal: true, text: 'the head unit did not take the request: ' + verdict.slice(0, 80) });
            }, error => pending.finish({ ok: false, kind: 'transport', terminal: true, text: 'Gateway call failed. Delivery unknown. ' + String(error && error.message || error).slice(0, 80) }));
        });
    }

    // The only place a request leaves the app. It is checked once more here.
    send(data) {
        const validated = check(layout.DME, SERVICE, data);
        const p = this.pending;
        if (!p || p.dispatched || p.address !== validated.address || p.size !== validated.size)
            throw new Error('No matching unsent read');
        p.dispatched = true;
        return Promise.resolve(this.signals.call(this.proxy, 'sendTasuRequest', {
            sourceAddress: TESTER, targetAddress: layout.DME, serviceID: SERVICE, subroutineID: 0,
            udsDataLength: data.length, udsData: Buffer.from(data), deadlockTime: 0
        }, this.times.call)).then(verdictOf);
    }

    // Every answer the head unit's diagnostic service hands out, ours or not.
    receive(value) {
        const pending = this.pending;
        if (!pending) return;
        const invalid = text => pending.finish({ ok: false, kind: 'invalid', text: text });
        const error = value && value.errorCode;
        if (error !== undefined && error !== null && verdictOf(error) !== 'NO_ERROR') {
            pending.note = 'head unit reported ' + verdictOf(error).slice(0, 60);
            pending.eventError = pending.note;
            return;
        }
        let frame = bytes(value && (value.udsResponse !== undefined ? value.udsResponse : value));
        const limit = value && value.udsResponseLength;
        if (limit !== undefined && limit !== null) {
            if (!Number.isInteger(limit) || limit < 1 || limit > frame.length)
                return invalid('Invalid gateway response length');
            frame = frame.slice(0, limit);
        }
        if (frame.length >= 5 && frame[2] === 0x7F) {
            // The relay turned a request away. It does not say whose, so the read
            // is not ended here: it only waits less long for its own answer.
            if (!pending) return;
            if (frame[4] === 0x21) { pending.relayBusy = true; pending.wait(this.times.busyGrace); }
            else { pending.relayCode = frame[4]; pending.wait(this.times.gaveUpGrace); }
            return;
        }
        if (frame.length < 7 || frame[6] !== layout.DME) return;
        if (frame.length < 10) return invalid('Truncated gateway response');
        const declared = (frame[7] << 8) | frame[8];
        if (declared < 1 || declared > frame.length - 9)
            return invalid('Inconsistent diagnostic frame length');
        const uds = frame.slice(9, 9 + declared);
        if (uds[0] === 0x7F) {
            if (uds.length < 2) return invalid('Incomplete negative response');
            if (uds[1] !== SERVICE) return;      // a refusal of another app's request
            if (uds.length !== 3) return invalid('Malformed negative response');
            if (uds[2] === 0x78) { pending.wait(this.times.pending); return; }
            pending.reply({ ok: false, kind: 'nrc', nrc: uds[2], text: NRC[uds[2]] || 'refused with code ' + hex(uds[2]) });
            return;
        }
        if (uds[0] !== SERVICE + 0x40) return;                     // an answer to some other service
        if (uds.length !== 1 + pending.size) { this.stats.stray++; pending.strayLength = uds.length - 1; return; }
        pending.reply({ ok: true, data: Buffer.from(uds.slice(1)) });
    }
}

module.exports = { MemoryReader, check, request, bytes, verdictOf, hex, NRC, TIMES, IFACE, INSTANCE, TESTER, SERVICE, FORMAT };
