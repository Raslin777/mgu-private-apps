'use strict';
// My Cluster 0.2.4: the Theme setting is the app's own row in Settings, with every theme in the
// car, and the kit no longer draws it (its drop-down had only the three themes that come with the
// app and put Night Minimal back at a start). On stand-ins; nothing reaches a car.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { tempDir, removeDir } = require('./helpers.cjs');
const fakes = require('./fakes.cjs');
const { makeCore } = require(path.join(fakes.APP, 'core'));
const themeList = require(path.join(fakes.APP, 'setting_theme'));

// The kit's sheet.js as the build put it beside the app (tools/build.py); without a build these
// tests that draw with it are skipped.
const KIT_SHEET = path.join(__dirname, '..', '.cache', 'idv7lol', 'dist', 'my_cluster', 'source', 'javascript', 'kit', 'sheet.js');
const kitSheet = fs.existsSync(KIT_SHEET) ? require(KIT_SHEET) : null;
const noBuild = kitSheet ? false : 'needs a build (python tools/build.py): the kit\'s sheet.js';

const noNetwork = () => { throw new Error('a test reached for the network'); };

// One app core on stand-ins in the data folder `dir`, started with `values` as its saved settings.
function start(t, dir, values) {
    const lines = [];
    const settings = fakes.settings(values);
    const vehicle = fakes.vehicle();
    let now = 1000000;
    const core = makeCore(
        { settings: settings, log: fakes.logTo(lines), spec: { version: '0.2.4' }, dataDir: dir, signals: {} },
        { startVehicle: () => vehicle, client: fakes.client(), carOffset: () => null, get: noNetwork, lease: () => null,
          settleMs: 0, now: () => now, pageOptions: { port: 0, addresses: () => ['127.0.0.1'] } }
    );
    t.after(() => core.stop());
    const run = () => {
        for (let i = 0; i < 60; i++) {
            now += 1000 / 60;
            vehicle.store.set('engine.rpm', 900, now);
            if (i % 15 === 0) core.followChoice();
            core.engine.tick();
        }
    };
    const mode = value => vehicle.store.set('drive.mode', value, now);
    return { core, settings, lines, run, mode };
}

async function send(core, bytes) {
    const r = core.themePage.handlers.receive('theme.idv7pkg', bytes.length);
    r.write(bytes);
    return r.end();
}

test('the Theme setting is kept by the app: the kit draws no drop-down and no row of its own for it', () => {
    const spec = JSON.parse(fs.readFileSync(path.join(fakes.APP, 'app.json'), 'utf8'));
    const theme = spec.settings.filter(s => s.key === 'clusterTheme')[0];
    assert.equal(theme.hidden, true);
    assert.equal(theme.default, 'idv7lol-night-minimal');
    // every other choice keeps its values in its own list, which the kit's drop-down has whole
    spec.settings.filter(s => s.type === 'choice' && !s.hidden).forEach(s => {
        assert.ok(s.options.some(o => o[0] === s.default), s.key);
    });
});

