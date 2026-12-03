'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const layout = require('../apps/dme_backup/layout');
const { check, request } = require('../apps/dme_backup/memread');
const { Store } = require('../apps/dme_backup/store');
const { Backup, WAITS } = require('../apps/dme_backup/backup');
const { memory, image, tempDir, removeDir, quiet } = require('./helpers.cjs');

// A reader that answers from the made-up memory. answer(address, size, n) may return another result.
function fakeReader(answer) {
    const reader = {
        available: true, error: null, asked: [], stats: { sent: 0 }, trace: { tx: '', rx: '' },
        async read(address, size) {
            check(layout.DME, 0x23, request(address, size));       // what the real reader would refuse, this one refuses too
            reader.asked.push([address, size]);
            const other = answer && answer(address, size, reader.asked.length);
            return other || { ok: true, data: memory(address, size), ms: 1 };
        }
    };
    return reader;
}
function setup(t, answer, extra) {
    const dir = tempDir('engine');
    t.after(() => removeDir(dir));
    const waits = [];
    let now = Date.UTC(2026, 0, 1);
    const reader = fakeReader(answer);
    const make = () => new Backup(Object.assign({
        reader: reader, store: new Store(dir), log: quiet, now: () => (now += 250),
        sleep: ms => { waits.push(ms); return new Promise(resolve => setImmediate(resolve)); }
    }, extra || {}));
    return { dir: dir, reader: reader, waits: waits, make: make, backup: make() };
}
const timeout = { ok: false, kind: 'timeout', text: 'no answer', strayLength: null };

test('a whole read: every readable byte once, in order, never the same size twice running, and the file is right', async t => {
    const { dir, reader, backup } = setup(t);
    assert.equal(backup.snapshot().phase, 'idle');
    assert.equal(backup.start(), true);
    assert.equal(backup.start(), false, 'a second start does nothing');
    await backup.finishedRun;
    const s = backup.snapshot();
    assert.deepEqual([s.phase, s.complete, s.done, s.percent, s.address], ['complete', true, layout.TOTAL, 100, null]);
    // the requests cover the two ranges exactly, in order, without overlap
    let expected = layout.RANGES[0].start, lastSize = 0, largest = 0;
    reader.asked.forEach(([address, size], i) => {
        if (address !== expected) { assert.equal(expected, layout.RANGES[0].end + 1, 'only the end of the first range is skipped from'); assert.equal(address, layout.RANGES[1].start); }
        assert.notEqual(size, lastSize, 'request ' + i + ' asks for the size of the one before');
        assert.ok(size >= 1 && size <= layout.MAX_BLOCK);
        expected = address + size; lastSize = size; largest = Math.max(largest, size);
    });
    assert.equal(expected, layout.RANGES[1].end + 1);
    assert.equal(largest, 4087);
    assert.ok(reader.asked.length >= 1982 && reader.asked.length <= 1990, 'about 1,982 requests: ' + reader.asked.length);
    assert.equal(s.requests, reader.asked.length);
    // the image: the control unit's bytes where they can be read, filler elsewhere
    const file = fs.readFileSync(dir + '/dme-backup.bin');
    const want = image();
    assert.equal(file.length, 0x800000);
    assert.ok(file.equals(want));
    assert.equal(s.sha256, crypto.createHash('sha256').update(want).digest('hex'));
    assert.equal(fs.existsSync(dir + '/dme-backup.part'), false);
    // it stays complete for the next start of the app, and a complete backup is not read again
    const again = new Backup({ reader: fakeReader(), store: new Store(dir), log: quiet });
    assert.deepEqual([again.snapshot().phase, again.snapshot().sha256], ['complete', s.sha256]);
    assert.equal(again.start(), false);
});

