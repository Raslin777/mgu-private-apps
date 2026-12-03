'use strict';
// What the car screen shows: how far the read has come, or, while the phone
// page waits for a phone, the QR code and the pairing code.

const C = {
    back: '#0b1018', text: '#eef5ff', body: '#d1dbea', dim: '#9aacc4', faint: '#7e91aa', line: '#28384d',
    card: '#111a26', accent: '#6ddbd1', good: '#7fd9a0', warn: '#f2c14e', bad: '#ff6b5e'
};

function count(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
function span(seconds) {
    if (seconds < 90) return seconds + ' s';
    if (seconds < 5400) return Math.round(seconds / 60) + ' min';
    return (seconds / 3600).toFixed(1) + ' h';
}

// Breaks text into lines no wider than "width" pixels at "size", at spaces.
function wrap(cv, text, size, width, most) {
    const fits = line => (cv.textWidth ? cv.textWidth(line, size) <= width : line.length * size * 0.52 <= width);
    const lines = [];
    let line = '';
    String(text).replace(/[\x00-\x1f\x7f]/g, ' ').split(' ').forEach(word => {
        if (!word) return;
        const longer = line ? line + ' ' + word : word;
        if (line && !fits(longer)) { lines.push(line); line = word; }
        else line = longer;
    });
    if (line) lines.push(line);
    if (lines.length > most) { lines.length = most; lines[most - 1] = lines[most - 1].replace(/.{0,3}$/, '...'); }
    return lines;
}

// What to do next, by where the read stands.
function hint(b, link) {
    // With the page already on, its button would switch it off: say where to go instead.
    if (b.phase === 'complete') return 'Every readable byte is in the file. ' + (link && link.running
        ? 'Download it on the phone page, or compare it there with a stock file.'
        : 'Choose Phone page to download it or to compare it with a stock file.');
    if (b.phase === 'running' || b.phase === 'stopping') return 'Keep the ignition on. The read can be stopped at any time and carries on where it was.';
    if (b.phase === 'paused') return 'The read carries on by itself when it can.';
    if (b.done > 0) return 'Park the car and switch the ignition on, then choose Carry on.';
    return 'Park the car and switch the ignition on, then choose Start. The read takes about 2,000 requests.';
}

// Pairing screen: a QR code for the phone page plus the same address and code as text.
let qrText = null, qr = null;
function drawLink(cv, link, b) {
    if (!link.url) {
        cv.text('The phone page needs a network', 80, 150, 36, C.text, { font: 'bold' });
        cv.text('The head unit has no network address yet. Turn on the car\'s Wi-Fi hotspot,', 80, 215, 26, C.dim);
        cv.text('then choose Phone page again.', 80, 252, 26, C.dim);
        return;
    }
    if (qrText !== link.url) {
        const qrcodegen = require('./qrcodegen');
        qrText = link.url;
        qr = qrcodegen.QrCode.encodeText(qrText, qrcodegen.QrCode.Ecc.MEDIUM);
    }
    const scale = Math.floor(360 / (qr.size + 8));
    const size = (qr.size + 8) * scale;
    cv.fillRect(80, 96, size, size, '#ffffff');
    for (let y = 0; y < qr.size; y++) for (let x = 0; x < qr.size; x++) {
        if (qr.getModule(x, y)) cv.fillRect(80 + (x + 4) * scale, 96 + (y + 4) * scale, scale, scale, '#000000');
    }
    cv.text('Open the phone page', 500, 140, 36, C.text, { font: 'bold' });
    cv.text('1. Join the car\'s Wi-Fi hotspot on your phone.', 500, 195, 25, C.dim);
    cv.text('2. Scan the code, or open:', 500, 232, 25, C.dim);
    cv.text(link.shown, 500, 276, 30, C.text, { font: 'bold' });
    cv.text('3. If asked, enter this code:', 500, 326, 25, C.dim);
    cv.text(link.code, 500, 384, 46, C.accent, { font: 'bold' });
    if (link.others.length) cv.text('Other addresses: ' + link.others.join('   '), 500, 430, 18, C.faint);
    cv.text('The page shows the read, downloads the backup and compares it with a stock file.', 500, 470, 22, C.body);
    cv.text('Read: ' + b.percent + ' %   ' + b.status, 1570, 505, 18, C.faint, { align: 'right' });
}

function drawRead(cv, model) {
    const b = model.backup, link = model.link;
    cv.text(b.percent.toFixed(1) + ' %', 44, 118, 46, b.complete ? C.good : C.text, { font: 'bold' });
    cv.text(count(b.done) + ' of ' + count(b.total) + ' bytes', 290, 114, 26, C.body);
    if (b.address) cv.text('Next address ' + b.address, 1556, 114, 24, C.dim, { align: 'right' });
    cv.roundRect(44, 136, 1512, 22, 11, C.line);
    const filled = Math.round(1512 * b.done / b.total);
    if (filled > 0) cv.roundRect(44, 136, Math.max(22, filled), 22, 11, b.complete ? C.good : C.accent);

    let pace = 'Blocks of ' + b.block + ' bytes     ' + count(b.requests) + ' requests';
    if (b.rate) pace += '     ' + (b.rate / 1024).toFixed(1) + ' KB a second';
    if (b.eta !== null && b.eta !== undefined) pace += '     about ' + span(b.eta) + ' left';
    cv.text(pace, 44, 198, 24, C.body);
    const s = b.session, r = b.reads;
    cv.text('This run: ' + count(s.requests) + ' requests, ' + count(s.repeats) + ' asked again (' + count(s.timeouts) + ' without answer, ' + count(s.busy) + ' busy)' +
        (s.steps ? ', block size reduced ' + s.steps + (s.steps === 1 ? ' time' : ' times') : '') +
        (r.lastMs !== null && r.lastMs !== undefined ? '     last answer ' + r.lastMs + ' ms, slowest ' + r.maxMs + ' ms' : ''), 44, 232, 20, C.dim);
    if (b.trace.tx) cv.text(('Asked: ' + b.trace.tx + '     Answer: ' + b.trace.rx).slice(0, 150), 44, 262, 19, C.faint);

    const problem = b.error || model.notice;
    wrap(cv, problem || hint(b, model.link), 24, 1510, 2).forEach((line, i) => cv.text(line, 44, 310 + i * 32, 24, b.error ? C.bad : model.notice ? C.warn : C.body));

    if (model.comparison) {
        const c = model.comparison;
        wrap(cv, 'Stock file: ' + c.headline, 22, 1510, 1).forEach(line => cv.text(line, 44, 390, 22, c.identical ? C.good : C.warn));
    }
    const page = link.running ? 'Phone page on: ' + (link.shown || 'no network address') + (link.paired ? '     a phone is linked' : '') :
        link.note || 'Phone page off';
    cv.text(page, 44, 428, 22, link.running ? C.accent : C.dim);
    if (b.complete && b.sha256) cv.text('SHA-256 ' + b.sha256, 44, 464, 19, C.faint);
    else if (!b.link.available) cv.text(b.link.error ? 'Diagnostic link: ' + b.link.error.slice(0, 110) : 'Diagnostic link: not available yet', 44, 464, 19, C.warn);
    cv.text('Read only: the app sends memory reads (service 23) to the engine control unit and nothing else. Nothing is written to the car.', 44, 503, 18, C.faint);
}

// model: { backup: Backup.snapshot(), link: PhoneLink.info(), comparison: last result or null, notice: text }
function draw(cv, model) {
    const b = model.backup;
    cv.clear(C.back);
    cv.text('DME BACKUP', 36, 43, 30, C.text, { font: 'bold' });
    cv.text(b.status || '', 1570, 43, 22, b.phase === 'failed' ? C.bad : b.phase === 'paused' ? C.warn : C.accent, { align: 'right' });
    cv.fillRect(30, 64, 1540, 2, C.line);
    if (model.link.running && !model.link.paired) drawLink(cv, model.link, b);
    else drawRead(cv, model);
}

module.exports = { draw, wrap, hint, count, span };
