'use strict';
// Draws the app's car screen into PNG files with made-up numbers, to see the
// layout without a car. These are simulated pictures, not captures from a head
// unit, and the numbers in them (pace, answer times) are invented.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const kit = path.join(root, '.cache', 'idrive-kit', 'kit', 'runtime', 'canvas.js');
if (!fs.existsSync(kit)) { console.error('The app kit is not here yet: run `python tools/build.py` once, which fetches it.'); process.exit(1); }
const { Canvas } = require(kit);
const { draw } = require('../apps/dme_backup/view');
const { headline } = require('../apps/dme_backup/compare');

const off = { running: false, paired: false, code: '482915', note: '', url: null, shown: null, others: [] };
const on = Object.assign({}, off, { running: true, url: 'http://172.16.222.1:8378/#482915', shown: 'http://172.16.222.1:8378/' });
function snapshot(over) {
    return Object.assign({
        phase: 'running', status: 'Reading', error: '', running: true, done: 3334144, total: 8093696, percent: 41.2, address: '803D6000',
        block: 4087, requests: 816, session: { requests: 816, repeats: 3, timeouts: 1, busy: 2, steps: 0 }, rate: 14336, eta: 332,
        complete: false, sha256: null, link: { available: true, error: '' }, reads: { lastMs: 280, maxMs: 910 },
        trace: { tx: '23 24 80 3D 60 00 0F F7', rx: '63 + 4087 bytes, 280 ms' }
    }, over || {});
}
const finished = snapshot({ phase: 'complete', status: 'Backup complete', running: false, done: 8093696, percent: 100, address: null, complete: true,
    sha256: '5d41402abc4b2a76b9719d911017c5925d41402abc4b2a76b9719d911017c592', rate: null, eta: null, requests: 1983,
    session: { requests: 1167, repeats: 3, timeouts: 1, busy: 2, steps: 0 }, trace: { tx: '23 24 80 7F F8 20 07 E0', rx: '63 + 2016 bytes, 190 ms' } });
const pages = {
    'idle': { backup: snapshot({ phase: 'idle', status: 'Nothing read yet', running: false, done: 0, percent: 0, address: '80028000', requests: 0,
        session: { requests: 0, repeats: 0, timeouts: 0, busy: 0, steps: 0 }, rate: null, eta: null, reads: { lastMs: 0, maxMs: 0 }, trace: { tx: '', rx: '' } }),
        link: off, comparison: null, notice: '' },
    'reading': { backup: snapshot(), link: off, comparison: null, notice: '' },
    'pairing': { backup: snapshot(), link: on, comparison: null, notice: '' },
    'refused': { backup: snapshot({ phase: 'failed', status: 'Stopped', running: false, rate: null, eta: null,
        error: 'The engine control unit refused the read at 803D6000 (4087 bytes): refused: this address is not open for reading (7F 23 10). Its software may differ from the one this app was written for.' }),
        link: off, comparison: null, notice: '' },
    'complete': { backup: finished, link: Object.assign({}, on, { paired: true }),
        comparison: { headline: headline({ sizeOk: true, notRead: 0, different: 38, compared: 8093696, areaCount: 2 }), identical: false }, notice: '' }
};
const dir = path.join(root, 'preview');
fs.mkdirSync(dir, { recursive: true });
for (const name of Object.keys(pages)) {
    const cv = new Canvas(1600, 520);
    draw(cv, pages[name]);
    fs.writeFileSync(path.join(dir, 'screen-' + name + '.png'), cv.png());
}
console.log('Simulated screens (' + Object.keys(pages).join(', ') + '): ' + dir);
