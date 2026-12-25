'use strict';
// One HTTPS request, against a server in memory: what is sent, what comes back, and what every kind of trouble ends
// in. No network. The time limits run on a clock of the tests' own.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const dns = require('dns');
const { EventEmitter } = require('events');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Duplex } = require('stream');
const tls = require('tls');
const util = require('util');
const zlib = require('zlib');
const app = path.join(__dirname, '..', 'apps', 'live_gps');
const certs = require(path.join(app, 'certs'));
const net = require(path.join(app, 'net'));
const osm = require(path.join(app, 'osm'));
const { MapStore } = require(path.join(app, 'mapstore'));
const { MapFetch } = require(path.join(app, 'mapfetch'));

// What is private in every request of these tests: a key, a place, what was typed.
const KEY = 'ak_TESTONLY0123456789abcdefXYZ', SECRETS = [KEY, '41.8781', '87.6298', 'Harbour', 'server.test'];
const WANTED = '/way/to?place=41.8781,-87.6298&q=Harbour%20Street', ADDRESS = 'https://server.test' + WANTED;
const GZ = { 'Content-Encoding': 'gzip' }, CHUNKED = { 'Transfer-Encoding': 'chunked' };
const NODE8 = /^v8\./.test(process.version);
const turns = async (n) => { for (let i = 0; i < (n || 10); i++) await new Promise(next => setImmediate(next)); };
async function until(done) {
  for (let i = 0; i < 4000 && !done(); i++) await new Promise(next => setTimeout(next, 1));
  assert.ok(done(), 'it did not come about');
}

// A connection as Node has it, with the server behind it. talk(line, request) is called when a request has come in.
class Line extends Duplex {
  constructor(talk) {
    super({ allowHalfOpen: false });
    this.talk = talk;
    this.got = '';
    this.gone = false;
    this.on('end', () => this.destroySoon());
    this.on('error', () => {});
  }
  _read() {}
  _write(data, encoding, cb) {
    this.got += data.toString('latin1');
    cb();
    if (this.asked || this.got.indexOf('\r\n\r\n') < 0) return;
    this.asked = true;
    setImmediate(() => { if (!this.gone) this.talk(this, this.got); });
  }
  _destroy(err, cb) {
    this.gone = true;
    cb(err);
    // Node 8 leaves it to the connection to say that it is closed.
    if (NODE8) process.nextTick(() => this.emit('close', !!err));
  }
  destroySoon() {
    if (this.writable) this.end();
    if (this._writableState.finished) this.destroy(); else this.once('finish', () => this.destroy());
  }
  say(data) { if (!this.gone) this.push(data); }
}
const head = (status, headers) => 'HTTP/1.1 ' + status + '\r\n' +
  Object.keys(headers || {}).map(n => n + ': ' + headers[n] + '\r\n').join('') + '\r\n';
const chunk = b => Buffer.concat([Buffer.from(b.length.toString(16) + '\r\n'), Buffer.from(b), Buffer.from('\r\n')]);
const LAST = '0\r\n\r\n';               // the chunk that ends an answer
// An answer with its length given, in parts of `size` bytes, each a turn after the one before.
const answers = (status, headers, body, size) => async (line) => {
  const first = head(status, Object.assign({ 'Content-Length': body.length }, headers));
  const all = Buffer.concat([Buffer.from(first), Buffer.from(body)]), step = size || all.length;
  for (let i = 0; i < all.length; i += step) { line.say(all.slice(i, i + step)); await turns(1); }
};
// The same in chunks, its length not known before its end.
const chunks = (status, headers, body, size) => async (line) => {
  line.say(head(status, Object.assign({}, CHUNKED, headers)));
  for (let i = 0; i < body.length && !line.gone; i += size) { line.say(chunk(body.slice(i, i + size))); await turns(1); }
  line.say(LAST);
};

