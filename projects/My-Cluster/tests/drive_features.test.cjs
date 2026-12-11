'use strict';
// My Cluster 0.2.2: a theme or Off for each driving mode, the options inside a theme (readout
// slots), and the Check Control pop-ups' area kept free. On stand-ins; nothing reaches a car.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { tempDir, removeDir } = require('./helpers.cjs');
const fakes = require('./fakes.cjs');
const { makeCore } = require(path.join(fakes.APP, 'core'));
const driveThemes = require(path.join(fakes.APP, 'drive_themes'));
const options = require(path.join(fakes.APP, 'options'));
const checkControl = require(path.join(fakes.APP, 'check_control'));
const { readPackage } = require(path.join(fakes.APP, 'usb_themes'));
const SHADERS = require(path.join(fakes.APP, 'shaders'));

const noNetwork = () => { throw new Error('a test reached for the network'); };

function setup(t, overrides) {
    const dir = tempDir('drive');
    const lines = [];
    const settings = fakes.settings(overrides);
    const vehicle = fakes.vehicle();
    const client = fakes.client();
    const cuts = [];
    client.cutout = (target, r, id) => cuts.push({ target: target, r: r, id: id });
    client.cuts = true;
    let opts = null;
    let now = 1000000;
    const core = makeCore(
        { settings: settings, log: fakes.logTo(lines), spec: { version: '0.2.2' }, dataDir: dir, signals: {} },
        { startVehicle: (_ctx, o) => { opts = o; return vehicle; }, client: client, carOffset: () => null, get: noNetwork,
          lease: () => null, settleMs: 0, now: () => now, pageOptions: { port: 0, addresses: () => ['127.0.0.1'] } }
    );
    t.after(() => { core.stop(); removeDir(dir); });
    // a second of frames, with the 250 ms follow of the core run by hand
    const run = (seconds) => {
        for (let s = 0; s < (seconds || 1); s++) {
            for (let i = 0; i < 60; i++) {
                now += 1000 / 60;
                vehicle.store.set('engine.rpm', 900, now);
                if (i % 15 === 0) { core.followChoice(); core.followCheckControl(); }
                core.engine.tick();
            }
        }
    };
    const mode = value => vehicle.store.set('drive.mode', value, now);
    return { core, settings, vehicle, client, cuts, lines, run, mode, cc: v => opts.onCheckControl(v), dir };
}

// Hand a file to the theme page's receiver the way the page does.
async function send(core, bytes) {
    const r = core.themePage.handlers.receive('theme.idv7pkg', bytes.length);
    r.write(bytes);
    return r.end();
}

/* ---------- drive_themes.js ---------- */

test('each mode starts from "Show in": Comfort only, Comfort and Adaptive, or every mode', () => {
    const s = fakes.settings();
    assert.deepEqual(driveThemes.MODES.map(m => driveThemes.choiceOf(s, m[0])), ['theme', 'off', 'off', 'off', 'off', 'off']);
    s.set('showIn', 'comfort-adaptive');
    assert.equal(driveThemes.choiceOf(s, 'ADAPTIVE'), 'theme');
    assert.equal(driveThemes.choiceOf(s, 'SPORT'), 'off');
    s.set('showIn', 'any');
    assert.ok(driveThemes.MODES.every(m => driveThemes.choiceOf(s, m[0]) === 'theme'));
});

test('a mode keeps its own choice: Off, the Theme setting\'s theme or a theme of its own', () => {
    const s = fakes.settings();
    assert.equal(driveThemes.setChoice(s, 'ADAPTIVE', 'usb:mine'), true);
    assert.equal(driveThemes.setChoice(s, 'ADAPTIVE', 'usb:mine'), false, 'the same again is no change');
    assert.equal(driveThemes.setChoice(s, 'WARP', 'theme'), false, 'not a mode');
    driveThemes.setChoice(s, 'COMFORT', 'off');
    const known = k => k === 'usb:mine' || k === 'base';
    assert.deepEqual(driveThemes.choose(s, 'ADAPTIVE', 'base', known), { ok: true, key: 'usb:mine', mode: 'ADAPTIVE', why: '', from: 'mode' });
    const off = driveThemes.choose(s, 'COMFORT', 'base', known);
    assert.deepEqual([off.ok, off.why, off.key], [false, 'mode', 'base'], 'Off keeps the Theme setting\'s theme ready');
    // a theme of its own that is not in the car any more: the Theme setting's
    assert.equal(driveThemes.choose(s, 'ADAPTIVE', 'base', k => k === 'base').key, 'base');
    // no mode named: off, unless every mode shows a theme
    assert.equal(driveThemes.choose(s, '', 'base', known).why, 'unknown');
    driveThemes.MODES.forEach(m => driveThemes.setChoice(s, m[0], 'theme'));
    assert.equal(driveThemes.choose(s, '', 'base', known).ok, true);
});

