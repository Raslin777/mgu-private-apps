'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const layout = require('../apps/dme_backup/layout');
const { PhoneLink, PAGE, PORT } = require('../apps/dme_backup/link');
const { Comparer } = require('../apps/dme_backup/compare');
const { image, tempDir, removeDir } = require('./helpers.cjs');

const whole = image();
const sha = buffer => crypto.createHash('sha256').update(buffer).digest('hex');

// One request to the link under test. body: Buffer, string or object (sent as JSON).
function ask(link, method, url, options) {
    const o = options || {};
    return new Promise((resolve, reject) => {
        const headers = Object.assign({}, o.headers || {});
        let body = o.body;
        if (body && !Buffer.isBuffer(body) && typeof body !== 'string') { body = JSON.stringify(body); headers['content-type'] = 'application/json'; }
        if (o.token) headers['x-link-token'] = o.token;
        if (body !== undefined && headers['content-length'] === undefined) headers['content-length'] = Buffer.byteLength(body);
        const req = http.request({ host: '127.0.0.1', port: link.port, method: method, path: url, headers: headers, agent: false }, res => {
            const chunks = [];
            res.on('data', c => chunks.push(c));
            res.on('end', () => {
                const raw = Buffer.concat(chunks);
                let json = null;
                try { json = JSON.parse(raw.toString('utf8')); } catch (e) { json = null; }
                resolve({ status: res.statusCode, headers: res.headers, raw: raw, json: json });
            });
        });
        req.on('error', o.expectError ? () => resolve({ status: 0 }) : reject);
        if (o.host) req.setHeader('host', o.host);
        req.end(body);
    });
}

// A link with a backup beside it. state.done / state.complete decide what it holds.
async function setup(t, backup) {
    const dir = tempDir('link');
    const file = path.join(dir, 'dme-backup.bin');
    const held = Object.assign({ done: layout.TOTAL, complete: true, bytes: whole }, backup || {});
    if (held.bytes) fs.writeFileSync(file, held.bytes);
    const seen = { compared: [], comparers: 0 };
    let now = 5000000;
    const link = new PhoneLink({
        port: 0, addresses: () => [], now: () => now,
        handlers: {
            state: () => ({ status: 'Reading', percent: 12.5, done: 1, total: layout.TOTAL, block: 4087, requests: 3, complete: held.complete, sha256: held.complete ? sha(held.bytes) : null }),
            compare() {
                if (!held.bytes) throw new Error('Nothing has been read yet');
                seen.comparers++;
                return new Comparer({ image: file, done: held.done, complete: held.complete, sha256: held.complete ? sha(held.bytes) : null });
            },
            compared(result) { seen.compared.push(result); },
            download: () => (held.complete ? { path: file, size: held.bytes.length, name: 'dme-backup-' + sha(held.bytes).slice(0, 8) + '.bin' } : null)
        }
    });
    await link.start();
    t.after(() => { link.stop(); removeDir(dir); });
    const pair = async () => (await ask(link, 'POST', '/api/pair', { body: { code: link.code } })).json.token;
    return { link: link, seen: seen, held: held, dir: dir, pair: pair, tick: ms => { now += ms; } };
}

