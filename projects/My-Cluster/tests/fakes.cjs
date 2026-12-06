'use strict';
// Stand-ins for the car, the render service and the kit's settings, and a maker of theme
// packages. Used by the tests and by the pass under Node 8 (tools/check-node8.cjs), so this
// file keeps to what Node 8 runs. Nothing here reaches a network or a car.
const EventEmitter = require('events');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const APP = path.join(__dirname, '..', 'apps', 'my_cluster');
const { SignalStore } = require(path.join(APP, 'signals'));

// The kit's settings: the defaults of app.json, changed by set() and told to the listeners.
function settings(overrides) {
    const schema = JSON.parse(fs.readFileSync(path.join(APP, 'app.json'), 'utf8')).settings;
    const values = {};
    schema.forEach(s => { values[s.key] = s.default; });
    Object.assign(values, overrides || {});
    const listeners = [];
    return {
        values: values,
        get: key => values[key],
        set(key, value) { values[key] = value; listeners.forEach(fn => fn(key, value)); },
        onChange(fn) { listeners.push(fn); },
        item: key => schema.filter(s => s.key === key)[0]
    };
}

// The render service's client: every call is counted and answered with a new number.
function client() {
    const real = new EventEmitter();
    real.ops = [];
    real.ready = true;
    real.backend = 'id7';
    real.targets = 'map:1088x480,panel:1920x720,hud:800x480';
    real.texts = false;
    real.hostLayers = false;
    let next = 1;
    return new Proxy(real, {
        get(target, name) {
            if (typeof name === 'symbol' || name in target) return target[name];
            return function () { target.ops.push(name); return next++; };
        }
    });
}

// The car as core.js sees it: a signal store, live data, no hold.
function vehicle() {
    const store = new SignalStore();
    const state = { live: true, hold: null, demo: false };
    return {
        state: state,
        store: store,
        live: () => state.live,
        hold: () => state.hold,
        carUnits: () => null,
        status: () => ({ fuel: '', demo: state.demo, providers: '', raw: {}, values: store.snapshot() })
    };
}

const quiet = { info() {}, warn() {}, error() {} };
function logTo(lines) {
    return { info: m => lines.push('info ' + m), warn: m => lines.push('warn ' + m), error: m => lines.push('error ' + m) };
}

// A compiled theme package as the Studio saves it, made from the theme that comes with the app
// (so its layers and shaders are real ones). options: id, name, minAppVersion, change(pkg).
function themePackage(options) {
    const o = options || {};
    const theme = JSON.parse(JSON.stringify(require(path.join(APP, 'theme_idv7lol_night_minimal'))));
    theme.id = o.id || 'test-theme';
    theme.name = o.name || 'Test Theme';
    delete theme.shaders;
    const pkg = { idv7pkg: 1, minAppVersion: o.minAppVersion || '0.2.30', name: theme.name, author: 'tests', version: '1.0.0', theme: theme, images: {} };
    if (o.change) o.change(pkg);
    return zlib.gzipSync(Buffer.from(JSON.stringify(pkg), 'utf8'));
}

/* ---------- libraries online: made here, served from memory, never asked on a network ---------- */
const crypto = require('crypto');
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

// One theme of a catalog for a package's bytes. o: { id, name, author, version, path | url,
// sketch: { theme, palette } (the catalog's small picture is this theme's, in that palette) }.
function catalogItem(bytes, o) {
    const item = { id: o.id, name: o.name || o.id, author: o.author || 'tests', version: o.version || '1.0.0', layers: 17,
        size: bytes.length, sha256: sha256(bytes), background: '#000000', colors: { accent: '#22d3ee', text: '#ffffff' },
        preview: [['r', 0, 0, 1920, 720, 0, '#101820'], ['c', 960, 360, 200, '$accent']] };
    if (o.sketch) {
        const theme = o.sketch.theme;
        item.background = theme.background;
        item.colors = theme.palettes[o.sketch.palette || theme.paletteSelection.default].colors;
        item.preview = theme.preview;
        item.layers = theme.layers;
    }
    if (o.url) item.url = o.url; else item.path = o.path || 'themes/' + o.id + '.idv7pkg';
    return item;
}