test('a stopped read carries on where it was, also in a new start of the app', async t => {
    const env = setup(t);
    let first = env.backup;
    first.onChange = () => { if (first.state.done > 300000 && first.running) first.stop(); };
    first.start();
    await first.finishedRun;
    const stopped = first.snapshot();
    assert.equal(stopped.phase, 'idle'); assert.ok(stopped.done > 300000 && stopped.done < 320000);
    assert.match(stopped.status, /carries on/);
    const saved = JSON.parse(fs.readFileSync(env.dir + '/dme-backup.json', 'utf8'));
    assert.equal(saved.done, stopped.done); assert.equal(saved.complete, false);
    const asked = env.reader.asked.length;
    const second = env.make();
    assert.equal(second.snapshot().done, stopped.done);
    second.start();
    await second.finishedRun;
    assert.equal(second.snapshot().phase, 'complete');
    assert.equal(env.reader.asked[asked][0], layout.addressAt(stopped.done), 'the first request after the stop is the next address');
    assert.ok(fs.readFileSync(env.dir + '/dme-backup.bin').equals(image()));
});

test('progress that was not saved is read again, never assumed', async t => {
    const env = setup(t);
    const backup = env.backup;
    // the app dies without a word after 100 blocks: the state on disk is the save after block 96
    let died = false;
    backup.onChange = () => { if (env.reader.asked.length === 100 && !died) { died = true; backup.stopping = true; backup.persist = () => {}; } };
    backup.start();
    await backup.finishedRun;
    const saved = JSON.parse(fs.readFileSync(env.dir + '/dme-backup.json', 'utf8'));
    const at96 = env.reader.asked.slice(0, 96).reduce((sum, r) => sum + r[1], 0);
    assert.equal(saved.done, at96);
    const next = env.make();
    assert.equal(next.snapshot().done, at96);
    // a state that claims bytes while the image file is gone is not believed
    fs.unlinkSync(env.dir + '/dme-backup.part');
    assert.equal(env.make().snapshot().done, 0);
});

test('when no answer of a size arrives, the next smaller size is tried and kept', async t => {
    const env = setup(t, (address, size) => (size > 2040 ? timeout : null));
    const backup = env.backup;
    backup.onChange = () => { if (backup.state.done > 100000 && backup.running) backup.stop(); };
    backup.start();
    await backup.finishedRun;
    assert.deepEqual(env.reader.asked.slice(0, 3).map(r => r[1]), [4087, 4087, 2040]);
    assert.ok(env.reader.asked.slice(2).every(r => r[1] <= 2040));
    assert.equal(backup.snapshot().block, 2040);
    assert.deepEqual(env.waits.slice(0, 2), [WAITS.settle, WAITS.settle], 'it waits before asking again');
    assert.equal(backup.snapshot().session.steps, 1);
    // the size is saved: the next start begins with it
    const next = env.make();
    assert.equal(next.snapshot().block, 2040);
});

test('no answer at all: the read stops, says so, and keeps the block size it had', async t => {
    const env = setup(t, () => timeout);
    env.backup.start();
    await env.backup.finishedRun;
    const s = env.backup.snapshot();
    assert.equal(s.phase, 'failed');
    assert.match(s.error, /No answer from the engine control unit \(no answer\)\. Is the ignition on\?/);
    assert.deepEqual(env.reader.asked.map(r => r[1]), [4087, 4087, 2040, 2040, 1016, 1016, 504, 504, 248, 248, 120, 120]);
    assert.ok(env.reader.asked.every(r => r[0] === 0x80028000));
    assert.equal(s.block, 4087, 'nothing got through, so the size was not the reason');
    assert.equal(s.done, 0);
    // Start tries again
    assert.equal(env.backup.start(), true);
    await env.backup.finishedRun;
});

test('answers that stop after the size worked are asked again, without making the blocks smaller', async t => {
    let fails = 0;
    const env = setup(t, (address, size, n) => (n > 5 && fails < 3 ? (fails++, timeout) : null));
    const backup = env.backup;
    backup.onChange = () => { if (backup.state.done > 60000 && backup.running) backup.stop(); };
    backup.start();
    await backup.finishedRun;
    assert.equal(backup.snapshot().block, 4087);
    assert.equal(backup.snapshot().session.timeouts, 3);
    const repeated = env.reader.asked.slice(5, 9);
    assert.ok(repeated.every(r => r[0] === repeated[0][0] && r[1] === repeated[0][1]), 'the same block is asked again');
    // six missing answers in a row end the read; it can be carried on later
    const quietUnit = setup(t, (address, size, n) => (n > 5 ? timeout : null));
    quietUnit.backup.start();
    await quietUnit.backup.finishedRun;
    const s = quietUnit.backup.snapshot();
    assert.equal(s.phase, 'failed'); assert.equal(s.block, 4087); assert.equal(quietUnit.reader.asked.length, 5 + 6);
    assert.equal(s.done, quietUnit.reader.asked.slice(0, 5).reduce((sum, r) => sum + r[1], 0));
    assert.equal(JSON.parse(fs.readFileSync(quietUnit.dir + '/dme-backup.json', 'utf8')).done, s.done, 'and what was read is saved');
});