test('the mode the theme follows waits while a layout is on the cluster, and not when none is', () => {
    const f = new driveThemes.ModeFilter({ holdMs: 6000, gapMs: 20000 });
    assert.equal(f.update('COMFORT', true, 0), 'COMFORT', 'the first mode counts at once');
    assert.equal(f.update('ADAPTIVE', true, 1000), 'COMFORT');
    assert.equal(f.waiting(1000).mode, 'ADAPTIVE');
    assert.equal(f.update('ADAPTIVE', true, 6999), 'COMFORT');
    assert.equal(f.update('ADAPTIVE', true, 7000), 'ADAPTIVE', 'after holding 6 s');
    assert.equal(f.update('COMFORT', true, 14000), 'ADAPTIVE');
    assert.equal(f.update('COMFORT', true, 26999), 'ADAPTIVE', 'and no sooner than 20 s after the last change');
    assert.equal(f.update('COMFORT', true, 27000), 'COMFORT');
    // nothing on the cluster: at once
    assert.equal(f.update('SPORT', false, 27100), 'SPORT');
    assert.equal(f.update('', true, 27200), 'SPORT', 'no mode keeps the last');
});

test('the list in Settings: a row per mode, Off, Same as Theme and every theme in the car', () => {
    const s = fakes.settings();
    const sheet = driveThemes.sheetSettings({ settings: s, themes: () => [['base', 'Base'], ['usb:mine', 'Mine']], changed() { this.n = (this.n || 0) + 1; } });
    assert.deepEqual(sheet.schema.map(r => r.label), ['In Comfort', 'In Adaptive', 'In Sport', 'In Sport Plus', 'In Eco Pro', 'In Track']);
    assert.deepEqual(sheet.schema[0].options.map(o => o[0]), ['off', 'theme', 'base', 'usb:mine']);
    assert.equal(sheet.display('ADAPTIVE'), 'Off (factory cluster)');
    sheet.set('ADAPTIVE', 'usb:mine');
    assert.equal(sheet.display('ADAPTIVE'), 'Mine');
    sheet.cycle('ADAPTIVE');
    assert.equal(sheet.get('ADAPTIVE'), 'off', 'round the list');
    assert.equal(driveThemes.summary(s, k => k), 'Comfort');
    driveThemes.setChoice(s, 'ADAPTIVE', 'usb:mine');
    assert.equal(driveThemes.summary(s, k => (k === 'usb:mine' ? 'Mine' : k)), 'Comfort, Adaptive (Mine)');
    driveThemes.setChoice(s, 'COMFORT', 'off');
    driveThemes.setChoice(s, 'ADAPTIVE', 'off');
    assert.equal(driveThemes.summary(s), 'Off in every mode');
});

/* ---------- in the app ---------- */

test('Off for a mode takes the layout down at once; back in a mode with a theme it is up again', t => {
    const s = setup(t, { show: 'on' });
    s.mode('COMFORT');
    s.run();
    assert.equal(s.core.engine.shown, true);
    s.mode('SPORT');
    s.core.engine.tick();
    assert.equal(s.core.modeNow().ok, false);
    s.run();
    assert.equal(s.core.engine.shown, false, 'down within the second, no waiting');
    s.mode('COMFORT');
    s.run();
    assert.equal(s.core.engine.shown, true);
});

test('Adaptive with a theme of its own: the layout stays up and changes theme once the mode has held', async t => {
    const s = setup(t, { show: 'on' });
    const got = await send(s.core, fakes.themePackage({ id: 'adaptive-one', name: 'Adaptive One' }));
    driveThemes.setChoice(s.settings, 'ADAPTIVE', got.key);
    s.mode('COMFORT');
    s.run();
    assert.equal(s.core.current().key, 'idv7lol-night-minimal');
    s.mode('ADAPTIVE');
    s.run(3);
    assert.equal(s.core.engine.shown, true, 'Adaptive shows a theme: the layout stays');
    assert.equal(s.core.current().key, 'idv7lol-night-minimal', 'the theme waits for the mode to hold');
    s.run(4);
    assert.equal(s.core.current().key, got.key, 'then Adaptive\'s own theme');
    assert.ok(s.lines.some(l => /theme: adaptive-one \(Adaptive mode\)/.test(l)));
    // Off for Adaptive, from the list: down at once
    driveThemes.setChoice(s.settings, 'ADAPTIVE', 'off');
    s.run();
    assert.equal(s.core.engine.shown, false);
});