// A catalog.json as a library serves it: { sig, body }. `sign(body)` returns the signature
// (base64) or is left out for a catalog nobody signed.
function catalogFile(items, o) {
    const opts = o || {};
    const body = JSON.stringify(Object.assign({ v: 1, seq: opts.seq === undefined ? 1 : opts.seq, themes: items }, opts.more || {}));
    return Buffer.from(JSON.stringify({ sig: opts.sign ? opts.sign(body) : '', body: body }), 'utf8');
}

// A key pair for a catalog, made anew at every call and never written anywhere:
// { publicKey (PEM), sign(body) }. Node 8 has no generateKeyPairSync, so the pair comes from
// createECDH and is put into the two standard wrappings by hand (P-256: SubjectPublicKeyInfo for
// the public half, RFC 5915 for the other), which every Node reads.
function signer() {
    const pair = crypto.createECDH('prime256v1');
    pair.generateKeys();
    const point = pair.getPublicKey();
    let scalar = pair.getPrivateKey();
    if (scalar.length < 32) scalar = Buffer.concat([Buffer.alloc(32 - scalar.length), scalar]);
    const pem = (label, der) => '-----BEGIN ' + label + '-----\n' + der.toString('base64').replace(/(.{64})/g, '$1\n').replace(/\n$/, '') + '\n-----END ' + label + '-----\n';
    const curve = '06082a8648ce3d030107';
    const open = pem('PUBLIC KEY', Buffer.concat([Buffer.from('3059301306072a8648ce3d0201' + curve + '034200', 'hex'), point]));
    const kept = pem('EC ' + 'PRIVATE KEY', Buffer.concat([Buffer.from('30770201010420', 'hex'), scalar, Buffer.from('a00a' + curve + 'a144034200', 'hex'), point]));
    return {
        publicKey: open,
        sign: body => crypto.createSign('SHA256').update(body, 'utf8').sign(kept).toString('base64')
    };
}

// The request the app makes (net.js get), answered from `files`: { url: Buffer | Error | function }.
// It keeps net.js's own rules (https, the host list, a size limit) and notes every request.
function network(files) {
    const state = { files: files || {}, asked: [], open: 0, most: 0, aborted: 0, hold: null };
    state.get = (url, opts, cb) => {
        state.asked.push({ url: url, hosts: opts.hosts, maxBytes: opts.maxBytes, userAgent: opts.userAgent, dns: opts.dns });
        state.open++;
        state.most = Math.max(state.most, state.open);
        let settled = false;
        const settle = (err, buf) => { if (settled) return; settled = true; state.open--; cb(err, buf); };
        const answer = () => {
            const host = (/^https:\/\/([^/]+)\//.exec(url) || [])[1];
            if (!host) return settle(new Error('only https addresses are fetched'));
            if (!opts.hosts || opts.hosts.indexOf(host) < 0) return settle(new Error('not a store address: ' + host));
            if (!(opts.maxBytes > 0)) return settle(new Error('no size limit given'));
            let file = state.files[url];
            if (typeof file === 'function') file = file(url, opts);
            if (file === undefined) { const e = new Error('HTTP 404 from ' + host); e.status = 404; return settle(e); }
            if (file instanceof Error) return settle(file);
            if (file.length > opts.maxBytes) return settle(new Error('too large'));
            if (opts.onProgress) opts.onProgress(file.length, file.length);
            return settle(null, file);
        };
        // `hold`: a test lets the answer go when it wants to (state.hold = []; ...; state.hold.shift()())
        if (state.hold) state.hold.push(answer); else setImmediate(answer);
        return { abort() { if (!settled) state.aborted++; settle(new Error('cancelled')); } };
    };
    return state;
}

// Wait until fn() is true (the stand-in network answers on the next turn of the loop).
function until(fn, what) {
    return new Promise((resolve, reject) => {
        let turns = 0;
        const look = () => {
            if (fn()) return resolve();
            if (++turns > 2000) return reject(new Error('never happened: ' + (what || 'the wait')));
            return setImmediate(look);
        };
        look();
    });
}

module.exports = { APP, settings, client, vehicle, quiet, logTo, themePackage, sha256, catalogItem, catalogFile, signer, network, until };