// Every error of these tests is looked through for what must not be in it.
function clean(err) {
  assert.ok(err instanceof Error);
  assert.ok(err.message.length < 60, err.message);
  const all = JSON.stringify([err, Object.assign({}, err)]);
  const said = [String(err), err.stack, util.inspect(err), all].join('\n');
  SECRETS.forEach(s => assert.ok(said.indexOf(s) < 0, 'an error holds ' + s + ': ' + err.message));
}
// Asks, and gives what came of it.
function ask(talk, opts, url) {
  const r = { lines: [], calls: 0, err: undefined, body: undefined, info: undefined };
  const connect = (target, o, cb) => {
    r.target = target;
    const line = new Line(talk);
    r.lines.push(line);
    setImmediate(() => cb(null, line));
  };
  const all = Object.assign({ hosts: ['server.test'], maxBytes: 1e6, connect }, opts);
  r.done = new Promise((done) => {
    r.handle = net.get(url || ADDRESS, all, (err, body, info) => {
      r.calls++;
      Object.assign(r, { err, body, info });
      if (err) clean(err);
      done(r);
    });
  });
  return r;
}
// Called once, and the connection is closed: a moment later as well.
async function settled(r) {
  await r.done;
  await turns(6);
  assert.strictEqual(r.calls, 1);
  assert.ok(r.lines.every(l => l.gone), 'the connection is closed');
  return r;
}
const got = (talk, opts, url) => settled(ask(talk, opts, url));
// What is wrong, in words. There is no answer then.
async function wrong(talk, opts, url) {
  const r = await got(talk, opts, url);
  assert.strictEqual(r.body, undefined);
  return r.err && r.err.message;
}
// A clock of its own for the time limits.
function clock() {
  const set = global.setTimeout, clear = global.clearTimeout;
  let list = [], now = 0;
  global.setTimeout = (fn, ms) => { const t = { fn, at: now + ms }; list.push(t); return t; };
  global.clearTimeout = (t) => { list = list.filter(x => x !== t); };
  return {
    pass(ms) {
      const end = now + ms;
      for (;;) {
        const due = list.filter(t => t.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        now = due.at;
        list = list.filter(t => t !== due);
        due.fn();
      }
      now = end;
    },
    waiting: () => list.length,
    stop() { global.setTimeout = set; global.clearTimeout = clear; },
  };
}

test('an answer, whole or in parts, with and without its length', async () => {
  const body = crypto.randomBytes(30000);
  const untilClosed = async (line) => {
    line.say(head('200 OK', { Connection: 'close' }));
    line.say(body.slice(0, 9));
    await turns(2);
    line.say(body.slice(9));
    line.say(null);
  };
  for (const talk of [answers('200 OK', {}, body), answers('200 OK', {}, body, 1000), chunks('200 OK', {}, body, 7000), untilClosed]) {
    const seen = [], r = await got(talk, { onProgress: (n, total) => seen.push([n, total]) });
    assert.strictEqual(r.err, null);
    assert.ok(Buffer.isBuffer(r.body) && r.body.equals(body));
    assert.deepStrictEqual([r.info.status, r.info.wire], [200, 30000]);
    assert.strictEqual(seen[seen.length - 1][0], 30000);
    assert.ok(seen.every((s, i) => (i === 0 || s[0] > seen[i - 1][0]) && (s[1] === 30000 || s[1] === null)));
  }
  const r = await got(answers('200 OK', { Date: 'x', 'Content-Type': 'a/b' }, 'yes'));
  assert.deepStrictEqual([r.body.toString(), r.info.headers.date, r.info.headers['content-type']], ['yes', 'x', 'a/b']);
  assert.strictEqual((await got(answers('200 OK', {}, ''))).body.length, 0);
});

test('what is sent', async () => {
  const sent = async (opts, url) => {
    const r = await got(answers('200 OK', {}, 'x'), opts, url), lines = r.lines[0].got.split('\r\n').filter(Boolean);
    return { first: lines[0], headers: lines.slice(1).map(l => l.toLowerCase()).sort(), lines, target: r.target };
  };
  const plain = await sent({});
  assert.strictEqual(plain.first, 'GET ' + WANTED + ' HTTP/1.1');
  assert.deepStrictEqual(plain.headers, ['accept-encoding: identity', 'accept: */*', 'connection: close',
    'host: server.test', 'user-agent: livegps (idrive app)']);
  assert.deepStrictEqual(plain.target, { host: 'server.test', port: 443 });
  const headers = { 'x-api-key': KEY, accept: 'application/json' };
  const more = await sent({ gzip: true, userAgent: 'LiveGPS/1 (iDrive app)', headers }, 'https://server.test:8443/a');
  assert.deepStrictEqual(more.headers, ['accept-encoding: gzip', 'accept: application/json', 'connection: close',
    'host: server.test:8443', 'user-agent: livegps/1 (idrive app)', 'x-api-key: ' + KEY.toLowerCase()]);
  assert.ok(more.lines.indexOf('x-api-key: ' + KEY) > 0);
  assert.strictEqual(more.target.port, 8443);
  // The caller's own is sent in place of this file's, in capitals or not.
  const own = await sent({ headers: { Accept: 'text/plain', 'user-agent': 'x' } });
  assert.deepStrictEqual(own.headers.filter(l => /^(accept|user-agent):/.test(l)), ['accept: text/plain', 'user-agent: x']);
});

test('a packed answer is unpacked while it comes in', async () => {
  const words = Buffer.from(Array.from({ length: 20000 }, (x, i) => 'road ' + i * 7919 % 104729).join('\n'));
  const packed = zlib.gzipSync(words), gzip = { gzip: true };
  assert.ok(packed.length < words.length / 2);
  for (const size of [packed.length, 4096, 97]) {
    for (const name of ['gzip', 'x-gzip', ' GZIP']) {
      const r = await got(answers('200 OK', { 'Content-Encoding': name }, packed, size), gzip);
      assert.strictEqual(r.err, null);
      assert.ok(r.body.equals(words));
      assert.strictEqual(r.info.wire, packed.length, 'what came over the phone');
    }
  }
  assert.ok((await got(chunks('200 OK', GZ, packed, 5000), gzip)).body.equals(words));
  // A server that does not pack, though it may.
  for (const headers of [{}, { 'Content-Encoding': 'identity' }, { 'Content-Encoding': '' }]) {
    assert.strictEqual((await got(answers('200 OK', headers, 'plain'), gzip)).body.toString(), 'plain');
  }
  assert.strictEqual((await got(answers('200 OK', GZ, zlib.gzipSync('')), gzip)).body.length, 0);
  // Packed though nobody asked for it: handed on as it came.
  assert.ok((await got(answers('200 OK', GZ, packed))).body.equals(packed));
});

test('a broken packed answer is an error, not a crash', async () => {
  const packed = zlib.gzipSync(crypto.randomBytes(50000)), gzip = { gzip: true };
  const change = (at) => { const b = Buffer.from(packed); b[at] ^= 255; return b; };
  const bad = [Buffer.from('<html>no gzip</html>'), Buffer.from([0x1f, 0x8b]), packed.slice(0, 5), packed.slice(0, 30000),
    packed.slice(0, packed.length - 1), change(20000), change(packed.length - 6)];     // the last: its check sum
  for (const body of bad) {
    for (const size of [0, 1000]) assert.strictEqual(await wrong(answers('200 OK', GZ, body, size), gzip), 'broken answer');
  }
  for (const name of ['br', 'deflate', 'gzip, gzip', 'zstd']) {
    assert.strictEqual(await wrong(answers('200 OK', { 'Content-Encoding': name }, packed), gzip), 'broken answer');
  }
});

test('what arrives and what comes out are both held to the limit', async () => {
  const most = { maxBytes: 5000 }, gzip = { gzip: true, maxBytes: 5000 };
  const refused = async (talk, opts) => assert.strictEqual(await wrong(talk, opts || most), 'too large');
  assert.strictEqual((await got(answers('200 OK', {}, Buffer.alloc(5000)), most)).body.length, 5000);
  await refused(answers('200 OK', {}, Buffer.alloc(5001)));
  // Told in advance: not a byte of it is taken.
  await refused(line => line.say(head('200 OK', { 'Content-Length': 5001 })));
  await refused(chunks('200 OK', {}, Buffer.alloc(90000), 900));
  assert.strictEqual((await got(answers('200 OK', GZ, zlib.gzipSync(Buffer.alloc(5000))), gzip)).body.length, 5000);
  await refused(answers('200 OK', GZ, zlib.gzipSync(Buffer.alloc(5001))), gzip);
  const tight = zlib.gzipSync(crypto.randomBytes(5000));   // takes more packed than unpacked
  await refused(answers('200 OK', GZ, tight), gzip);
  await refused(chunks('200 OK', GZ, tight, tight.length), gzip);
  // A small answer that would unpack to 300 MB is stopped in time.
  const bomb = zlib.gzipSync(Buffer.alloc(3e8), { level: 9 }), before = process.memoryUsage().rss;
  assert.ok(bomb.length < 400000);
  await refused(answers('200 OK', GZ, bomb), { gzip: true, maxBytes: 1e6 });
  await refused(answers('200 OK', GZ, bomb, 10000), { gzip: true, maxBytes: 1e6 });
  const grown = process.memoryUsage().rss - before;
  assert.ok(grown < 60e6, 'memory grew by ' + grown);
  for (const maxBytes of [undefined, 0, -1, NaN, null, 'x']) {
    assert.strictEqual(await wrong(null, { maxBytes }), 'no size limit given');
  }
});

// Every stream that unpacks from now on, with the bytes that came out of it and whether it is closed.
function unpackers() {
  const real = zlib.createGunzip, made = [];
  const give = value => Object.defineProperty(zlib, 'createGunzip', { value, configurable: true, enumerable: true, writable: true });
  give((o) => {
    const z = Object.assign(real(o), { out: 0, shut: false });
    z.on('data', (c) => { z.out += c.length; });
    z.on('close', () => { z.shut = true; });
    made.push(z);
    return z;
  });
  made.stop = () => give(real);
  return made;
}

test('the unpacking ends with the request', async () => {
  const streams = unpackers(), words = zlib.gzipSync('some words'), zeros = zlib.gzipSync(Buffer.alloc(5e7));
  try {
    await got(answers('200 OK', GZ, words), { gzip: true });
    await wrong(answers('200 OK', GZ, words.slice(0, 15)), { gzip: true });
    await wrong(answers('200 OK', GZ, zeros), { gzip: true, maxBytes: 1e5 });
    const r = ask(answers('200 OK', GZ, zeros, 500), { gzip: true, maxBytes: 1e9 });
    await until(() => streams.length === 4 && streams[3].out > 0);
    r.handle.abort();
    await settled(r);
    await until(() => streams.every(z => z.shut));
    assert.ok(streams[2].out < 3e5, 'stopped soon after the limit: ' + streams[2].out);
    assert.ok(streams[3].out < 5e7, 'and in the middle of it');
  } finally { streams.stop(); }
});

test('an answer other than 200 brings its number, its headers and its first words', async () => {
  const kinds = [['403 Forbidden', '{"message":"No"}'], ['500 X', ''], ['429 Slow', '\u00e4'.repeat(3000)], ['404 Z', 'x'.repeat(90000)]];
  for (const one of kinds) {
    for (const gzip of [false, true]) {
      const body = gzip ? zlib.gzipSync(one[1]) : Buffer.from(one[1]), status = Number(one[0].slice(0, 3));
      const headers = Object.assign({ 'Retry-After': '7', 'X-Left': '12' }, gzip ? GZ : {});
      const r = await got(answers(one[0], headers, body, 3000), { gzip });
      assert.deepStrictEqual([r.body, r.err.message, r.err.status, r.info.status], [undefined, 'HTTP ' + status, status, status]);
      assert.deepStrictEqual([r.err.headers['retry-after'], r.err.headers['x-left']], ['7', '12']);
      assert.strictEqual(r.err.body, one[1].slice(0, 2048));
    }
  }
  // For the caller only: not shown when somebody prints it.
  const e = (await got(answers('401 No', { 'X-Say': 'header words' }, 'body words'))).err;
  assert.strictEqual(e.body, 'body words');
  assert.ok(!/words/.test([util.inspect(e), JSON.stringify(e), e.stack, String(e)].join()));
});

test('a refusal stays one, whatever becomes of its text', async () => {
  const half = end => async (line) => {
    line.say(head('403 No', { 'Content-Length': 500 }));
    line.say('the first words');
    await turns(3);
    end(line);
  };
  const kinds = [
    [half(line => line.say(null)), 'the first words'],
    [half(line => line.destroy(new Error('reset by server.test'))), 'the first words'],
    [answers('403 No', GZ, 'not packed at all'), ''],
    [answers('403 No', { 'Content-Encoding': 'br' }, 'x'), ''],
    [answers('403 No', { 'Content-Length': 9e9 }, 'y'.repeat(9000)), 'y'.repeat(2048)],
    [chunks('403 No', {}, 'z'.repeat(9e6), 1000), 'z'.repeat(2048)],
  ];
  for (const kind of kinds) {
    const e = (await got(kind[0], { gzip: true, maxBytes: 20000 })).err;
    assert.deepStrictEqual([e.message, e.status, e.body], ['HTTP 403', 403, kind[1]]);
  }
  // Nothing more comes: what was said counts once the wait is over.
  const c = clock();
  try {
    const r = ask(half(() => {}));
    await turns(12);
    assert.strictEqual(r.calls, 0);
    c.pass(net.IDLE_MS);
    await settled(r);
    assert.deepStrictEqual([r.err.status, r.err.body], [403, 'the first words']);
  } finally { c.stop(); }
});

test('it goes nowhere else: no redirects, only https, only the servers on the list', async () => {
  for (const status of ['301 Moved', '302 Found', '307 X', '308 Y', '304 Same', '204 Nothing']) {
    const text = /^3.[^4]/.test(status) ? 'moved' : '';
    const r = await got(answers(status, { Location: 'https://server.test/other' }, text));
    assert.deepStrictEqual([r.err.status, r.lines.length], [Number(status.slice(0, 3)), 1]);
  }
  const never = async (why, list, opts) => {
    for (const url of list) {
      const r = ask(null, opts, url);
      assert.strictEqual(r.calls, 0, 'not before get() has returned');
      await settled(r);
      assert.deepStrictEqual([r.err.message, r.lines.length], [why, 0], url);
    }
  };
  await never('only https is fetched', ['http://server.test/', 'ftp://server.test/', 'file:///etc/x', 'javascript:1',
    'https://me:Harbour@server.test/', 'https://me@server.test/']);
  await never('not a server this app asks', ['https://other.test/?q=Harbour', 'https://server.test.evil.test/',
    'https://sub.server.test/', 'https://127.0.0.1/']);
  await never('bad address', [' ', 'Harbour', 'https://']);
  await never('not a server this app asks', [ADDRESS], { hosts: undefined });
  await never('not a server this app asks', [ADDRESS], { hosts: [] });
});

test('a header that cannot be sent as it is stops the request before anything is sent', async () => {
  const values = [KEY + '\r\nHost: other.test', KEY + '\n', KEY + '\r', '\u0000' + KEY, KEY + '\u00e4', KEY + '\t', undefined, null, 5, [KEY],
    { toString: () => KEY }];
  const names = ['x api', 'x:y', '', 'x\r\ny', 'Host', 'host', 'Connection', 'Content-Length', 'Transfer-Encoding', 'Accept-Encoding',
    'Expect', 'Upgrade', 'Proxy-Authorization'];
  const bad = values.map(v => ({ 'x-api-key': v })).concat(names.map(n => ({ [n]: '5' })));
  for (const headers of bad) {
    const r = await got(null, { headers });
    assert.deepStrictEqual([r.err.message, r.lines.length], ['bad header', 0], JSON.stringify(headers));
  }
  assert.strictEqual(await wrong(null, { userAgent: 'a\r\nb: ' + KEY }), 'bad header');
  assert.strictEqual((await got(answers('200 OK', {}, 'ok'), { headers: { 'x-empty': '' } })).err, null);
});

test('what a server repeats of the request goes no further', async () => {
  const echo = 'No key ' + KEY + ' for ' + WANTED + ' (Harbour Street, lat 41.8781, lon -87.6298)';
  const back = { 'X-Echo': 'key=' + KEY, 'X-Query': 'q=Harbour%20Street', Server: 'x' };
  const e = (await got(answers('401 No', back, echo), { headers: { 'x-api-key': KEY, accept: 'application/json' } })).err;
  const kept = e.body + JSON.stringify(e.headers);
  [KEY, 'Harbour', '41.8781', '87.6298'].forEach(s => assert.ok(kept.indexOf(s) < 0, s));
  assert.ok(e.body.indexOf('No key *** for /way/to?***') === 0, e.body);
  assert.strictEqual(e.headers.server, 'x');
  // Cut across the end of what is kept: half a key is not shown either.
  const long = 'k'.repeat(2040) + KEY + 'z'.repeat(9000);
  const cut = (await got(answers('401 No', {}, long), { headers: { 'x-api-key': KEY } })).err.body;
  assert.ok(cut.length === 2048 && cut.indexOf(KEY.slice(0, 5)) < 0, cut.slice(-30));
  // Nor the rest of a key of which another header holds a part. What is no secret stays readable.
  const two = { headers: { 'x-part': KEY.slice(0, 12), 'x-api-key': KEY, Accept: 'application/json' } };
  const text = (await got(answers('406 No', {}, 'not application/json for ' + KEY + '!'), two)).err.body;
  assert.strictEqual(text, 'not application/json for ***!');
});

test('a lost connection is an error', async () => {
  const reset = text => Object.assign(new Error('read ' + text + ' server.test ' + KEY), { code: text });
  assert.strictEqual(await wrong(line => line.say(null)), 'connection failed (ECONNRESET)');
  assert.strictEqual(await wrong(line => line.destroy(reset('ECONNRESET'))), 'connection failed (ECONNRESET)');
  assert.strictEqual(await wrong(line => line.destroy(reset('odd ' + KEY))), 'connection failed');
  const odd = await wrong(line => line.say('Harbour is no HTTP\r\n\r\n'));
  assert.ok(/^connection failed( \(HPE_[A-Z_]+\))?$/.test(odd), odd);
  const packed = zlib.gzipSync(crypto.randomBytes(5000)), part = packed.slice(0, 3000);
  for (const gzip of [false, true]) {
    const more = gzip ? GZ : {};
    const starts = [[{ 'Content-Length': 5000 }, part], [CHUNKED, chunk(part)]];
    const ends = [line => line.say(null), line => line.destroy(new Error('x')), line => line.destroy()];
    for (const start of starts) {
      for (const end of ends) {
        const talk = async (line) => {
          line.say(head('200 OK', Object.assign({}, start[0], more)));
          line.say(start[1]);
          await turns(3);
          end(line);
        };
        assert.strictEqual(await wrong(talk, { gzip }), 'connection lost');
      }
    }
  }
});

test('a connection that is cut once everything has come does no harm', async () => {
  const body = Buffer.from(Array.from({ length: 200000 }, (x, i) => i * 7919 % 104729).join()), packed = zlib.gzipSync(body);
  for (let n = 0; n < 12; n++) {
    const r = await got(async (line) => {
      line.say(head('200 OK', Object.assign({ 'Content-Length': packed.length }, GZ)));
      line.say(packed);
      while (line._readableState.length) await turns(1);
      await turns(n);
      line.emit('error', Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }));
      line.destroy();
    }, { gzip: true, maxBytes: 5e6 });
    assert.ok(r.err === null && r.body.equals(body), n + ': ' + (r.err && r.err.message));
  }
});

