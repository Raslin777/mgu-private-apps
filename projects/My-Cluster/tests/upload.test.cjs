'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ThemePage, PAGE, PORT, MAX_FILE, fileName } = require('../apps/my_cluster/upload');
const { ask } = require('./helpers.cjs');

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const octets = { 'content-type': 'application/octet-stream' };
const named = name => Object.assign({ 'x-file-name': encodeURIComponent(name) }, octets);

// A page with a made-up theme shelf behind it. `seen` records what reached the handlers.
async function setup(t, options) {
    const o = options || {};
    const seen = { received: [], aborted: 0, chosen: [], removed: [], changes: 0 };
    const shelf = [{ key: 'night', name: 'Night', uploaded: false, current: true }];
    let now = 5000000;
    const page = new ThemePage(Object.assign({
        port: 0, addresses: () => [], now: () => now, onChange: () => { seen.changes++; },
        handlers: {
            state: () => ({ status: 'Showing Night', themes: shelf.map(x => Object.assign({}, x)) }),
            allowed: () => o.moving ? 'The car is moving. Send themes while it stands.' : '',
            receive(name, size) {
                if (o.full) throw new Error('No room for another theme');
                const chunks = [];
                const entry = { name: name, size: size, bytes: null };
                return {
                    write(chunk) { chunks.push(Buffer.from(chunk)); },
                    end() {
                        const bytes = Buffer.concat(chunks);
                        if (o.refuse) throw new Error(o.refuse);
                        entry.bytes = bytes;
                        seen.received.push(entry);
                        const key = 'up:' + name.replace(/\.idv7pkg$/i, '');
                        shelf.push({ key: key, name: 'Sent ' + name, uploaded: true, current: false });
                        const result = { key: key, name: 'Sent ' + name };
                        return o.slow ? wait(o.slow).then(() => result) : result;
                    },
                    abort() { seen.aborted++; }
                };
            },
            choose(key) {
                if (o.noChoose) return o.noChoose;
                seen.chosen.push(key);
                shelf.forEach(x => { x.current = x.key === key; });
                return '';
            },
            remove(key) {
                const at = shelf.findIndex(x => x.key === key);
                if (!shelf[at].uploaded) return 'Only themes sent from this page can be removed';
                seen.removed.push(key);
                shelf.splice(at, 1);
                return '';
            }
        }
    }, o.page || {}));
    await page.start();
    t.after(() => page.stop());
    const pair = async () => (await ask(page, 'POST', '/api/pair', { body: { code: page.code } })).json.token;
    return { page: page, seen: seen, shelf: shelf, pair: pair, tick: ms => { now += ms; } };
}