test('a change of the Theme setting is not held, whatever the mode', t => {
    const s = setup(t, { show: 'on' });
    s.mode('COMFORT');
    s.run();
    s.settings.set('clusterTheme', 'idv7lol-night-minimal');
    assert.equal(s.core.pickedKey(), 'idv7lol-night-minimal');
    assert.match(s.core.modeSummary(), /^Comfort$/);
});

test('the Check Control pop-up\'s area: a cut-out while a new message is listed, closed after it', t => {
    const s = setup(t, { show: 'on' });
    s.mode('COMFORT');
    s.run();
    assert.equal(s.cuts.length, 0);
    s.cc({ numberCheckControlMessage1: 0, numberCheckControlMessage2: 65534, numberCheckControlMessage3: 65534 });
    s.run();
    assert.equal(s.cuts.length, 0, 'an empty list opens nothing');
    s.cc({ numberCheckControlMessage1: 62, numberCheckControlMessage2: 65534, numberCheckControlMessage3: 65534 });
    s.run();
    assert.deepEqual(s.cuts[0], { target: 'panel', r: checkControl.WINDOW, id: checkControl.CUTOUT_ID });
    assert.equal(s.core.checkControlOpen(), true);
    s.cc({ numberCheckControlMessage1: 0, numberCheckControlMessage2: 65534, numberCheckControlMessage3: 65534 });
    s.run();
    assert.deepEqual(s.cuts[1], { target: 'panel', r: null, id: checkControl.CUTOUT_ID });
    // switched off in Settings: no cut-out
    s.settings.set('checkControl', 'off');
    s.cc({ numberCheckControlMessage1: 63, numberCheckControlMessage2: 65534, numberCheckControlMessage3: 65534 });
    s.run();
    assert.equal(s.cuts.length, 2);
});

/* ---------- options inside a theme (readout slots) ---------- */

// A package whose theme offers one option: which reading the first arc shows (a readout slot).
function optionPackage() {
    return fakes.themePackage({
        id: 'with-options', name: 'With Options',
        change(pkg) {
            const base = pkg.theme.pieces.filter(p => p.key === 'revs:band')[0];
            const swapped = JSON.parse(JSON.stringify(base));
            swapped.statics.u_geo = [300, 12, 12, 296];
            pkg.theme.options = [{ id: 'left-panel', label: 'First panel', kind: 'slot', default: 'revs',
                values: [{ id: 'revs', label: 'Revs' }, { id: 'boost', label: 'Boost', pieces: { 'revs:band': swapped } }] }];
        }
    });
}

test('a package\'s options are checked and kept; a bad one is left out and the theme shows as drawn', () => {
    const zlib = require('node:zlib');
    const bytes = optionPackage();
    const checked = readPackage(bytes, { appVersion: '0.2.34', shaders: SHADERS, fonts: ['sans'] }, zlib.gunzipSync(bytes));
    assert.equal(checked.theme.options.length, 1);
    assert.equal(checked.theme.options[0].values[1].pieces['revs:band'].statics.u_geo[1], 12);
    const bad = fakes.themePackage({ change(pkg) { pkg.theme.options = [{ id: 'x', label: 'X', default: 'a', values: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B', pieces: { 'no-such-piece': {} } }] }]; } });
    const kept = readPackage(bad, { appVersion: '0.2.34', shaders: SHADERS, fonts: ['sans'] }, zlib.gunzipSync(bad));
    assert.equal(kept.theme.options, undefined);
});

test('a choice inside the theme on show draws the layout again with the value\'s pieces', async t => {
    const s = setup(t, { show: 'on' });
    const got = await send(s.core, optionPackage());
    s.settings.set('clusterTheme', got.key);
    s.mode('COMFORT');
    s.run();
    assert.equal(s.core.current().key, got.key);
    assert.equal(s.core.optionSummary(), 'Revs');
    const sheet = s.core.optionSheet();
    assert.deepEqual(sheet.schema.map(r => r.label), ['First panel']);
    sheet.set('left-panel', 'boost');
    assert.equal(s.core.optionSummary(), 'Boost');
    assert.ok(s.lines.some(l => /^info theme options: \{"left-panel":"boost"\}/.test(l)));
    const shown = options.applyOptions(s.core.current().theme, options.choicesFor(s.settings, got.key, s.core.current().theme), []);
    assert.equal(shown.pieces.filter(p => p.key === 'revs:band')[0].statics.u_geo[1], 12);
    assert.equal(s.core.current().theme.pieces.filter(p => p.key === 'revs:band')[0].statics.u_geo[1], 8, 'the theme itself is not changed');
});
