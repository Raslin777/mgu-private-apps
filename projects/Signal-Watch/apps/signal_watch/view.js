'use strict';

const WHITE = '#f2f7ff', MUTED = '#a4b7c9', BLUE = '#55c4ff', MINT = '#58e9bb';
const AMBER = '#ffbf67', LINE = '#203447', BG = '#080f19';
const MESSAGES = {
    loading: ['Reading Wi-Fi status', 'Waiting for the Store uplink.'],
    missing: ['Uplink not running', 'Install or start mgu-uplink in MGU Store.'],
    unsupported: ['Wi-Fi feed unavailable', 'Check mgu-uplink version and automatic uplink mode.'],
    unreadable: ['Cannot read Wi-Fi status', 'Check the Store uplink. Signal Watch will retry automatically.'],
    off: ['Wi-Fi is off', 'Enable Wi-Fi in MGU Store settings.'],
    unavailable: ['Radio unavailable', 'The car may be using Wi-Fi. Try again later.'],
    failed: ['Wi-Fi did not start', 'Check Wi-Fi in MGU Store settings.'],
    empty: ['No networks listed', 'Waiting for Wi-Fi results.'],
    filtered: ['All results hidden', 'Open Hide / show to restore an SSID or BSSID.'],
    scanning: ['Scanning for networks', 'Waiting for the radio to return results.'],
    error: ['Wi-Fi reported an error', 'Check the Wi-Fi page in MGU Store.']
};

function text(cv, value, x, y, size, color, width, align, bold) {
    const opts = { literal: true, align: align || 'left', font: bold ? 'bold' : 'label' };
    let str = String(value);
    if (cv.textWidth(str, size, opts) > width) {
        const chars = Array.from(str);
        while (chars.length && cv.textWidth(chars.join('') + '...', size, opts) > width) chars.pop();
        str = chars.join('') + '...';
    }
    cv.text(str, x, y, size, color, opts);
}

// Fit weak readings on the existing dial without flattening them all at -95.
function fraction(db) {
    return db < -75 ? (20 / 65) * (20 / (-55 - db)) : Math.min(1, (db + 95) / 65);
}

function reading(db) { return db === null ? 'No reading' : db + ' dBm'; }
function lastSeen(row) {
    return 'Last seen ' + (row.seconds < 60 ? row.seconds + 's' : Math.floor(row.seconds/60) + 'm') + ' ago';
}

function drawMeter(cv, row) {
    const db = row.db, f = db === null ? 0 : fraction(db);
    const ink = db >= -55 ? MINT : db >= -75 ? BLUE : AMBER;
    text(cv, row.label, 300, 105, 30, WHITE, 523, 'center', true);
    text(cv, row.address ? row.address + (row.matched ? '   /   OUI' : '') : 'BSSID unavailable', 300, 134, 21, MUTED, 521, 'center');
    for (let i = 0; i < 44; i++) {
        const a = -121 + i * 5.5;
        cv.arc(300, 290, 120, 136, a, a + 4.3, db !== null && i < Math.max(1, Math.round(f * 44)) ? ink : LINE);
    }
    if (db === null) {
        text(cv,'BSSID only',300,278,35,WHITE,221,'center',true);
        text(cv,'No signal reading',300,321,23,MUTED,218,'center');
        text(cv,row.recent ? lastSeen(row) : 'Address reported without signal strength',300,462,23,MUTED,535,'center');
        return;
    }
    const size = Math.min(85, Math.floor(208 / cv.textWidth(String(db), 85, {literal:true, font:'bold'}) * 85));
    text(cv, db, 300, 287, size, WHITE, 217, 'center', true);
    text(cv, 'dBm', 300, 324, 25, MUTED, 110, 'center');
    const dated = row.recent || row.radioAge !== null;
    text(cv, dated ? lastSeen(row) : db >= -55 ? 'Strong' : db >= -75 ? 'Moderate' : 'Weak', 300, 370, dated ? 21 : 27, row.recent || row.stale ? AMBER : ink, 205, 'center', true);
    const samples = row.samples, points = samples.map((v, i) => [548 - (samples.length - 1 - i) * 16, 443 - fraction(v) * 48]);
    cv.fillRect(52, 444, 496, 1, LINE);
    if (points.length > 1) cv.polyline(points, 3, ink);
    cv.circle(548, points[points.length - 1][1], 5, ink);
    text(cv, 'Network history', 52, 481, 22, MUTED, 285);
    text(cv, samples.length + (samples.length === 1 ? ' reading' : ' readings'), 548, 481, 22, MUTED, 195, 'right');
}