test('a busy relay is waited out; one that stays busy ends the read', async t => {
    let busy = 3;
    const env = setup(t, () => (busy-- > 0 ? { ok: false, kind: 'busy', text: 'busy' } : null));
    const backup = env.backup;
    backup.onChange = () => { if (backup.state.done > 20000 && backup.running) backup.stop(); };
    backup.start();
    await backup.finishedRun;
    assert.deepEqual(env.waits.slice(0, 3), [1000, 2000, 3000]);
    assert.equal(backup.snapshot().session.busy, 3);
    assert.equal(backup.snapshot().block, 4087);
    const stuck = setup(t, () => ({ ok: false, kind: 'nrc', nrc: 0x21, text: 'busy, repeat the request' }));
    stuck.backup.start();
    await stuck.backup.finishedRun;
    assert.equal(stuck.backup.snapshot().phase, 'failed');
    assert.match(stuck.backup.snapshot().error, /relay stays busy/);
    assert.equal(stuck.reader.asked.length, 41);
    assert.ok(stuck.waits.every(ms => ms <= WAITS.busyMost));
});

test('a refusal by the control unit stops the read and names the address; "too long" makes the blocks smaller', async t => {
    const env = setup(t, address => (address >= 0x80030000 ? { ok: false, kind: 'nrc', nrc: 0x10, text: 'refused: this address is not open for reading' } : null));
    env.backup.start();
    await env.backup.finishedRun;
    const s = env.backup.snapshot();
    assert.equal(s.phase, 'failed');
    assert.match(s.error, /refused the read at 800[23][0-9A-F]{4} \(\d+ bytes\): refused: this address is not open for reading \(7F 23 10\)/);
    assert.ok(s.done >= 0x8000 && s.done < 0x8000 + 4087, 'it stops at the first block that begins in the refused part');
    const long = setup(t, (address, size) => (size > 1016 ? { ok: false, kind: 'nrc', nrc: 0x14, text: 'answer too long' } : null));
    long.backup.onChange = () => { if (long.backup.state.done > 20000 && long.backup.running) long.backup.stop(); };
    long.backup.start();
    await long.backup.finishedRun;
    assert.deepEqual(long.reader.asked.slice(0, 3).map(r => r[1]), [4087, 2040, 1016]);
    assert.equal(long.backup.snapshot().block, 1016);
});

test('nothing is read while the car moves or the link is down, and the head unit refusing ends the read', async t => {
    let moving = true;
    const env = setup(t, null, { moving: () => moving });
    const backup = env.backup;
    let pauses = 0;
    backup.onChange = () => {
        if (backup.phase === 'paused' && ++pauses === 1) { assert.equal(env.reader.asked.length, 0); assert.match(backup.status, /car is moving/); setImmediate(() => { moving = false; }); }
        if (backup.state.done > 20000 && backup.running) backup.stop();
    };
    backup.start();
    await backup.finishedRun;
    assert.ok(env.waits[0] === WAITS.idle && env.reader.asked.length > 0);
    const down = setup(t);
    down.reader.available = false;
    let seen = 0;
    down.backup.onChange = () => { if (down.backup.phase === 'paused' && ++seen === 1) { assert.match(down.backup.status, /Waiting for the diagnostic link/); down.backup.stop(); } };
    down.backup.start();
    await down.backup.finishedRun;
    assert.equal(down.reader.asked.length, 0);
    const refused = setup(t, () => ({ ok: false, kind: 'transport', text: 'the head unit did not take the request: INVALID' }));
    refused.backup.start();
    await refused.backup.finishedRun;
    assert.equal(refused.backup.snapshot().phase, 'failed');
    assert.match(refused.backup.snapshot().error, /did not take the request: INVALID\./);
    assert.equal(refused.reader.asked.length, 6);
});