test('the connection does not come about', async () => {
  const known = Object.assign(new Error('connect ECONNREFUSED server.test'), { code: 'ECONNREFUSED', address: 'server.test' });
  for (const one of [[new Error('getaddrinfo server.test'), 'connection failed'], [known, 'connection failed (ECONNREFUSED)']]) {
    for (const later of [f => f(), setImmediate]) {
      const e = (await got(null, { connect: (target, o, cb) => { later(() => cb(one[0])); } })).err;
      assert.deepStrictEqual([e.message, e.unreached, e.address], [one[1], true, undefined]);
    }
  }
  assert.ok(await wrong(null, { connect() { throw new Error('server.test'); } }));
});

test('ended at any moment, it calls back once and closes the connection', async () => {
  const packed = zlib.gzipSync(crypto.randomBytes(40000)), ends = { cancelled: 0, done: 0 };
  for (const gzip of [false, true]) {
    for (let n = 0; n < 40; n++) {
      const r = ask(answers('200 OK', gzip ? GZ : {}, packed, 2500), { gzip });
      await turns(n);
      r.handle.abort();
      assert.strictEqual(r.calls, 1, 'at once');
      r.handle.abort();
      await turns(8);
      await settled(r);
      if (r.err) assert.deepStrictEqual([r.err.message, r.body], ['cancelled', undefined]);
      ends[r.err ? 'cancelled' : 'done']++;
    }
  }
  assert.ok(ends.cancelled > 40 && ends.done > 5, JSON.stringify(ends));
  // From inside its own calls.
  const inside = ask(answers('200 OK', {}, packed, 2500), { onProgress: () => inside.handle.abort() });
  await settled(inside);
  assert.strictEqual(inside.err.message, 'cancelled');
  let again = 0;
  const failing = { hosts: ['server.test'], maxBytes: 9, connect: (t, o, cb) => cb(new Error('x')) };
  const h = net.get(ADDRESS, failing, () => { again++; h.abort(); });
  await turns(6);
  assert.strictEqual(again, 1);
  // Before anything was asked.
  const early = ask(null, {}, 'http://x/');
  early.handle.abort();
  await settled(early);
  assert.strictEqual(early.err.message, 'cancelled');
});

