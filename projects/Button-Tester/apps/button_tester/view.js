'use strict';
// Four high-contrast iDrive 7 test screens (1600x520 pure JS Canvas, Node 8 compatible).
const { hex2, bin8 } = require('./listen');

const PAGES = ['Wheel & Stalk', 'Dash & iDrive', 'Event Feed', 'Services'];

const C = {
    bg:      '#080d14',
    card:    '#111c2a',
    tile:    '#182638',
    tileAct: '#16422c',
    tileTch: '#443210',
    tileLat: '#18334e',
    border:  '#24364d',
    text:    '#eef5ff',
    dim:     '#8da0b8',
    green:   '#38e882',
    amber:   '#ffb82e',
    red:     '#ff5246',
    cyan:    '#4cc3ff',
    bitOff:  '#1b2838',
    bitSeen: '#1d4d6e',
    bitChg:  '#e86a18',
    bitOn:   '#38e882'
};

function cut(s, n) {
    s = String(s === undefined || s === null ? '' : s);
    return s.length > n ? s.slice(0, n - 1) + '.' : s;
}

function header(cv, m, page) {
    cv.clear(C.bg);
    cv.text('BUTTON TESTER', 36, 40, 28, C.text, { font: 'bold' });
    cv.text(PAGES[page] + '  (' + (page + 1) + ' / ' + PAGES.length + ')', 305, 40, 22, C.cyan);
    const liveStr = m.liveCount + '/' + m.services.length + ' services live   |   ' + m.totalEvents + ' events';
    cv.text(liveStr, 1564, 40, 22, m.liveCount > 0 ? C.green : C.dim, { align: 'right' });
}

function lastEventBanner(cv, m) {
    const ev = m.lastEvent;
    const recent = ev && (m.now - ev.ts) < m.flashMs;
    cv.roundRect(36, 58, 1528, 62, 12, recent ? C.tileAct : C.card);
    if (!ev) {
        cv.text('LAST EVENT', 56, 97, 20, C.dim, { font: 'bold' });
        cv.text('Press any steering wheel button, BC stalk button, or dash preset 1-8...', 220, 97, 22, C.dim);
        return;
    }
    cv.text('#' + ev.id + '  ' + ev.time, 56, 97, 20, C.cyan, { font: 'bold' });
    cv.text('[' + ev.group + ']  ' + ev.label, 240, 97, 24, C.text, { font: 'bold' });
    cv.text('->  ' + cut(ev.text, 22), 690, 97, 26, recent ? C.green : C.amber, { font: 'bold' });
    cv.text(cut(ev.raw, 42), 1544, 97, 18, C.dim, { align: 'right' });
}

function drawTile(cv, x, y, w, h, slot, now, flashMs) {
    const recent = slot.lastAt > 0 && (now - slot.lastAt) < flashMs;
    const fill = slot.level >= 2 || recent ? C.tileAct : slot.level === 1 ? C.tileTch : slot.count > 0 ? C.tileLat : C.tile;
    const valCol = slot.level >= 2 || recent ? C.green : slot.level === 1 ? C.amber : slot.count > 0 ? C.cyan : C.dim;
    cv.roundRect(x, y, w, h, 10, fill);
    const lblY = h <= 48 ? y + 19 : y + 22;
    const valY = y + h - 8;
    const valSz = h <= 48 ? 19 : 22;
    cv.text(cut(slot.label, 22), x + 12, lblY, 17, C.dim);
    if (slot.count > 0) {
        cv.text('x' + slot.count, x + w - 10, lblY, 16, C.cyan, { align: 'right', font: 'bold' });
    }
    cv.text(cut(slot.text, 18), x + 12, valY, valSz, valCol, { font: 'bold' });
}

