'use strict';
// Reads the engine control unit's readable flash, block after block, into the
// image file. It only ever asks the reader for memory (memread.js); it has no
// other way to reach the car.
//
// How it copes with what a car may do:
//   - It reads only while the car stands still and the diagnostic link is up.
//   - It saves how far it has come, so a stopped read carries on where it was.
//   - Answers of 4 KB may not get through the head unit (not tried on a car):
//     when no answer of a size arrives, the next smaller size is tried.
//   - The gateway relays one request at a time for all apps: "busy" is waited
//     out and asked again.
//   - An answer does not say which address it is for. So no two requests in a
//     row ask for the same number of bytes, and an answer of another length
//     is not taken. After a missing answer the read waits before asking
//     again, until nothing can still be on its way.
//   - A refusal by the control unit stops the read and names the address.
const layout = require('./layout');

const SAVE_EVERY = 32;                                   // blocks between two saves of the state
const LIMITS = Object.freeze({ busy: 40, timeouts: 6, transport: 5, unproven: 2, saves: 3 });
const WAITS = Object.freeze({ idle: 1000, settle: 4000, busy: 1000, busyMost: 5000, transport: 2000 });
const RATE_WINDOW_MS = 30000;

function hex(n) { return ('0' + (n >>> 0).toString(16).toUpperCase()).slice(-2); }

class Backup {
    // options: reader (memread.MemoryReader), store (store.Store), moving() -> bool,
    // gapMs() -> pause between two reads, startBlock() -> block size to begin with (0: as saved),
    // now(), sleep(ms), log, onChange().
    constructor(options) {
        this.reader = options.reader;
        this.store = options.store;
        this.moving = options.moving || (() => false);
        this.gapMs = options.gapMs || (() => 0);
        this.startBlock = options.startBlock || (() => 0);
        this.now = options.now || Date.now;
        this.sleep = options.sleep || (ms => new Promise(resolve => setTimeout(resolve, ms)));
        this.log = options.log || { info() {}, warn() {} };
        this.onChange = options.onChange || (() => {});
        this.state = this.store.load();
        this.phase = this.state.complete ? 'complete' : 'idle';
        this.status = this.state.complete ? 'Backup complete' : this.state.done ? 'Stopped. Start carries on where it was.' : 'Nothing read yet';
        this.error = '';
        this.running = false;
        this.stopping = false;
        this.blocks = 0;
        this.session = { requests: 0, repeats: 0, timeouts: 0, busy: 0, steps: 0 };
        this.samples = [];
        this.finishedRun = Promise.resolve();
    }

    // Begins or carries on. Returns false when there is nothing to start.
    start() {
        if (this.running || this.state.complete) return false;
        this.running = true;
        this.stopping = false;
        this.error = '';
        this.session = { requests: 0, repeats: 0, timeouts: 0, busy: 0, steps: 0 };
        this.samples = [];
        this.finishedRun = this.run().catch(e => this.fail('Internal error: ' + String(e && e.message || e)));
        return true;
    }

    // Asks the read to stop; it ends after the request that is under way.
    stop() {
        if (!this.running || this.stopping) return;
        this.stopping = true;
        this.set('stopping', 'Stopping after this block');
    }

    // For the moment the app is shut down: save what is there, at once.
    halt() {
        this.stopping = true;
        if (this.running && !this.state.complete) { try { this.persist(); } catch (e) { /* nothing more can be done */ } }
        this.store.close();
    }

    // Deletes the backup. Not while a read runs.
    remove() {
        if (this.running) return false;
        this.store.remove();
        this.state = this.store.load();
        this.phase = 'idle';
        this.status = 'Nothing read yet';
        this.error = '';
        this.session = { requests: 0, repeats: 0, timeouts: 0, busy: 0, steps: 0 };
        this.samples = [];
        this.onChange();
        return true;
    }

    set(phase, status) {
        if (this.phase === phase && this.status === status) return;
        this.phase = phase;
        this.status = status;
        this.onChange();
    }
    fail(text) {
        this.error = text;
        this.log.warn('backup stopped: ' + text);
        try { this.persist(); } catch (e) { /* the first problem is the one to show */ }
        this.end('failed', 'Stopped');
    }
    // The read is over, for whatever reason.
    end(phase, status) {
        this.running = false;
        this.stopping = false;
        this.store.close();
        this.phase = phase;
        this.status = status;
        this.onChange();
    }
    persist() {
        this.state.updated = new Date(this.now()).toISOString();
        this.store.save(this.state);
    }
    stepDown() {
        const next = layout.LADDER.filter(size => size < this.state.block)[0];
        if (!next) return false;
        this.log.info('no answer with blocks of ' + this.state.block + ' bytes: trying ' + next);
        this.state.block = next;
        this.session.steps++;
        return true;
    }