test('ended while the connection is being made', async () => {
  let stopped = 0, answer = null;
  const line = new Line(() => { throw new Error('nothing may be asked'); });
  const r = ask(null, { connect: (target, o, cb) => { answer = cb; return { abort() { stopped++; } }; } });
  await turns(3);
  r.handle.abort();
  await settled(r);
  assert.deepStrictEqual([r.err.message, stopped], ['cancelled', 1]);
  // It comes about all the same: closed again, and nothing was sent.
  answer(null, line);
  await turns(5);
  assert.deepStrictEqual([line.gone, line.got, r.calls], [true, '', 1]);
});

test('no wait is without an end', async () => {
  const c = clock();
  try {
    const silent = ask(null, { connect() {} });
    await turns(3);
    c.pass(net.IDLE_MS + net.CONNECT_MS - 1);
    assert.strictEqual(silent.calls, 0);
    c.pass(1);
    assert.deepStrictEqual([silent.calls, silent.err.message], [1, 'no data for 30 s']);
    // Connected, but no answer; then an answer that stops half way. Each part gives it another while.
    let far = null;
    const r = ask((line) => { far = line; }, { idleMs: 8000 });
    for (let i = 0; i < 200 && !far; i++) await turns(1);
    c.pass(7000);
    far.say(head('200 OK', { 'Content-Length': 100 }));
    await turns(4);
    for (let i = 0; i < 5; i++) { c.pass(7900); far.say('x'); await turns(4); }
    assert.strictEqual(r.calls, 0);
    c.pass(8000);
    await settled(r);
    assert.strictEqual(r.err.message, 'no data for 8 s');
    // Nothing is left running after an answer.
    await got(answers('200 OK', {}, 'x'));
    assert.strictEqual(c.waiting(), 0);
  } finally { c.stop(); }
});

