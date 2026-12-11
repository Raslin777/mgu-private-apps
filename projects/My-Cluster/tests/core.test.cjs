'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { tempDir, removeDir, ask } = require('./helpers.cjs');
const fakes = require('./fakes.cjs');
const { makeCore, BASE_VERSION, APP_ID } = require(path.join(fakes.APP, 'core'));
const { STRIP_Y, FLAP_COUNT, FLAP_WINDOW_MS, FLAP_HOLD_MS, FLAP_CALM_MS } = require(path.join(fakes.APP, 'engine'));
const sources = require(path.join(fakes.APP, 'sources'));

// No test reaches a network: a core that is given no stand-in for its requests has this one.
const noNetwork = () => { throw new Error('a test reached for the network'); };

// One app core on stand-ins, with its own data folder and a clock the test moves.
function setup(t, overrides, deps) {
    const dir = tempDir('core');
    const lines = [];
    const settings = fakes.settings(overrides);
    const vehicle = fakes.vehicle();
    const client = fakes.client();
    let now = 1000000;
    const core = makeCore(
        { settings: settings, log: fakes.logTo(lines), spec: { version: '0.1.0' }, dataDir: dir, signals: {} },
        Object.assign({
            startVehicle: () => vehicle, client: client, carOffset: () => null, get: noNetwork, lease: () => null,
            settleMs: 0, now: () => now, pageOptions: { port: 0, addresses: () => ['127.0.0.1'] }
        }, deps || {})
    );
    t.after(() => { core.stop(); removeDir(dir); });
    // the engine's own loop, by hand: a second of frames
    const run = () => { for (let i = 0; i < 60; i++) { now += 1000 / 60; vehicle.store.set('engine.rpm', 900, now); core.engine.tick(); } };
    const mode = value => vehicle.store.set('drive.mode', value, now);
    return { core: core, settings: settings, vehicle: vehicle, client: client, lines: lines, dir: dir, run: run, mode: mode };
}

// Hand a file to the theme page's receiver the way the page does.
async function send(core, bytes, name) {
    const receiver = core.themePage.handlers.receive(name || 'theme.idv7pkg', bytes.length);
    for (let i = 0; i < bytes.length; i += 4096) receiver.write(bytes.slice(i, i + 4096));
    return receiver.end();
}

test('it is its own app to the render service, made from a known idv7lol', () => {
    assert.equal(APP_ID, 'my_cluster');
    assert.equal(BASE_VERSION, '0.2.34');
});

test('off by default: nothing goes to the cluster, whatever the mode', t => {
    const s = setup(t);
    s.mode('COMFORT');
    s.run();
    assert.equal(s.core.showing(), false);
    assert.equal(s.core.engine.shown, false);
});

test('Comfort only by default: up in Comfort, down in any other mode, up again in Comfort', t => {
    const s = setup(t, { show: 'on' });
    assert.equal(s.settings.get('showIn'), 'comfort');
    s.run();
    assert.equal(s.core.engine.shown, false, 'no mode named yet');
    const m = s.core.modeNow();
    assert.deepEqual([m.ok, m.mode, m.why], [false, '', 'unknown']);
    s.mode('COMFORT');
    s.run();
    assert.equal(s.core.engine.shown, true);
    for (const other of ['SPORT', 'SPORT_PLUS', 'ECO_PRO', 'ADAPTIVE']) {
        s.mode(other);
        s.run();
        assert.equal(s.core.engine.shown, false, other);
        s.mode('COMFORT');
        s.run();
        assert.equal(s.core.engine.shown, true, 'back from ' + other);
    }
});

test('the Show in setting widens it', t => {
    const s = setup(t, { show: 'on' });
    s.mode('ADAPTIVE');
    s.run();
    assert.equal(s.core.engine.shown, false);
    s.settings.set('showIn', 'comfort-adaptive');
    s.run();
    assert.equal(s.core.engine.shown, true);
    s.mode('SPORT');
    s.run();
    assert.equal(s.core.engine.shown, false);
    s.settings.set('showIn', 'any');
    s.run();
    assert.equal(s.core.engine.shown, true);
});

test('Any driving mode needs no mode from the car', t => {
    const s = setup(t, { show: 'on', showIn: 'any' });
    s.run();
    assert.equal(s.core.engine.shown, true);
});

