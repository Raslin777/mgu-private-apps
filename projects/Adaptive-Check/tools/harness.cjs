'use strict';
// Starts the app's main program on a PC with a made-up car: its own clock, its own timers, services that
// deliver what a test hands them and a diagnostic link that answers what a test says. Used by the tests,
// the Node 8 check and the preview pictures. Nothing here is part of the package.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const EventEmitter = require('events');
const app = path.join(__dirname, '..', 'apps', 'adaptive_check');

// replies: (address, identifier) -> bytes of the unit's answer, null for no answer; or throws
function boot(options) {
    const opts = options || {};
    const spec = JSON.parse(fs.readFileSync(path.join(app, 'app.json'), 'utf8'));
    const clock = { t: 1000000 };
    const timers = [];
    const values = {};
    spec.settings.forEach(s => { values[s.key] = s.default; });
    Object.assign(values, opts.settings || {});
    const settings = { values: values, get: k => values[k], set: (k, v) => { values[k] = v; }, onChange() {} };
    const handlers = {}, subs = {}, asked = [], logs = [];
    const log = { info: m => logs.push(String(m)), warn: m => logs.push('WARN ' + m), error: m => logs.push('ERROR ' + m), debug() {} };
    const signals = {
        async watch(iface, instance, members) {
            if (opts.refuse && opts.refuse.indexOf(iface) >= 0) return { available: false, error: 'no SOME/IP config for ' + iface };
            handlers[iface] = members;
            subs[iface] = { instance: instance, available: opts.offered !== false, error: null, closed: false, shutdown() { this.closed = true; return Promise.resolve(); } };
            return subs[iface];
        }
    };
    const link = { made: 0, started: 0, cancelled: 0 };
    class ReadOnlyDiag {
        constructor() { link.made++; this.ready = false; this.error = null; }
        async init() { link.started++; if (opts.noLink) { this.error = 'no diagnostic link'; return this; } this.ready = true; return this; }
        read(address, identifier) {
            asked.push({ address: address, identifier: identifier, at: clock.t });
            const reply = opts.replies ? opts.replies(address, identifier) : null;
            return Promise.resolve(reply ? Buffer.from(reply) : reply);
        }
        cancel() { link.cancelled++; }
    }
    let impl = null;
    const platform = new EventEmitter();
    vm.runInNewContext(fs.readFileSync(path.join(app, 'main.js'), 'utf8'), {
        require(name) {
            if (name === './kit/mgu') return { run(config) { impl = config; } };
            if (name === './kit/readonly-diag') { if (opts.noKitLink) throw new Error('Cannot find module'); return { ReadOnlyDiag: ReadOnlyDiag }; }
            return require(path.join(app, name));
        },
        Date: { now: () => clock.t }, Promise: Promise, Math: Math, Object: Object, String: String, Buffer: Buffer,
        setInterval(fn, ms) { const timer = { fn: fn, ms: ms, next: clock.t + ms, cleared: false }; timers.push(timer); return timer; },
        clearInterval(timer) { if (timer) timer.cleared = true; }
    }, { filename: 'main.js' });
    const world = { spec: spec, clock: clock, timers: timers, settings: settings, handlers: handlers, subs: subs, asked: asked, logs: logs, link: link,
        platform: platform, impl: impl, background: null, buttons: {}, draws: 0 };
    // hands a value of a service's member to the app, as the car would
    world.send = (iface, member, value) => handlers[iface][member](value);
    // lets time pass: every timer fires when it is due, and answers that are on their way arrive
    world.advance = async ms => {
        const end = clock.t + ms;
        while (clock.t < end) {
            clock.t += 20;
            timers.forEach(timer => { while (!timer.cleared && timer.next <= clock.t) { timer.next += timer.ms; timer.fn(); } });
            if (opts.during) opts.during(world);
            for (let k = 0; k < 4; k++) await Promise.resolve();
        }
    };
    world.start = async () => {
        world.background = await impl.background({ app: platform, settings: settings, log: log, signals: signals, spec: spec });
        for (let k = 0; k < 40; k++) await Promise.resolve();
        return world.background;
    };
    world.open = async canvas => {
        await impl.start({ background: world.background, settings: settings, log: log,
            ui: { onClick(id, fn) { world.buttons[id] = fn; }, image() { world.draws++; } },
            canvas: canvas || (() => { const cv = {}; ['clear', 'text', 'roundRect'].forEach(k => { cv[k] = () => 0; }); return cv; }),
            loop(state, fps, fn) { world.frame = fn; fn(); } });
    };
    return world;
}
module.exports = { boot, app };
