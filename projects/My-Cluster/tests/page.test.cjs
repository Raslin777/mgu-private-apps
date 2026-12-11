'use strict';
// The app's own page on the central display: what it says about the driving mode, and that the
// Themes and Theme page tabs draw what they are given. The canvas here only notes what is drawn.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const fakes = require('./fakes.cjs');
const page = require(path.join(fakes.APP, 'page'));

// A canvas that keeps the texts and counts the other calls. `own`: the kit runs the screen, so
// what the page marks as a place to press is drawn as a button (seen.keys: what can be pressed).
function canvas(own) {
    const seen = { texts: [], calls: {}, targets: 0, keys: {} };
    const cv = new Proxy({}, {
        get(target, name) {
            if (name === 'own') return !!own;
            if (name === 'textWidth') return (text, size) => String(text).length * (size || 10) * 0.5;
            if (name === 'text') return function (text) { seen.texts.push(String(text)); return cv; };
            if (name === 'target') return function (x, y, w, h, run, key) { seen.targets++; seen.keys[key] = run; return cv; };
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

test('the tabs: the libraries beside the themes, the theme page after them', () => {
    assert.deepEqual(page.MODERN_TABS, ['Themes', 'Libraries', 'Theme page', 'Data', 'Status', 'Signals', 'Renderer', 'About']);
    assert.ok(page.MODERN_TABS.indexOf('Store') < 0);
});

test('the status says why the layout is hidden in another driving mode', () => {
    const sport = page.stateOf(Object.assign({}, up, { shown: false, mode: mode(false, 'mode', 'Sport') }));
    assert.equal(sport.label, 'Off in Sport');
    assert.equal(sport.tone, 'wait');
    assert.match(sport.detail, /factory cluster shows/);
    assert.match(sport.detail, /Off is chosen for Sport/);
    assert.match(sport.detail, /Theme per mode: Comfort only/);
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
    assert.equal(page.stateOf(Object.assign({}, up, { shown: false, held: 250000, mode: mode(false, 'mode', 'Sport') })).label, 'Off in Sport');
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

// The Themes tab's model for a theme in the middle, with what a test adds.
function themesModel(more) {
    const theme = require(path.join(fakes.APP, 'theme_idv7lol_night_minimal'));
    const it = { theme: theme, palette: theme.paletteSelection.default };
    return Object.assign({
        format: page.ascii, themes: [it, it, it], state: page.stateOf(Object.assign({}, up, { mode: mode(true, '', 'Comfort') })), layers: 17,
        paletteName: 'Auto (night)', note: '', line: 'Comfort only', count: 5, at: 4, dx: 0, go: () => {}
    }, more || {});
}

test('a theme on offer online says where it is from and that it is not in the car, not what the cluster shows', () => {
    const { cv, seen } = canvas();
    page.themesPage(cv, colours, themesModel({
        offer: { source: 'My Cluster library', unchecked: false, author: 'Someone', version: '1.2.0', size: 48 * 1024, status: '', progress: null, bad: false }
    }));
    assert.ok(seen.texts.indexOf('Not in the car') >= 0);
    assert.ok(seen.texts.indexOf('On the cluster') < 0, 'the state of the cluster is not that of this theme');
    assert.ok(seen.texts.indexOf('From My Cluster library') >= 0);
    assert.ok(seen.texts.some(text => /^by Someone {2}· {2}Version 1\.2\.0 {2}· {2}17 layers {2}· {2}48 KB {2}· {2}4 of 5$/.test(text)), seen.texts.join(' | '));
    assert.ok(!seen.texts.some(text => /^Comfort only/.test(text)), 'the settings line gives way to where it is from');
});

test('a theme from a library the driver added says that nobody checked it; an update and a clash are named', () => {
    const added = canvas();
    page.themesPage(added.cv, colours, themesModel({ offer: { source: 'someone/their-themes', unchecked: true, author: '', version: '', size: 100, status: 'update', progress: 0.5, bad: false } }));
    assert.ok(added.seen.texts.indexOf('From someone/their-themes  ·  a library you added: nobody checked it') >= 0, added.seen.texts.join(' | '));
    assert.ok(added.seen.texts.indexOf('Update on offer') >= 0);
    assert.ok(added.seen.texts.indexOf('50 %') >= 0, 'how far the download is');
    assert.deepEqual(page.offerWords('other'), ['Would replace one in the car', 'wait']);
    assert.deepEqual(page.offerWords(''), ['Not in the car', 'off']);
});

test('the two buttons of the Themes tab are drawn only where the kit runs the screen, and can be pressed there', () => {
    const pressed = [];
    const model = themesModel({ jump: { label: 'idv7lol.com (3)', run: () => pressed.push('jump') }, act: { label: 'Install', run: () => pressed.push('act'), primary: true } });
    const elsewhere = canvas(false);
    page.themesPage(elsewhere.cv, colours, model);
    assert.ok(elsewhere.seen.texts.indexOf('Install') < 0, 'the bar of the car has the button there');
    assert.deepEqual(Object.keys(elsewhere.seen.keys).sort(), ['theme-next', 'theme-prev']);
    const own = canvas(true);
    page.themesPage(own.cv, colours, model);
    assert.ok(own.seen.texts.indexOf('Install') >= 0);
    assert.ok(own.seen.texts.indexOf('idv7lol.com (3)') >= 0);
    own.seen.keys['theme-jump']();
    own.seen.keys['theme-act']();
    assert.deepEqual(pressed, ['jump', 'act']);
    // a download under way: the button shows, and cannot be pressed twice
    const busy = canvas(true);
    page.themesPage(busy.cv, colours, themesModel({ act: { label: 'Installing...', run: () => pressed.push('again'), busy: true } }));
    assert.ok(busy.seen.texts.indexOf('Installing...') >= 0);
    assert.equal(busy.seen.keys['theme-act'], undefined);
    // while a finger drags the sketches there is nothing to press
    const dragged = canvas(true);
    page.themesPage(dragged.cv, colours, Object.assign({}, model, { dx: 120 }));
    assert.deepEqual(Object.keys(dragged.seen.keys), []);
    // a long list gets two more: ten back, ten ahead
    const far = [];
    const long = canvas(true);
    page.themesPage(long.cv, colours, Object.assign({}, model, { count: 82, skip: d => far.push(d) }));
    assert.ok(long.seen.texts.indexOf('10 back') >= 0 && long.seen.texts.indexOf('10 ahead') >= 0);
    long.seen.keys['theme-back']();
    long.seen.keys['theme-ahead']();
    assert.deepEqual(far, [-10, 10]);
    assert.equal(own.seen.keys['theme-back'], undefined, 'a short list has none');
    for (const r of [page.THEMES.back, page.THEMES.ahead]) {
        assert.equal(page.themeButtonAt(r.x + 5, r.y + 5), true);
        assert.ok(r.y >= page.TOP && r.y + r.h < page.THEMES.prev.y, 'over the sketch of the neighbour, not on it');
        assert.equal(page.themeAt(r.x + 5, r.y + 5), 0);
    }
    // and a finger on a button is not a swipe
    assert.equal(page.themeButtonAt(page.THEMES.act.x + 5, page.THEMES.act.y + 5), true);
    assert.equal(page.themeButtonAt(page.THEMES.jump.x + 5, page.THEMES.jump.y + 5), true);
    assert.equal(page.themeButtonAt(800, 200), false);
    assert.equal(page.themeAt(page.THEMES.act.x + 5, page.THEMES.act.y + 5), 0, 'not on the sketch of a neighbour');
});

const LIBS = [
    { id: 'library', name: 'My Cluster library', repo: 'owner/library', added: false, signed: true, loaded: true, count: 12, busy: false, error: '' },
    { id: 'gh:someone/their-themes', name: 'someone/their-themes', repo: 'someone/their-themes', added: true, signed: false, loaded: true, count: 1, busy: false, error: '' },
    { id: 'idv7lol', name: 'idv7lol.com', repo: '', added: false, signed: true, loaded: false, count: 0, busy: false, error: 'The catalog did not load: timed out' }
];
function librariesModel(more) {
    return Object.assign({ format: page.ascii, on: true, blocked: '', libraries: LIBS, qr: null, note: '', bad: false, typing: null, add: () => {}, remove: () => {}, armed: '' }, more || {});
}

test('the Libraries tab lists where themes come from, what each is and how it stands', () => {
    const { cv, seen } = canvas(true);
    page.librariesPage(cv, colours, librariesModel());
    assert.ok(seen.texts.indexOf('Where themes come from') >= 0);
    assert.ok(seen.texts.indexOf('My Cluster library') >= 0);
    assert.ok(seen.texts.indexOf('Its list is signed  ·  12 themes') >= 0, seen.texts.join(' | '));
    assert.ok(seen.texts.indexOf('You added it: nobody checked what it lists  ·  1 theme') >= 0);
    assert.ok(seen.texts.indexOf('Its list is signed  ·  The catalog did not load: timed out') >= 0);
    assert.ok(seen.texts.indexOf('Add a library') >= 0);
    assert.ok(seen.texts.indexOf('Online themes are on. Those not in the car yet show in the Themes tab, after the ones in the car.') >= 0);
    // only a library the driver added can be taken off
    assert.deepEqual(Object.keys(seen.keys).sort(), ['lib-add', 'lib-remove-gh:someone/their-themes']);
});

test('a library whose themes the car has already says so, since the Themes tab does not offer them again', () => {
    const libs = [
        Object.assign({}, LIBS[0], { count: 2, inCar: 2 }),
        Object.assign({}, LIBS[1], { count: 12, inCar: 3 }),
        Object.assign({}, LIBS[2], { loaded: true, error: '', count: 1, inCar: 1 }),
    ];
    const { cv, seen } = canvas(true);
    page.librariesPage(cv, colours, librariesModel({ libraries: libs }));
    assert.ok(seen.texts.indexOf('Its list is signed  ·  2 themes, both already in the car') >= 0, seen.texts.join(' | '));
    assert.ok(seen.texts.indexOf('You added it: nobody checked what it lists  ·  12 themes, 3 of them already in the car') >= 0, seen.texts.join(' | '));
    assert.ok(seen.texts.indexOf('Its list is signed  ·  1 theme, already in the car') >= 0, seen.texts.join(' | '));
    const many = canvas(true);
    page.librariesPage(many.cv, colours, librariesModel({ libraries: [Object.assign({}, LIBS[0], { count: 5, inCar: 5 })] }));
    assert.ok(many.seen.texts.indexOf('Its list is signed  ·  5 themes, all already in the car') >= 0, many.seen.texts.join(' | '));
});

test('a theme of the car that a library lists too says so on the Themes tab, and one no library lists does not', () => {
    const listed = canvas();
    page.themesPage(listed.cv, colours, themesModel({ alsoIn: ['My Cluster library'] }));
    assert.ok(listed.seen.texts.indexOf('·   Also in My Cluster library') >= 0, listed.seen.texts.join(' | '));
    const two = canvas();
    page.themesPage(two.cv, colours, themesModel({ alsoIn: ['My Cluster library', 'idv7lol.com'] }));
    assert.ok(two.seen.texts.indexOf('·   Also in My Cluster library and idv7lol.com') >= 0, two.seen.texts.join(' | '));
    for (const none of [undefined, null, []]) {
        const plain = canvas();
        page.themesPage(plain.cv, colours, themesModel({ alsoIn: none }));
        assert.ok(!plain.seen.texts.some(text => /Also in/.test(text)), plain.seen.texts.join(' | '));
    }
});

test('the Libraries tab, online themes off: it says where to turn them on and gives no states', () => {
    const { cv, seen } = canvas(true);
    page.librariesPage(cv, colours, librariesModel({ on: false }));
    assert.ok(seen.texts.indexOf('Online themes are off. Turn them on in Settings > Online themes.') >= 0);
    assert.ok(!seen.texts.some(text => /\d themes?$|did not load/.test(text)), seen.texts.join(' | '));
    // on, but the car moves or has no internet: the reason is told first
    const blocked = canvas(true);
    page.librariesPage(blocked.cv, colours, librariesModel({ blocked: 'Online themes work only while the car is parked.' }));
    assert.ok(blocked.seen.texts.indexOf('Online themes work only while the car is parked.') >= 0);
});

test('removing a library takes two presses, and the second one is named', () => {
    const removed = [];
    const first = canvas(true);
    page.librariesPage(first.cv, colours, librariesModel({ remove: id => removed.push(id) }));
    assert.ok(first.seen.texts.indexOf('Remove') >= 0);
    assert.ok(first.seen.texts.indexOf('Yes, remove') < 0);
    const second = canvas(true);
    page.librariesPage(second.cv, colours, librariesModel({ remove: id => removed.push(id), armed: 'gh:someone/their-themes' }));
    assert.ok(second.seen.texts.indexOf('Yes, remove') >= 0);
    second.seen.keys['lib-remove-gh:someone/their-themes']();
    assert.deepEqual(removed, ['gh:someone/their-themes']);
});

test('the name of a library is typed on keys the page draws: every character GitHub takes in a name, and no other', () => {
    const typed = [];
    const done = [];
    const { cv, seen } = canvas(true);
    page.librariesPage(cv, colours, librariesModel({ typing: { text: 'someone/th', key: ch => typed.push(ch), back: () => done.push('back'), done: () => done.push('done'), cancel: () => done.push('cancel') } }));
    assert.ok(seen.texts.indexOf('someone/th_') >= 0, 'what was typed so far');
    const keys = page.KEY_ROWS.join('');
    assert.equal(keys.length, 40);
    assert.equal(new Set(keys.split('')).size, 40);
    assert.match(keys, /^[a-z0-9._\/-]+$/);
    for (const ch of 'abcdefghijklmnopqrstuvwxyz0123456789-._/') assert.ok(keys.indexOf(ch) >= 0, ch);
    keys.split('').forEach(ch => seen.keys['lib-key-' + ch]());
    assert.equal(typed.join(''), keys);
    seen.keys['lib-back'](); seen.keys['lib-cancel'](); seen.keys['lib-done']();
    assert.deepEqual(done, ['back', 'cancel', 'done']);
    // while a name is typed nothing else can be pressed
    assert.equal(Object.keys(seen.keys).length, 43);
    // the keys fit beside the list and are wide enough for a finger
    const kw = Math.floor((1600 - 40 - page.LIBRARIES.side - 9 * 6) / 10);
    assert.ok(kw >= 44, 'wide enough for a finger: ' + kw);
    assert.ok(page.LIBRARIES.side + 10 * (kw + 6) - 6 <= 1600 - 40);
    assert.ok(page.LIBRARIES.side >= page.LIBRARIES.x + page.LIBRARIES.w, 'beside the list, not over it');
});

test('where the kit does not run the screen a library cannot be added there, and the page says so', () => {
    const { cv, seen } = canvas(false);
    page.librariesPage(cv, colours, librariesModel());
    assert.ok(seen.texts.indexOf('Add a library') < 0);
    assert.ok(seen.texts.indexOf('One cannot be added from this screen.') >= 0);
    assert.deepEqual(Object.keys(seen.keys), []);
});

test('the Libraries tab draws the code of idv7lol.com for a phone when there is one', () => {
    const modules = [[true, false, true], [false, true, false], [true, true, true]];
    const { cv, seen } = canvas(true);
    page.librariesPage(cv, colours, librariesModel({ qr: { size: 3, get: (x, y) => modules[y][x] }, note: 'Installed One.' }));
    assert.ok(seen.texts.indexOf('idv7lol.com on your phone') >= 0);
    assert.ok((seen.calls.fillRect || 0) >= 7, 'the white ground and the dark squares');
    assert.ok(seen.texts.indexOf('Installed One.') >= 0);
});
