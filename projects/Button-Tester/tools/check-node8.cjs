'use strict';
// The MGU head unit runs Node 8.16.2. Compiles every module of Button Tester under real Node 8
// and exercises the tracker + all 4 canvas pages without syntax or runtime errors.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

if (!/^v8\./.test(process.version)) {
    const here = path.join(__dirname, '..', '.cache', 'node8.exe');
    const sibling = path.join(__dirname, '..', '..', 'HUD-Blindspot', '.cache', 'node8.exe');
    const exe = fs.existsSync(here) ? here : sibling;
    if (!fs.existsSync(exe)) { console.error('No Node 8 binary found'); process.exit(1); }
    const result = require('child_process').spawnSync(exe, [__filename], { stdio: 'inherit' });
    if (result.error) console.error(result.error.message);
    process.exit(result.error ? 1 : result.status);
}

const app = path.join(__dirname, '..', 'apps', 'button_tester');
const files = fs.readdirSync(app).filter(f => /\.js$/.test(f));
files.forEach(file => {
    new vm.Script('(function(require,module,exports){' + fs.readFileSync(path.join(app, file), 'utf8') + '\n})', { filename: file });
});

const { ButtonTracker } = require(path.join(app, 'listen'));
const { draw, PAGES } = require(path.join(app, 'view'));

async function run() {
    const handlers = {};
    const fakeSignals = {
        async watch(iface, inst, h) {
            handlers[iface] = h;
            return { iface: iface, available: true, error: null, shutdown: () => Promise.resolve() };
        }
    };
    const logs = [];
    const tracker = new ButtonTracker(fakeSignals, { info: s => logs.push(s), warn: s => logs.push(s) });
    await tracker.start();
    handlers['de.bmw.body.Light'].IndicatorSteeringColumnComplete({ operationColumnStalks: 0x00, statusPushButtonMainBeamAssistant: 'KEINE_BETAETIGUNG' });
    handlers['de.bmw.body.Light'].IndicatorSteeringColumnComplete({ operationColumnStalks: 0x10, statusPushButtonMainBeamAssistant: 'TASTER_GEDRUECKT' });
    handlers['de.bmw.infotainment.controlelements.SteeringWheelPushButton'].statusSpecialFunctionButton({ operationPushButtonSpecialFunction: 'TASTER_GEDRUECKT' });
    handlers['de.bmw.infotainment.controlelements.CenterStack'].statusFunctionalBookmarkButtons({ statusPushButtonFBM1: 'TASTER_GEDRUECKT', statusPushButtonFBM2: 'TASTER_BERUEHRT' });
    assert.strictEqual(tracker.stalk.changedBits, 0x10);
    assert.strictEqual(tracker.wheel.spec1.count, 1);
    assert.strictEqual(tracker.fbm[0].count, 1);
    assert.strictEqual(tracker.fbm[1].touchCount, 1);

    const drawn = [];
    const cv = { clear: () => 0, roundRect: () => 0, text: s => { drawn.push(String(s)); return 0; } };
    const m = tracker.model();
    for (let i = 0; i < PAGES.length; i++) draw(cv, m, i);
    assert.ok(drawn.length > 80 && drawn.every(s => !/undefined|NaN/.test(s)));
    tracker.logSummary();
    tracker.stop();
    console.log('Node ' + process.version + ': all ' + files.length + ' modules compile & all ' + PAGES.length + ' pages run cleanly');
}

run().catch(e => { console.error(e); process.exitCode = 1; });