test('Stop all takes the layout down in Comfort too', t => {
    let panic = null;
    const dir = tempDir('panic');
    const vehicle = fakes.vehicle();
    let now = 5000000;
    const core = makeCore(
        { settings: fakes.settings({ show: 'on' }), log: fakes.quiet, spec: { version: '0.1.0' }, dataDir: dir, onPanic: fn => { panic = fn; } },
        { startVehicle: () => vehicle, client: fakes.client(), carOffset: () => null, get: noNetwork, lease: () => null, settleMs: 0, now: () => now, pageOptions: { port: 0 } }
    );
    t.after(() => { core.stop(); removeDir(dir); });
    const run = () => { for (let i = 0; i < 60; i++) { now += 1000 / 60; core.engine.tick(); } };
    vehicle.store.set('drive.mode', 'COMFORT', now);
    run();
    assert.equal(core.engine.shown, true);
    panic(true);
    run();
    assert.equal(core.engine.shown, false);
    panic(false);
    run();
    assert.equal(core.engine.shown, true);
});

// The render service's word on the panel, as its client hands it on: on the screen, then behind
// something of the cluster's own.
const takeOff = s => {
    s.client.emit('target', 'panel', 'shown', '', '');
    s.client.emit('target', 'panel', 'parked', 'stock', 'parked behind stock');
};

test('a cluster that keeps taking the layout off the screen gets it held down, not put up again and again', t => {
    // Seen on a car in Sport with 0.1.1: the cluster went between its own display and the layout
    // several times a second.
    assert.ok(FLAP_COUNT >= 3 && FLAP_WINDOW_MS >= 2000 && FLAP_HOLD_MS >= 60000);
    const s = setup(t, { show: 'on' }, { flapHoldMs: 60000 });
    s.mode('COMFORT');
    s.run();
    assert.equal(s.core.engine.shown, true);
    for (let i = 0; i < FLAP_COUNT - 1; i++) takeOff(s);
    s.run();
    assert.equal(s.core.engine.shown, true, 'one short of the limit: still up');
    assert.equal(s.core.engine.status().held, 0);
    takeOff(s);
    s.core.engine.tick();
    assert.equal(s.core.engine.shown, false, 'down at the next frame');
    assert.ok(s.core.engine.status().held > 0);
    assert.ok(s.lines.some(l => /^warn the cluster took the layout off the screen/.test(l)), s.lines.join('\n'));
    // it stays down while the hold lasts, whatever the renderer says meanwhile
    for (let i = 0; i < 55; i++) { s.run(); takeOff(s); }
    assert.equal(s.core.engine.shown, false);
    // and is tried again when the hold is over
    for (let i = 0; i < 8; i++) s.run();
    assert.equal(s.core.engine.shown, true);
    assert.equal(s.core.engine.status().held, 0);
});

test('flashing again at the second try keeps the layout down until the driving mode changes', t => {
    // The M Sport display of a G12 (its owner, 2026-12-05): the standard display takes the layout,
    // the M Sport one flashes for as long as the layout is asked for.
    const s = setup(t, { show: 'on', showIn: 'any' }, { flapHoldMs: 60000 });
    s.mode('SPORT');
    s.core.followMode();
    s.run();
    assert.equal(s.core.engine.shown, true);
    const flash = () => { for (let i = 0; i < FLAP_COUNT; i++) takeOff(s); s.core.engine.tick(); };
    flash();
    assert.ok(s.core.engine.status().held > 0, 'the first hold has an end');
    for (let i = 0; i < 62; i++) s.run();
    assert.equal(s.core.engine.shown, true, 'tried again when the hold was over');
    flash();
    assert.equal(s.core.engine.shown, false);
    assert.equal(s.core.engine.status().held, -1, 'this one has no end');
    assert.ok(s.lines.some(l => /again after a second try/.test(l)), s.lines.join('\n'));
    for (let i = 0; i < 600; i++) s.run();   // ten minutes in Sport: no third try
    assert.equal(s.core.engine.shown, false);
    assert.equal(s.core.engine.status().held, -1);
    // the standard display again
    s.mode('COMFORT');
    s.core.followMode();
    s.run();
    assert.equal(s.core.engine.shown, true);
    assert.equal(s.core.engine.status().held, 0);
    // back in Sport the count starts anew: a hold with an end first
    s.mode('SPORT');
    s.core.followMode();
    s.run();
    flash();
    assert.ok(s.core.engine.status().held > 0);
});

