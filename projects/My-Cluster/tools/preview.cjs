'use strict';
// Draws the app's own page (the central display, 1600 x 520) into PNG files, without a car.
// It runs the built app's entry file and its page code as they are in the package, on stand-ins
// for the car, the render service and the kit's start-up, and plays what the page records onto
// the kit's software canvas, as the kit does where it has no renderer.
// These are simulated pictures, not captures from a head unit: the numbers are made up, and the
// row of buttons the car draws beside the page (Show, Theme, Theme page, Page, Settings) is not
// in them. What the instrument cluster shows is not drawn here at all.
// The libraries in the pictures of online themes are made up here too and served from memory:
// nothing in this file asks a network, and no theme in them exists anywhere.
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
let Canvas, Recorder, play, kitThemes, realCore, spec, sources;
function parts() {
    if (realCore) return;
    sources = require(path.join(stage, 'sources.js'));
    Canvas = require(path.join(stage, 'kit', 'canvas.js')).Canvas;
    const record = require(path.join(stage, 'kit', 'record.js'));
    Recorder = record.Recorder;
    play = record.play;
    kitThemes = require(path.join(stage, 'kit', 'themes.js'));
    realCore = require(path.join(stage, 'core.js'));
    spec = JSON.parse(fs.readFileSync(path.join(stage, 'kit', 'app-spec.json'), 'utf8'));
}

// Libraries made up for the pictures: the My Cluster library with a signed list, one a driver
// added, and idv7lol.com. Their themes are copies of Night Minimal under other names and colours.
function madeUp(dir) {
    const night = require(path.join(stage, 'theme_idv7lol_night_minimal.js'));
    const own = fakes.signer();
    const site = fakes.signer();
    const library = Object.assign(sources.librarySource(), { keys: [own.publicKey] });
    const added = sources.githubSource('someone/their-themes');
    const idv7lol = Object.assign(sources.idv7lolSource(), { keys: [site.publicKey] });
    const files = {};
    const shelf = (src, sign, themes) => {
        const items = themes.map(th => {
            const bytes = fakes.themePackage({ id: th[0], name: th[1] });
            const address = src.paths ? { path: 'themes/' + th[0] + '.idv7pkg' } : { url: src.base + 't/' + th[0] + '.idv7pkg' };
            files[address.url || src.base + address.path] = bytes;
            return fakes.catalogItem(bytes, Object.assign({ id: th[0], name: th[1], author: th[3], version: th[4], sketch: { theme: night, palette: th[2] } }, address));
        });
        files[src.base + 'catalog.json'] = fakes.catalogFile(items, sign ? { sign: sign } : {});
    };
    // (as the real library does, it also lists a theme that comes with the app: not offered, but named)
    const builtIn = require(path.join(stage, 'themes_index.js')).themes[0];
    shelf(library, own.sign, [['example-amber', 'Amber Example', 'amber', 'An example author', '1.2.0'], ['example-red', 'Red Example', 'sport', 'An example author', '1.0.1'], ['example-night', 'Night Example', 'night', 'Another author', '2.0.0'],
        [builtIn.id, builtIn.name || 'Night Minimal', 'night', 'idv7lol', '1.0.0']]);
    shelf(added, null, [['their-theme', 'Their Theme', 'sport', 'someone', '0.3.0']]);
    // (the real site lists dozens: enough here for the list to be a long one, with its skip buttons)
    const numbers = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
    shelf(idv7lol, site.sign, numbers.map((word, i) => ['site-' + word.toLowerCase(), 'Site Example ' + word, ['night', 'amber', 'sport'][i % 3], 'A third author', '1.' + (i % 4) + '.0']));
    fs.writeFileSync(path.join(dir, 'libraries.json'), JSON.stringify({ v: 1, libraries: ['someone/their-themes'] }));
    const web = fakes.network(files);
    return {
        web: web,
        deps: { get: web.get, lease: () => ({ dns: ['10.0.0.1'], interface: 'wlan0' }), sources: list => [library].concat(list.map(repo => sources.githubSource(repo)), [idv7lol]) }
    };
}
// Without made-up libraries the app has no network at all here.
const offline = { get: () => { throw new Error('the preview reached for the network'); }, lease: () => null };
// The head unit's df and quota, made up (space.js): nothing is run here.
const MADE_UP_ROOM = {
    df: 'Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/mmcblk0p20 7935392 6210116 1315212 83% /var/opt\n',
    quota: 'Disk quotas for user oap_1007 (uid 1007):\n Filesystem blocks quota limit grace files quota limit grace\n/dev/mmcblk0p20 45120 51200 51200 83 0 0\n'
};
const room = { spaceRun: (cmd, args, cb) => setImmediate(() => cb(null, MADE_UP_ROOM[cmd] || '')), spaceAfterMs: 0 };