test('the lease: the app\'s own, else everybody\'s, else none', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'live-gps-net-'));
  const own = path.join(dir, 'uplink.json'), shared = path.join(dir, 'lease.json'), usb = d => ({ dns: d, interface: 'usb0' });
  const lease = d => JSON.stringify({ interface: 'usb0', ip: '192.0.2.5', router: '192.0.2.1', dns: d, updated: 1 });
  try {
    assert.strictEqual(net.readLease(dir, shared), null);
    fs.writeFileSync(shared, lease(['192.0.2.9']));
    assert.deepStrictEqual(net.readLease(dir, shared), usb(['192.0.2.9']));
    assert.deepStrictEqual(net.readLease(undefined, shared), usb(['192.0.2.9']));
    fs.writeFileSync(own, lease(['192.0.2.1', 'x', 5, null, '2001:db8::1', '192.0.2.1:53', 'server.test']));
    assert.deepStrictEqual(net.readLease(dir, shared), usb(['192.0.2.1', '2001:db8::1']));
    for (const bad of ['', '{', 'null', '5', '[]', '{}', lease([]), lease('192.0.2.1'), lease(['x']), lease(null)]) {
      fs.writeFileSync(own, bad);
      assert.deepStrictEqual(net.readLease(dir, shared), usb(['192.0.2.9']), bad);
      fs.writeFileSync(shared, bad);
      assert.strictEqual(net.readLease(dir, shared), null, bad);
      fs.writeFileSync(shared, lease(['192.0.2.9']));
    }
    fs.writeFileSync(own, '{"dns":["192.0.2.1"]}');
    assert.deepStrictEqual(net.readLease(dir, shared), { dns: ['192.0.2.1'], interface: '' });
    assert.strictEqual(net.SHARED_LEASE, '/run/mgu-uplink/lease.json');
  } finally {
    [own, shared].forEach((f) => { try { fs.unlinkSync(f); } catch (e) { /* gone */ } });
    fs.rmdirSync(dir);
  }
});

