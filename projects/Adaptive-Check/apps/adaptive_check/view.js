'use strict';
// The four pages. They only draw what the model holds.
const PAGES = ['Adaptive', 'Rules', 'Inputs', 'Reads'];
const C = { back: '#090e15', card: '#121e2c', text: '#edf4ff', dim: '#97a6ba', good: '#38e280', warn: '#ffb62a', bad: '#ff5a4d', sport: '#ff6b5e', comfort: '#58a6ff', soft: '#7fd9c1', bar: '#1d2c3f' };
const STATE_COLOUR = { 1: C.sport, 2: C.comfort, 3: C.soft };
const one = x => (typeof x === 'number' && isFinite(x) ? (Math.round(x * 10) / 10).toFixed(1) : '--');
const whole = x => (typeof x === 'number' && isFinite(x) ? String(Math.round(x)) : '--');
const seconds = ms => (ms === null || ms === undefined ? '--' : ms < 10000 ? one(ms / 1000) + ' s' : Math.round(ms / 1000) + ' s');
const cut = (s, n) => { s = String(s); return s.length > n ? s.slice(0, n - 1) + '.' : s; };
const vote = w => w.map(x => (x > 0 ? '+' + x : String(x))).join(' / ');

// How an input's value reads on the page.
function valueText(key, v, model) {
    if (v === undefined) return '--';
    if (v === null) return key === 'ahead' ? 'none' : key === 'limit' ? 'none known' : '--';
    switch (key) {
    case 'mode': return (model.modeNames[v] || 'mode') + ' (' + v + ')';
    case 'speed': return whole(v * 3.6) + ' km/h';
    case 'accelLong': case 'accelLat': return one(v) + ' m/s2';
    case 'yaw': return one(v) + ' deg/s';
    case 'steer': return one(v) + ' deg';
    case 'engine': return whole(v / 0.10471976) + ' rpm';
    case 'pedal': return whole(v * 100) + ' %';
    case 'kick': return v ? 'pressed' : 'off';
    case 'brake': return v ? 'yes' : 'no';
    case 'forward': case 'sportProgram': case 'parked': return v ? 'yes' : 'no';
    case 'cruise': return v ? 'active' : 'off';
    case 'indicator': return v === 1 ? 'left' : v === 2 ? 'right' : 'off';
    case 'ahead': return whole(v.distance) + ' m (sent ' + v.raw + ')';
    case 'limit': return whole(v * 3.6) + ' km/h (' + whole(v / 0.44704) + ' mph)';
    case 'road': return (model.roadNames[v] || 'type') + ' (' + v + ')';
    case 'chassis': return (model.chassisNames[v] || 'value') + ' (' + v + ')';
    default: return String(v);
    }
}
function header(cv, model, page) {
    cv.clear(C.back);
    cv.text('ADAPTIVE CHECK', 44, 44, 30, C.text, { font: 'bold' });
    cv.text(PAGES[page] + '  (' + (page + 1) + ' of ' + PAGES.length + ')', 360, 44, 26, C.dim);
    const mode = model.mode === undefined ? 'Selected mode: not seen yet' : 'Selected mode: ' + (model.modeNames[model.mode] || 'mode ' + model.mode);
    cv.text(mode, 1556, 44, 26, model.adaptive ? C.good : C.dim, { align: 'right' });
}
function bar(cv, x, y, w, label, level, colour) {
    cv.text(label, x, y + 22, 22, C.dim);
    cv.roundRect(x + 190, y, w, 28, 6, C.bar);
    if (level > 0) cv.roundRect(x + 190, y, Math.max(8, w * level / 100), 28, 6, colour);
    cv.text(String(Math.round(level)), x + 200 + w, y + 22, 22, C.text);
}
function adaptivePage(cv, m) {
    cv.roundRect(44, 66, 700, 250, 16, C.card);
    cv.text('WORKED OUT BY THE RULES', 72, 102, 20, C.dim);
    cv.text(m.stateName, 72, 160, 54, STATE_COLOUR[m.state] || C.text, { font: 'bold' });
    const hold = m.hold === 'cornering' ? 'held while cornering' : m.hold === 'just changed' ? 'held for 5 s after a change' : m.hold === 'parked' ? 'car parked' : '';
    const waiting = m.target !== m.state ? 'next: ' + m.targetName + (hold ? ', ' + hold : '') : hold;
    cv.text(cut(waiting, 44), 72, 196, 22, C.warn);
    bar(cv, 72, 214, 360, 'Comfort', m.level[0], C.comfort);
    bar(cv, 72, 248, 360, 'Soft (town)', m.level[1], C.soft);
    bar(cv, 72, 282, 360, 'Sport', m.level[2], C.sport);
    cv.text(m.zone ? 'In the low-speed zone' : 'Not in the low-speed zone', 470, 102, 20, m.zone ? C.soft : C.dim);

    cv.roundRect(764, 66, 792, 250, 16, C.card);
    cv.text('WHAT THE SUSPENSION UNIT WAS GIVEN', 792, 102, 20, C.dim);
    const ch = m.chassis;
    cv.text(ch.known ? ch.name : 'No answer yet', 792, 160, 54, ch.known ? (STATE_COLOUR[ch.state] || C.text) : C.dim, { font: 'bold' });
    const verdict = !ch.known ? 'The read of the suspension unit has not answered (page Reads)' : !m.adaptive ? 'The car uses the rules only in Adaptive' :
        ch.agree ? 'Agrees with the rules' : 'Differs from the rules: the car is right, the app is not';
    cv.text(cut(verdict, 64), 792, 196, 22, !ch.known || !m.adaptive ? C.dim : ch.agree ? C.good : C.warn);
    cv.text(m.compared ? 'Agreed ' + Math.round(100 * m.agreed / m.compared) + ' % of ' + Math.round(m.compared) + ' s in Adaptive' : 'Nothing compared yet', 792, 236, 22, C.dim);
    cv.text(cut('Dampers: ' + (m.dampers || 'no answer yet'), 66), 792, 270, 22, C.dim);
    cv.text(cut('Suspension unit: ' + (m.suspension || 'no answer yet'), 66), 792, 300, 22, C.dim);

    cv.text('LAST VOTES  (Comfort / soft / Sport)', 44, 350, 20, C.dim);
    if (!m.recent.length) cv.text('No rule has fired yet', 44, 384, 24, C.dim);
    m.recent.slice(0, 8).forEach((r, k) => {
        const x = 44 + (k % 2) * 520, y = 384 + Math.floor(k / 2) * 32;
        cv.text(cut(r.name, 30), x, y, 23, C.text);
        cv.text(vote(r.w) + '   ' + seconds(r.ago) + ' ago', x + 500, y, 21, C.dim, { align: 'right' });
    });
    const v = m.view || {};
    const live = [['Speed', whole(v.speed === null || v.speed === undefined ? NaN : v.speed * 3.6) + ' km/h'], ['Forward', one(v.long) + ' m/s2'],
        ['Sideways', one(v.lat) + ' (sport ' + one(v.sportLat) + ')'], ['Total', one(v.total) + ' (' + one(v.low) + ' to ' + one(v.high) + ')'],
        ['Pedal', v.pedal === null || v.pedal === undefined ? '--' : whole(v.pedal * 100) + ' % (strong ' + whole(v.pedalStrong * 100) + ')']];
    live.forEach((row, k) => { cv.text(row[0], 1100, 350 + k * 32, 21, C.dim); cv.text(row[1], 1556, 350 + k * 32, 22, C.text, { align: 'right' }); });
}
function rulesPage(cv, m) {
    const rules = m.rules.filter(r => r.status !== 'off');
    const n = { running: 0, waiting: 0, 'no source': 0 };
    rules.forEach(r => { n[r.status]++; });
    cv.text(n.running + ' running, ' + n.waiting + ' waiting for an input, ' + n['no source'] + ' without any source, ' + (m.rules.length - rules.length) + ' switched off in the car', 44, 84, 22, C.dim);
    rules.forEach((r, k) => {
        const x = 44 + Math.floor(k / 10) * 766, y = 122 + (k % 10) * 39;
        const colour = r.status === 'running' ? C.good : r.status === 'waiting' ? C.warn : C.bad;
        cv.text(cut(r.name, 34), x, y, 23, C.text);
        cv.text(vote(r.w), x + 395, y, 19, C.dim);
        cv.text(cut(r.status === 'running' ? 'running' : r.status + ': ' + r.missing.join(', '), 24), x + 540, y, 20, colour);
        cv.text(r.count ? 'x' + r.count : '', x + 740, y, 22, C.text, { align: 'right' });
    });
}
function inputsPage(cv, m) {
    cv.text('green: arriving    amber: not arriving now    red: no app can get it', 44, 84, 22, C.dim);
    m.inputs.forEach((item, k) => {
        const x = 44 + Math.floor(k / 11) * 766, y = 120 + (k % 11) * 36;
        const colour = item.state === 'live' ? C.good : item.state === 'stale' ? C.warn : C.bad;
        const seen = item.sources.reduce((sum, s) => sum + s.count, 0);
        cv.text(cut(item.label, 24), x, y, 22, C.text);
        cv.text(item.state === 'live' ? cut(valueText(item.key, item.value, m), 26) : item.state === 'none' ? 'no source' : seen ? 'silent' : 'never seen', x + 290, y, 22, colour);
        cv.text(cut(item.state === 'live' ? item.source : item.sources.map(s => s.name).join(' / '), 26), x + 740, y, 18, C.dim, { align: 'right' });
    });
}
function readsPage(cv, m) {
    const d = m.diag;
    const top = d.mode === 'off' ? 'Diagnostic reads are switched off in Settings' : d.error ? 'Diagnostic link: ' + d.error :
        !d.ready ? 'Diagnostic link is not ready' : 'Read-only requests sent: ' + d.sent + (d.mode === 'drive' ? '   (gearbox and suspension unit only)' : '');
    cv.text(cut(top, 110), 44, 84, 22, d.error || !d.ready ? C.warn : C.dim);
    m.reads.forEach((r, k) => {
        const x = 44 + Math.floor(k / 7) * 766, y = 118 + (k % 7) * 57;
        const colour = r.answered ? C.good : /^refused|not understood/.test(r.verdict) ? C.bad : r.silent ? C.warn : C.dim;
        cv.text(cut(r.label, 30), x, y, 22, C.text);
        cv.text(cut(r.answered ? r.text : r.verdict, 34), x + 740, y, 21, colour, { align: 'right' });
        const counts = r.sent ? r.answered + ' of ' + r.sent + (r.fallback ? ', stand-in' : r.once ? ', check only' : '') : (r.fallback ? 'stand-in, not needed' : '');
        cv.text(cut(r.unit + ' ' + r.did.toString(16).toUpperCase() + '   ' + counts, 40), x, y + 24, 17, C.dim);
        cv.text(cut(r.raw, 46), x + 740, y + 24, 16, C.dim, { align: 'right' });
    });
}
function draw(cv, model, page) {
    const p = ((page || 0) % PAGES.length + PAGES.length) % PAGES.length;
    header(cv, model, p);
    [adaptivePage, rulesPage, inputsPage, readsPage][p](cv, model);
    return cv;
}
module.exports = { draw, PAGES, valueText };
