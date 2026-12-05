'use strict';
// Draws the app's own page (the central display, 1600 x 520) into PNG files, without a car.
// It runs the built app's entry file and its page code as they are in the package, on stand-ins
// for the car, the render service and the kit's start-up, and plays what the page records onto
// the kit's software canvas, as the kit does where it has no renderer.
// These are simulated pictures, not captures from a head unit: the numbers are made up, and the
// row of buttons the car draws beside the page (Show, Theme, Theme page, Page, Settings) is not
// in them. What the instrument cluster shows is not drawn here at all.
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

const root = path.join(__dirname, '..');
const stage = path.join(root, '.cache', 'idv7lol', 'dist', 'my_cluster', 'source', 'javascript');
const entry = path.join(stage, 'app.js');
const built = fs.existsSync(entry);
if (!built && require.main === module) { console.error('No built app here yet: run `python tools/build.py` first.'); process.exit(1); }

const fakes = require('../tests/fakes.cjs');
let Canvas, Recorder, play, kitThemes, realCore, spec;
function parts() {
    if (realCore) return;
    Canvas = require(path.join(stage, 'kit', 'canvas.js')).Canvas;
    const record = require(path.join(stage, 'kit', 'record.js'));
    Recorder = record.Recorder;
    play = record.play;
    kitThemes = require(path.join(stage, 'kit', 'themes.js'));
    realCore = require(path.join(stage, 'core.js'));
    spec = JSON.parse(fs.readFileSync(path.join(stage, 'kit', 'app-spec.json'), 'utf8'));
}

// One start of the app: its own entry file, with the kit's start-up and the car replaced.
function start(overrides, prepare) {
    parts();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'my-cluster-preview-'));
    const settings = fakes.settings(overrides);
    const vehicle = fakes.vehicle();
    const client = fakes.client();
    let now = Date.now();
    let impl = null;
    const load = Module._load;
    Module._load = function (request, parent) {
        if (parent && parent.filename === entry) {
            if (request === './kit/mgu') return { run(x) { impl = x; } };
            if (request === './core') return Object.assign({}, realCore, {
                makeCore: ctx => realCore.makeCore(ctx, {
                    startVehicle: () => vehicle, client: client, carOffset: () => -300, usbRoots: [path.join(dir, 'no-sticks')],
                    settleMs: 0, now: () => now, pageOptions: { port: 0, addresses: () => [] }
                })
            });
        }
        return load.apply(this, arguments);
    };
    try { delete require.cache[entry]; require(entry); } finally { Module._load = load; }
    const clicks = {};
    let frame = null;
    let onTab = null;
    const base = { settings: settings, log: fakes.quiet, spec: spec, dataDir: dir, signals: {} };
    return Promise.resolve(impl.background(base)).then(core => {
        const set = (id, value) => vehicle.store.set(id, value, now);
        const run = () => { for (let i = 0; i < 60; i++) { now += 1000 / 60; set('engine.rpm', 1450); core.engine.tick(); } };
        const ctx = Object.assign({}, base, {
            background: core,
            ui: { image(name, cv) { frame = cv; return Promise.resolve(); }, onClick(name, fn) { clicks[name] = fn; }, onVisible() {}, onFocus() {} },
            theme: () => kitThemes.theme(settings.get('theme')),
            canvas: (w, h) => new Recorder(w, h),
            onTab(fn) { onTab = fn; }, onTouch() {}, onLayout() {}, loop() {}
        });
        return Promise.resolve(prepare ? prepare({ core: core, set: set, run: run, settings: settings }) : null)
            .then(() => impl.start(ctx))
            .then(() => ({
                core: core, clicks: clicks, tab: i => onTab(i), set: set, run: run,
                png() {
                    const cv = new Canvas(frame.w, frame.h);
                    play(frame.words(), cv);
                    return cv.png();
                },
                end() { core.stop(); try { removeDir(dir); } catch (e) { /* left to the system */ } }
            }));
    });
}

// The car as it drives along: made-up values, in the units the car's own signals use.
function driving(app, mode, parked) {
    app.set('drive.mode', mode);
    app.set('vehicle.speed', parked ? 0 : 88);
    app.set('transmission.gear', parked ? 'P' : 'D6');
    app.set('transmission.mode', parked ? 'P' : 'D');
    app.set('fuel.level', 62);
    app.set('fuel.volume', 48);
    app.set('vehicle.range', 510);
    app.set('engine.oil.temp', 98);
    app.set('engine.coolant.temp', 92);
    app.run();
}

// A second theme on the shelf, as one sent through the theme page would be (a copy of Night Minimal under another name).
async function send(core, name) {
    const bytes = fakes.themePackage({ id: 'example-theme', name: name });
    const receiver = core.themePage.handlers.receive('example.idv7pkg', bytes.length);
    receiver.write(bytes);
    return receiver.end();
}

// The theme page switched on, with an address and a code made up for the picture (no page is served here).
function pageOn(core, paired) {
    const info = { running: true, paired: !!paired, code: '482915', note: '', url: 'http://172.16.222.1:8379/#482915', shown: 'http://172.16.222.1:8379/' };
    Object.defineProperty(core.themePage, 'running', { get: () => true, configurable: true });
    core.themePage.info = () => info;
}

const TABS = ['Themes', 'Theme page', 'Data', 'Status', 'Signals', 'Renderer', 'About'];
const shots = [
    { name: '1-themes-comfort', on: { show: 'on' }, prepare: a => driving(a, 'COMFORT'), then: a => send(a.core, 'Example theme') },
    { name: '2-themes-sport-hidden', on: { show: 'on' }, prepare: a => driving(a, 'SPORT') },
    { name: '3-themes-off', on: {}, prepare: a => driving(a, 'COMFORT') },
    { name: '4-theme-page-off', on: { show: 'on' }, prepare: a => driving(a, 'COMFORT', true), tab: 'Theme page' },
    { name: '5-theme-page-on', on: { show: 'on' }, prepare: a => { driving(a, 'COMFORT', true); pageOn(a.core, false); }, tab: 'Theme page' },
    { name: '6-data', on: { show: 'on' }, prepare: a => driving(a, 'COMFORT'), tab: 'Data' },
    { name: '7-status', on: { show: 'on' }, prepare: a => driving(a, 'COMFORT'), tab: 'Status' },
    { name: '8-about', on: { show: 'on' }, prepare: a => driving(a, 'COMFORT'), tab: 'About' }
];

// (as the head unit's Node 8 has it: no fs.rmSync, no recursive mkdir)
function removeDir(dir) {
    fs.readdirSync(dir).forEach(name => {
        const file = path.join(dir, name);
        if (fs.lstatSync(file).isDirectory()) removeDir(file); else fs.unlinkSync(file);
    });
    fs.rmdirSync(dir);
}

// Draws every screen into `dir` and returns the files' names.
async function draw(dir) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir);
    const written = [];
    for (const shot of shots) {
        const app = await start(shot.on, async a => { await shot.prepare(a); if (shot.then) await shot.then(a); });
        try {
            if (shot.tab) { app.tab(TABS.indexOf(shot.tab)); await new Promise(resolve => setImmediate(resolve)); }
            const file = path.join(dir, 'screen-' + shot.name + '.png');
            fs.writeFileSync(file, app.png());
            written.push(file);
        } finally { app.end(); }
    }
    return written;
}

module.exports = { draw, built };
if (require.main === module)
    draw(path.join(root, 'preview'))
        .then(() => console.log('Simulated screens (' + shots.map(s => s.name).join(', ') + '): ' + path.join(root, 'preview')))
        .catch(e => { console.error((e && e.stack) || e); process.exit(1); });
