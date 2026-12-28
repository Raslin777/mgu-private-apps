'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const layout = require('../apps/dme_backup/layout');
const { MemoryReader, check, request, IFACE, INSTANCE } = require('../apps/dme_backup/memread');
const { clock, signals, frame, relayReject, memory, quiet } = require('./helpers.cjs');

async function reader(onCall) {
    const time = clock();
    const fake = signals(onCall);
    const r = new MemoryReader(fake, quiet, { now: time.now, setTimeout: time.setTimeout, clearTimeout: time.clearTimeout });
    await r.start();
    return { r: r, fake: fake, time: time, answer: bytes => fake.handlers.sendTasuResponse({ errorCode: 'NO_ERROR', udsResponse: bytes }) };
}
const tick = () => new Promise(resolve => setImmediate(resolve));

test('the readable flash is the two traced ranges, 8,093,696 bytes', () => {
    assert.equal(layout.TOTAL, 8093696);
    assert.equal(layout.addressAt(0), 0x80028000);
    assert.equal(layout.addressAt(0x38000 - 1), 0x8005FFFF);
    assert.equal(layout.addressAt(0x38000), 0x80080000);
    assert.equal(layout.addressAt(layout.TOTAL - 1), 0x807FFFFF);
    assert.equal(layout.addressAt(layout.TOTAL), null);
    assert.equal(layout.roomAt(0x8005FFFF), 1);
    assert.equal(layout.roomAt(0x80060000), 0);
    assert.deepEqual(layout.covered(0x38000 + 16), [{ from: 0x28000, to: 0x60000 }, { from: 0x80000, to: 0x80010 }]);
    // the parts named in the comparison cover the image once, without a gap
    let at = layout.BASE;
    layout.REGIONS.forEach(region => { assert.equal(region.start, at); at = region.end + 1; });
    assert.equal(at, layout.BASE + layout.IMAGE_SIZE);
    layout.REGIONS.forEach(region => assert.equal(layout.rangeOf(region.start, region.end - region.start + 1) >= 0, region.readable, region.name));
});

test('only a memory read of the engine control unit inside a readable range passes the check', () => {
    assert.deepEqual(request(0x80028000, 4087), [0x24, 0x80, 0x02, 0x80, 0x00, 0x0F, 0xF7]);
    assert.deepEqual(check(0x12, 0x23, [0x24, 0x80, 0x7F, 0xFF, 0xFF, 0x00, 0x01]), { address: 0x807FFFFF, size: 1 });
    const good = [0x24, 0x80, 0x08, 0x00, 0x00, 0x00, 0x10];
    // every other service: sessions, resets, clearing, security access, writes, routines, downloads, tester present
    for (const service of [0x10, 0x11, 0x14, 0x19, 0x22, 0x27, 0x28, 0x2E, 0x2F, 0x31, 0x34, 0x36, 0x37, 0x3D, 0x3E, 0x85])
        assert.throws(() => check(0x12, service, good), /only service 23/, 'service ' + service.toString(16));
    // every other control unit, and the address for all of them at once
    for (const target of [0x00, 0x10, 0x13, 0x40, 0x60, 0xDF, 0xF1]) assert.throws(() => check(target, 0x23, good), /only the engine control unit/);
    assert.throws(() => check(0x12, 0x23, [0x14, 0x80, 0x08, 0x00, 0x00, 0x10]), /four address bytes/);
    assert.throws(() => check(0x12, 0x23, [0x14, 0x80, 0x08, 0x00, 0x00, 0x00, 0x10]), /format byte/);
    assert.throws(() => check(0x12, 0x23, [0x24, 0x80, 0x08, 0x00, 0x00, 0x00, 0x100]), /four address bytes/);
    assert.throws(() => request(0x80080000, 0), /1 to 4087/);
    assert.throws(() => request(0x80080000, 4088), /1 to 4087/);
    assert.throws(() => request(0x80080000, 1.5), /whole numbers/);
    // nothing that is not open for reading, and nothing across the end of a range
    for (const [address, size] of [[0x80000000, 16], [0x80027FFF, 2], [0x8005FFFF, 2], [0x80060000, 16], [0x8007FFFF, 1], [0x807FFFFF, 2],
        [0x80800000, 1], [0x60000000, 16], [0xD0000000, 16], [0x00000000, 16]])
        assert.throws(() => request(address, size), /outside the readable ranges/, address.toString(16));
});

