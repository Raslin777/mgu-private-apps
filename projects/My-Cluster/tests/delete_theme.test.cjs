'use strict';
// My Cluster 0.2.5: in the Themes tab a theme of the car that was sent or downloaded has a Delete
// button, pressed twice (Delete, then Yes, delete). Runs the built app's page (tools/preview.cjs)
// on stand-ins; without a build these tests are skipped. Nothing reaches a car.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const preview = require(path.join(__dirname, '..', 'tools', 'preview.cjs'));
const noBuild = preview.built ? false : 'needs a build (python tools/build.py)';

// The app with a sent theme picked, on a screen the kit runs (its buttons on the page).
async function withSent(t, overrides) {
    let got = null;
    const app = await preview.start(Object.assign({ show: 'on' }, overrides || {}), async a => {
        preview.driving(a, 'COMFORT', true);
        got = await preview.send(a.core, 'Example theme');
        a.core.chooseTheme(got.key);
    }, { own: true });
    t.after(() => app.end());
    return { app, key: got.key };
}

test('a sent theme in the middle has Delete; the first press asks, the second deletes it', { skip: noBuild }, async t => {
    const { app, key } = await withSent(t);
    const core = app.core;
    assert.equal(core.current().key, key);
    await app.press('theme-act');
    // asked once more: still in the car
    assert.ok(core.library.list().some(x => x.key === key));
    assert.equal(core.settings.get('clusterTheme'), key);
    await app.press('theme-act');
    assert.equal(core.library.list().some(x => x.key === key), false);
    assert.equal(core.settings.get('clusterTheme'), 'idv7lol-night-minimal');
    assert.equal(core.current().key, 'idv7lol-night-minimal');
    assert.equal(core.note(), 'Removed Example theme.');
    // a theme that comes with the app has no Delete
    assert.throws(() => app.press('theme-act'), /nothing to press named theme-act/);
});

test('Theme after the first press leaves the theme in the car', { skip: noBuild }, async t => {
    const { app, key } = await withSent(t);
    await app.press('theme-act');
    // to the next theme and back: Delete asks again from the start
    await app.press('theme-next');
    await app.press('theme-prev');
    assert.equal(app.core.settings.get('clusterTheme'), key);
    await app.press('theme-act');
    assert.ok(app.core.library.list().some(x => x.key === key));
});

test('a driving mode that had the deleted theme shows the Theme setting\'s again', { skip: noBuild }, async t => {
    const { app, key } = await withSent(t);
    app.core.settings.set('_modeThemes', JSON.stringify({ COMFORT: key }));
    await app.settled();
    await app.press('theme-act');
    await app.press('theme-act');
    assert.equal(app.core.library.list().length, 0);
    const m = app.core.modeNow();
    assert.equal(m.ok, true);
    assert.equal(m.key, 'idv7lol-night-minimal');
});
