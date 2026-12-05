'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const mode = require(path.join(__dirname, '..', 'apps', 'my_cluster', 'mode'));
const { driveModeOf } = require(path.join(__dirname, '..', 'apps', 'my_cluster', 'signals'));

const signal = value => ({ value: value, valid: true, at: 1 });

test('Comfort only: the layout may show in Comfort and nowhere else', () => {
    assert.deepEqual(mode.allowed('comfort', signal('COMFORT')), { ok: true, mode: 'COMFORT', why: '' });
    for (const other of ['SPORT', 'SPORT_PLUS', 'ECO_PRO', 'ADAPTIVE', 'TRACK'])
        assert.deepEqual(mode.allowed('comfort', signal(other)), { ok: false, mode: other, why: 'mode' });
});

test('a car that has not named its mode is in no mode', () => {
    assert.deepEqual(mode.allowed('comfort', undefined), { ok: false, mode: '', why: 'unknown' });
    assert.deepEqual(mode.allowed('comfort', { value: 'COMFORT', valid: false }), { ok: false, mode: '', why: 'unknown' });
    assert.deepEqual(mode.allowed('comfort', signal(4)), { ok: false, mode: '', why: 'unknown' });
    assert.deepEqual(mode.allowed('comfort-adaptive', undefined), { ok: false, mode: '', why: 'unknown' });
});

test('Comfort and Adaptive adds Adaptive only', () => {
    assert.equal(mode.allowed('comfort-adaptive', signal('COMFORT')).ok, true);
    assert.equal(mode.allowed('comfort-adaptive', signal('ADAPTIVE')).ok, true);
    assert.equal(mode.allowed('comfort-adaptive', signal('SPORT')).ok, false);
    assert.equal(mode.allowed('comfort-adaptive', signal('ECO_PRO')).ok, false);
});

test('Any driving mode shows always, also before the car named a mode', () => {
    assert.deepEqual(mode.allowed('any', undefined), { ok: true, mode: '', why: '' });
    assert.equal(mode.allowed('any', signal('SPORT_PLUS')).ok, true);
});

test('a setting the app does not know counts as Comfort only', () => {
    assert.equal(mode.allowed(undefined, signal('COMFORT')).ok, true);
    assert.equal(mode.allowed('constructor', signal('SPORT')).ok, false);
    assert.equal(mode.allowed('', signal('ADAPTIVE')).ok, false);
});

test('names for the page', () => {
    assert.equal(mode.nameOf('SPORT_PLUS'), 'Sport Plus');
    assert.equal(mode.nameOf('ECO_PRO'), 'Eco Pro');
    assert.equal(mode.nameOf(''), '');
    assert.equal(mode.wordsOf('comfort'), 'Comfort only');
    assert.equal(mode.wordsOf('comfort-adaptive'), 'Comfort and Adaptive');
    assert.equal(mode.wordsOf('any'), 'Any driving mode');
    assert.equal(mode.wordsOf(undefined), 'Comfort only');
});

test('what the car sends for the mode reads as the catalog value the rule uses', () => {
    // the decoder is idv7lol's, unchanged: these are the values the rule depends on
    assert.equal(driveModeOf({ actualValueModeDrivingExperience: 'COMFORT' }), 'COMFORT');
    assert.equal(driveModeOf({ actualValueModeDrivingExperience: 'COMFORT_PLUS' }), 'COMFORT');
    assert.equal(driveModeOf({ actualValueModeDrivingExperience: 'SPORT_DYNAMIC' }), 'SPORT');
    assert.equal(driveModeOf({ actualValueModeDrivingExperience: 'ECO_PRO_EFFICIENT' }), 'ECO_PRO');
    assert.equal(driveModeOf({ actualValueModeDrivingExperience: 'ADAPTIVE' }), 'ADAPTIVE');
    assert.equal(driveModeOf({ actualValueModeDrivingExperience: 4 }), 'COMFORT');
    assert.equal(driveModeOf({ actualValueModeDrivingExperience: 1 }), 'SPORT');
    assert.equal(driveModeOf({ actualValueModeDrivingExperience: 0 }), null);
});