test('one read is one sendTasuRequest with service 23 to unit 12, and the answer is its bytes', async () => {
    const { r, fake, time, answer } = await reader();
    assert.equal(fake.iface, IFACE); assert.equal(fake.instance, INSTANCE); assert.equal(r.available, true);
    const pending = r.read(0x80080000, 64);
    await tick();
    assert.equal(fake.calls.length, 1);
    const call = fake.calls[0];
    assert.equal(call.method, 'sendTasuRequest');
    assert.equal(call.args.sourceAddress, 0xF2); assert.equal(call.args.targetAddress, 0x12);
    assert.equal(call.args.serviceID, 0x23); assert.equal(call.args.subroutineID, 0); assert.equal(call.args.deadlockTime, 0);
    assert.equal(call.args.udsDataLength, 7);
    assert.deepEqual(Array.from(call.args.udsData), [0x24, 0x80, 0x08, 0x00, 0x00, 0x00, 0x40]);
    time.advance(120);
    answer(frame(Buffer.concat([Buffer.from([0x63]), memory(0x80080000, 64)])));
    const result = await pending;
    assert.equal(result.ok, true); assert.equal(result.ms, 120);
    assert.ok(result.data.equals(memory(0x80080000, 64)));
    assert.equal(time.pending(), 0, 'no timer is left behind');
    assert.deepEqual([r.stats.sent, r.stats.answered, r.stats.bytes], [1, 1, 64]);
    assert.match(r.trace.tx, /^23 24 80 08 00 00 00 40$/);
});

test('a full 4087-byte answer is taken whole, and bytes after the declared length are left off', async () => {
    const { r, answer } = await reader();
    const pending = r.read(0x80028000, 4087);
    await tick();
    answer(frame(Buffer.concat([Buffer.from([0x63]), memory(0x80028000, 4087)]), 0x12, [0xAA, 0xBB, 0xCC]));
    const result = await pending;
    assert.equal(result.ok, true); assert.equal(result.data.length, 4087);
    assert.ok(result.data.equals(memory(0x80028000, 4087)));
});

test('an answer that is not this read\'s is not taken', async () => {
    const { r, time, answer } = await reader();
    const pending = r.read(0x80080000, 32);
    await tick();
    answer(frame([0x62, 0xD3, 0x47, 0x01, 0x00], 0x40));                                 // another app's read of another unit
    answer(frame(Buffer.concat([Buffer.from([0x63]), memory(0x80080000, 32)]), 0x40));   // right shape, wrong unit
    answer(frame([0x62, 0xF1, 0x90, 0x41]));                                             // the engine control unit, another service
    answer(frame([0x7F, 0x22, 0x31]));                                                   // a refusal of another service
    answer(frame(Buffer.concat([Buffer.from([0x63]), memory(0x80080000, 31)])));         // an answer of another length
    answer(Buffer.from([0xF0, 0xF2, 0x71]));                                             // too short to be anything

    assert.equal(r.pending !== null, true, 'still waiting');
    time.advance(8000);
    const result = await pending;
    assert.equal(result.ok, false); assert.equal(result.kind, 'timeout'); assert.equal(result.strayLength, 31);
    assert.match(result.text, /31 bytes came where 32 were asked for/);
    assert.equal(r.stats.stray, 1); assert.equal(r.stats.timeouts, 1);
});


test('"wait" from the control unit extends the time, and a refusal ends the read with its code', async () => {
    const { r, time, answer } = await reader();
    let pending = r.read(0x80080000, 16);
    await tick();
    time.advance(7000);
    answer(frame([0x7F, 0x23, 0x78]));
    time.advance(9000);                       // past the plain 8 s, inside the 10 s after "wait"
    answer(frame(Buffer.concat([Buffer.from([0x63]), memory(0x80080000, 16)])));
    assert.equal((await pending).ok, true);
    pending = r.read(0x80080010, 16);
    await tick();
    answer(frame([0x7F, 0x23, 0x10]));
    const refused = await pending;
    assert.deepEqual([refused.ok, refused.kind, refused.nrc], [false, 'nrc', 0x10]);
    assert.match(refused.text, /general rejection, reason unspecified/);
    assert.equal(r.stats.refused, 1);
});