test('the page is one self-contained document with strict headers', async t => {
    const { link } = await setup(t);
    const page = await ask(link, 'GET', '/');
    assert.equal(page.status, 200);
    assert.match(page.headers['content-type'], /^text\/html/);
    assert.match(page.headers['content-security-policy'], /default-src 'none'.*connect-src 'self'.*form-action 'none'/);
    assert.equal(page.headers['cache-control'], 'no-store'); assert.equal(page.headers['x-frame-options'], 'DENY');
    assert.equal(page.headers['x-content-type-options'], 'nosniff');
    assert.equal(page.raw.toString('utf8'), PAGE);
    assert.ok(!/https?:\/\//.test(PAGE) && !/<(script|link|img|iframe)[^>]+(src|href)=/.test(PAGE), 'nothing is loaded from anywhere else');
    // the page's script is plain old JavaScript a phone's browser of any age runs, and it parses
    const script = PAGE.split('<script>')[1].split('</script>')[0];
    new vm.Script(script);
    assert.ok(!/=>|\b(let|const|class|async|await)\b|`/.test(script));
    assert.ok(!/innerHTML|document\.write|eval\(/.test(script), 'text from the head unit is only ever set as text');
    // the page has no control that starts, stops or deletes anything
    assert.deepEqual(PAGE.match(/<button id="[a-zA-Z]+"/g), ['<button id="pairBtn"', '<button id="dl"', '<button id="cmp"']);
    assert.equal(PORT, 8378);
});

test('nothing works without the code from the car screen; wrong codes lock pairing', async t => {
    const { link, seen } = await setup(t);
    assert.equal((await ask(link, 'GET', '/api/state')).status, 401);
    assert.equal((await ask(link, 'GET', '/api/state', { token: 'x'.repeat(64) })).status, 401);
    assert.equal((await ask(link, 'POST', '/api/ticket', { body: {} })).status, 401);
    const upload = await ask(link, 'POST', '/api/compare', { body: Buffer.alloc(64), headers: { 'content-type': 'application/octet-stream' }, expectError: true });
    assert.ok(upload.status === 401 || upload.status === 0);
    assert.equal(seen.comparers, 0, 'an upload without the token is turned away before any of it is looked at');
    assert.equal((await ask(link, 'GET', '/download/abc/dme-backup.bin')).status, 403);
    // requests by any other name than the head unit's own address are not served
    assert.equal((await ask(link, 'GET', '/', { host: 'evil.example:' + link.port })).status, 403);
    assert.equal((await ask(link, 'GET', '/', { host: '127.0.0.1:1' })).status, 403);
    const first = link.code;
    for (let i = 0; i < 4; i++) assert.equal((await ask(link, 'POST', '/api/pair', { body: { code: '000000' } })).status, 403);
    assert.equal(link.code, first);
    assert.equal((await ask(link, 'POST', '/api/pair', { body: { code: '000000' } })).status, 403);
    assert.notEqual(link.code, first, 'the fifth wrong code changes the code');
    assert.equal((await ask(link, 'POST', '/api/pair', { body: { code: link.code } })).status, 429, 'and locks pairing for a while');
    assert.equal(link.paired, false);
    assert.equal((await ask(link, 'POST', '/api/pair', { body: 'not json', headers: { 'content-type': 'application/json' } })).status, 400);
    assert.equal((await ask(link, 'POST', '/api/pair', { body: 'code=1', headers: { 'content-type': 'text/plain' } })).status, 415);
    assert.equal((await ask(link, 'POST', '/api/start', { body: {} })).status, 404, 'there is no request that starts a read');
    assert.equal((await ask(link, 'POST', '/api/stop', { body: {} })).status, 404);
    assert.equal((await ask(link, 'DELETE', '/api/state')).status, 404);
});

test('a paired phone sees the state; pairing again replaces the first phone', async t => {
    const { link, pair } = await setup(t);
    const info = link.info();
    assert.deepEqual([info.running, info.paired, info.url, info.shown], [true, false, null, null], 'no address without a network');
    const code = link.code;
    const token = await pair();
    assert.match(token, /^[0-9a-f]{64}$/);
    assert.equal(link.paired, true); assert.notEqual(link.code, code, 'a used code does not work twice');
    const state = await ask(link, 'GET', '/api/state', { token: token });
    assert.equal(state.status, 200); assert.equal(state.json.percent, 12.5); assert.equal(state.json.block, 4087);
    const second = await pair();
    assert.equal((await ask(link, 'GET', '/api/state', { token: token })).status, 401);
    assert.equal((await ask(link, 'GET', '/api/state', { token: second })).status, 200);
});

test('the stock file is compared as it arrives and nothing of it is kept', async t => {
    const { link, seen, pair, dir } = await setup(t);
    const token = await pair();
    const stock = Buffer.from(whole);
    stock[0x700000] ^= 0xFF; stock[0x700001] ^= 0xFF;
    const octet = { 'content-type': 'application/octet-stream' };
    const done = await ask(link, 'POST', '/api/compare', { token: token, body: stock, headers: octet });
    assert.equal(done.status, 200);
    assert.deepEqual([done.json.identical, done.json.different, done.json.areaCount, done.json.compared], [false, 2, 1, layout.TOTAL]);
    assert.deepEqual(done.json.areas, [{ from: '80700000', to: '80700001', bytes: 2 }]);
    assert.equal(done.json.sha256, sha(stock));
    assert.equal(seen.compared.length, 1); assert.equal(seen.compared[0].different, 2);
    assert.deepEqual(fs.readdirSync(dir), ['dme-backup.bin'], 'only the backup is on the head unit afterwards');
    assert.ok(fs.readFileSync(path.join(dir, 'dme-backup.bin')).equals(whole));
    const same = await ask(link, 'POST', '/api/compare', { token: token, body: whole, headers: octet });
    assert.deepEqual([same.json.identical, same.json.sameFile], [true, true]);
    assert.equal(link.comparing, false);
    // a file of another size, or sent in another way, is turned away before it is read
    const before = seen.comparers;
    const small = await ask(link, 'POST', '/api/compare', { token: token, body: Buffer.alloc(1024), headers: octet });
    assert.equal(small.status, 400); assert.match(small.json.error, /This file is 1024 bytes/);
    const calibrationOnly = await ask(link, 'POST', '/api/compare', { token: token, body: Buffer.alloc(0x100000), headers: octet });
    assert.equal(calibrationOnly.status, 400); assert.match(calibrationOnly.json.error, /This file is 1048576 bytes\. A full image of this control unit is 8388608 bytes/);
    const form = await ask(link, 'POST', '/api/compare', { token: token, body: 'a=b', headers: { 'content-type': 'multipart/form-data' }, expectError: true });
    if (form.status) assert.equal(form.status, 415);
    const noLength = await ask(link, 'POST', '/api/compare', { token: token, body: 'x', headers: { 'content-type': 'application/octet-stream', 'content-length': 'abc' }, expectError: true });
    assert.ok(noLength.status === 411 || noLength.status === 400 || noLength.status === 0);
    assert.equal(seen.comparers, before);
    // one comparison at a time
    link.comparing = true;
    const twice = await ask(link, 'POST', '/api/compare', { token: token, body: whole, headers: octet });
    assert.equal(twice.status, 409); assert.match(twice.json.error, /already running/);
    link.comparing = false;
    assert.equal(seen.comparers, before);
});

test('an upload that breaks off leaves no comparison open', async t => {
    const { link, seen, pair } = await setup(t);
    const token = await pair();
    await new Promise(resolve => {
        const req = http.request({ host: '127.0.0.1', port: link.port, method: 'POST', path: '/api/compare', agent: false,
            headers: { 'x-link-token': token, 'content-type': 'application/octet-stream', 'content-length': layout.IMAGE_SIZE } });
        req.on('error', () => {});
        req.write(whole.slice(0, 300000), () => setTimeout(() => { req.destroy(); setTimeout(resolve, 100); }, 50));
    });
    assert.equal(link.comparing, false);
    assert.equal(seen.compared.length, 0);
    assert.equal(seen.comparers, 1);
});

test('with no backup yet there is nothing to compare with or to download', async t => {
    const { link, pair } = await setup(t, { bytes: null, complete: false, done: 0 });
    const token = await pair();
    const compare = await ask(link, 'POST', '/api/compare', { token: token, body: whole, headers: { 'content-type': 'application/octet-stream' } });
    assert.equal(compare.status, 409); assert.match(compare.json.error, /Nothing has been read yet/);
    const ticket = await ask(link, 'POST', '/api/ticket', { token: token, body: {} });
    assert.equal(ticket.status, 409); assert.match(ticket.json.error, /not complete yet/);
});

test('the finished backup is downloaded through a link that works for two minutes', async t => {
    const { link, pair, tick } = await setup(t);
    const token = await pair();
    const ticket = await ask(link, 'POST', '/api/ticket', { token: token, body: {} });
    assert.equal(ticket.status, 200);
    assert.match(ticket.json.url, /^\/download\/[0-9a-f]{32}\/dme-backup-[0-9a-f]{8}\.bin$/);
    assert.ok(ticket.json.url.indexOf(token) < 0, 'the token is never part of an address');
    const file = await ask(link, 'GET', ticket.json.url);
    assert.equal(file.status, 200);
    assert.equal(file.headers['content-type'], 'application/octet-stream');
    assert.equal(file.headers['content-length'], String(0x800000));
    assert.match(file.headers['content-disposition'], /^attachment; filename="dme-backup-[0-9a-f]{8}\.bin"$/);
    assert.equal(file.headers['cache-control'], 'no-store');
    assert.ok(file.raw.equals(whole));
    // a browser's download manager may ask a second time: the link still works inside its two minutes
    assert.equal((await ask(link, 'GET', ticket.json.url)).status, 200);
    assert.equal((await ask(link, 'GET', ticket.json.url.replace(/[0-9a-f]{32}/, 'f'.repeat(32)))).status, 403);
    assert.equal((await ask(link, 'GET', ticket.json.url + '/more')).status, 403);
    tick(2 * 60 * 1000 + 1);
    assert.equal((await ask(link, 'GET', ticket.json.url)).status, 403, 'then it stops working');
    // a new link replaces the old one
    const a = (await ask(link, 'POST', '/api/ticket', { token: token, body: {} })).json.url;
    const b = (await ask(link, 'POST', '/api/ticket', { token: token, body: {} })).json.url;
    assert.equal((await ask(link, 'GET', a)).status, 403);
    assert.equal((await ask(link, 'GET', b)).status, 200);
});

test('off means off: the port closes, the phone is forgotten, and the page switches itself off when unused', async t => {
    const { link, pair, tick } = await setup(t);
    const token = await pair();
    const url = (await ask(link, 'POST', '/api/ticket', { token: token, body: {} })).json.url;
    const port = link.port;
    // an open connection of the phone is cut too
    const agent = new http.Agent({ keepAlive: true });
    await new Promise((resolve, reject) => http.get({ host: '127.0.0.1', port: port, path: '/', agent: agent }, res => { res.resume(); res.on('end', resolve); }).on('error', reject));
    link.stop();
    assert.deepEqual([link.running, link.paired, link.ticket, link.sockets.length], [false, false, null, 0]);
    const kept = await new Promise(resolve => http.get({ host: '127.0.0.1', port: port, path: '/', agent: agent }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); }).on('error', () => resolve(0)));
    assert.equal(kept, 0, 'the kept connection no longer answers');
    agent.destroy();
    assert.equal((await ask({ port: port }, 'GET', '/', { expectError: true })).status, 0, 'and nothing listens on the port');
    // switched on again: a new code, and neither the old token nor the old download link works
    await link.start();
    assert.equal((await ask(link, 'GET', '/api/state', { token: token })).status, 401);
    assert.equal((await ask(link, 'GET', url)).status, 403);
    // unused for a quarter of an hour: off, and the car screen is told why
    const fresh = await pair();
    tick(14 * 60 * 1000);
    link.checkIdle();
    assert.equal(link.running, true);
    assert.equal((await ask(link, 'GET', '/api/state', { token: fresh })).status, 200);       // use counts
    tick(14 * 60 * 1000);
    link.checkIdle();
    assert.equal(link.running, true);
    tick(60 * 1000 + 1);
    link.comparing = true; link.checkIdle();
    assert.equal(link.running, true, 'not in the middle of a comparison');
    link.comparing = false; link.checkIdle();
    assert.equal(link.running, false);
    assert.match(link.info().note, /switched itself off after 15 minutes without use/);
});

test('the address on the car screen prefers the hotspot, and a taken port falls back to a free one', async t => {
    const link = new PhoneLink({ handlers: {}, port: 8378, addresses: () => ['10.0.0.7', '172.16.222.1'].sort((a, b) => (a.indexOf('172.16.222.') === 0 ? -1 : 1)) });
    const info = link.info();
    assert.equal(info.shown, 'http://172.16.222.1:8378/');
    assert.equal(info.url, 'http://172.16.222.1:8378/#' + link.code);
    assert.deepEqual(info.others, ['http://10.0.0.7:8378/']);
    assert.match(link.code, /^[0-9]{6}$/);
    assert.equal(link.hostAllowed('172.16.222.1:8378'), true);
    assert.equal(link.hostAllowed('172.16.222.1:80'), false);
    assert.equal(link.hostAllowed(undefined), false);
    const blocker = http.createServer(() => {});
    await new Promise(resolve => blocker.listen(0, '0.0.0.0', resolve));
    const taken = new PhoneLink({ handlers: {}, port: blocker.address().port, addresses: () => [] });
    await taken.start();
    t.after(() => { taken.stop(); blocker.close(); });
    assert.ok(taken.running && taken.port !== blocker.address().port);
});