test('a layout that stayed up for a while after the second try starts counting anew', t => {
    assert.ok(FLAP_CALM_MS >= 10000 && FLAP_CALM_MS < FLAP_HOLD_MS);
    const s = setup(t, { show: 'on' }, { flapHoldMs: 60000 });
    s.mode('COMFORT');
    s.run();
    const flash = () => { for (let i = 0; i < FLAP_COUNT; i++) takeOff(s); s.core.engine.tick(); };
    flash();
    for (let i = 0; i < 62; i++) s.run();
    assert.equal(s.core.engine.shown, true);
    for (let i = 0; i < FLAP_CALM_MS / 1000 + 2; i++) s.run();   // it stays up: whatever it was has passed
    flash();
    assert.equal(s.core.engine.shown, false);
    assert.ok(s.core.engine.status().held > 0, 'a hold with an end, as the first time');
});

test('the layout coming off now and then is not flashing: a door, a warning, the renderer asking again', t => {
    const s = setup(t, { show: 'on' });
    s.mode('COMFORT');
    s.run();
    // once every two seconds for a minute: never FLAP_COUNT within the window
    for (let i = 0; i < 30; i++) { takeOff(s); s.run(); s.run(); }
    assert.equal(s.core.engine.shown, true);
    assert.equal(s.core.engine.status().held, 0);
    // a take-down of the app's own (lingering, then idle) and another target's states never count
    for (let i = 0; i < FLAP_COUNT * 2; i++) {
        s.client.emit('target', 'panel', 'shown', '', '');
        s.client.emit('target', 'panel', 'lingering', '', '');
        s.client.emit('target', 'panel', 'idle', '', '');
        s.client.emit('target', 'hud', 'shown', '', '');
        s.client.emit('target', 'hud', 'parked', 'stock', '');
    }
    s.run();
    assert.equal(s.core.engine.shown, true);
});

test('a hold after flashing ends early when the driving mode changes, Show is pressed or another theme is picked', t => {
    const s = setup(t, { show: 'on', showIn: 'any' });
    s.mode('SPORT');
    s.core.followMode();
    s.run();
    assert.equal(s.core.engine.shown, true);
    const flash = () => { for (let i = 0; i < FLAP_COUNT; i++) takeOff(s); s.core.engine.tick(); };
    flash();
    assert.equal(s.core.engine.shown, false);
    s.run();
    assert.equal(s.core.engine.shown, false, 'held');
    // the car goes to Comfort: tried again
    s.mode('COMFORT');
    s.core.followMode();
    s.run();
    assert.equal(s.core.engine.shown, true);
    // Show pressed
    flash();
    assert.equal(s.core.engine.shown, false);
    s.settings.set('show', 'off');
    s.settings.set('show', 'on');
    s.run();
    assert.equal(s.core.engine.shown, true);
    // the same mode told again is no change: the hold stays
    flash();
    s.core.followMode();
    s.run();
    assert.equal(s.core.engine.shown, false);
    // a theme picked in Settings (the same one too)
    s.settings.set('clusterTheme', s.settings.get('clusterTheme'));
    s.run();
    assert.equal(s.core.engine.shown, true);
});

test('the bottom strip is the car\'s own by default (no black boxes)', t => {
    const s = setup(t);
    assert.equal(s.settings.get('bottomStrip'), 'car');
    assert.equal(s.core.engine.stripY(), STRIP_Y);
    s.settings.set('bottomStrip', 'layout');
    assert.equal(s.core.engine.stripY(), null);
});

test('the clock follows the car\'s clock, and the fixed offset until the car has told it', t => {
    let car = null;
    const s = setup(t, { utcOffset: '60' }, { carOffset: () => car });
    assert.equal(s.settings.get('timeZone'), 'car');
    assert.equal(s.core.engine.utcOffsetMinutes(), 60);
    car = -300;
    assert.equal(s.core.engine.utcOffsetMinutes(), -300);
    s.settings.set('timeZone', 'utc');
    assert.equal(s.core.engine.utcOffsetMinutes(), 0);
});

