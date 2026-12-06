'use strict';
// The app's own page on the central display: what it says about the driving mode, and that the
// Themes and Theme page tabs draw what they are given. The canvas here only notes what is drawn.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const fakes = require('./fakes.cjs');
const page = require(path.join(fakes.APP, 'page'));

// A canvas that keeps the texts and counts the other calls.
function canvas() {
    const seen = { texts: [], calls: {}, targets: 0 };
    const cv = new Proxy({}, {
        get(target, name) {
            if (name === 'textWidth') return (text, size) => String(text).length * (size || 10) * 0.5;
            if (name === 'text') return function (text) { seen.texts.push(String(text)); return cv; };
            if (name === 'target') return function () { seen.targets++; return cv; };
            if (typeof name === 'symbol') return undefined;
            return function () { seen.calls[name] = (seen.calls[name] || 0) + 1; return cv; };
        }
    });
    return { cv: cv, seen: seen };
}
// The kit's colours for a page: any colour asked for is one grey.
const colours = new Proxy({}, { get: (target, name) => (name === 'name' ? 'test' : '#808080') });
const mode = (ok, why, name) => ({ ok: ok, why: why, name: name, where: 'Comfort only' });
const up = { showing: true, connected: true, failed: false, shown: true, hold: null, demo: false, theme: 'Night Minimal', palette: 'night' };

test('the tabs: the theme page where the store was', () => {
    assert.deepEqual(page.MODERN_TABS, ['Themes', 'Theme page', 'Data', 'Status', 'Signals', 'Renderer', 'About']);
    assert.ok(page.MODERN_TABS.indexOf('Store') < 0);
});

test('the status says why the layout is hidden in another driving mode', () => {
    const sport = page.stateOf(Object.assign({}, up, { shown: false, mode: mode(false, 'mode', 'Sport') }));
    assert.equal(sport.label, 'Hidden: the car is in Sport');
    assert.equal(sport.tone, 'wait');
    assert.match(sport.detail, /factory cluster shows/);
    assert.match(sport.detail, /Show in: Comfort only/);
    const unknown = page.stateOf(Object.assign({}, up, { shown: false, mode: mode(false, 'unknown', '') }));
    assert.equal(unknown.label, 'Hidden: no driving mode yet');
    assert.match(unknown.detail, /has not named its driving mode/);
});

test('on the cluster it names the mode, and the older states keep their order', () => {
    const on = page.stateOf(Object.assign({}, up, { mode: mode(true, '', 'Comfort') }));
    assert.equal(on.label, 'On the cluster');
    assert.match(on.detail, /the car is in Comfort$/);
    // Show off comes before everything; a renderer that is not there before the mode
    assert.equal(page.stateOf(Object.assign({}, up, { showing: false, mode: mode(false, 'mode', 'Sport') })).label, 'Off');
    assert.equal(page.stateOf(Object.assign({}, up, { connected: false, mode: mode(false, 'mode', 'Sport') })).label, 'Renderer not connected');
    assert.equal(page.stateOf(Object.assign({}, up, { failed: true, mode: mode(true, '', 'Comfort') })).label, 'Layout failed');
    assert.equal(page.stateOf(Object.assign({}, up, { shown: false, mode: mode(true, '', 'Comfort') })).label, 'Waiting for car data');
});

test('the status says when the layout is held down after flashing, and for how long', () => {
    const held = page.stateOf(Object.assign({}, up, { shown: false, held: 250000, mode: mode(true, '', 'Sport') }));
    assert.equal(held.label, 'Held off after flashing');
    assert.equal(held.tone, 'bad');
    assert.match(held.detail, /Tried again in 5 min, or when the driving mode changes/);
    assert.match(page.stateOf(Object.assign({}, up, { shown: false, held: 1, mode: mode(true, '', 'Sport') })).detail, /in 1 min/);
    // it flashed again at the second try: down until the driving mode changes
    const open = page.stateOf(Object.assign({}, up, { shown: false, held: -1, mode: mode(true, '', 'Sport') }));
    assert.equal(open.label, 'Held off after flashing');
    assert.match(open.detail, /stays down in this driving mode \(Sport\)/);
    assert.match(open.detail, /Tried again when the driving mode changes, or with Show or another theme/);
    assert.doesNotMatch(open.detail, /min/);
    // a mode that hides the layout is the reason told first; no hold, no such line
    assert.equal(page.stateOf(Object.assign({}, up, { shown: false, held: 250000, mode: mode(false, 'mode', 'Sport') })).label, 'Hidden: the car is in Sport');
    assert.equal(page.stateOf(Object.assign({}, up, { held: 0, mode: mode(true, '', 'Comfort') })).label, 'On the cluster');
});

test('the Theme page tab, off: how to switch it on and what it is for', () => {
    const { cv, seen } = canvas();
    page.uploadPage(cv, colours, { format: page.ascii, on: false, qr: null, address: '', code: '', paired: false,
        lines: ['The theme page is off', 'Press Theme page to switch it on.'], note: '', bad: false, hint: '' });
    assert.ok(seen.texts.indexOf('The theme page is off') >= 0);
    assert.ok(seen.texts.indexOf('Press Theme page to switch it on.') >= 0);
});

test('the Theme page tab, on: the code as a picture, the address, the pairing code and who is connected', () => {
    const modules = [[true, false, true], [false, true, false], [true, true, true]];
    const qr = { size: 3, get: (x, y) => modules[y][x], modules: modules };
    const model = { format: page.ascii, on: true, qr: qr, address: 'http://172.16.222.1:8379/', code: '482915', paired: false, lines: null, note: 'A note', bad: false, hint: 'A hint' };
    const waiting = canvas();
    page.uploadPage(waiting.cv, colours, model);
    assert.ok(waiting.seen.texts.indexOf('http://172.16.222.1:8379/') >= 0);
    assert.ok(waiting.seen.texts.indexOf('482915') >= 0);
    assert.ok(waiting.seen.texts.indexOf('Waiting for a device') >= 0);
    assert.ok(waiting.seen.texts.indexOf('A note') >= 0);
    assert.ok((waiting.seen.calls.fillRect || 0) >= 6, 'the dark squares of the code are drawn');
    const paired = canvas();
    page.uploadPage(paired.cv, colours, Object.assign({}, model, { paired: true }));
    assert.ok(paired.seen.texts.indexOf('A device is connected') >= 0);
    // without an address there is no code to draw, and the page says so
    const none = canvas();
    page.uploadPage(none.cv, colours, Object.assign({}, model, { qr: null, address: 'No network address yet' }));
    assert.ok(none.seen.texts.indexOf('No network address yet') >= 0);
});

test('the Themes tab shows the theme, its state and the line of settings', () => {
    const theme = require(path.join(fakes.APP, 'theme_idv7lol_night_minimal'));
    const { cv, seen } = canvas();
    page.themesPage(cv, colours, {
        format: page.ascii, themes: [null, { theme: theme, palette: theme.paletteSelection.default }, null],
        state: page.stateOf(Object.assign({}, up, { mode: mode(true, '', 'Comfort') })), layers: 17, paletteName: 'Auto (night)',
        note: '', line: 'Comfort only   ·   Bottom strip: the car\'s own (no black boxes)   ·   Theme page: off', count: 1, at: 1, dx: 0, go: () => {}
    });
    assert.ok(seen.texts.indexOf('Night Minimal') >= 0);
    assert.ok(seen.texts.indexOf('On the cluster') >= 0);
    assert.ok(seen.texts.some(text => /^Comfort only/.test(text)), 'the settings line');
});
