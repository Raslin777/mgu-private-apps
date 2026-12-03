'use strict';
// The backup on the head unit's storage: one image file and one small state
// file, both in the app's own data directory.
//
//   dme-backup.part   the image while it is being read
//   dme-backup.bin    the image once every readable byte is in it
//   dme-backup.json   how far the read has come, and the finished image's SHA-256
//
// The image is 8 MiB. A byte's place in the file is its address minus
// 80000000. Where the control unit lets nothing be read the file holds 69,
// the same filler a flashing tool's stock backup of this control unit has
// there, so the two files can be compared byte for byte.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const layout = require('./layout');

const PART = 'dme-backup.part';
const DONE = 'dme-backup.bin';
const STATE = 'dme-backup.json';
const CHUNK = 64 * 1024;
const LAYOUT_ID = layout.RANGES.map(r => layout.hex8(r.start) + '-' + layout.hex8(r.end)).join(',') + '/' + layout.IMAGE_SIZE;

function fresh() {
    return { version: 1, layout: LAYOUT_ID, done: 0, block: layout.MAX_BLOCK, requests: 0, complete: false, sha256: null, started: null, updated: null, finished: null };
}
function sizeOf(file) { try { return fs.statSync(file).size; } catch (e) { return -1; } }

class Store {
    constructor(dir) {
        this.dir = dir;
        this.part = path.join(dir, PART);
        this.done = path.join(dir, DONE);
        this.stateFile = path.join(dir, STATE);
        this.fd = null;
    }

    // The saved state, or a fresh one when nothing usable is there. A state
    // that does not fit the files beside it is not trusted.
    load() {
        let state = null;
        try { state = JSON.parse(fs.readFileSync(this.stateFile, 'utf8')); } catch (e) { state = null; }
        const usable = state && typeof state === 'object' && state.version === 1 && state.layout === LAYOUT_ID &&
            Number.isInteger(state.done) && state.done >= 0 && state.done <= layout.TOTAL &&
            Number.isInteger(state.block) && state.block >= 1 && state.block <= layout.MAX_BLOCK;
        if (!usable) return fresh();
        if (state.complete) {
            if (state.done === layout.TOTAL && sizeOf(this.done) === layout.IMAGE_SIZE && /^[0-9a-f]{64}$/.test(String(state.sha256))) return Object.assign(fresh(), state);
            return fresh();
        }
        if (state.done === layout.TOTAL && sizeOf(this.part) !== layout.IMAGE_SIZE && sizeOf(this.done) === layout.IMAGE_SIZE) {
            // The image was finished, but the app ended before it could note that down.
            return Object.assign(fresh(), state, { complete: true, sha256: hashFile(this.done), finished: state.updated || null });
        }
        if (state.done > 0 && sizeOf(this.part) !== layout.IMAGE_SIZE) return fresh();
        return Object.assign(fresh(), state, { complete: false, sha256: null, finished: null });
    }

    // Opens the working image for writing. With done = 0 it is made anew, all
    // filler; otherwise the image that holds those bytes must be there.
    open(done) {
        this.close();
        if (done && sizeOf(this.part) !== layout.IMAGE_SIZE) throw new Error('the image file that was being read is missing');
        if (!done) {
            const fd = fs.openSync(this.part, 'w');
            try {
                const filler = Buffer.alloc(CHUNK, layout.FILL);
                for (let at = 0; at < layout.IMAGE_SIZE; at += CHUNK) fs.writeSync(fd, filler, 0, Math.min(CHUNK, layout.IMAGE_SIZE - at), at);
                fs.fsyncSync(fd);
            } finally { fs.closeSync(fd); }
        }
        this.fd = fs.openSync(this.part, 'r+');
    }

    write(address, data) {
        if (this.fd === null) throw new Error('the image file is not open');
        if (layout.rangeOf(address, data.length) < 0) throw new Error('write outside the readable ranges');
        fs.writeSync(this.fd, data, 0, data.length, address - layout.BASE);
    }

    // Saves the state. The image is flushed first, so the state never claims
    // bytes that a power cut could still lose.
    save(state) {
        if (this.fd !== null) fs.fsyncSync(this.fd);
        const text = JSON.stringify(state, null, 1);
        const tmp = this.stateFile + '.' + process.pid + '.tmp';
        fs.writeFileSync(tmp, text);
        // Written whole or not at all: a temporary file takes the place of the old one.
        for (let attempt = 0; ; attempt++) {
            try { fs.renameSync(tmp, this.stateFile); return; }
            catch (e) {
                if (attempt < 4) continue;
                try { fs.unlinkSync(tmp); } catch (x) { /* nothing to tidy */ }
                throw e;
            }
        }
    }

    close() {
        if (this.fd === null) return;
        try { fs.closeSync(this.fd); } catch (e) { /* already closed */ }
        this.fd = null;
    }

    // The working image becomes the finished one. Returns its SHA-256. Doing
    // it a second time, after the name has changed, gives the same answer.
    finish() {
        if (this.fd !== null) fs.fsyncSync(this.fd);
        this.close();
        if (sizeOf(this.part) !== layout.IMAGE_SIZE && sizeOf(this.done) === layout.IMAGE_SIZE) return hashFile(this.done);
        const sha256 = hashFile(this.part);
        try { fs.unlinkSync(this.done); } catch (e) { /* none yet */ }
        fs.renameSync(this.part, this.done);
        return sha256;
    }

    // Deletes the backup, finished or not.
    remove() {
        this.close();
        [this.part, this.done, this.stateFile].forEach(file => { try { fs.unlinkSync(file); } catch (e) { /* not there */ } });
    }

    // The image to compare against or to hand out: the finished one, else the working one.
    image() {
        if (sizeOf(this.done) === layout.IMAGE_SIZE) return this.done;
        if (sizeOf(this.part) === layout.IMAGE_SIZE) return this.part;
        return null;
    }
    finished() { return sizeOf(this.done) === layout.IMAGE_SIZE ? this.done : null; }
}

function hashFile(file) {
    const hash = crypto.createHash('sha256');
    const fd = fs.openSync(file, 'r');
    try {
        const buffer = Buffer.alloc(CHUNK);
        for (let at = 0; ;) {
            const got = fs.readSync(fd, buffer, 0, CHUNK, at);
            if (got <= 0) break;
            hash.update(buffer.slice(0, got));
            at += got;
        }
    } finally { fs.closeSync(fd); }
    return hash.digest('hex');
}

module.exports = { Store, hashFile, fresh, LAYOUT_ID, PART, DONE, STATE };