test('a theme sent to the theme page is checked, saved, listed, chosen and removed', async t => {
    const s = setup(t);
    const handlers = s.core.themePage.handlers;
    assert.deepEqual(handlers.state().themes.map(x => x.key), ['idv7lol-night-minimal', 'g12-arrowhead-serif', 'g12-chicane']);
    const got = await send(s.core, fakes.themePackage({ id: 'my-theme', name: 'My Theme' }));
    assert.deepEqual(got, { key: 'usb:my-theme', name: 'My Theme', already: false });
    assert.ok(fs.existsSync(path.join(s.dir, 'themes', 'my-theme', 'theme.json')));
    assert.equal(JSON.parse(fs.readFileSync(path.join(s.dir, 'themes', 'my-theme', 'meta.json'), 'utf8')).source, 'page');
    assert.match(s.core.note(), /Sent from the theme page: My Theme/);
    assert.deepEqual(handlers.state().themes, [
        { key: 'idv7lol-night-minimal', name: 'Night Minimal', uploaded: false, current: true },
        { key: 'g12-arrowhead-serif', name: 'Arrowhead Serif', uploaded: false, current: false },
        { key: 'g12-chicane', name: 'Chicane', uploaded: false, current: false },
        { key: 'usb:my-theme', name: 'My Theme', uploaded: true, current: false }
    ]);
    // the same file again changes nothing
    assert.equal((await send(s.core, fakes.themePackage({ id: 'my-theme', name: 'My Theme' }))).already, true);
    assert.equal(handlers.choose('usb:my-theme'), '');
    assert.equal(s.settings.get('clusterTheme'), 'usb:my-theme');
    assert.equal(s.core.current().key, 'usb:my-theme');
    assert.equal(s.core.current().theme.name, 'My Theme');
    assert.equal(handlers.choose('usb:gone'), 'That theme is not in the car any more.');
    // removing the theme on show puts the built-in one back first
    assert.equal(handlers.remove('usb:my-theme'), '');
    assert.equal(s.core.current().key, 'idv7lol-night-minimal');
    assert.equal(fs.existsSync(path.join(s.dir, 'themes', 'my-theme')), false);
    assert.match(handlers.remove('idv7lol-night-minimal'), /comes with the app/);
    assert.match(handlers.remove('g12-chicane'), /comes with the app/);
    assert.equal(handlers.remove('usb:my-theme'), 'That theme is not in the car any more.');
});

test('no Red Team comes with the app since 0.1.2: one the driver sends to the theme page is the only one', async t => {
    const s = setup(t);
    const handlers = s.core.themePage.handlers;
    assert.equal(s.core.themeKeys().indexOf('g12-red-team'), -1);
    const got = await send(s.core, fakes.themePackage({ id: 'g12-red-team', name: 'Red Team' }));
    assert.equal(got.key, 'usb:g12-red-team');
    assert.deepEqual(handlers.state().themes.filter(x => x.name === 'Red Team'), [{ key: 'usb:g12-red-team', name: 'Red Team', uploaded: true, current: false }]);
    assert.equal(handlers.choose('usb:g12-red-team'), '');
    assert.equal(s.core.current().key, 'usb:g12-red-team');
});

test('a chosen theme is drawn with its own layers', async t => {
    const s = setup(t, { show: 'on' });
    s.mode('COMFORT');
    await send(s.core, fakes.themePackage({ id: 'second', name: 'Second' }));
    s.core.themePage.handlers.choose('usb:second');
    s.run();
    assert.equal(s.core.engine.shown, true);
    assert.equal(s.core.engine.status().theme, 'second');
    assert.ok(s.core.engine.status().layers > 0);
});

test('a theme whose files are not there leaves the theme on show as it is', t => {
    // the two themes made for this app are written by the build; this source folder has only their names
    const s = setup(t, { show: 'on' });
    s.mode('COMFORT');
    s.run();
    assert.equal(s.core.engine.status().theme, 'idv7lol-night-minimal');
    s.settings.set('clusterTheme', 'g12-chicane');
    s.run();
    assert.equal(s.core.current().key, 'idv7lol-night-minimal');
    assert.equal(s.core.engine.shown, true);
    assert.equal(s.core.engine.status().theme, 'idv7lol-night-minimal');
    assert.ok(s.lines.some(line => /^warn theme load failed/.test(line)));
    // and an app started with such a theme chosen starts with the one that is there
    const again = setup(t, { clusterTheme: 'g12-chicane' });
    assert.equal(again.core.current().key, 'idv7lol-night-minimal');
    // so does one started with a theme the app no longer brings (0.1.1's Red Team, chosen then)
    const after = setup(t, { clusterTheme: 'g12-red-team' });
    assert.equal(after.core.current().key, 'idv7lol-night-minimal');
});