function drawList(cv, m, select) {
    const selected = m.rows.findIndex(r => r.selected);
    // Keep the weakest signals together on a full last page when possible.
    const offset = Math.min(Math.floor(selected / 5) * 5, Math.max(0, m.rows.length - 5));
    text(cv, 'Wi-Fi access points', 638, 109, 27, WHITE, 385, 'left', true);
    const summary = m.suspended ? 'Radio paused' : !m.feed ? 'BSSID feed unavailable' :
        m.recent ? (m.rows.length-m.recent)+' reported / ' + m.recent + ' recent' :
        m.hidden + ' unnamed' + (m.excluded ? ' / '+m.excluded+' filtered' : '');
    text(cv,summary,1312,109,22,m.recent || !m.feed ? AMBER : MUTED,345,'right');
    text(cv, (selected + 1) + ' of ' + m.rows.length, 1548, 109, 23, MUTED, 250, 'right');
    m.rows.slice(offset, offset + 5).forEach((row, i) => {
        const y = 126 + i * 62;
        if (select && cv.target) cv.target(618, y, 950, 59, () => select(row.id), 'wifi-' + row.id, 7);
        if (row.selected) {
            cv.roundRect(618, y, 950, 59, 7, '#15354f');
            cv.fillRect(618, y + 4, 5, 51, BLUE);
        } else cv.fillRect(638, y + 58, 910, 1, LINE);
        const color = row.recent ? MUTED : row.hit ? AMBER : row.watched ? MINT : row.selected ? BLUE : WHITE;
        text(cv, row.label, 638, y + (row.address ? 26 : 39), row.address ? 25 : 28, WHITE, 444, 'left', row.selected);
        if (row.address) text(cv,row.address,638,y+50,20,row.selected ? BLUE : MUTED,444);
        const state = row.recent ? 'Last seen' : row.stale ? 'Old reading' : row.hit ? 'OUI alert' : row.matched ? 'OUI listed' : row.watched ? 'Watching' : row.current ? 'Connected' : row.saved ? 'Saved' : '';
        text(cv, state, 1255, y + 38, 22, row.hit ? AMBER : row.watched ? MINT : MUTED, 160, 'right');
        for (let j = 0; row.db !== null && j < 5; j++) {
            const h = 7 + j * 6;
            cv.roundRect(1300 + j * 14, y + 45 - h, 9, h, 2, j <= fraction(row.db) * 4 ? color : '#355168');
        }
        text(cv, reading(row.db), 1548, y + 39, 26, color, 165, 'right', true);
    });
}

function refreshNote(m) {
    if (m.paused) return 'Select Resume to refresh Wi-Fi.';
    if (m.suspended) return 'The Wi-Fi manager has paused the radio.';
    if (m.cacheOnly) return 'Read cache only is on. Change Refresh Wi-Fi on dashboard in Settings.';
    switch (m.scanState) {
    case 'missing': return 'Install Raslin777 Wi-Fi Uplink 0.4.1 or later for automatic refresh.';
    case 'denied': return 'The companion could not verify Signal Watch. Check both installations.';
    case 'unavailable': return 'Refresh failed. Signal Watch will retry while this dashboard is open.';
    case 'idle': return 'Refresh on hold. Check for Raslin777 Wi-Fi Uplink 0.4.1 or later.';
    case 'requested': return 'Refresh requested every 5 seconds. Waiting for new results.';
    case 'waiting': return 'Waiting for the Wi-Fi manager. Signal Watch will retry automatically.';
    default: return '';
    }
}