test('the block size to begin with can be chosen; deleting needs the read to be stopped', async t => {
    const env = setup(t, null, { startBlock: () => 1016, gapMs: () => 30 });
    const backup = env.backup;
    let refusedWhileRunning = null;
    backup.onChange = () => {
        if (backup.running && refusedWhileRunning === null && backup.state.done > 0) refusedWhileRunning = backup.remove();
        if (backup.state.done > 20000 && backup.running) backup.stop();
    };
    backup.start();
    await backup.finishedRun;
    assert.equal(refusedWhileRunning, false);
    assert.ok(env.reader.asked.every(r => r[1] <= 1016 && r[1] >= 1009));
    assert.ok(env.waits.indexOf(30) >= 0, 'the pause between reads is kept');
    assert.ok(fs.existsSync(env.dir + '/dme-backup.part'));
    assert.equal(backup.remove(), true);
    assert.deepEqual(fs.readdirSync(env.dir), []);
    assert.deepEqual([backup.snapshot().done, backup.snapshot().phase, backup.snapshot().block], [0, 'idle', 4087]);
});

test('a save of the progress that fails once is tried again; one that keeps failing ends the read', async t => {
    const env = setup(t);
    const backup = env.backup;
    const save = backup.store.save.bind(backup.store);
    let saves = 0, failed = 0;
    backup.store.save = state => { if (++saves === 2) { failed++; throw new Error('EPERM: operation not permitted, rename'); } save(state); };
    backup.onChange = () => { if (backup.state.done > 4087 * 110 && backup.running) backup.stop(); };
    backup.start();
    await backup.finishedRun;
    assert.equal(failed, 1);
    assert.deepEqual([backup.snapshot().phase, backup.snapshot().error], ['idle', '']);
    assert.equal(JSON.parse(fs.readFileSync(env.dir + '/dme-backup.json', 'utf8')).done, backup.snapshot().done);
    // storage that takes nothing any more: the read stops and says why
    const full = setup(t);
    const fullSave = full.backup.store.save.bind(full.backup.store);
    let n = 0;
    full.backup.store.save = state => { if (++n > 1) throw new Error('ENOSPC: no space left on device'); fullSave(state); };
    full.backup.start();
    await full.backup.finishedRun;
    assert.equal(full.backup.snapshot().phase, 'failed');
    assert.match(full.backup.snapshot().error, /The progress could not be saved: ENOSPC/);
    assert.equal(full.reader.asked.length, 32 * 2 + 2, 'it tried after three more blocks before giving up');
});

test('the last step is safe: an image that was finished without the note of it is recognised, not read again', async t => {
    const env = setup(t);
    const backup = env.backup;
    // the app ends right after the image got its final name: the state on disk says "all read", not "complete"
    const save = backup.store.save.bind(backup.store);
    backup.store.save = state => { if (state.complete) throw new Error('power cut'); save(state); };
    backup.start();
    await backup.finishedRun;
    assert.equal(backup.snapshot().phase, 'failed');
    assert.ok(fs.existsSync(env.dir + '/dme-backup.bin') && !fs.existsSync(env.dir + '/dme-backup.part'));
    const onDisk = JSON.parse(fs.readFileSync(env.dir + '/dme-backup.json', 'utf8'));
    assert.deepEqual([onDisk.done, onDisk.complete], [layout.TOTAL, false]);
    const asked = env.reader.asked.length;
    // the next start of the app sees a complete backup with the right hash
    const next = env.make();
    const want = crypto.createHash('sha256').update(image()).digest('hex');
    assert.deepEqual([next.snapshot().phase, next.snapshot().sha256], ['complete', want]);
    // and in the same run of the app, Start finishes the bookkeeping without one more request
    backup.store.save = save;
    assert.equal(backup.start(), true);
    await backup.finishedRun;
    assert.deepEqual([backup.snapshot().phase, backup.snapshot().sha256], ['complete', want]);
    assert.equal(env.reader.asked.length, asked);
    assert.equal(JSON.parse(fs.readFileSync(env.dir + '/dme-backup.json', 'utf8')).complete, true);
});
