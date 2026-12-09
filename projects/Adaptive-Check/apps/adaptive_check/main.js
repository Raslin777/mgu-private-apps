'use strict';
// Adaptive Check: works out, from the same inputs and by the same rules as the car, which state the
// Adaptive driving mode should be in, and shows it beside what the suspension unit was really given.
// Read-only: it listens to values the car sends, and asks five control units for values with
// "read data by identifier". It changes nothing in the car.
const mgu = require('./kit/mgu');
const { Engine, RULES, ruleStatus, STATE_NAME } = require('./adaptive');
const { Inputs } = require('./inputs');
const { Poller, CHASSIS } = require('./reads');
const { Listener, MODE_NAME, ROAD_NAME, ADAPTIVE } = require('./listen');
const { draw, PAGES, valueText } = require('./view');

const STEP_MS = 20;                               // the rules run 50 times a second, as in the car
const CHASSIS_STATE = { 3: 1, 4: 2, 5: 3 };       // the chassis value the suspension unit is given -> the state it stands for
const SHORT = { speed: 'speed', accelLong: 'acceleration', accelLat: 'side force', yaw: 'yaw rate', steer: 'steering', pedal: 'pedal',
    engine: 'engine speed', ahead: 'vehicle ahead', indicator: 'indicator', sportProgram: 'S program', cruise: 'cruise control',
    forward: 'gear', brake: 'brake', limit: 'speed limit', road: 'street type', bend: 'map bends' };
// Comfort Plus is only given to cars that have it; the others get Comfort for the soft state.
const agrees = (state, chassis) => CHASSIS_STATE[chassis] === state || (state === 3 && chassis === 4);
const hex4 = n => ('000' + n.toString(16).toUpperCase()).slice(-4);