// One start of the app: its own entry file, with the kit's start-up and the car replaced.
// opts: { online (the made-up libraries are there), own (the kit runs the screen: the page draws its own buttons) }.
function start(overrides, prepare, opts) {
    parts();
    const o = opts || {};
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'my-cluster-preview-'));
    const settings = fakes.settings(overrides);
    const vehicle = fakes.vehicle();
    const client = fakes.client();
    const made = o.online ? madeUp(dir) : null;
    let now = Date.now();
    let impl = null;
    const load = Module._load;
    Module._load = function (request, parent) {
        if (parent && parent.filename === entry) {
            if (request === './kit/mgu') return { run(x) { impl = x; } };
            if (request === './core') return Object.assign({}, realCore, {
                makeCore: ctx => realCore.makeCore(ctx, Object.assign({
                    startVehicle: () => vehicle, client: client, carOffset: () => -300,
                    settleMs: 0, now: () => now, pageOptions: { port: 0, addresses: () => [] }
                }, made ? made.deps : offline, room))
            });
        }
        return load.apply(this, arguments);
    };
    try { delete require.cache[entry]; require(entry); } finally { Module._load = load; }
    const clicks = {};
    const bar = {};
    let frame = null;
    let onTab = null;
    let again = null;
    const base = { settings: settings, log: fakes.quiet, spec: spec, dataDir: dir, signals: {} };
    return Promise.resolve(impl.background(base)).then(core => {
        const set = (id, value) => vehicle.store.set(id, value, now);
        const run = () => { for (let i = 0; i < 60; i++) { now += 1000 / 60; set('engine.rpm', 1450); core.engine.tick(); } };
        const ctx = Object.assign({}, base, {
            background: core,
            ui: { image(name, cv) { frame = cv; return Promise.resolve(); }, text(name, words) { bar[name] = words; return Promise.resolve(); },
                onClick(name, fn) { clicks[name] = fn; }, onVisible() {}, onFocus() {} },
            theme: () => kitThemes.theme(settings.get('theme')),
            canvas: (w, h) => { const cv = new Recorder(w, h); if (o.own) cv.own = true; return cv; },
            onTab(fn) { onTab = fn; }, onTouch() {}, onLayout() {}, loop(name, hz, fn) { again = fn; }
        });
        // what the libraries were asked has come, and the page has drawn it
        const settled = () => (made ? fakes.until(() => !core.online.busy && made.web.open === 0, 'the made-up libraries') : Promise.resolve())
            .then(() => new Promise(resolve => setImmediate(resolve))).then(() => again && again());
        return Promise.resolve(prepare ? prepare({ core: core, set: set, run: run, settings: settings }) : null)
            .then(() => impl.start(ctx))
            .then(settled)
            .then(() => ({
                core: core, clicks: clicks, bar: bar, tab: i => onTab(i), set: set, run: run, settled: settled,
                // press what the page marked as a place to press, by its name
                press(key) {
                    const hit = frame.targets.filter(target => target.key === key)[0];
                    if (!hit) throw new Error('nothing to press named ' + key + ' (there is: ' + frame.targets.map(target => target.key).join(', ') + ')');
                    return Promise.resolve(hit.run()).then(settled);
                },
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

const TABS = ['Themes', 'Libraries', 'Theme page', 'Data', 'Status', 'Signals', 'Renderer', 'About'];
// Type a library's name on the page's own keys.
async function type(app, text) {
    for (const ch of text.split('')) await app.press('lib-key-' + ch);
}
const shots = [
    { name: '1-themes-comfort', on: { show: 'on' }, prepare: a => driving(a, 'COMFORT'), then: a => send(a.core, 'Example theme') },
    { name: '2-themes-sport-hidden', on: { show: 'on' }, prepare: a => driving(a, 'SPORT') },
    { name: '3-themes-off', on: {}, prepare: a => driving(a, 'COMFORT') },
    // online themes on, parked: a theme of the library in the middle, Install pressed once (the kit runs the screen)
    { name: '4-themes-online-offer', on: { show: 'on', online: 'on' }, online: true, own: true, prepare: a => driving(a, 'COMFORT', true),
        act: async app => { await app.press('theme-jump'); await app.press('theme-next'); await app.press('theme-act'); } },
    // the same on a screen the car draws: no buttons on the page, the bar's Theme page button is Install
    { name: '5-themes-online-bar', on: { show: 'on', online: 'on' }, online: true, prepare: a => driving(a, 'COMFORT', true),
        act: async app => { for (let i = 0; i < 4; i++) { await app.clicks.BTN_THEME(); await app.settled(); } } },
    { name: '6-libraries-off', on: { show: 'on' }, online: true, own: true, prepare: a => driving(a, 'COMFORT', true), tab: 'Libraries' },
    { name: '7-libraries-on', on: { show: 'on', online: 'on' }, online: true, own: true, prepare: a => driving(a, 'COMFORT', true), tab: 'Libraries' },
    { name: '8-libraries-typing', on: { show: 'on', online: 'on' }, online: true, own: true, prepare: a => driving(a, 'COMFORT', true), tab: 'Libraries',
        act: async app => { await app.press('lib-add'); await type(app, 'another/cluster-th'); } },
    { name: '9-theme-page-off', on: { show: 'on' }, prepare: a => driving(a, 'COMFORT', true), tab: 'Theme page' },
    { name: '10-theme-page-on', on: { show: 'on' }, prepare: a => { driving(a, 'COMFORT', true); pageOn(a.core, false); }, tab: 'Theme page' },
    { name: '11-data', on: { show: 'on' }, prepare: a => driving(a, 'COMFORT'), tab: 'Data' },
    { name: '12-status', on: { show: 'on' }, prepare: a => driving(a, 'COMFORT'), tab: 'Status' },
    { name: '13-about', on: { show: 'on' }, prepare: a => driving(a, 'COMFORT'), tab: 'About' },
    // online themes on: the theme on show comes with the app and a library lists it too, so it is not offered but named
    { name: '14-themes-online-in-car', on: { show: 'on', online: 'on' }, online: true, own: true, prepare: a => driving(a, 'COMFORT', true) },
    // a theme that was sent, on show (the kit runs the screen): Delete pressed once, Yes, delete waits (0.2.5)
    { name: '15-themes-delete', on: { show: 'on' }, own: true, prepare: a => driving(a, 'COMFORT', true),
        then: async a => { const got = await send(a.core, 'Example theme'); a.core.chooseTheme(got.key); },
        act: async app => { await app.press('theme-act'); } }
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
        const app = await start(shot.on, async a => { await shot.prepare(a); if (shot.then) await shot.then(a); }, { online: shot.online, own: shot.own });
        try {
            if (shot.tab) { app.tab(TABS.indexOf(shot.tab)); await new Promise(resolve => setImmediate(resolve)); await app.settled(); }
            if (shot.act) await shot.act(app);
            const file = path.join(dir, 'screen-' + shot.name + '.png');
            fs.writeFileSync(file, app.png());
            written.push(file);
        } finally { app.end(); }
    }
    return written;
}

module.exports = { draw, built, shots: shots.length, start, send, driving };
if (require.main === module)
    draw(path.join(root, 'preview'))
        .then(() => console.log('Simulated screens (' + shots.map(s => s.name).join(', ') + '): ' + path.join(root, 'preview')))
        .catch(e => { console.error((e && e.stack) || e); process.exit(1); });
