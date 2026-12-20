'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {EventEmitter} = require('node:events');

// Drive the packaged scanner with a deterministic clock. No vehicle or radio.
function fixture(js) {
    let nextId = 0;
    const timers = new Map(), clients = [], mod = {};
    const net = {createConnection(endpoint) {
        assert.equal(endpoint, '/run/raslin777-mgu-uplink/scan.sock');
        const c = new EventEmitter();
        clients.push(c);
        c.setTimeout = (ms, fn) => { assert(ms < 5000); c.expire = fn; };
        c.destroy = () => { c.destroyed = true; };
        return c;
    }};
    vm.runInNewContext(fs.readFileSync(path.join(js,'scan.js'),'utf8'), {
        module: mod, require: k => { assert.equal(k, 'net'); return net; },
        setInterval(fn, ms) {
            assert.equal(ms, 5000);
            timers.set(++nextId, fn);
            return nextId;
        },
        clearInterval: id => timers.delete(id)
    });
    return {api:mod.exports, clients, timers, tick: () => timers.forEach(fn => fn())};
}

function test(js) {
    const f = fixture(js);
    const s = new f.api.HotspotScans();
    s.setActive(true);
    s.setActive(true);
    assert.equal(f.timers.size, 1);
    f.tick();
    assert.equal(f.clients.length, 1, 'one outstanding request at a time');
    f.clients[0].emit('data',Buffer.from('requ'));
    f.clients[0].emit('data',Buffer.from('ested\n'));
    assert.equal(s.state,'requested');
    f.tick();
    f.clients[1].emit('error',{code:'ENOENT'});
    assert.equal(s.state,'missing');
    f.tick();
    f.clients[2].expire();
    assert.equal(s.state,'unavailable');
    f.tick();
    f.clients[3].emit('data',Buffer.from('denied\n'));
    assert.equal(s.state,'denied');
    f.tick();
    s.setActive(false);
    assert(f.clients[4].destroyed);
    assert.equal(f.timers.size,0);
    f.tick();
    assert.equal(f.clients.length,5);
    s.setActive(true);
    f.clients[4].emit('close');
    f.clients[5].emit('data',Buffer.from('requested\n'));
    assert.equal(s.state,'requested');
    s.setActive(false);
    console.log('Five-second scan timer, cancellation, previous companion and retry passed.');
}

module.exports = {fixture, test};
if (require.main === module) test(path.resolve(__dirname, '../apps/signal_watch'));