mgu.run({
    async background(ctx) {
        const log = ctx.log, settings = ctx.settings;
        const inputs = new Inputs(() => Date.now());
        const engine = new Engine();
        const limitUnit = () => (settings.get('limitUnit') === 'kmh' ? 'kmh' : 'mph');
        const diagMode = () => { const m = settings.get('diag'); return m === 'off' || m === 'drive' ? m : 'all'; };
        const listener = new Listener(ctx.signals, inputs, log, { now: Date.now, limitUnit: limitUnit,
            gapScale: () => (settings.get('gapScale') === 'half' ? 0.5 : 1), speed: () => inputs.value('speed') });

        // The diagnostic link is the app kit's read-only one: it lets "read data by identifier" through and nothing else.
        let link = null, linkError = '', linkStarted = false;
        try {
            const ReadOnlyDiag = require('./kit/readonly-diag').ReadOnlyDiag;
            link = new ReadOnlyDiag(ctx.signals, log, { silentAfter: 1000000 });   // resting a silent unit is done in reads.js
        } catch (e) { linkError = 'not available: ' + String(e && e.message || e).slice(0, 60); }
        const poller = new Poller({ read: (address, identifier, timeoutMs) => link.read(address, identifier, timeoutMs) }, {
            now: Date.now, limitUnit: limitUnit,
            mode: () => (link && link.ready ? diagMode() : 'off'),
            put: (key, source, value) => inputs.put(key, source, value),
            // a stand-in read is asked only while the first source of its input is not arriving
            missing: key => { const item = inputs.items[key]; return !item || !item.sources.length || !inputs.good(key, item.sources[0].name); }
        });
        const startLink = () => {
            if (linkStarted || !link || diagMode() === 'off') return;
            linkStarted = true;
            Promise.resolve().then(() => link.init()).then(() => { if (link.error) linkError = String(link.error).slice(0, 80); },
                e => { linkError = String(e && e.message || e).slice(0, 80); });
        };

        function snapshot(now) {
            const val = key => inputs.value(key, now);
            return { speed: val('speed'), accelLong: val('accelLong'), accelLat: val('accelLat'), yaw: val('yaw'), steer: val('steer'),
                engine: val('engine'), pedal: val('kick') === true ? 1 : val('pedal'), ahead: val('ahead'), indicator: val('indicator'),
                sportProgram: val('sportProgram'), cruise: val('cruise'), forward: val('forward'), brake: val('brake'), limit: val('limit'),
                road: val('road'), parked: val('parked') };
        }
        let last = Date.now(), agreed = 0, compared = 0, logged = 0, stopped = false;
        const names = {}, votes = {};
        RULES.forEach(r => { names[r.id] = r.name; votes[r.id] = r.w; });
        const stepTimer = setInterval(() => {
            const now = Date.now();
            let n = Math.floor((now - last) / STEP_MS);
            if (n <= 0) return;
            if (n > 50) { n = 50; last = now - n * STEP_MS; }      // after a stall at most one second is made up
            const i = snapshot(now);
            for (let k = 0; k < n; k++) engine.step(i);
            last += n * STEP_MS;
            const chassis = inputs.value('chassis', now);
            if (inputs.value('mode', now) === ADAPTIVE && typeof chassis === 'number' && i.parked !== true) {
                compared += n * STEP_MS / 1000;
                if (agrees(engine.state, chassis)) agreed += n * STEP_MS / 1000;
            }
            const change = engine.changes[0];
            if (change && change.cycle !== logged) {
                logged = change.cycle;
                log.info('adaptive-check: rules say ' + STATE_NAME[change.state] + (change.by ? ' (after ' + change.by + ' ' + names[change.by] + ')' : '') +
                    '; suspension unit has ' + (typeof chassis === 'number' ? (CHASSIS[chassis] || chassis) : 'no answer'));
            }
        }, STEP_MS);
        const pollTimer = setInterval(() => { poller.tick(); }, 40);
        const slowTimer = setInterval(() => { listener.refresh(); startLink(); }, 1000);

        function model() {
            const now = Date.now(), status = ruleStatus(inputs.have(now)), reads = poller.snapshot();
            const mode = inputs.value('mode', now), chassis = inputs.value('chassis', now), known = typeof chassis === 'number';
            const read = id => reads.filter(r => r.id === id)[0] || {};
            return { mode: mode, adaptive: mode === ADAPTIVE, modeNames: MODE_NAME, roadNames: ROAD_NAME, chassisNames: CHASSIS,
                state: engine.state, stateName: STATE_NAME[engine.state], target: engine.target, targetName: STATE_NAME[engine.target],
                hold: engine.hold, level: engine.level.slice(), zone: !!engine.view.zone, view: engine.view,
                recent: engine.recent.map(r => ({ id: r.id, name: names[r.id], w: votes[r.id], ago: (engine.cycle - r.cycle) * STEP_MS })),
                rules: RULES.map(r => ({ id: r.id, name: r.name, w: r.w, status: status[r.id].status, note: r.note || '',
                    missing: status[r.id].missing.map(k => SHORT[k] || k), count: engine.count[r.id] })),
                inputs: inputs.snapshot(now), reads: reads,
                chassis: { known: known, value: chassis, name: known ? (CHASSIS[chassis] || 'Value ' + chassis) : '', state: CHASSIS_STATE[chassis],
                    agree: known && agrees(engine.state, chassis) },
                agreed: agreed, compared: compared, dampers: read('dampers').text || '', suspension: read('suspension').text || '',
                diag: { mode: diagMode(), ready: !!(link && link.ready), error: linkError || poller.error, sent: poller.sent },
                services: listener.status() };
        }
        // Everything the pages show, as lines in the head unit's log. No position is among it.
        function logAll() {
            const m = model();
            log.info('adaptive-check: mode ' + (m.mode === undefined ? 'not seen' : (MODE_NAME[m.mode] || m.mode)) + '; rules say ' + m.stateName +
                ', counts ' + m.level.map(Math.round).join('/') + '; suspension unit ' + (m.chassis.known ? m.chassis.name : 'no answer') +
                '; agreed ' + Math.round(m.agreed) + ' of ' + Math.round(m.compared) + ' s');
            m.inputs.forEach(i => log.info('adaptive-check input ' + i.key + ': ' + i.state + (i.state === 'live' ? ' ' + valueText(i.key, i.value, m) + ' from ' + i.source : '') +
                ' | ' + i.sources.map(s => s.name + ' x' + s.count + (s.offered === false ? ' (not offered)' : '')).join(', ')));
            m.reads.forEach(r => log.info('adaptive-check read ' + r.unit + ' ' + hex4(r.did) + ' ' + r.label + ': ' + r.verdict + (r.text ? ' ' + r.text : '') +
                ' | asked ' + r.sent + ', answered ' + r.answered + ', refused ' + r.refused + ', silent ' + r.silent + ' | ' + r.raw));
            m.rules.filter(r => r.status !== 'off').forEach(r => log.info('adaptive-check rule ' + r.id + ' ' + r.name + ': ' + r.status +
                (r.missing.length ? ' (' + r.missing.join(', ') + ')' : '') + ', fired ' + r.count));
            m.services.filter(s => s.error).forEach(s => log.info('adaptive-check service ' + s.name + ': ' + s.error));
        }
        function stop() {
            if (stopped) return;
            stopped = true;
            clearInterval(stepTimer); clearInterval(pollTimer); clearInterval(slowTimer);
            poller.stop(); listener.stop();
            if (link && link.cancel) link.cancel();
        }
        if (ctx.app && ctx.app.on) ctx.app.on('shutdown', stop);
        startLink();
        // the subscriptions are opened one after another and must not hold the app's start up
        listener.start().then(() => log.info('adaptive-check: listening to ' + listener.status().filter(s => !s.error).length + ' services'),
            e => log.warn('adaptive-check: ' + String(e && e.message || e)));
        return { model: model, logAll: logAll, stop: stop, engine: engine, inputs: inputs, poller: poller,
            check: () => poller.check(),
            reset: () => { engine.reset(); agreed = 0; compared = 0; logged = 0; } };
    },
    async start(ctx) {
        const background = ctx.background;
        if (!background) { ctx.log.warn('Adaptive Check background failed to start'); return; }
        let page = 0;
        ctx.ui.onClick('BTN_NEXT', () => { page = (page + 1) % PAGES.length; });
        ctx.ui.onClick('BTN_PREV', () => { page = (page + PAGES.length - 1) % PAGES.length; });
        ctx.ui.onClick('BTN_CHECK', () => background.check());
        ctx.ui.onClick('BTN_RESET', () => background.reset());
        ctx.ui.onClick('BTN_LOG', () => background.logAll());
        ctx.loop('MAIN', 2, () => {
            const cv = ctx.canvas(1600, 520); draw(cv, background.model(), page);
            return ctx.ui.image('MAIN_GFX', cv);
        });
    }
});
