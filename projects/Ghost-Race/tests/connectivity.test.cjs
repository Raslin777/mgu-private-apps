'use strict';
const test = require('node:test');
const assert = require('node:assert');
const dgram = require('dgram');
const tcp = require('net');
const fs = require('fs');
const path = require('path');
const { folder } = require('./temp.cjs');
const { lookupBound } = require('../apps/ghost_race/dnsbound');
const net = require('../apps/ghost_race/net');
const { Online, RELAY } = require('../apps/ghost_race/online');
const { World } = require('../apps/ghost_race/world');
const p = f => new Promise(f);
const response = (q, truncated) => {
  const h = Buffer.from(q.slice(0, 12)); h.writeUInt16BE(truncated ? 0x8380 : 0x8180, 2); h.writeUInt16BE(truncated ? 0 : 1, 6);
  const a = Buffer.from([0xc0, 0x0c, 0, 1, 0, 1, 0, 0, 0, 30, 0, 4, 192, 0, 2, 42]);
  return Buffer.concat([h, q.slice(12), truncated ? Buffer.alloc(0) : a]);
};
test('source-bound UDP and truncated TCP DNS use the lease address', async () => {
  const udp = dgram.createSocket('udp4');
  const sources = [];
  const server = tcp.createServer(s => {
    sources.push(s.remoteAddress);
    let data = Buffer.alloc(0);
    s.on('data', part => { data = Buffer.concat([data, part]); if (data.length < 2 || data.length < 2 + data.readUInt16BE(0)) return;
      const result = response(data.slice(2), false), len = Buffer.alloc(2); len.writeUInt16BE(result.length, 0);
      s.end(Buffer.concat([len, result]));
    });
  });
  try {
    await p(done => server.listen(0, '127.0.0.1', done));
    const port = server.address().port;
    await p(done => udp.bind(port, '127.0.0.1', done));
    let truncate = false;
    udp.on('message', (q, from) => { sources.push(from.address); udp.send(response(q, truncate), from.port, from.address); });
    const lookup = lookupBound(['127.0.0.1'], '127.0.0.2', port);
    const find = () => new Promise((resolve, reject) => lookup('example.test', {}, (err, ip, family) => err ? reject(err) : resolve([ip, family])));
    assert.deepStrictEqual(await find(), ['192.0.2.42', 4]);
    truncate = true; assert.deepStrictEqual(await find(), ['192.0.2.42', 4]);
    assert.deepStrictEqual(sources, ['127.0.0.2', '127.0.0.2', '127.0.0.2']);
  } finally { udp.close(); server.close(); }
});
test('lease source reaches HTTPS transport and the startup probe sends no identity', async () => {
  const dir = folder('source'), f = path.join(dir, 'uplink.json'), calls = [];
  fs.writeFileSync(f, JSON.stringify({ interface: 'wlan0', ip: '192.0.2.2', dnsSource: '192.0.2.2', dns: ['192.0.2.1'] }));
  assert.strictEqual(net.readLease(dir).dnsSource, '192.0.2.2');
  const online = new Online({ dataDir: dir, get: (url, opts, cb) => { calls.push([url, opts]); cb(null, Buffer.from('{"ok":true,"service":"ghost-race-relay","ready":false,"registrationReady":true}')); } });
  const result = await p(done => online.health(done));
  assert.deepStrictEqual(result, { ok: true, registration: true, runs: false, usage: false });
  assert.strictEqual(calls[0][0], RELAY + '/'); assert.strictEqual(calls[0][1].dnsSource, '192.0.2.2'); assert.strictEqual(calls[0][1].json, undefined);
});
test('startup test recovers after offline and retries a transient requested name without replacing driver identity', async () => {
  let now = 1000, up = false, names = 0;
  const dir = folder('reconnect'), calls = [];
  const online = new Online({ dataDir: dir, now: () => now, readLease: () => up ? { dns: ['192.0.2.1'] } : null,
    get: (url, opts, cb) => { calls.push(url); if (url === RELAY + '/') cb(null, Buffer.from('{"ok":true,"service":"ghost-race-relay","ready":true,"registrationReady":true}'));
      else if (/\/names$/.test(url)) { names++; if (names === 1) cb(Object.assign(new Error('HTTP 429'), { status: 429, headers: { 'retry-after': '5' }, body: '{"error":"too_many"}' })); else cb(null, Buffer.from('{"ok":true,"name":"Driver A"}')); }
      else if (/\/drivers$/.test(url)) cb(null, Buffer.from('{"ok":true,"name":null,"linked":false}'));
      else cb(new Error('no data'));
    } });
  const w = new World({ dataDir: dir, appDir: path.join(__dirname, '../apps/ghost_race'), online, health: true, now: () => now, wall: () => now, unit: () => Promise.resolve('a'.repeat(64)) });
  const secret = w.store.secret;
  w.store.data.safe = true; w.checkInternet(); await p(done => setImmediate(done)); assert.equal(w.internet.state, 'offline');
  up = true; now += 31000; w.tick(); await p(done => setImmediate(done)); assert.equal(w.internet.state, 'online');
  let final; w.takeName('Driver A', r => { final = r; }); await p(done => setImmediate(done)); assert.equal(names, 1); assert.equal(final.queued, true); assert.ok(w.store.data.pendingName);
  now += 4000; w.tick(); assert.equal(names, 1); now += 1000; w.tick(); await p(done => setImmediate(done));
  assert.equal(names, 2); assert.ok(!w.store.data.pendingName); assert.equal(w.store.secret, secret); assert.equal(w.store.data.name, 'Driver A'); assert.equal(w.nameRetrying, false);
  w.stop();
});
test('confirmed offline posts survive restart; unconfirmed runs remain private', async () => {
  let now = 1000, up = false, posts = 0;
  const dir = folder('queued'), data = { result: { sixty: 5, eighth: null, quarter: null, roll: null }, trace: [[0,0],[100,5]] };
  const make = () => {
    const online = new Online({ dataDir: dir, now: () => now, readLease: () => up ? { dns: ['192.0.2.1'] } : null,
      get: (url, opts, cb) => { if (url === RELAY + '/') cb(null, Buffer.from('{"ok":true,"service":"ghost-race-relay","ready":true,"registrationReady":true}'));
        else if (/\/runs$/.test(url)) { posts++; cb(null, Buffer.from('{"ok":true,"entry":7,"result":{}}')); }
        else cb(new Error('offline')); } });
    return new World({ dataDir: dir, appDir: dir, online, health: true, now: () => now, wall: () => now });
  };
  let w = make(); w.store.data.safe = true; w.store.data.name = 'Driver A'; w.store.data.car.model = 'BMW 750i';
  const privateRun = w.store.addRun(data, {}), agreed = w.store.addRun(data, {}), canceled = w.store.addRun(data, {});
  w.post(agreed); await p(done => setImmediate(done)); assert.ok(agreed.pending); assert.strictEqual(posts, 0);
  w.post(canceled); await p(done => setImmediate(done)); w.cancelPost(canceled); assert.ok(!canceled.pending);
  w.stop(); w = make(); assert.ok(w.store.run(agreed.id).pending); assert.ok(!w.store.run(privateRun.id).pending);
  now += 60000; up = true; w.checkInternet(); w.tick(); assert.equal(posts, 1); assert.equal(w.store.run(agreed.id).sent.entry, 7);
  assert.ok(!w.store.run(privateRun.id).sent && !w.store.run(canceled.id).sent);
  w.stop();
});
test('anonymous installation counts survive offline restart and are sent once when connected', async () => {
  const { Usage } = require('../apps/ghost_race/usage');
  const dir = folder('usage'); let now=0, sent=[];
  const online={ usage(id, cb) { sent.push(id); cb({ok:true}); } };
  let a=new Usage(dir,online,()=>now);
  a.opened(true); a.sync(false); assert.equal(sent.length,0);
  const first=a.data.id;
  a=new Usage(dir,online,()=>now); a.opened(true); a.sync(false); assert.equal(first,a.data.id);
  // Foreground notification delay; no information beyond a random ID.
  now+=10001; a.sync(true); assert.deepStrictEqual(sent,[first]);
  a.opened(true); now+=10001; a.sync(true); assert.equal(sent.length,1);
  a=new Usage(dir,online,()=>now); a.opened(true); now+=10001; a.sync(true); assert.equal(sent.length,1);
  assert.deepStrictEqual(Object.keys(a.data).sort(),['id','reported','v']);
  const other=new Usage(folder('usage-optout'),online,()=>now);
  other.opened(false); other.sync(true); assert.strictEqual(other.data,null); assert.equal(sent.length,1);
});
test('explicit offline name survives restart, then registers automatically on connection', async () => {
  let now=1000, up=false, requests=[];
  const dir=folder('name-queue');
  const make=()=>{
    const online=new Online({dataDir:dir, now:()=>now, readLease:()=>up?{dns:['192.0.2.1']}:null,
     get:(url,opts,cb)=>{
       requests.push([url,opts.json]);
       if(url===RELAY+'/') cb(null,Buffer.from('{"ok":true,"service":"ghost-race-relay","ready":true,"registrationReady":true,"usageReady":true}'));
       else if(/\/drivers$/.test(url)) cb(null,Buffer.from('{"ok":true,"name":null,"linked":false}'));
       else if(/\/names$/.test(url)) cb(null,Buffer.from('{"ok":true,"name":"OfflineDriver"}'));
       else cb(new Error('offline'));
     }});
    return new World({dataDir:dir,appDir:dir,online,health:true,now:()=>now,wall:()=>now,unit:()=>Promise.resolve('a'.repeat(64))});
  };
  let w=make();w.store.data.safe=true;const secret=w.store.secret;
  const r=await p(done=>w.takeName('OfflineDriver',done));assert.equal(r.queued,true);assert.equal(w.store.data.name,null);
  assert.equal(requests.length,0);w.stop();
  w=make();assert.equal(w.store.data.pendingName.name,'OfflineDriver');assert.equal(w.store.secret,secret);
  up=true;now+=31000;w.checkInternet();w.tick();await p(done=>setImmediate(done));
  assert.equal(w.store.data.name,'OfflineDriver');assert.equal(w.store.data.pendingName,null);
  assert.equal(requests.filter(x=>/\/names$/.test(x[0])).length,1);
  w.stop();
});
