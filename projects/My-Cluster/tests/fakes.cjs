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

module.exports = { APP, settings, client, vehicle, quiet, logTo, themePackage };