test('the page is one self-contained document with strict headers', async t => {
    const { page } = await setup(t);
    const got = await ask(page, 'GET', '/');
    assert.equal(got.status, 200);
    assert.match(got.headers['content-type'], /^text\/html/);
    assert.match(got.headers['content-security-policy'], /default-src 'none'.*connect-src 'self'.*form-action 'none'/);
    assert.equal(got.headers['cache-control'], 'no-store');
    assert.equal(got.headers['x-frame-options'], 'DENY');
    assert.equal(got.headers['x-content-type-options'], 'nosniff');
    assert.equal(got.raw.toString('utf8'), PAGE);
    assert.ok(!/https?:\/\//.test(PAGE) && !/<(script|link|img|iframe)[^>]+(src|href)=/.test(PAGE), 'nothing is loaded from anywhere else');
    // the page's script is plain old JavaScript a phone's browser of any age runs, and it parses
    const script = PAGE.split('<script>')[1].split('</script>')[0];
    new vm.Script(script);
    assert.ok(!/=>|\b(let|const|class|async|await)\b|`/.test(script));
    assert.ok(!/innerHTML|document\.write|eval\(/.test(script), 'text from the head unit is only ever set as text');
    assert.deepEqual(PAGE.match(/<button id="[a-zA-Z]+"/g), ['<button id="pairBtn"', '<button id="send"']);
    assert.equal(PORT, 8379, 'not the port of the DME Backup page, so both can be on');
});

test('nothing works without the code from the car screen; wrong codes lock pairing', async t => {
    const { page, seen, tick } = await setup(t);
    assert.equal((await ask(page, 'GET', '/api/state')).status, 401);
    assert.equal((await ask(page, 'GET', '/api/state', { token: 'x'.repeat(64) })).status, 401);
    assert.equal((await ask(page, 'POST', '/api/choose', { body: { key: 'night' } })).status, 401);
    assert.equal((await ask(page, 'POST', '/api/remove', { body: { key: 'night' } })).status, 401);
    const upload = await ask(page, 'POST', '/api/theme', { body: Buffer.alloc(64), headers: named('a.idv7pkg'), expectError: true });
    assert.ok(upload.status === 401 || upload.status === 0);
    assert.equal(seen.received.length + seen.aborted, 0, 'a file without the token is turned away before any of it is looked at');
    // requests by any other name than the head unit's own address are not served
    assert.equal((await ask(page, 'GET', '/', { host: 'evil.example:' + page.port })).status, 403);
    assert.equal((await ask(page, 'GET', '/', { host: '127.0.0.1:1' })).status, 403);
    assert.equal((await ask(page, 'GET', '/nothing')).status, 404);
    assert.equal((await ask(page, 'POST', '/api/pair', { body: 'code=1', headers: { 'content-type': 'text/plain' } })).status, 415);
    assert.equal((await ask(page, 'POST', '/api/pair', { body: '[1]', headers: { 'content-type': 'application/json' } })).status, 400);

    const first = page.code;
    const wrong = first === '111111' ? '222222' : '111111';
    for (let i = 0; i < 4; i++) assert.equal((await ask(page, 'POST', '/api/pair', { body: { code: wrong } })).status, 403);
    assert.equal(page.code, first);
    assert.equal((await ask(page, 'POST', '/api/pair', { body: { code: wrong } })).status, 403);
    assert.notEqual(page.code, first, 'the fifth wrong code changes the code');
    assert.equal((await ask(page, 'POST', '/api/pair', { body: { code: page.code } })).status, 429, 'and locks pairing for a while');
    tick(30001);
    const ok = await ask(page, 'POST', '/api/pair', { body: { code: page.code } });
    assert.equal(ok.status, 200);
    assert.match(ok.json.token, /^[0-9a-f]{64}$/);
    assert.equal((await ask(page, 'GET', '/api/state', { token: ok.json.token })).status, 200);
    // a second device replaces the first
    const second = await ask(page, 'POST', '/api/pair', { body: { code: page.code } });
    assert.equal((await ask(page, 'GET', '/api/state', { token: ok.json.token })).status, 401);
    assert.equal((await ask(page, 'GET', '/api/state', { token: second.json.token })).status, 200);
});

test('a compiled theme reaches the receiver whole and shows up in the list', async t => {
    const { page, seen, pair } = await setup(t);
    const token = await pair();
    const before = await ask(page, 'GET', '/api/state', { token: token });
    assert.deepEqual(before.json, { status: 'Showing Night', themes: [{ key: 'night', name: 'Night', uploaded: false, current: true }], maxBytes: MAX_FILE, busy: false });
    const bytes = crypto.randomBytes(3 * 1024 * 1024 + 17);
    const sent = await ask(page, 'POST', '/api/theme', { token: token, body: bytes, headers: named('my-theme.idv7pkg') });
    assert.equal(sent.status, 200);
    assert.deepEqual(sent.json.installed, { key: 'up:my-theme', name: 'Sent my-theme.idv7pkg' });
    assert.equal(sent.json.state.themes.length, 2);
    assert.equal(seen.received.length, 1);
    assert.equal(seen.received[0].name, 'my-theme.idv7pkg');
    assert.equal(seen.received[0].size, bytes.length);
    assert.ok(seen.received[0].bytes.equals(bytes), 'every byte, in order');
    assert.equal(seen.aborted, 0);
    assert.equal(page.receiving, false);
    // an upper-case ending and a name with spaces and a folder in front are fine; only the last part is used
    const again = await ask(page, 'POST', '/api/theme', { token: token, body: Buffer.from('x'), headers: named('C:\\Users\\me\\My Theme (2).IDV7PKG') });
    assert.equal(again.status, 200);
    assert.equal(seen.received[1].name, 'My Theme (2).IDV7PKG');
});

test('a receiver may answer later; meanwhile no second theme is taken and the page does not switch itself off', async t => {
    const { page, seen, pair, tick } = await setup(t, { slow: 150, page: { idleMs: 1000 } });
    const token = await pair();
    const first = ask(page, 'POST', '/api/theme', { token: token, body: Buffer.alloc(2000, 1), headers: named('one.idv7pkg') });
    await wait(60);
    assert.equal(page.receiving, true);
    tick(5000);
    page.checkIdle();
    assert.equal(page.running, true, 'not switched off while a theme is being checked');
    const second = await ask(page, 'POST', '/api/theme', { token: token, body: Buffer.alloc(2000, 2), headers: named('two.idv7pkg') });
    assert.equal(second.status, 409);
    assert.match(second.json.error, /Another theme is being sent/);
    assert.equal((await first).status, 200);
    assert.deepEqual(seen.received.map(x => x.name), ['one.idv7pkg']);
    assert.equal(page.receiving, false);
});

test('what is not a compiled theme is turned down with the reason, and nothing of it is kept', async t => {
    const { page, seen, pair } = await setup(t, { page: { maxBytes: 4096 } });
    const token = await pair();
    const send = (name, body, extra) => ask(page, 'POST', '/api/theme', { token: token, body: body, headers: Object.assign(name === null ? Object.assign({}, octets) : named(name), extra || {}), expectError: true });
    const source = await send('my-theme.idv7theme', Buffer.alloc(3000));
    assert.equal(source.status, 415);
    assert.match(source.json.error, /theme file \(\.idv7theme\) as it is\. The page compiles it before it is sent/);
    assert.equal((await send('photo.png', Buffer.alloc(100))).status, 415);
    assert.equal((await send(null, Buffer.alloc(100))).status, 400);
    assert.equal((await send('empty.idv7pkg', Buffer.alloc(0))).status, 400);
    const large = await send('large.idv7pkg', Buffer.alloc(5000));
    assert.equal(large.status, 413);
    assert.match(large.json.error, /at most/);
    const huge = await send('huge.idv7pkg', Buffer.alloc(9000));
    assert.ok(huge.status === 413 || huge.status === 0, 'far too large: turned away without being read');
    assert.equal((await ask(page, 'POST', '/api/theme', { token: token, body: Buffer.alloc(10), headers: { 'content-type': 'text/plain', 'x-file-name': 'a.idv7pkg' }, expectError: true })).status, 415);
    assert.equal(seen.received.length, 0);
    assert.equal(seen.aborted, 0, 'no receiver was ever made');
    assert.equal(page.receiving, false);
});

test('no theme is taken while the car says no, or when there is no room', async t => {
    const moving = await setup(t, { moving: true });
    const a = await ask(moving.page, 'POST', '/api/theme', { token: await moving.pair(), body: Buffer.alloc(500), headers: named('a.idv7pkg') });
    assert.equal(a.status, 409);
    assert.match(a.json.error, /car is moving/);
    assert.equal(moving.seen.received.length, 0);
    const full = await setup(t, { full: true });
    const b = await ask(full.page, 'POST', '/api/theme', { token: await full.pair(), body: Buffer.alloc(500), headers: named('a.idv7pkg') });
    assert.equal(b.status, 409);
    assert.match(b.json.error, /No room/);
});

test('a package the app cannot draw is refused with its reason', async t => {
    const { page, seen, pair, shelf } = await setup(t, { refuse: 'it has 70 layers, 64 are the most' });
    const sent = await ask(page, 'POST', '/api/theme', { token: await pair(), body: Buffer.alloc(800), headers: named('big.idv7pkg') });
    assert.equal(sent.status, 422);
    assert.match(sent.json.error, /did not take this theme: it has 70 layers/);
    assert.equal(seen.aborted, 1, 'the receiver is told to drop what it held');
    assert.equal(shelf.length, 1);
    assert.equal(page.receiving, false);
});

test('a file that stops half way is dropped and the next one is taken', async t => {
    const { page, seen, pair } = await setup(t);
    const token = await pair();
    const body = Buffer.alloc(200000, 7);
    await ask(page, 'POST', '/api/theme', { token: token, body: body, headers: Object.assign({ 'content-length': body.length }, named('cut.idv7pkg')), cutAfter: 50000, expectError: true });
    await wait(80);
    assert.equal(seen.aborted, 1);
    assert.equal(seen.received.length, 0);
    assert.equal(page.receiving, false);
    assert.equal((await ask(page, 'POST', '/api/theme', { token: token, body: body, headers: named('whole.idv7pkg') })).status, 200);
});

test('choosing and removing go to the app, and only for themes that are there', async t => {
    const { page, seen, pair } = await setup(t);
    const token = await pair();
    await ask(page, 'POST', '/api/theme', { token: token, body: Buffer.alloc(100), headers: named('mine.idv7pkg') });
    const chosen = await ask(page, 'POST', '/api/choose', { token: token, body: { key: 'up:mine' } });
    assert.equal(chosen.status, 200);
    assert.deepEqual(chosen.json.themes.map(x => [x.key, x.current]), [['night', false], ['up:mine', true]]);
    assert.deepEqual(seen.chosen, ['up:mine']);
    assert.equal((await ask(page, 'POST', '/api/choose', { token: token, body: { key: 'nothing' } })).status, 404);
    assert.equal((await ask(page, 'POST', '/api/choose', { token: token, body: { key: 7 } })).status, 400);
    assert.equal((await ask(page, 'POST', '/api/choose', { token: token, body: {} })).status, 400);
    const builtIn = await ask(page, 'POST', '/api/remove', { token: token, body: { key: 'night' } });
    assert.equal(builtIn.status, 409);
    assert.match(builtIn.json.error, /Only themes sent from this page/);
    const removed = await ask(page, 'POST', '/api/remove', { token: token, body: { key: 'up:mine' } });
    assert.equal(removed.status, 200);
    assert.deepEqual(removed.json.themes.map(x => x.key), ['night']);
    assert.deepEqual(seen.removed, ['up:mine']);
    const no = await setup(t, { noChoose: 'That theme no longer loads' });
    const refused = await ask(no.page, 'POST', '/api/choose', { token: await no.pair(), body: { key: 'night' } });
    assert.equal(refused.status, 409);
    assert.match(refused.json.error, /no longer loads/);
});

test('the page hands out the theme compiler for the browser, and no other file of the app', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'my-cluster-page-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const file = path.join(dir, 'page_compiler.js');
    const code = Buffer.from('var MyClusterCompiler={compile:function(){}};\n'.repeat(4000));
    fs.writeFileSync(file, code);
    const { page } = await setup(t, { page: { compilerFile: file } });
    // before any pairing: it is the same file for everyone and holds nothing of the car
    const got = await ask(page, 'GET', '/compiler.js');
    assert.equal(got.status, 200);
    assert.match(got.headers['content-type'], /^text\/javascript/);
    assert.equal(got.headers['x-content-type-options'], 'nosniff');
    assert.ok(got.raw.equals(code));
    // the page may load a script from the head unit itself and show pictures that are inside a theme file, nothing else
    const policy = (await ask(page, 'GET', '/')).headers['content-security-policy'];
    assert.match(policy, /script-src 'unsafe-inline' 'self';/);
    assert.match(policy, /img-src data:;/);
    assert.ok(!/https?:|\*|unsafe-eval/.test(policy));
    for (const other of ['/upload.js', '/core.js', '/app.js', '/compiler.js/..', '/kit/mgu.js', '/page_compiler.js'])
        assert.equal((await ask(page, 'GET', other, { expectError: true })).status, 404, other);
    assert.equal((await ask(page, 'POST', '/compiler.js', { body: {}, expectError: true })).status, 404);
    // an app without the file says so, and the rest of the page goes on working
    const bare = await setup(t, { page: { compilerFile: path.join(dir, 'missing.js') } });
    const none = await ask(bare.page, 'GET', '/compiler.js');
    assert.equal(none.status, 404);
    assert.match(none.json.error, /no theme compiler/);
    assert.equal((await ask(bare.page, 'GET', '/api/state', { token: await bare.pair() })).status, 200);
});

test('the page takes a theme file or a compiled theme, and compiles a theme file before it sends it', () => {
    const script = PAGE.split('<script>')[1].split('</script>')[0];
    assert.match(PAGE, /the theme file it saves \(\.idv7theme\) or a compiled one \(\.idv7pkg\)/);
    assert.ok(!/accept=/.test(PAGE), 'a phone offers every file: its picker may not know these file types');
    assert.match(script, /s\.src="\/compiler\.js"/, 'the compiler comes from the head unit, when a theme file is chosen');
    assert.match(script, /MyClusterCompiler\.compile\(String\(fr\.result\)\)/);
    assert.match(script, /post\(new Blob\(\[r\.bytes\]/, 'what is sent is the compiled theme');
    assert.match(script, /did not pass the check\. Fix this in idv7lol Studio/);
    // a file a phone renamed is told apart by how it begins: gzip is a compiled theme, a brace a theme file
    assert.match(script, /b\[0\]===31&&b\[1\]===139/);
    assert.match(script, /b\[i\]===123\?"theme":""/);
});

test('off means off, and the page switches itself off when unused', async t => {
    const { page, pair, tick } = await setup(t, { page: { idleMs: 60000 } });
    const token = await pair();
    const port = page.port;
    tick(59000);
    page.checkIdle();
    assert.equal(page.running, true);
    assert.equal((await ask(page, 'GET', '/api/state', { token: token })).status, 200);
    tick(59000);
    page.checkIdle();
    assert.equal(page.running, true, 'use keeps it on');
    tick(60001);
    page.checkIdle();
    assert.equal(page.running, false);
    assert.match(page.info().note, /switched itself off after 1 minutes/);
    assert.equal((await ask({ port: port }, 'GET', '/', { expectError: true })).status, 0, 'the port is closed');
    await page.start();
    assert.equal((await ask(page, 'GET', '/api/state', { token: token })).status, 401, 'the old device is forgotten');
});

test('what the car screen shows: the address with the code, hotspot address first', async t => {
    const { page } = await setup(t, { page: { addresses: () => ['10.0.0.5', '172.16.222.1'].sort((a, b) => (a.indexOf('172.16.222.') === 0 ? 0 : 1) - (b.indexOf('172.16.222.') === 0 ? 0 : 1)) } });
    const info = page.info();
    assert.equal(info.running, true);
    assert.equal(info.shown, 'http://172.16.222.1:' + page.port + '/');
    assert.equal(info.url, info.shown + '#' + page.code);
    assert.deepEqual(info.others, ['http://10.0.0.5:' + page.port + '/']);
    assert.equal((await ask(page, 'GET', '/', { host: '172.16.222.1:' + page.port })).status, 200);
});

test('file names: only the last part, no control characters, nothing over-long', () => {
    assert.equal(fileName(encodeURIComponent('a.idv7pkg')), 'a.idv7pkg');
    assert.equal(fileName(encodeURIComponent('../../etc/x.idv7pkg')), 'x.idv7pkg');
    assert.equal(fileName(encodeURIComponent('C:\\a\\b.idv7pkg')), 'b.idv7pkg');
    assert.equal(fileName(encodeURIComponent('a\u0000b\n.idv7pkg')), 'ab.idv7pkg');
    assert.equal(fileName('%E0%A4%A'), '');
    assert.equal(fileName(''), '');
    assert.equal(fileName(undefined), '');
    assert.equal(fileName(encodeURIComponent('x'.repeat(121))), '');
    assert.equal(fileName(encodeURIComponent('folder/')), '');
});