function pageWheelStalk(cv, m) {
    lastEventBanner(cv, m);

    // LEFT CARD: Steering Wheel Push Buttons (0xB505)
    cv.roundRect(36, 134, 744, 366, 14, C.card);
    const wSvc = m.services[0];
    cv.text('STEERING WHEEL  (0xB505)', 56, 166, 20, C.text, { font: 'bold' });
    cv.text(wSvc.available || wSvc.rx > 0 ? 'LIVE  rx ' + wSvc.rx : 'waiting', 760, 166, 18,
        wSvc.available || wSvc.rx > 0 ? C.green : C.dim, { align: 'right' });

    const keys = ['spec1', 'spec2', 'rotBtn', 'rotStp', 'ptt', 'tel', 'search', 'vol', 'fav', 'fc'];
    for (let i = 0; i < keys.length; i++) {
        const col = i % 2, row = Math.floor(i / 2);
        drawTile(cv, 56 + col * 356, 180 + row * 62, 344, 54, m.wheel[keys[i]], m.now, m.flashMs);
    }

    // RIGHT CARD: Left Stalk / BC Button Bit Inspector (body.Light 0x5532) + KOMBI / FES
    cv.roundRect(800, 134, 764, 366, 14, C.card);
    const lSvc = m.services[1];
    cv.text('LEFT STALK / BC TEST  (body.Light)', 820, 166, 20, C.text, { font: 'bold' });
    cv.text(lSvc.available || lSvc.rx > 0 ? 'LIVE  rx ' + lSvc.rx : 'waiting', 1544, 166, 18,
        lSvc.available || lSvc.rx > 0 ? C.green : C.dim, { align: 'right' });

    // Dedicated 8-bit stalk register box (operationColumnStalks)
    const st = m.stalk;
    const stRecent = st.lastAt > 0 && (m.now - st.lastAt) < m.flashMs;
    cv.roundRect(820, 180, 724, 118, 10, stRecent ? C.tileAct : C.tile);
    cv.text('operationColumnStalks', 836, 206, 19, C.cyan, { font: 'bold' });
    const byteTxt = st.byte === null ? 'no value yet (press BC / FLA / blinker)' :
        hex2(st.byte) + '   [' + bin8(st.byte) + ']   toggles: ' + st.count;
    cv.text(byteTxt, 1528, 206, 19, st.byte === null ? C.dim : stRecent ? C.green : C.text, { align: 'right', font: 'bold' });

    // 8 visual bit LEDs (b7 .. b0) — bright green when currently 1, bright orange if ever toggled!
    for (let bit = 7; bit >= 0; bit--) {
        const idx = 7 - bit;
        const bx = 836 + idx * 88;
        const mask = 1 << bit;
        const isOn = st.byte !== null && (st.byte & mask) !== 0;
        const changed = (st.changedBits & mask) !== 0;
        const seen = (st.seenBits & mask) !== 0;
        const col = isOn ? C.bitOn : changed ? C.bitChg : seen ? C.bitSeen : C.bitOff;
        cv.roundRect(bx, 222, 78, 46, 8, col);
        cv.text('b' + bit, bx + 39, 241, 15, isOn || changed ? '#080d14' : C.dim, { align: 'center', font: 'bold' });
        cv.text(isOn ? '1' : changed ? 'CHG' : '0', bx + 39, 261, 17, isOn || changed ? '#080d14' : C.text, { align: 'center', font: 'bold' });
    }
    cv.text('Green = active 1   |   Orange = bit toggled (latched)   |   Changed mask: ' + hex2(st.changedBits), 836, 288, 15, C.dim);

    // Sub-tiles: FLA button, Indicators, KOMBI View, Auto Start/Stop, DSC, Drive Mode
    const sub = [
        m.stalk.fla,
        m.stalk.ind,
        m.other.kombiView,
        m.other.msa,
        m.other.dsc,
        m.other.driveMode
    ];
    for (let i = 0; i < sub.length; i++) {
        const col = i % 2, row = Math.floor(i / 2);
        drawTile(cv, 820 + col * 366, 308 + row * 62, 358, 54, sub[i], m.now, m.flashMs);
    }
}