    async run() {
        const state = this.state;
        // (An image that is already finished, with only the note of it missing, is not opened again.)
        if (state.done < layout.TOTAL || !this.store.finished()) {
            try { this.store.open(state.done); }
            catch (e) { this.fail('The image file could not be opened: ' + String(e && e.message || e)); return; }
        }
        if (!state.started) state.started = new Date(this.now()).toISOString();
        const savedBlock = state.block;
        const forced = this.startBlock();
        if (layout.LADDER.indexOf(forced) >= 0) state.block = forced;
        let proven = false, any = false, timeouts = 0, busy = 0, transport = 0, unsaved = 0, saveFails = 0, last = '';
        const silent = () => {
            // Nothing got through in this whole run: the block size was not the reason.
            if (!any) state.block = savedBlock;
            this.fail('No answer from the engine control unit' + (last ? ' (' + last + ')' : '') + '. Is the ignition on? Start carries on where it was.');
        };
        let previousAddress = null;
        while (!this.stopping && state.done < layout.TOTAL) {
            if (this.moving()) { this.set('paused', 'Paused: the car is moving'); await this.sleep(WAITS.idle); continue; }
            if (!this.reader.available) {
                this.set('paused', this.reader.error ? 'No diagnostic link: ' + this.reader.error : 'Waiting for the diagnostic link');
                await this.sleep(WAITS.idle);
                continue;
            }
            this.set('running', 'Reading');
            const address = layout.addressAt(state.done);
            const size = Math.max(1, Math.min(layout.roomAt(address), state.block - (this.blocks % layout.ROTATE)));
            const result = await this.reader.read(address, size);
            if (address === previousAddress) this.session.repeats++;
            previousAddress = address;
            state.requests++;
            this.session.requests++;
            if (result.ok) {
                try { this.store.write(address, result.data); }
                catch (e) { this.fail('The image file could not be written: ' + String(e && e.message || e)); return; }
                state.done += size;
                this.blocks++;
                proven = true; any = true; timeouts = 0; busy = 0; transport = 0;
                this.sample();
                if (++unsaved >= SAVE_EVERY) {
                    // A save that fails is tried again after the next block; only one that keeps failing ends the read.
                    try { this.persist(); unsaved = 0; saveFails = 0; }
                    catch (e) {
                        if (++saveFails >= LIMITS.saves) { this.fail('The progress could not be saved: ' + String(e && e.message || e)); return; }
                    }
                }
                this.onChange();
                const gap = this.gapMs();
                if (gap > 0 && state.done < layout.TOTAL) await this.sleep(gap);
                continue;
            }
            if (result.kind === 'stopped') break;
            if (result.kind === 'invalid' || result.terminal) {
                this.fail('Stopped without saving this block. ' + result.text);
                return;
            }
            last = result.text || result.kind;
            const busyAnswer = result.kind === 'busy' || (result.kind === 'nrc' && result.nrc === 0x21);
            if (busyAnswer) {
                this.session.busy++;
                if (++busy > LIMITS.busy) {
                    this.fail('The diagnostic relay stays busy. Another app or a workshop tester is using it. Close it, then choose Start.');
                    return;
                }
                this.set('running', 'Waiting: the diagnostic relay is busy');
                await this.sleep(Math.min(WAITS.busy * busy, WAITS.busyMost));
                continue;
            }
            if (result.kind === 'nrc') {
                // "Answer too long" is the one refusal a smaller block can mend.
                if (result.nrc === 0x14 && this.stepDown()) { proven = false; timeouts = 0; continue; }
                this.fail('The engine control unit refused the read at ' + layout.hex8(address) + ' (' + size + ' bytes): ' + result.text +
                    ' (7F 23 ' + hex(result.nrc) + '). No data from this request was saved.');
                return;
            }
            if (result.kind === 'timeout') {
                this.session.timeouts++;
                timeouts++;
                if (!proven && timeouts >= LIMITS.unproven) {
                    if (this.stepDown()) timeouts = 0;
                    else { silent(); return; }
                } else if (timeouts >= LIMITS.timeouts) { silent(); return; }
                this.set('running', 'No answer: asking again');
                await this.sleep(WAITS.settle);
                continue;
            }
            // 'transport' or 'link': the head unit did not take the request
            if (++transport > LIMITS.transport) { this.fail(String(result.text || 'The head unit did not take the request') + '.'); return; }
            await this.sleep(WAITS.transport);
        }
        if (state.done >= layout.TOTAL) {
            this.set('running', 'Checking the image');
            try {
                this.persist();                        // "every byte is read" is on disk before the file changes its name
                state.sha256 = this.store.finish();
                state.complete = true;
                state.finished = new Date(this.now()).toISOString();
                this.persist();
            } catch (e) {
                state.complete = false; state.sha256 = null; state.finished = null;
                this.fail('The image could not be finished: ' + String(e && e.message || e));
                return;
            }
            this.log.info('backup complete, sha256 ' + state.sha256);
            this.end('complete', 'Backup complete');
            return;
        }
        try { this.persist(); } catch (e) { this.fail('The progress could not be saved: ' + String(e && e.message || e)); return; }
        this.end('idle', 'Stopped. Start carries on where it was.');
    }

    sample() {
        const now = this.now();
        this.samples.push({ at: now, done: this.state.done });
        while (this.samples.length > 2 && now - this.samples[0].at > RATE_WINDOW_MS) this.samples.shift();
    }
    // Bytes a second over the last half minute of reading, or null.
    rate() {
        if (this.samples.length < 2) return null;
        const first = this.samples[0], lastSample = this.samples[this.samples.length - 1];
        const ms = lastSample.at - first.at;
        return ms > 0 ? (lastSample.done - first.done) * 1000 / ms : null;
    }

    // Everything the car screen and the phone page show.
    snapshot() {
        const state = this.state;
        const rate = this.phase === 'running' ? this.rate() : null;
        return {
            phase: this.phase, status: this.status, error: this.error, running: this.running,
            done: state.done, total: layout.TOTAL, percent: Math.floor(state.done * 1000 / layout.TOTAL) / 10,
            address: state.done < layout.TOTAL ? layout.hex8(layout.addressAt(state.done)) : null,
            block: state.block, requests: state.requests, session: Object.assign({}, this.session),
            rate: rate, eta: rate ? Math.ceil((layout.TOTAL - state.done) / rate) : null,
            complete: !!state.complete, sha256: state.sha256, started: state.started, finished: state.finished,
            link: { available: !!this.reader.available, error: this.reader.error || '' },
            reads: Object.assign({}, this.reader.stats), trace: Object.assign({}, this.reader.trace)
        };
    }
}

module.exports = { Backup, SAVE_EVERY, LIMITS, WAITS };