test('"busy" from the relay shortens the wait but does not end a read that is still answered', async () => {
    const { r, time, fake } = await reader();
    const raw = bytes => fake.handlers.sendTasuResponse({ errorCode: 'NO_ERROR', udsResponse: bytes });
    // the busy was for another app's request: this read's answer still comes
    let pending = r.read(0x80080000, 16);
    await tick();
    raw(relayReject(0x21));
    time.advance(1000);
    raw(frame(Buffer.concat([Buffer.from([0x63]), memory(0x80080000, 16)])));
    assert.equal((await pending).ok, true);
    // the busy was for this read: no answer follows, and the read is given back as busy
    pending = r.read(0x80080010, 15);
    await tick();
    raw(relayReject(0x21));
    time.advance(3499);
    assert.ok(r.pending);
    time.advance(1);
    const busy = await pending;
    assert.deepEqual([busy.ok, busy.kind], [false, 'busy']);
    // the relay got no answer from the control unit: the read ends shortly after
    pending = r.read(0x80080010, 15);
    await tick();
    raw(relayReject(0x25));
    time.advance(300);
    const silent = await pending;
    assert.deepEqual([silent.ok, silent.kind], [false, 'timeout']);
    assert.match(silent.text, /relay got no answer/);
    assert.deepEqual([r.stats.busy, r.stats.timeouts], [1, 1]);
});

test('what the head unit says to the request decides: busy, refused, or failed', async () => {
    let verdict = 'APP_REQUEST_TEMPORARILY_NOT_ACCEPTED';
    const { r, time } = await reader(() => (verdict instanceof Error ? Promise.reject(verdict) : Promise.resolve(verdict)));
    let result = await r.read(0x80080000, 16);
    assert.deepEqual([result.ok, result.kind], [false, 'busy']);
    verdict = { TasuErrorEnum: 'INVALID_TARGET_ADDRESS' };
    result = await r.read(0x80080000, 16);
    assert.deepEqual([result.ok, result.kind], [false, 'transport']);
    assert.match(result.text, /INVALID_TARGET_ADDRESS/);
    verdict = new Error('method call timed out');
    result = await r.read(0x80080000, 16);
    assert.deepEqual([result.ok, result.kind], [false, 'transport']);
    assert.equal(time.pending(), 0);
    // an answer that arrives before the head unit's verdict is still this read's
    const early = await reader((args, fake) => {
        fake.handlers.sendTasuResponse({ errorCode: 0, udsResponse: frame(Buffer.concat([Buffer.from([0x63]), memory(0x80080000, 16)])) });
        return Promise.resolve({ TasuErrorEnum: 'NO_ERROR' });
    });
    assert.equal((await early.r.read(0x80080000, 16)).ok, true);
    assert.equal(early.time.pending(), 0);
});

test('one read at a time, none without a link, and nothing but a checked read can be sent', async () => {
    const { r, fake, answer } = await reader();
    const first = r.read(0x80080000, 16);
    await assert.rejects(r.read(0x80080010, 15), /one read at a time/);
    await assert.rejects(r.read(0x80060000, 16), /outside the readable ranges/);
    await tick();
    answer(frame(Buffer.concat([Buffer.from([0x63]), memory(0x80080000, 16)])));
    await first;
    assert.equal(fake.calls.length, 1, 'the refused reads never reached the head unit');
    // the door itself checks again, whatever it is handed
    assert.throws(() => r.send([0x24, 0x80, 0x06, 0x00, 0x00, 0x00, 0x10]), /outside the readable ranges/);
    assert.throws(() => r.send([0x01]), /four address bytes/);
    assert.equal(fake.calls.length, 1);
    // stopping ends an open read and closes the link
    const open = r.read(0x80080010, 15);
    await tick();
    r.stop();
    assert.equal((await open).kind, 'stopped');
    assert.equal(fake.closed, true);
    assert.equal((await r.read(0x80080010, 15)).kind, 'link');
    // a head unit without the diagnostic service: the reader says so and sends nothing
    const none = new MemoryReader({ async proxy() { throw new Error('no SOME/IP config'); } }, quiet);
    await none.start();
    const result = await none.read(0x80080000, 16);
    assert.deepEqual([result.ok, result.kind], [false, 'link']);
    assert.match(result.text, /no SOME\/IP config/);
});

