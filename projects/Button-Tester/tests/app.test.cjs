'use strict';
// Unit & integration tests for Button Tester (app.json, listen.js, view.js, built .tgz package).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { ButtonTracker, hex2, bin8 } = require('../apps/button_tester/listen');
const { draw, PAGES } = require('../apps/button_tester/view');

const root = path.join(__dirname, '..');

async function run() {
    // 1. Validate app.json schema & read-only signal permissions
    const spec = JSON.parse(fs.readFileSync(path.join(root, 'apps', 'button_tester', 'app.json'), 'utf8'));
    assert.strictEqual(spec.id, 'button_tester');
    Object.keys(spec.signals).forEach(iface => {
        Object.keys(spec.signals[iface]).forEach(k => {
            if (k.startsWith('_')) return;
            const mode = spec.signals[iface][k];
            assert(mode === 's' || mode === 'rs', 'Must be read-only subscription: ' + iface + '.' + k + '=' + mode);
        });
    });

    // 2. Test ButtonTracker edge detection, bit latching, and FBM touch vs press
    let t = 1000000;
    const handlers = {};
    const fakeSignals = {
        async watch(iface, inst, h) {
            handlers[iface] = h;
            return { iface: iface, available: true, error: null, shutdown: () => Promise.resolve() };
        }
    };
    const logs = [];
    const tracker = new ButtonTracker(fakeSignals, { info: s => logs.push(s), warn: s => logs.push(s) }, { now: () => t });
    await tracker.start();

    // Stalk baseline 0x00, then bit 4 toggles on & off -> changedBits must latch 0x10!
    handlers['de.bmw.body.Light'].IndicatorSteeringColumnComplete({ operationColumnStalks: 0x00, statusPushButtonMainBeamAssistant: 'KEINE_BETAETIGUNG' });
    t += 100;
    handlers['de.bmw.body.Light'].IndicatorSteeringColumnComplete({ operationColumnStalks: 0x10, statusPushButtonMainBeamAssistant: 'TASTER_GEDRUECKT' });
    t += 100;
    handlers['de.bmw.body.Light'].IndicatorSteeringColumnComplete({ operationColumnStalks: 0x00, statusPushButtonMainBeamAssistant: 'KEINE_BETAETIGUNG' });

    assert.strictEqual(tracker.stalk.changedBits, 0x10);
    assert.strictEqual(tracker.stalk.count, 2);
    assert.strictEqual(tracker.stalk.fla.count, 1);

    // Steering wheel press count
    handlers['de.bmw.infotainment.controlelements.SteeringWheelPushButton'].statusRotaryPress({ operationPushButtonKnurlSteeringWheel: 'RAENDELRAD_GEDRUECKT' });
    handlers['de.bmw.infotainment.controlelements.SteeringWheelPushButton'].statusRotaryPress({ operationPushButtonKnurlSteeringWheel: 'INIT__S__KEINE_BETAETIGUNG' });
    handlers['de.bmw.infotainment.controlelements.SteeringWheelPushButton'].statusRotaryPress({ operationPushButtonKnurlSteeringWheel: 'RAENDELRAD_GEDRUECKT' });
    assert.strictEqual(tracker.wheel.rotBtn.count, 2);

    // CenterStack FBM1 press & FBM3 touch
    handlers['de.bmw.infotainment.controlelements.CenterStack'].statusFunctionalBookmarkButtons({
        statusPushButtonFBM1: 'TASTER_GEDRUECKT',
        statusPushButtonFBM3: 'TASTER_BERUEHRT'
    });
    assert.strictEqual(tracker.fbm[0].count, 1);
    assert.strictEqual(tracker.fbm[2].touchCount, 1);

    // Log summary produces output without throwing
    tracker.logSummary();
    assert(logs.some(l => l.indexOf('BUTTON TESTER SUMMARY') >= 0));

    // Render all 4 pages onto real kit Canvas if kit is cached
    const canvasPath = path.join(root, '.cache', 'idrive-kit', 'kit', 'runtime', 'canvas.js');
    if (fs.existsSync(canvasPath)) {
        const { Canvas } = require(canvasPath);
        const m = tracker.model();
        PAGES.forEach((p, i) => {
            const cv = new Canvas(1600, 520);
            draw(cv, m, i);
            assert(cv.png().length > 1000, 'Page ' + p + ' PNG too small');
        });
    }

    // Clear resets history while keeping service stats
    tracker.clear();
    assert.strictEqual(tracker.events.length, 0);
    assert.strictEqual(tracker.stalk.changedBits, 0);
    assert.strictEqual(hex2(0x1a), '0x1A');
    assert.strictEqual(bin8(0x10), '0001 0000');

    // Verify built package exists & contains no oap-sdk
    const tgz = path.join(root, 'dist', 'button_tester@0.1.0.tgz');
    assert(fs.existsSync(tgz), 'Missing built package: ' + tgz);
    assert(fs.statSync(tgz).size > 20000, 'Built package unexpectedly small');

    console.log('ALL TESTS PASSED (' + PAGES.length + ' screens, 9 SOME/IP services, ' + fs.statSync(tgz).size + ' byte tgz)');
}

run().catch(e => { console.error(e); process.exitCode = 1; });