test('a package is measured against the idv7lol this app is made from, not against its own version', async t => {
    const s = setup(t);
    assert.equal((await send(s.core, fakes.themePackage({ id: 'fits', minAppVersion: '0.2.34' }))).key, 'usb:fits');
    await assert.rejects(send(s.core, fakes.themePackage({ id: 'newer', minAppVersion: '0.3.0' })), /needs idv7lol 0\.3\.0 or newer/);
    assert.equal(s.core.library.list().length, 1);
});

test('what is not a theme this app can draw is refused with the reason, and nothing is kept', async t => {
    const s = setup(t);
    await assert.rejects(send(s.core, Buffer.from('not a package at all, just text')), /not a theme package \(not gzip\)/);
    await assert.rejects(send(s.core, fakes.themePackage({ change: pkg => { pkg.idv7pkg = 9; } })), /unknown package format/);
    await assert.rejects(send(s.core, fakes.themePackage({ change: pkg => { pkg.theme.pieces[0].shader = 'made-up'; } })), /unknown shader/);
    await assert.rejects(send(s.core, fakes.themePackage({ change: pkg => { pkg.theme.id = '../../etc'; } })), /bad theme id/);
    await assert.rejects(send(s.core, fakes.themePackage({ change: pkg => { pkg.theme.target.width = 800; } })), /not 1920x720/);
    assert.equal(s.core.library.list().length, 0);
    assert.equal(fs.existsSync(path.join(s.dir, 'themes')) ? fs.readdirSync(path.join(s.dir, 'themes')).length : 0, 0);
});

test('a file larger than a theme may be is not taken', t => {
    const s = setup(t);
    assert.throws(() => s.core.themePage.handlers.receive('big.idv7pkg', 32 * 1024 * 1024 + 1), /file too large/);
});

test('a receiver that was told to stop keeps nothing', async t => {
    const s = setup(t);
    const receiver = s.core.themePage.handlers.receive('theme.idv7pkg', 100);
    receiver.write(Buffer.alloc(50));
    receiver.abort();
    await assert.rejects(receiver.end(), /nothing was kept/);
    assert.equal(s.core.library.list().length, 0);
});

test('while the car moves the theme page takes no change', async t => {
    const s = setup(t);
    await send(s.core, fakes.themePackage({ id: 'parked' }));
    const handlers = s.core.themePage.handlers;
    assert.equal(handlers.allowed(), '');
    s.vehicle.store.set('vehicle.speed', 20);
    assert.match(handlers.allowed(), /car is moving/);
    assert.match(handlers.choose('usb:parked'), /car is moving/);
    assert.match(handlers.remove('usb:parked'), /car is moving/);
    assert.equal(s.core.current().key, 'idv7lol-night-minimal');
    assert.equal(s.core.library.list().length, 1);
    s.vehicle.store.set('vehicle.speed', 0);
    assert.equal(handlers.allowed(), '');
});

test('the theme page is off until it is switched on, and a whole theme goes through it over HTTP', async t => {
    const s = setup(t);
    const page = s.core.themePage;
    assert.equal(page.running, false);
    await s.core.togglePage();
    assert.equal(page.running, true);
    const paired = await ask(page, 'POST', '/api/pair', { body: { code: page.code } });
    assert.equal(paired.status, 200);
    const bytes = fakes.themePackage({ id: 'over-http', name: 'Over HTTP' });
    const sent = await ask(page, 'POST', '/api/theme', {
        token: paired.json.token, body: bytes,
        headers: { 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent('over http.idv7pkg') }
    });
    assert.equal(sent.status, 200);
    assert.deepEqual(sent.json.installed, { key: 'usb:over-http', name: 'Over HTTP' });
    assert.equal(sent.json.state.themes.length, 4, 'the three that come with the app and the one sent');
    const refused = await ask(page, 'POST', '/api/theme', {
        token: paired.json.token, body: Buffer.from('nothing like a theme'),
        headers: { 'content-type': 'application/octet-stream', 'x-file-name': 'bad.idv7pkg' }
    });
    assert.equal(refused.status, 422);
    assert.match(refused.json.error, /The car did not take this theme: not a theme package/);
    const chosen = await ask(page, 'POST', '/api/choose', { token: paired.json.token, body: { key: 'usb:over-http' } });
    assert.equal(chosen.status, 200);
    assert.equal(s.core.current().key, 'usb:over-http');
    await s.core.togglePage();
    assert.equal(page.running, false);
});

