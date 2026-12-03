'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { draw, wrap, hint, span } = require('../apps/dme_backup/view');

function canvas() {
    const cv = { texts: [], rects: [], clear() {}, text(s, x, y, size, colour) { cv.texts.push({ s: String(s), x: x, y: y, size: size, colour: colour }); },
        fillRect(x, y, w, h, c) { cv.rects.push([x, y, w, h, c]); }, roundRect(x, y, w, h, r, c) { cv.rects.push([x, y, w, h, c]); },
        textWidth: (s, size) => s.length * size * 0.5 };
    return cv;
}
function snapshot(over) {
    return Object.assign({
        phase: 'running', status: 'Reading', error: '', running: true, done: 3334144, total: 8093696, percent: 41.1, address: '80374000',
        block: 4087, requests: 816, session: { requests: 816, repeats: 3, timeouts: 1, busy: 2, steps: 0 }, rate: 14336, eta: 332,
        complete: false, sha256: null, link: { available: true, error: '' }, reads: { lastMs: 280, maxMs: 910 },
        trace: { tx: '23 24 80 37 40 00 0F F7', rx: '63 + 4087 bytes, 280 ms' }
    }, over || {});
}
const off = { running: false, paired: false, code: '123456', note: '', url: null, shown: null, others: [] };
const shown = cv => cv.texts.map(t => t.s).join('\n');

test('a read under way: how far, how fast, what was last asked, and that the app only reads', () => {
    const cv = canvas();
    draw(cv, { backup: snapshot(), link: off, comparison: null, notice: '' });
    const text = shown(cv);
    for (const part of ['DME BACKUP', 'Reading', '41.1 %', '3,334,144 of 8,093,696 bytes', 'Next address 80374000', 'Blocks of 4087 bytes',
        '816 requests', '14.0 KB a second', 'about 6 min left', '3 asked again (1 without answer, 2 busy)', 'last answer 280 ms, slowest 910 ms',
        'Asked: 23 24 80 37 40 00 0F F7', 'Answer: 63 + 4087 bytes, 280 ms', 'Keep the ignition on', 'Phone page off',
        'Nothing is written to the car.'])
        assert.ok(text.indexOf(part) >= 0, part);
    // the bar is filled in proportion
    const bar = cv.rects.filter(r => r[1] === 136);
    assert.equal(bar.length, 2); assert.equal(bar[0][2], 1512); assert.equal(bar[1][2], Math.round(1512 * 3334144 / 8093696));
    // everything stays on the 1600 x 520 screen
    for (const t of cv.texts) assert.ok(t.y <= 510 && t.x >= 0 && t.x <= 1600, t.s);
});

test('a problem takes the place of the hint, in full, and a finished backup shows its hash', () => {
    let cv = canvas();
    const error = 'The engine control unit refused the read at 80700000 (4087 bytes): refused: this address is not open for reading (7F 23 10). Its software may differ from the one this app was written for.';
    draw(cv, { backup: snapshot({ phase: 'failed', status: 'Stopped', error: error, rate: null, eta: null }), link: off, comparison: null, notice: '' });
    const lines = cv.texts.filter(t => t.colour === '#ff6b5e' && t.y >= 300).map(t => t.s);
    assert.equal(lines.length, 2);
    assert.equal(lines.join(' '), error, 'the whole message fits in two lines');
    assert.ok(shown(cv).indexOf('Keep the ignition on') < 0);
    cv = canvas();
    const sha = 'ab'.repeat(32);
    draw(cv, { backup: snapshot({ phase: 'complete', status: 'Backup complete', done: 8093696, percent: 100, address: null, complete: true, sha256: sha, rate: null, eta: null }),
        link: Object.assign({}, off, { running: true, paired: true, shown: 'http://172.16.222.1:8378/' }),
        comparison: { headline: 'Identical: all 8,093,696 readable bytes are the same as in the file.', identical: true }, notice: '' });
    const text = shown(cv);
    for (const part of ['100.0 %', 'Backup complete', 'SHA-256 ' + sha, 'Stock file: Identical: all 8,093,696 readable bytes are the same as in the file.',
        'Phone page on: http://172.16.222.1:8378/     a phone is linked', 'Download it on the phone page, or compare it there'])
        assert.ok(text.indexOf(part) >= 0, part);
    assert.ok(text.indexOf('Next address') < 0);
});

test('while the phone page waits for a phone, the screen shows the QR code, the address and the code', () => {
    const cv = canvas();
    const link = { running: true, paired: false, code: '482915', note: '', url: 'http://172.16.222.1:8378/#482915', shown: 'http://172.16.222.1:8378/', others: ['http://10.0.0.7:8378/'] };
    draw(cv, { backup: snapshot(), link: link, comparison: null, notice: '' });
    const text = shown(cv);
    for (const part of ['Open the phone page', 'Join the car\'s Wi-Fi hotspot', 'http://172.16.222.1:8378/', '482915', 'Other addresses: http://10.0.0.7:8378/', 'Read: 41.1 %   Reading'])
        assert.ok(text.indexOf(part) >= 0, part);
    assert.ok(text.indexOf('#482915') < 0, 'the address is shown without the code in it');
    const white = cv.rects.filter(r => r[4] === '#ffffff'), black = cv.rects.filter(r => r[4] === '#000000');
    assert.equal(white.length, 1); assert.ok(black.length > 200);
    const quiet = white[0];
    assert.ok(quiet[2] <= 360 && quiet[1] + quiet[3] <= 520);
    assert.ok(black.every(r => r[0] >= quiet[0] + 4 * r[2] && r[0] + r[2] <= quiet[0] + quiet[2] - 4 * r[2]), 'four modules of white all round the code');
    // no network yet
    const none = canvas();
    draw(none, { backup: snapshot(), link: Object.assign({}, link, { url: null, shown: null, others: [] }), comparison: null, notice: '' });
    assert.match(shown(none), /The phone page needs a network/);
    // and once a phone is linked the read is shown again
    const linked = canvas();
    draw(linked, { backup: snapshot(), link: Object.assign({}, link, { paired: true }), comparison: null, notice: '' });
    assert.match(shown(linked), /a phone is linked/); assert.ok(shown(linked).indexOf('Open the phone page') < 0);
});

test('small things: why the page went off, a missing link, wrapping, times', () => {
    const cv = canvas();
    draw(cv, { backup: snapshot({ phase: 'paused', status: 'Waiting for the diagnostic link', link: { available: false, error: '' }, rate: null, eta: null }),
        link: Object.assign({}, off, { note: 'The phone page switched itself off after 15 minutes without use.' }), comparison: null, notice: 'Stop the read before deleting the backup.' });
    const text = shown(cv);
    assert.ok(text.indexOf('The phone page switched itself off after 15 minutes without use.') >= 0);
    assert.ok(text.indexOf('Diagnostic link: not available yet') >= 0);
    assert.ok(text.indexOf('Stop the read before deleting the backup.') >= 0);
    assert.deepEqual(wrap(cv, 'one two three four five six', 20, 100, 2), ['one two', 'three f...'], 'cut text ends in three dots');
    assert.deepEqual(wrap(cv, 'a\nb\tc', 20, 500, 2), ['a b c']);
    assert.deepEqual([span(45), span(332), span(7200)], ['45 s', '6 min', '2.0 h']);
    assert.match(hint({ phase: 'idle', done: 0 }), /then choose Start\. The read takes about 2,000 requests\./);
    assert.match(hint({ phase: 'idle', done: 5 }), /then choose Carry on\./);
    assert.match(hint({ phase: 'complete' }, { running: false }), /Choose Phone page to download it/, 'with the page off, the button is named');
});