function draw(cv, m, select) {
    cv.clear(BG);
    cv.fillRect(32, 68, 1536, 2, LINE);
    for (let i = 0; i < 3; i++) cv.arc(57, 51, 6 + 9 * i, 10 + 9 * i, -51, 51, BLUE);
    cv.circle(57, 51, 3, BLUE);
    text(cv, 'Signal Watch', 99, 48, 34, WHITE, 345, 'left', true);
    const mode = m.mode;
    const state = mode === 'Recent readings' || mode === 'Scan reported' ? BLUE : AMBER;
    cv.circle(478, 37, 7, state);
    text(cv, mode, 501, 46, 25, state, 230);
    const scanLabel = { requested: 'Scan requests 5 s', missing: 'Update uplink', denied: 'Scan denied',
        unavailable: 'Scan unavailable', waiting: 'Scan pending', idle: 'Scan on hold' }[m.scanState];
    text(cv, scanLabel || (m.cacheOnly ? 'Cache only' : 'Read every ' + m.interval + ' s'), 775, 46, 24,
        scanLabel && m.scanState !== 'requested' ? AMBER : MUTED, 256);
    text(cv, m.threshold === null ? 'Alerts muted' : m.rules + (m.rules===1 ? ' OUI rule' : ' OUI rules'), 1032,46,23,m.threshold === null ? AMBER : BLUE,210);
    const change = m.listSeconds === null ? 'List unavailable' : 'Same list for ' + (m.listSeconds > 119 ? Math.floor(m.listSeconds / 60) + ' min' : m.listSeconds + ' s');
    text(cv, m.paused ? 'Showing paused values' : change, 1551, 46, 24, MUTED, 500, 'right');
    if (m.rows.length) {
        cv.fillRect(585, 91, 2, 397, LINE);
        drawMeter(cv, m.rows.find(r => r.selected));
        drawList(cv, m, select);
    } else {
        const msg = MESSAGES[m.issue || (m.excluded ? 'filtered' : m.error ? 'error' : m.scanning ? 'scanning' : 'empty')];
        text(cv, msg[0], 800, 233, 52, WHITE, 1350, 'center', true);
        const note = !m.issue && !m.excluded && refreshNote(m);
        text(cv, note || msg[1], 800, 301, 32, MUTED, 1430, 'center');
    }
    if (m.hits.length) {
        const hit = m.hits[0];
        cv.roundRect(618,448,950,58,8,'#523514');
        text(cv,'OUI ALERT',638,486,23,AMBER,142,'left',true);
        text(cv,hit.prefix + '   /   ' + hit.label,793,486,25,WHITE,518,'left',true);
        text(cv,reading(hit.db) + (m.hits.length > 1 ? '    +' + (m.hits.length-1) : ''),1548,486,25,AMBER,215,'right',true);
    } else if (m.watch) {
        const condition = m.threshold === null ? 'Muted' : m.threshold === -110 ? 'When listed' : 'At ' + m.threshold + ' dBm';
        const info = m.issue ? 'Unavailable' : m.target ? m.target.db + ' dBm' : 'Not listed';
        cv.roundRect(618, 448, 950, 58, 8, m.alert ? '#104637' : '#152536');
        text(cv, m.alert ? 'MATCH' : 'WATCH', 639, 486, 22, m.alert ? MINT : BLUE, 111, 'left', true);
        text(cv, m.watch, 759, 486, 25, WHITE, 380, 'left', true);
        text(cv, info + '   /   ' + condition, 1548, 486, 22, WHITE, 395, 'right');
    } else if (m.rows.length) {
        const note = (m.scanState !== 'requested' && refreshNote(m)) ||
            (m.single || m.listSeconds >= 60 ? 'Showing the latest results available from the radio.' :
            !m.available ? 'Name alerts only. Waiting for BSSID data.' :
            m.rules ? (m.threshold === null ? 'OUI alerts muted' : 'Watching ' + m.rules + (m.rules===1 ? ' prefix' : ' prefixes')) : 'An OUI matches the first three bytes of a Wi-Fi address.');
        text(cv, note, 638, 484, 24, MUTED, 900);
    }
}
function drawRules(cv,r,press) {
    cv.clear(BG);
    text(cv,'OUI watchlist',48,58,38,WHITE,600,'left',true);
    text(cv,r.list.length+' / 32 saved',1545,55,26,BLUE,320,'right');
    cv.fillRect(48,80,1500,2,LINE);
    let note = '';
    if (r.page === 'edit') {
        text(cv,'First three bytes of the BSSID',800,149,32,WHITE,1450,'center');
        for (let i=0;i<6;i++) {
            const x = 331 + 148*i + 40*Math.floor(i/2);
            cv.roundRect(x,189,118,128,12,i===r.pos?'#195179':LINE);
            text(cv,r.digits[i],x+59,278,71,i===r.pos?BLUE:WHITE,100,'center',true);
            if (i===1 || i===3) text(cv,':',x+153,277,64,MUTED,40,'center');
            if (cv.target) cv.target(x,189,118,128,() => {r.pos=i;press('PAUSE');},'digit-'+i,12);
        }
        note = 'Next digit moves the cursor. Digit + cycles 0 through F. Save adds the prefix.';
        const local = parseInt(r.digits.slice(0,2),16)&2;
        text(cv, local ? 'Local address prefix. This does not identify a manufacturer.' : 'Matches any access point with these three bytes.',
            800,388,25,local?AMBER:MUTED,1470,'center');
    } else if (r.page === 'confirm') {
        text(cv,'Remove '+(r.masked?'this prefix':r.remove)+'?',800,246,52,WHITE,1400,'center',true);
        note='Remove stops alerts for this prefix.';
    } else {
        const items = r.items(), start = Math.floor(r.index / 5)*5;
        items.slice(start,start+5).forEach((item,j) => {
            const row = start+j, y = 96+j*69;
            if (row === r.index) cv.roundRect(46,y,1504,63,8,'#15354f');
            text(cv,item.name,76,y+42,30,WHITE,890,'left',true);
            const label = item.action === 'Add' ? 'From selection' : item.action === 'Remove' ? 'Saved' : 'Manual entry';
            text(cv,label,1200,y+41,24,MUTED,360,'right');
            text(cv,item.action,1518,y+42,27,item.action==='Remove'?AMBER:BLUE,240,'right',true);
            if (cv.target) cv.target(46,y,1504,63,() => {r.index=row;press('WATCH');},'rule-'+row,8);
        });
        note = 'Item '+(r.index+1)+' of '+items.length+'    /    Select a saved prefix to remove it.';
    }
    text(cv,r.error ? 'Could not read saved rules. Editing is disabled.' : r.note || note,800,484,26,r.error || r.note ? AMBER : MUTED,1480,'center');
}
function drawFilters(cv,filters,config,press) {
    cv.clear(BG);
    const items = filters.items(config);
    const start = Math.floor(filters.index/5)*5;
    text(cv,'Hide / show networks',48,58,38,WHITE,990,'left',true);
    text(cv,filters.list.length+' saved filters',1545,55,26,BLUE,420,'right');
    cv.fillRect(48,80,1500,2,LINE);
    if (!items.length) text(cv,'Select a network on the dashboard first.',800,257,36,WHITE,1420,'center');
    items.slice(start,start+5).forEach((item,i)=>{
        const index=start+i, y=96+i*69;
        const active=index===filters.index;
        if (active) {
            cv.roundRect(46,y,1504,63,8,'#15354f');
            cv.fillRect(46,y+5,5,53,BLUE);
        } else cv.fillRect(66,y+63,1464,1,LINE);
        text(cv,item.kind,76,y+41,24,active?BLUE:MUTED,145,'left',true);
        text(cv,item.label,235,y+42,30,WHITE,785,'left',true);
        text(cv,item.kind==='SSID'?'All with this name':'This address only',1320,y+41,23,MUTED,285,'right');
        text(cv,item.restore?'Restore':'Hide',1518,y+42,27,item.restore?MINT:AMBER,174,'right',true);
        if (cv.target) cv.target(46,y,1504,63,()=>{
            if (!filters.page) return;
            filters.index=index;
            press('WATCH');
        },'filter-'+index,8);
    });
    const page=items.length>5 ? (filters.index+1)+' of '+items.length+'     /     ' : '';
    text(cv,filters.error || filters.note || page+'Hidden networks stay out of the list and alerts until restored.',
        800,484,25,filters.error || filters.note ? AMBER : MUTED,1480,'center');
}
module.exports = { draw, drawRules, drawFilters };