test('the page hears of what changes', async t => {
    const s = setup(t);
    const heard = [];
    s.core.onChange(what => heard.push(what));
    await send(s.core, fakes.themePackage({ id: 'heard' }));
    s.settings.set('showIn', 'any');
    await s.core.togglePage();
    await s.core.togglePage();
    assert.ok(heard.includes('themes'));
    assert.ok(heard.includes('settings'));
    assert.ok(heard.includes('page'));
});

/* ---------- themes online: a library on stand-ins, its catalog signed with a key made here ---------- */
const LEASE = { dns: ['10.0.0.1'], interface: 'wlan0' };

// A core with one signed library and what a test adds to it. files(src, key) gives what the library serves.
function onlineSetup(t, files, overrides) {
    const key = fakes.signer();
    const src = Object.assign(sources.librarySource(), { keys: [key.publicKey] });
    const web = fakes.network(files ? files(src, key) : {});
    const state = { lease: LEASE };
    const s = setup(t, Object.assign({ online: 'on' }, overrides || {}), {
        get: web.get, lease: () => state.lease, sources: added => [src].concat(added.map(repo => sources.githubSource(repo)))
    });
    const settle = () => fakes.until(() => !s.core.online.busy && web.open === 0, 'the library to be done');
    return Object.assign(s, { src: src, key: key, web: web, state: state, settle: settle });
}
const oneTheme = (id, name) => (src, key) => {
    const bytes = fakes.themePackage({ id: id, name: name });
    const files = {};
    files[src.base + 'catalog.json'] = fakes.catalogFile([fakes.catalogItem(bytes, { id: id, name: name })], { sign: key.sign });
    files[src.base + 'themes/' + id + '.idv7pkg'] = bytes;
    return files;
};

test('online themes are off until the driver switches them on: nothing is asked', async t => {
    const s = onlineSetup(t, oneTheme('wanted', 'Wanted'), { online: 'off' });
    assert.equal(s.settings.item('online').default, 'off');
    assert.equal(s.core.onlineOn(), false);
    assert.equal(s.core.online.look(true), false);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(s.web.asked, []);
    assert.deepEqual(s.core.online.entries(), []);
    s.settings.set('online', 'on');
    assert.equal(s.core.online.look(true), true);
    await s.settle();
    assert.deepEqual(s.core.online.entries().map(e => e.item.name), ['Wanted']);
    assert.match(s.web.asked[0].userAgent, /^My-Cluster\/0\.1\.0 \(from idv7lol 0\.2\.34\)$/, 'it does not call itself idv7lol');
});

test('a theme from a library is installed, stands with the themes in the car, goes on show and can be removed', async t => {
    const s = onlineSetup(t, oneTheme('wanted', 'Wanted'));
    const heard = [];
    s.core.onChange(what => heard.push(what));
    s.core.online.look(true);
    await s.settle();
    assert.equal(s.core.themeKeys().indexOf('usb:wanted'), -1, 'on offer, not in the car');
    const entry = s.core.online.entries()[0];
    const meta = await new Promise((resolve, reject) => s.core.online.install(entry, (err, m) => (err ? reject(err) : resolve(m))));
    assert.equal(meta.key, 'usb:wanted');
    assert.ok(s.core.themeKeys().indexOf('usb:wanted') >= 0);
    assert.ok(heard.includes('themes') && heard.includes('online'));
    assert.deepEqual(s.core.online.entries(), []);
    assert.equal(JSON.parse(fs.readFileSync(path.join(s.dir, 'themes', 'wanted', 'meta.json'), 'utf8')).source, 'library');
    // the theme page lists it with the others
    assert.deepEqual(s.core.themePage.handlers.state().themes.filter(x => x.uploaded), [{ key: 'usb:wanted', name: 'Wanted', uploaded: true, current: false }]);
    // on show
    s.core.chooseTheme('usb:wanted');
    assert.equal(s.core.current().key, 'usb:wanted');
    s.core.chooseTheme('usb:not-there');
    assert.equal(s.core.current().key, 'usb:wanted', 'a key that is not in the car changes nothing');
    // Settings > Theme on show > Remove it from the car: it goes, the setting goes back to Keep
    s.settings.set('themeRemove', 'remove');
    assert.equal(s.settings.get('themeRemove'), 'keep');
    assert.equal(s.core.current().key, 'idv7lol-night-minimal');
    assert.equal(fs.existsSync(path.join(s.dir, 'themes', 'wanted')), false);
    // and it is on offer again
    assert.deepEqual(s.core.online.entries().map(e => e.key), ['library/wanted']);
});