function pageDashController(cv, m) {
    lastEventBanner(cv, m);

    // TOP CARD: Dash Functional Bookmark Buttons 1-8 (CenterStack 0xB504)
    cv.roundRect(36, 134, 1528, 146, 14, C.card);
    const sSvc = m.services[2];
    cv.text('DASH PRESET BUTTONS 1 - 8  (CenterStack 0xB504  |  Amber = Touch, Green = Press)', 56, 166, 20, C.text, { font: 'bold' });
    cv.text(sSvc.available || sSvc.rx > 0 ? 'LIVE  rx ' + sSvc.rx : 'waiting', 1544, 166, 18,
        sSvc.available || sSvc.rx > 0 ? C.green : C.dim, { align: 'right' });

    for (let i = 0; i < 8; i++) {
        const b = m.fbm[i];
        const bx = 56 + i * 188;
        const recent = b.lastAt > 0 && (m.now - b.lastAt) < m.flashMs;
        const bg = b.level === 2 ? C.tileAct : b.level === 1 ? C.tileTch : (recent || b.count > 0) ? C.tileLat : C.tile;
        const fg = b.level === 2 ? C.green : b.level === 1 ? C.amber : b.count > 0 ? C.cyan : C.text;
        cv.roundRect(bx, 182, 176, 84, 10, bg);
        cv.text(String(b.id), bx + 20, 224, 34, fg, { font: 'bold' });
        cv.text(b.text, bx + 164, 212, 18, fg, { align: 'right', font: 'bold' });
        cv.text('P:' + b.count + '  T:' + b.touchCount, bx + 164, 248, 16, C.dim, { align: 'right' });
    }

    // BOTTOM-LEFT CARD: Center Stack Media Keys
    cv.roundRect(36, 294, 744, 206, 14, C.card);
    cv.text('CENTER STACK KEYS  (0xB504)', 56, 326, 20, C.text, { font: 'bold' });
    const skeys = ['mode', 'audio', 'skip', 'eject', 'amfm', 'vol'];
    for (let i = 0; i < skeys.length; i++) {
        const col = i % 2, row = Math.floor(i / 2);
        drawTile(cv, 56 + col * 356, 340 + row * 52, 344, 46, m.stack[skeys[i]], m.now, m.flashMs);
    }

    // BOTTOM-RIGHT CARD: iDrive Controller (FrontCCU 0xB508) + Kombi BC Mask
    cv.roundRect(800, 294, 764, 206, 14, C.card);
    const cSvc = m.services[3];
    cv.text('iDRIVE CONTROLLER  (FrontCCU 0xB508)', 820, 326, 20, C.text, { font: 'bold' });
    cv.text(cSvc.available || cSvc.rx > 0 ? 'LIVE  rx ' + cSvc.rx : 'waiting', 1544, 326, 18,
        cSvc.available || cSvc.rx > 0 ? C.green : C.dim, { align: 'right' });

    const ccuList = [m.ccu.buttons, m.ccu.press, m.ccu.deflect, m.ccu.rotary, m.other.bcMask, m.other.gearProg];
    for (let i = 0; i < ccuList.length; i++) {
        const col = i % 2, row = Math.floor(i / 2);
        drawTile(cv, 820 + col * 366, 340 + row * 52, 358, 46, ccuList[i], m.now, m.flashMs);
    }
}

function pageEventFeed(cv, m) {
    cv.roundRect(36, 58, 1528, 442, 14, C.card);
    cv.text('RECENT BUTTON & SIGNAL EVENTS  (newest first — press Write to log for QR export)', 56, 90, 20, C.text, { font: 'bold' });
    if (!m.events.length) {
        cv.text('No button events recorded yet. Press buttons on the wheel, stalk, or dash.', 56, 150, 22, C.dim);
        return;
    }
    const show = m.events.slice(0, 12);
    for (let i = 0; i < show.length; i++) {
        const ev = show[i];
        const y = 112 + i * 31;
        const fresh = (m.now - ev.ts) < m.flashMs;
        if (i % 2 === 0) cv.roundRect(50, y - 4, 1500, 28, 6, fresh ? C.tileAct : '#152233');
        cv.text('#' + ev.id, 62, y + 17, 17, C.dim);
        cv.text(ev.time, 128, y + 17, 17, C.cyan);
        cv.text('[' + ev.group + ']', 248, y + 17, 17, C.amber, { font: 'bold' });
        cv.text(cut(ev.label, 22), 348, y + 17, 18, C.text, { font: 'bold' });
        cv.text(cut(ev.text, 22), 628, y + 17, 18, ev.active ? C.green : C.dim, { font: 'bold' });
        cv.text(cut(ev.raw, 48), 940, y + 17, 16, C.dim);
    }
}

function pageServices(cv, m) {
    cv.roundRect(36, 58, 1528, 442, 14, C.card);
    cv.text('SOME/IP SERVICE AVAILABILITY  (read-only subscriptions)', 56, 90, 20, C.text, { font: 'bold' });
    for (let i = 0; i < m.services.length; i++) {
        const s = m.services[i];
        const y = 112 + i * 42;
        cv.roundRect(50, y, 1500, 36, 8, i % 2 === 0 ? C.tile : '#142030');
        const stTxt = s.error ? 'ERROR' : (s.available || s.rx > 0) ? 'LIVE' : 'WAITING';
        const stCol = s.error ? C.red : (s.available || s.rx > 0) ? C.green : C.amber;
        cv.text(stTxt, 66, y + 25, 18, stCol, { font: 'bold' });
        cv.text(s.label, 172, y + 25, 19, C.text, { font: 'bold' });
        cv.text('rx ' + s.rx, 570, y + 25, 18, s.rx > 0 ? C.cyan : C.dim);
        const fkeys = Object.keys(s.fields);
        const detail = s.error ? cut(s.error, 60) :
            fkeys.length ? cut(fkeys.map(k => k + ':' + s.fields[k]).join('  '), 64) : 'no packets yet';
        cv.text(detail, 675, y + 25, 16, s.error ? C.red : C.dim);
    }
}

function draw(cv, model, page) {
    header(cv, model, page);
    if (page === 0) pageWheelStalk(cv, model);
    else if (page === 1) pageDashController(cv, model);
    else if (page === 2) pageEventFeed(cv, model);
    else pageServices(cv, model);
}

module.exports = { draw, PAGES };