// Stands in for Node's own while names are looked up: { servers, name, cancelled }, and `list` or `fail` as the answer.
function resolvers() {
  const real = dns.Resolver, made = [];
  dns.Resolver = class {
    constructor() { made.push(this); this.cancelled = 0; }
    setServers(s) { this.servers = s; }
    cancel() { this.cancelled++; }
    resolve4(name, cb) { this.name = name; setImmediate(() => cb(this.fail || null, this.list || [])); }
  };
  made.stop = () => { dns.Resolver = real; };
  return made;
}

test('names are looked up through the lease\'s own servers', async () => {
  const made = resolvers();
  try {
    assert.strictEqual(net.lookupVia(undefined), undefined);
    assert.strictEqual(net.lookupVia([]), undefined);
    const lookup = net.lookupVia(['192.0.2.1']), r = made[0];
    const look = o => new Promise(done => lookup('server.test', o, (...a) => done(a)));
    assert.deepStrictEqual([made.length, r.servers], [1, ['192.0.2.1']]);
    r.list = ['192.0.2.7', '192.0.2.8'];
    assert.deepStrictEqual([await look({}), r.name], [[null, '192.0.2.7', 4], 'server.test']);
    const both = r.list.map(address => ({ address, family: 4 }));
    assert.deepStrictEqual(await look({ all: true }), [null, both]);
    assert.deepStrictEqual(await new Promise(done => lookup('server.test', (...a) => done(a))), [null, '192.0.2.7', 4]);
    r.list = [];
    clean((await look({}))[0]);
    r.fail = Object.assign(new Error('queryA ENOTFOUND server.test'), { code: 'ENOTFOUND' });
    assert.strictEqual((await look({}))[0], r.fail);
    lookup.stop();
    assert.strictEqual(r.cancelled, 1);
  } finally { made.stop(); }
});