test('the list has every theme in the car, a sent one by its name, and a pick there is kept', async t => {
    const dir = tempDir('themelist');
    t.after(() => removeDir(dir));
    const a = start(t, dir, { show: 'on' });
    const got = await send(a.core, fakes.themePackage({ id: 'code-rain', name: 'Code Rain' }));
    const list = a.core.themeSheet();
    assert.equal(list.schema.length, 1);
    assert.equal(list.schema[0].key, 'clusterTheme');
    assert.deepEqual(list.schema[0].options, [
        ['idv7lol-night-minimal', 'Night Minimal'],
        ['g12-arrowhead-serif', 'Arrowhead Serif'],
        ['g12-chicane', 'Chicane'],
        [got.key, 'Code Rain']
    ]);
    assert.equal(list.display('clusterTheme'), 'Night Minimal');
    list.set('clusterTheme', got.key, 'user');
    assert.equal(a.settings.get('clusterTheme'), 'usb:code-rain');
    assert.equal(list.get('clusterTheme'), 'usb:code-rain');
    assert.equal(list.display('clusterTheme'), 'Code Rain');
    assert.equal(a.core.current().key, 'usb:code-rain');
    // a theme that is not in the car is not taken
    list.set('clusterTheme', 'usb:gone', 'user');
    assert.equal(a.settings.get('clusterTheme'), 'usb:code-rain');
    // the change and what it changed from go to the log
    assert.ok(a.lines.some(l => l === 'info theme setting: idv7lol-night-minimal -> usb:code-rain'), a.lines.join('\n'));

    // the app started again on the same data folder and settings: the same theme, from the start
    const b = start(t, dir, Object.assign({}, a.settings.values));
    assert.equal(b.core.current().key, 'usb:code-rain');
    assert.ok(b.lines.some(l => l === 'info theme at start: usb:code-rain'));
    b.mode('COMFORT');
    b.run();
    assert.equal(b.core.engine.shown, true);
    assert.equal(b.core.engine.status().theme, 'code-rain');
    assert.equal(b.core.themeSheet().display('clusterTheme'), 'Code Rain');
});

test('stepping the list goes round every theme in the car', async t => {
    const dir = tempDir('themelist');
    t.after(() => removeDir(dir));
    const a = start(t, dir);
    await send(a.core, fakes.themePackage({ id: 'one', name: 'One' }));
    const list = a.core.themeSheet();
    const seen = [];
    for (let i = 0; i < 5; i++) { list.cycle('clusterTheme', 'user'); seen.push(a.settings.get('clusterTheme')); }
    assert.deepEqual(seen, ['g12-arrowhead-serif', 'g12-chicane', 'usb:one', 'idv7lol-night-minimal', 'g12-arrowhead-serif']);
});

test('in Settings the row opens straight on the themes; a pick or Back takes it away again', { skip: noBuild }, async t => {
    const dir = tempDir('themelist');
    t.after(() => removeDir(dir));
    const a = start(t, dir);
    await send(a.core, fakes.themePackage({ id: 'code-rain', name: 'Code Rain' }));
    a.core.chooseTheme('usb:code-rain');
    const sh = themeList.sheetOf(kitSheet, a.core.themeSheet());
    // the themes, the one picked on and in focus: not the first one of the list
    assert.deepEqual(sh.rows().map(r => [r.label, r.on]), [
        ['Night Minimal', false], ['Arrowhead Serif', false], ['Chicane', false], ['Code Rain', true]
    ]);
    assert.equal(sh.sub, 3);
    // Back (or the controller pushed up to it and pressed): Settings again, nothing changed
    assert.equal(sh.back(), 'close');
    sh.move(-10);
    assert.equal(await sh.press(), 'close');
    assert.equal(a.settings.get('clusterTheme'), 'usb:code-rain');
    // a theme picked with the controller: taken, and Settings again
    const again = themeList.sheetOf(kitSheet, a.core.themeSheet());
    again.move(-1);
    assert.equal(again.press(), 'close');
    assert.equal(a.settings.get('clusterTheme'), 'g12-chicane');
});

test('the kit\'s own Settings list has no Theme row any more', { skip: noBuild }, () => {
    const spec = JSON.parse(fs.readFileSync(path.join(fakes.APP, 'app.json'), 'utf8'));
    const s = fakes.settings({ clusterTheme: 'usb:code-rain' });
    // the parts of the kit's settings (kit/mgu.js Settings) its list reads
    const kitLike = {
        schema: spec.settings,
        get: s.get,
        set: s.set,
        shown: item => !item.hidden && (!item.when || Object.keys(item.when).every(k => [].concat(item.when[k]).indexOf(s.get(k)) >= 0)),
        display: key => String(s.get(key))
    };
    const labels = kitSheet.listSheet(kitLike, null, {}).rows().map(r => r.label);
    assert.ok(labels.indexOf('Show on the cluster') >= 0, labels.join(', '));
    assert.equal(labels.indexOf('Theme'), -1);
});