test('the app\'s source reaches the diagnostic service in one place only', () => {
    const fs = require('node:fs'), path = require('node:path');
    const dir = path.join(__dirname, '..', 'apps', 'dme_backup');
    const users = fs.readdirSync(dir).filter(f => /\.js$/.test(f) && f !== 'qrcodegen.js')
        .filter(f => /sendTasuRequest|signals\.call|callMethod|setValue|signals\.set/.test(fs.readFileSync(path.join(dir, f), 'utf8')));
    assert.deepEqual(users, ['memread.js']);
    const source = fs.readFileSync(path.join(dir, 'memread.js'), 'utf8');
    assert.equal(source.split('sendTasuRequest').length - 1, 2, 'named once in the comment and once in the call');
    assert.equal(source.split('signals.call(').length - 1, 1);
});

test('a gateway refusal overrides an early apparent success', async () => {
    const {r,time}=await reader((args,fake)=>{
        fake.handlers.sendTasuResponse({udsResponse:frame([99,1])});
        return Promise.resolve({TasuErrorEnum:6});
    });
    const result=await r.read(layout.addressAt(0),1);
    assert.equal(result.kind,'invalid');
    assert.match(result.text,/INVALID_LENGTH/);
    assert.equal(r.stats.bytes,0);
    assert.equal(time.pending(),0);
});

test('reject bad length metadata, negative responses with trailing data and truncated headers',async()=>{
    const {r,time}=await reader();
    const valid=frame([99,1]);
    const zero=Buffer.from(valid); zero[8]=0;
    const long=Buffer.from(valid); long[8]++;
    for(const event of [{udsResponse:zero},{udsResponse:long},
        {udsResponse:valid,udsResponseLength:valid.length+1},
        {udsResponse:valid,udsResponseLength:valid.length-1},
        {udsResponse:valid.slice(0,8)},
        {udsResponse:frame([127,35,16,1])}]){
        const p=r.read(layout.addressAt(0),1);
        await tick();r.receive(event);
        assert.equal((await p).kind,'invalid');
        assert.equal(time.pending(),0);
    }
    assert.equal(r.stats.bytes,0);
});

test('gateway errors have a separate outcome from a DME refusal',async()=>{
    const {r,time}=await reader();
    const p=r.read(layout.addressAt(0),1);
    await tick();r.receive({errorCode:5});
    time.advance(8000);
    const v=await p;
    assert.equal(v.kind,'invalid');assert.match(v.text,/INVALID_REQUEST/);
    assert.equal(r.stats.refused,0);
});

test('empty gateway verdict cannot accept an event',async()=>{
    const {r}=await reader(()=>Promise.resolve({}));
    const v=await r.read(layout.addressAt(0),1);
    assert.equal(v.terminal,true);assert.match(v.text,/MISSING_VERDICT/);
});

test('synchronous dispatch exception releases the pending operation',async()=>{
    const {r,time}=await reader(()=>{throw Error('test');});
    const v=await r.read(layout.addressAt(0),1);
    assert.equal(v.kind,'invalid');assert.equal(r.pending,null);assert.equal(time.pending(),0);
});

test('no standalone send or sparse request can reach the relay',async()=>{
    const {r,fake}=await reader();
    const d=request(layout.addressAt(0),1);
    assert.throws(()=>r.send(d),/No matching/);
    delete d[3];
    assert.throws(()=>r.send(d),/four address/);
    assert.equal(fake.calls.length,0);
});

test('reported first refusal yields zero saved bytes and zero retries across runs',async()=>{
    const {Backup}=require('../apps/dme_backup/backup');
    const {fresh}=require('../apps/dme_backup/store');
    const {r,fake}=await reader((args,link)=>{
        const data=frame([127,35,16]);
        link.handlers.sendTasuResponse({udsResponse:data,udsResponseLength:data.length,errorCode:0});
        return Promise.resolve({TasuErrorEnum:0});
    });
    let writes=0;
    const b=new Backup({reader:r,store:{load:fresh,open(){},save(){},close(){},write(){writes++;}}});
    for(let i=1;i<=2;i++){
        b.start();await b.finishedRun;
        const x=b.snapshot();
        assert.equal(x.session.requests,1);assert.equal(x.session.repeats,0);
        assert.equal(x.done,0);assert.equal(writes,0);assert.equal(x.complete,false);
        assert.equal(fake.calls.length,i);assert.match(x.error,/general rejection, reason unspecified/);
    }
});