// Runs `body` with Node's own way of connecting replaced. open(host, opts) starts a connection; `far` is its far end:
// { o: the options, gone: how often it was closed, ready() }.
function connecting(body) {
  const real = tls.connect, made = resolvers(), c = clock();
  let last = null;
  tls.connect = (o, ready) => {
    const s = last = Object.assign(new EventEmitter(), { o, ready, gone: 0, destroy() { s.gone++; } });
    return s;
  };
  const open = (host, opts) => {
    const r = { calls: 0 };
    r.handle = net.secureConnect({ host: host || 'server.test', port: 443 }, opts || {}, (err, sock) => {
      r.calls++;
      Object.assign(r, { err, sock });
      if (err) clean(err);
    });
    r.far = last;
    r.says = (more) => { Object.assign(r.far, { authorized: false }, more).ready(); return r; };
    return r;
  };
  try { body(open, c, made); } finally { tls.connect = real; made.stop(); c.stop(); }
}

test('a connection is taken only with a good certificate', () => connecting((open, c) => {
  const good = open(), o = good.far.o;
  assert.deepStrictEqual([o.host, o.servername, o.rejectUnauthorized, o.port, o.lookup], ['server.test', 'server.test', false, 443, undefined]);
  good.says({ authorized: true });
  assert.deepStrictEqual([good.calls, good.err, good.sock === good.far, good.far.gone, c.waiting()], [1, null, true, 0, 0]);
  good.far.emit('error', new Error('later'));
  good.handle.abort();
  assert.deepStrictEqual([good.calls, good.far.gone], [1, 0], 'it is the caller\'s now');
  assert.strictEqual(open('192.0.2.7').far.o.servername, undefined);
  const said = 'Hostname/IP doesn\'t match certificate\'s altnames: "Host: server.test. is not in ..."';
  const codes = [['DEPTH_ZERO_SELF_SIGNED_CERT'], ['UNABLE_TO_GET_ISSUER_CERT_LOCALLY'], ['CERT_REVOKED'],
    ['ERR_TLS_CERT_ALTNAME_INVALID', 1], [said, 1], [undefined, 1], [null, 1]];
  for (const one of codes) {
    const r = open().says({ authorizationError: one[0] });
    assert.deepStrictEqual([r.calls, r.sock, r.far.gone], [1, undefined, 1]);
    assert.strictEqual(r.err.message, 'certificate refused: ' + (one[1] ? 'not for this server' : one[0]));
  }
}));