test('a theme that comes with the app is not removed by the setting', t => {
    const s = setup(t);
    s.settings.set('themeRemove', 'remove');
    assert.equal(s.settings.get('themeRemove'), 'keep');
    assert.match(s.core.note(), /comes with the app/);
    assert.equal(s.core.current().key, 'idv7lol-night-minimal');
});

test('a newer copy of the theme on show is drawn as soon as it is installed', async t => {
    const s = onlineSetup(t, oneTheme('wanted', 'Wanted'), { show: 'on' });
    s.mode('COMFORT');
    s.core.online.look(true);
    await s.settle();
    await new Promise(resolve => s.core.online.install(s.core.online.entries()[0], resolve));
    s.core.chooseTheme('usb:wanted');
    s.run();
    assert.equal(s.core.current().theme.name, 'Wanted');
    // the library now lists another file under that id
    const next = fakes.themePackage({ id: 'wanted', name: 'Wanted Two' });
    s.web.files[s.src.base + 'catalog.json'] = fakes.catalogFile([fakes.catalogItem(next, { id: 'wanted', name: 'Wanted Two' })], { sign: s.key.sign, seq: 2 });
    s.web.files[s.src.base + 'themes/wanted.idv7pkg'] = next;
    s.core.online.stores.forEach(st => { st.loadedAt = 0; });
    s.core.online.look(true);
    await s.settle();
    const update = s.core.online.entries()[0];
    assert.equal(update.status, 'update');
    await new Promise(resolve => s.core.online.install(update, resolve));
    assert.equal(s.core.current().key, 'usb:wanted');
    assert.equal(s.core.current().theme.name, 'Wanted Two');
    s.run();
    assert.equal(s.core.engine.shown, true);
});

test('online themes switched off, or a car that moves off, ends a download; nothing is kept', async t => {
    const s = onlineSetup(t, oneTheme('slow', 'Slow'));
    s.core.online.look(true);
    await s.settle();
    for (const stop of [() => s.settings.set('online', 'off'), () => { s.vehicle.store.set('vehicle.speed', 20); s.core.online.tick(); }]) {
        s.settings.set('online', 'on');
        s.vehicle.store.set('vehicle.speed', 0);
        s.web.hold = [];
        const done = new Promise(resolve => s.core.online.install(s.core.online.entries()[0], err => resolve(err)));
        assert.equal(s.core.online.busy, true);
        stop();
        assert.ok(await done, 'not installed');
        s.web.hold = null;
        assert.equal(s.core.library.list().length, 0);
    }
    assert.equal(s.web.aborted, 2);
    // while it moves nothing is asked either
    assert.equal(s.core.online.look(true), false);
    assert.match(s.core.online.blocked(), /only while the car is parked/);
});

test('without the uplink there is no internet for the app, and it says what is needed', async t => {
    const s = onlineSetup(t, oneTheme('wanted', 'Wanted'));
    s.state.lease = null;
    assert.equal(s.core.online.look(true), false);
    assert.match(s.core.online.blocked(), /No internet\. The app needs mgu-uplink/);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(s.web.asked, []);
    // a core that is given no stand-in reads the lease the uplink leaves in the data folder: none here
    const plain = setup(t, { online: 'on' }, { lease: undefined });
    assert.equal(plain.core.online.look(true), false);
    assert.match(plain.core.online.blocked(), /No internet/);
});

test('the app no longer looks for themes on a USB stick', t => {
    const source = fs.readFileSync(path.join(fakes.APP, 'core.js'), 'utf8');
    assert.doesNotMatch(source, /UsbWatcher|usbRoots/);
    assert.doesNotMatch(fs.readFileSync(path.join(fakes.APP, 'main.js'), 'utf8'), /UsbWatcher|usb\.status|usb\.scan/);
    // a core that is handed the old option ignores it: no folder is read
    const s = setup(t, {}, { usbRoots: [path.join(__dirname, 'no-such-folder')] });
    assert.equal(s.core.usb, undefined);
    assert.equal(s.settings.item('usbRemove'), undefined, 'the setting is named for what it does now');
    assert.equal(s.settings.item('themeRemove').default, 'keep');
});