test('where only the dates are wrong, the chain and the name have to be right', () => connecting((open) => {
  const real = certs.verifyChain;
  const dated = (code, name) => open().says({ authorizationError: code,
    getPeerCertificate: () => ({ raw: Buffer.from('x'), subject: { CN: name }, subjectaltname: 'DNS:' + name }) });
  assert.ok(/^certificate refused: ./.test(dated('CERT_HAS_EXPIRED', 'server.test').err.message), 'no chain');
  try {
    certs.verifyChain = () => null;
    for (const code of ['CERT_HAS_EXPIRED', 'CERT_NOT_YET_VALID']) {
      const r = dated(code, 'server.test');
      assert.deepStrictEqual([r.err, r.sock === r.far, r.far.gone, r.far.datesIgnored], [null, true, 0, code]);
    }
    const other = dated('CERT_HAS_EXPIRED', 'other.test');
    assert.deepStrictEqual([other.err.message, other.far.gone], ['certificate refused: not for this server', 1]);
    // One that cannot even be read is refused as well. An error that nobody catches would end the app.
    certs.verifyChain = () => { throw new RangeError('odd certificate of server.test'); };
    const odd = dated('CERT_HAS_EXPIRED', 'server.test');
    const bad = open().says({ authorizationError: 'CERT_HAS_EXPIRED', getPeerCertificate() { throw new TypeError('server.test'); } });
    [odd, bad].forEach(r => assert.deepStrictEqual([r.calls, r.err.message, r.sock, r.far.gone], [1, 'certificate refused: it could not be checked', undefined, 1]));
  } finally { certs.verifyChain = real; }
}));

test('a connection is waited for only so long', () => connecting((open, c, made) => {
  const failed = open(), slow = open();
  failed.far.emit('error', Object.assign(new Error('getaddrinfo server.test'), { code: 'ENOTFOUND', hostname: 'server.test' }));
  failed.far.emit('error', new Error('and again'));
  assert.deepStrictEqual([failed.calls, failed.err.message, failed.err.code], [1, 'connection failed (ENOTFOUND)', 'ENOTFOUND']);
  c.pass(net.CONNECT_MS - 1);
  assert.strictEqual(slow.calls, 0);
  c.pass(1);
  assert.deepStrictEqual([slow.calls, slow.err.message, slow.far.gone], [1, 'no connection in 15 s', 1]);
  slow.says({ authorized: true });
  assert.strictEqual(slow.calls, 1);
  // Ended while the name is being looked up: that question ends too.
  const ended = open(null, { dns: ['192.0.2.1'], connectMs: 2000 });
  assert.strictEqual(typeof ended.far.o.lookup, 'function');
  ended.handle.abort();
  ended.handle.abort();
  assert.deepStrictEqual([ended.calls, ended.err.message, ended.far.gone, made[0].cancelled, c.waiting()], [1, 'cancelled', 1, 1, 0]);
}));

test('the whole way: a square is asked for, unpacked, made small, saved and read back', async () => {
  const key = 'n_1000_400', geometry = { type: 'LineString', coordinates: [[20.01, 50.01], [20.02, 50.02], [20.03, 50.01]] };
  const road = i => ({ type: 'w', id: i + 1, geometry, tags: { highway: 'primary', name: 'Road ' + i, oneway: 'yes' } });
  const list = Array.from({ length: 900 }, (x, i) => '{\n' + JSON.stringify(road(i)).slice(1, -1) + '\n}');
  const packed = zlib.gzipSync('{\n"elements": [\n' + list.join(',\n') + '\n]\n}'), asked = [], files = new Map();
  const connect = (target, o, cb) => {
    const talk = (line, said) => { asked.push([target.host, said.split('\r\n')]); answers('200 OK', GZ, packed, 9000)(line); };
    setImmediate(() => cb(null, new Line(talk)));
  };
  const disk = {
    mkdirSync() {}, readdirSync: () => [], readFileSync: f => files.get(f), unlinkSync: f => files.delete(f),
    writeFileSync: (f, d) => files.set(f, d), renameSync(a, b) { files.set(b, files.get(a)); files.delete(a); },
  };
  const store = new MapStore('data', { fs: disk }), fetch = new MapFetch(store, {
    allowed: () => true, readLease: () => ({ dns: ['192.0.2.1'], interface: 'x' }), version: '9', now: () => 1e12,
    get: (url, o, cb) => net.get(url, Object.assign({ connect }, o), cb),
  });
  fetch.tick([key]);
  await until(() => !fetch.busy);
  assert.deepStrictEqual([fetch.state, store.count(), asked.length, asked[0][0]], ['idle', 1, 1, 'overpass-api.de']);
  const said = asked[0][1];
  assert.strictEqual(decodeURIComponent(said[0]), 'GET /api/interpreter?data=' + osm.query(key) + ' HTTP/1.1');
  assert.ok(said.indexOf('User-Agent: LiveGPS/9 (iDrive app)') > 0 && said.indexOf('Accept-Encoding: gzip') > 0);
  const tile = store.load(key);
  assert.deepStrictEqual([tile.ways.length, tile.ways[899].name, tile.ways[0].pts.length, tile.day], [900, 'Road 899', 3, 11574]);
});
