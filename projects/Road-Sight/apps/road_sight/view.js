'use strict';
const { flatten } = require('./flatten');
const scene = require('./scene');
const drive = require('./drive');
const { roadText } = require('./ahead');
// The display covers the top 30 px of the canvas, so nothing is drawn above TOP.
const W = 1600, TOP = 36, ROWS = 18, DETAIL_ROWS = 20, COLS = 2;
const C = { bg: '#090e15', panel: '#121e2c', text: '#edf4ff', dim: '#a6b5c8', faint: '#6f8097', live: '#7fd9c1', warn: '#ffb62a', bad: '#ff7a6b' };
function age(ms) {
    if (ms === null || ms === undefined) return '--';
    if (ms < 1000) return ms + ' ms';
    if (ms < 60000) return Math.round(ms / 100) / 10 + ' s';
    return Math.round(ms / 6000) / 10 + ' min';
}
function rate(v) { return v >= 10 ? Math.round(v) + '/s' : v > 0 ? Math.round(v * 10) / 10 + '/s' : '--'; }
// What one test car did with the service (see README).
const EVIDENCE = { S: 'sent data', O: 'offered only', N: 'not seen' };
function status(svc) {
    if (svc.total > 0) return ['receiving', C.live];
    if (svc.state === 'refused') return ['refused', C.bad];
    if (svc.available === false) return ['not offered', C.faint];
    if (svc.available === true) return ['offered, silent', C.warn];
    return [svc.state, C.dim];
}
// The list of pages: the scene, the map's road ahead, the downloaded map, the overview, then one entry per service.
function pages(snapshot, liveOnly) {
    const shown = liveOnly ? snapshot.filter(s => s.total > 0) : snapshot;
    const list = [{ kind: 'scene' }, { kind: 'map' }, { kind: 'osm' }];
    const overview = Math.max(1, Math.ceil(snapshot.length / ROWS));
    for (let i = 0; i < overview; i++) list.push({ kind: 'overview', index: i, of: overview });
    shown.forEach(s => list.push({ kind: 'service', iface: s.iface }));
    return list;
}
function detailRows(svc) {
    const rows = [];
    svc.members.forEach(m => {
        rows.push({ head: true, text: m.name + (m.kind === 'field' ? ' (field)' : m.kind === 'asked' ? ' (asked for)' : ''),
            right: m.error ? 'error: ' + m.error : m.count ? 'x' + m.count + '   ' + rate(m.rate) + '   ' + age(m.age) + ' ago' : m.kind === 'asked' ? 'no answer yet' : 'nothing received',
            live: m.count > 0, bad: !!m.error });
        // a position service: what it sends is counted and never shown
        if (m.count && svc.secret) rows.push({ head: false, text: 'its values', right: 'not shown: they say where the car is' });
        else if (m.count) flatten(m.value).forEach(pair => rows.push({ head: false, text: pair[0], right: pair[1] }));
    });
    return rows;
}
function drawOverview(cv, snapshot, page) {
    const live = snapshot.filter(s => s.total > 0).length;
    cv.text('ROAD SIGHT', 44, TOP + 24, 26, C.text, { font: 'bold' });
    cv.text(live + ' of ' + snapshot.length + ' services sending data   |   overview ' + (page.index + 1) + '/' + page.of, 320, TOP + 24, 21, live ? C.live : C.dim);
    const x = [44, 150, 580, 780, 920, 1060, 1200, 1350];
    ['GROUP', 'SERVICE', 'STATUS', 'EVENTS', 'COUNT', 'RATE', 'LAST', 'ON TEST CAR'].forEach((h, i) => cv.text(h, x[i], TOP + 54, 16, C.faint));
    snapshot.slice(page.index * ROWS, (page.index + 1) * ROWS).forEach((svc, row) => {
        const y = TOP + 78 + row * 21, st = status(svc);
        cv.text(svc.group, x[0], y, 17, C.dim);
        cv.text(svc.name.slice(0, 40), x[1], y, 17, svc.total ? C.text : C.dim);
        cv.text(st[0], x[2], y, 17, st[1]);
        cv.text(svc.seen + '/' + svc.members.length, x[3], y, 17, svc.seen ? C.text : C.faint);
        cv.text(String(svc.total), x[4], y, 17, svc.total ? C.text : C.faint);
        cv.text(rate(svc.rate), x[5], y, 17, C.dim);
        cv.text(age(svc.age), x[6], y, 17, C.dim);
        cv.text(EVIDENCE[svc.evidence] || '', x[7], y, 17, svc.evidence === 'S' ? C.live : C.faint);
    });
    cv.text('Read-only. Previous: the downloaded map, the map\'s road ahead, then the scene. Next: one page per service with every value it sent.', 44, 508, 17, C.faint);
}
function metres(v) { return v === null || v === undefined ? '--' : v >= 1000 ? Math.round(v / 100) / 10 + ' km' : Math.round(v) + ' m'; }
// The Map page: what the navigation's map says about the road ahead, in plain words, and below it
// the values of this stretch as they were sent. `road` is what ahead.read() returned.
function drawMap(cv, road, model) {
    const a = road && road.asked, here = road && road.here, place = road && road.place;
    const state = model.mapAsk === false ? ['Asking the map is switched off in the settings.', C.warn]
        : !road || (road.state === 'no path' && road.offered === null) ? ['Waiting for the navigation\'s map service.', C.dim]
            : road.offered === false ? ['The navigation\'s map service is not offered on this car.', C.bad]
                : road.state === 'no path' ? ['The map service is there but has sent no path yet.', C.warn]
                    : road.state === 'not asked yet' ? [a && a.answered && !a.links ? 'The path is there. The map has answered, with nothing in it so far.'
                        : 'The path is there. No answer about it yet' + (a && a.state && !/^answered/.test(a.state) ? ': ' + a.state : '') + '.', C.warn]
                        : ['The map answers.', C.live];
    cv.text('MAP', 44, TOP + 24, 26, C.text, { font: 'bold' });
    cv.text(state[0], 130, TOP + 24, 21, state[1]);
    if (a) cv.text('asked ' + a.asked + ', answered ' + a.answered + ', failed ' + a.failed + ', ' + (a.links || 0) + ' stretches known', 1040, TOP + 24, 17, C.dim);
    const line = (y, title, text, colour) => { cv.text(title, 44, y, 17, C.faint); cv.text(scene.fit(cv, text, 18, 1340), 210, y, 18, colour || C.text); };
    if (!road || road.state === 'no path') cv.text('Nothing to show: the kind of road and its course ahead come from the map service\'s answers.', 44, TOP + 60, 18, C.dim);
    else {
        line(TOP + 54, 'Path ahead', road.links + (road.links === 1 ? ' stretch' : ' stretches') + ', ' + metres(road.total) + '   (lengths read as ' + road.unit + ', ' +
            (road.byShape ? 'checked against the road\'s shape' : 'judged by the path\'s total') + ')', C.dim);
        line(TOP + 78, 'Place on it', (place && place.into !== null ? metres(place.into) + ' into a stretch of ' + metres(place.len) + ', ' : '') + (place ? place.how : 'not known yet') +
            (place && place.offset !== null ? '   |   offset as sent: ' + Math.round(place.offset * 1000) / 1000 : '') +
            (place && place.ratio !== null ? '   |   counted against the map: ' + Math.round(place.ratio * 100) / 100 : ''), C.dim);
        line(TOP + 102, 'This road', roadText(here) + (here && here.street ? '   |   ' + scene.pretty(here.street) : '') +
            (here && here.limit !== null && here.limit !== undefined ? '   |   speed limit as sent: ' + here.limit : '') + (here && here.to !== null ? '   |   holds for ' + metres(here.to) : ''),
            here && here.known ? C.live : C.text);
        line(TOP + 126, 'Lanes', 'the map service gives an app no lane count (nine things only, listed below): the lanes are drawn from what the car sees', C.dim);
        const x = [44, 190, 330, 560, 1000, 1180];
        ['AHEAD', 'LENGTH', 'TRAFFIC', 'ROAD', 'LIMIT AS SENT', 'ALSO'].forEach((h, i) => cv.text(h, x[i], TOP + 156, 15, C.faint));
        road.stretches.slice(0, 4).forEach((s, i) => {
            const y = TOP + 178 + i * 21;
            cv.text(i === 0 ? 'now' : s.from === null ? 'then' : 'in ' + metres(s.from), x[0], y, 17, C.dim);
            cv.text(metres(s.len), x[1], y, 17, C.dim);
            cv.text(!s.known ? 'not asked yet' : s.oneway ? 'one way' : s.travel === 'both' ? 'both ways' : '--', x[2], y, 17, s.known ? C.text : C.dim);
            cv.text(scene.fit(cv, s.street ? scene.pretty(s.street) : '--', 17, 420), x[3], y, 17, C.dim);
            cv.text(s.limit !== null && s.limit !== undefined ? String(s.limit) : '--', x[4], y, 17, C.dim);
            cv.text([s.divided ? 'divider' : '', s.lights ? (s.lights === 1 ? 'traffic light' : s.lights + ' traffic lights') : '', s.curve ? 'dangerous curve' : '', s.known && !s.shape ? 'no shape' : ''].filter(Boolean).join(', ') || '--', x[5], y, 17, C.dim);
        });
        cv.text('AS SENT FOR THIS STRETCH', 44, TOP + 268, 15, C.faint);
        road.sent.slice(0, 9).forEach((row, i) => {
            const y = TOP + 288 + i * 18;
            cv.text(row[0], 44, y, 16, C.dim); cv.text(scene.fit(cv, row[1], 16, 1250), 310, y, 16, row[1] === 'nothing' ? C.faint : C.text);
        });
        if (!road.sent.length) cv.text('nothing yet', 44, TOP + 288, 16, C.dim);
        if (road.numbers && road.numbers.length) cv.text(scene.fit(cv, 'numbers the map has sent so far: ' + road.numbers.join(' '), 16, 900), 640, TOP + 268, 15, C.faint);
    }
    cv.text('Read-only: the answers of the navigation\'s map, as understood and as sent. No position is on this page, and none is ever logged.', 44, 508, 17, C.faint);
}
// The Map data page: the map downloaded from OpenStreetMap. Whether the app may and can reach the server, what is
// on the head unit, whether the app knows where the car is and from what, where the road ahead comes from, the
// download, and what the map says along that road. `st` is maps.status(), `where` position.js's status().
// No place and no square's name is shown.
//
// Words. Up to 0.9.1 this page spoke of the path's "line", and its button was "More lines": the owner read both as
// the lines painted on a road. The road's course is called that now, and the buttons are named for what they do here.
function megabytes(n) { return n >= 1048576 ? Math.round(n / 104857.6) / 10 + ' MB' : Math.round(n / 1024) + ' KB'; }
function drawOsm(cv, st, road, where) {
    cv.text('MAP DATA', 44, TOP + 24, 26, C.text, { font: 'bold' });
    if (!st) { cv.text('Not available.', 230, TOP + 24, 21, C.dim); return; }
    const d = st.down, pk = st.parks || null, pd = pk ? pk.down : null, parking = !!pd && (pd.state === 'working' || pd.state === 'waiting');
    const busy = d.state === 'working' || d.state === 'waiting' || parking, w = where || null, known = !!(w && w.known);
    const wd = st.wide || null, share = wd && wd.total ? Math.floor(100 * wd.have / wd.total) : 0;
    const head = busy ? [wd && wd.total && !parking ? 'Fetching the map for 100 miles round the car: ' + wd.have + ' of ' + wd.total + ' squares.'
        : parking && !(d.state === 'working' || d.state === 'waiting') ? 'Fetching the car parks of the squares near the car.' : 'Fetching the map: ' + d.done + ' of ' + d.total + ' squares.', C.live]
        : !st.squares ? [known || st.path.line ? 'No map on the head unit yet. The app knows where the car is: "Get map" fetches it.' : 'No map on the head unit yet.', C.warn]
            : st.path.line ? (st.path.own || st.path.have ? ['The map is in use.', C.live] : ['There is a map on the head unit, but not for the roads here.', C.warn])
                : !known ? ['The map is on the head unit. Waiting to learn where the car is.', C.warn]
                    : !st.path.have ? ['There is a map on the head unit, but not for where the car is.', C.warn]
                        : ['The map is on the head unit. Waiting for the road ahead.', C.warn];
    cv.text(head[0], 230, TOP + 24, 21, head[1]);
    // One row for each thing, its parts set apart by a bar. Parts that do not fit the row go on in a second one.
    const WIDE = 1300, wide = t => (typeof cv.textWidth === 'function' ? cv.textWidth(t, 18) : t.length * 9);
    let y = TOP + 58;
    const queued = [];
    const line = (title, parts, colour, gap, most) => {
        const rows = [];
        let row = '';
        parts.filter(Boolean).forEach(p => { const next = row ? row + '   |   ' + p : p; if (row && wide(next) > WIDE) { rows.push(row); row = p; } else row = next; });
        if (row) rows.push(row);
        queued.push({ title: title, rows: rows.slice(0, most || 2), colour: colour || C.text, gap: gap === undefined ? 4 : gap });
    };
    const reached = st.reached ? (st.reached.ok ? 'the map server answers (' + st.reached.ms + ' ms)' : 'the map server was not reached: ' + st.reached.note) : st.trying ? 'trying the map server' : st.allowed ? 'the map server has not been tried yet' : 'not tried';
    line('Internet', [st.allowed ? 'map downloads are allowed in the settings' : 'map downloads are switched off in the settings', st.uplink, reached],
        !st.allowed ? C.dim : st.reached && st.reached.ok ? C.live : st.reached ? C.bad : C.text);
    // how much room the map takes of what it may (a setting, and never more than the head unit allows the app less a reserve)
    line('On the head unit', [st.squares + (st.squares === 1 ? ' square, ' : ' squares, ') + megabytes(st.bytes) + (typeof st.room === 'number' ? ' of the ' + megabytes(st.room) + ' the map may take' : ''),
        pk ? (pk.on ? 'car parks for ' + pk.squares + (pk.squares === 1 ? ' square' : ' squares') + (pk.bytes ? ' (' + megabytes(pk.bytes) + ')' : '') : 'car parks are not fetched (a setting)') : '',
        st.removed ? st.removed + (st.removed === 1 ? ' far square' : ' far squares') + ' removed to make room' : '',
        st.written === null ? 'storage not tried yet' : st.written === '' ? 'the app can write to its data folder' : 'the app cannot write to its data folder: ' + st.written, st.storeError], st.written ? C.bad : C.text, 10);
    // where the car is: from which source, never the place itself
    const seconds = ms => (ms < 10000 ? Math.round(ms / 100) / 10 + ' s' : ms < 120000 ? Math.round(ms / 1000) + ' s' : Math.round(ms / 60000) + ' min');
    if (!w) line('Where the car is', ['the car\'s own position is not read (switched off in the settings): only the navigation\'s road ahead can say'], C.dim);
    else if (known) line('Where the car is', ['known, from ' + w.source + (w.held ? ', as of ' : ', ') + seconds(w.age) + ' ago',
        'direction of travel: ' + w.heading + (w.sentOff ? '; the one sent does not fit, and is not used' : w.sentWait ? '; the one sent is not used until the car\'s movement confirms it' : ''),
        w.offMap ? 'the navigation is off its map' : ''], C.live);
    else line('Where the car is', [st.path.line && !st.path.own ? 'no position service has sent a position; the navigation\'s road ahead says it' : 'not known yet: no position service has sent a position'], st.path.line ? C.text : C.warn);
    // every source with a word of its own; those that only wait, are silent or are not there are named together
    if (w) {
        const idle = ['waiting', 'silent', 'not offered'], said = w.sources.filter(s => idle.indexOf(s.text) < 0).map(s => s.name + ': ' + s.text);
        idle.forEach(word => { const names = w.sources.filter(s => s.text === word).map(s => s.name); if (names.length) said.push(word + ': ' + names.join(', ')); });
        line('Its sources', said, C.dim, 10, 4);
    }
    // the road ahead: the navigation's, or the one worked out from this map
    const squares = 'lies in ' + st.path.need + (st.path.need === 1 ? ' square, ' : ' squares, ') + st.path.have + ' on the head unit';
    const ahead = st.path.own ? ['worked out from this map and the car\'s position' + (st.path.ahead !== null ? ': ' + metres(st.path.ahead) + ' of it' : '') +
            (st.path.end && st.path.end !== 'as far as is looked' ? ', to where ' + st.path.end : ''), 'a guess at every fork: right for as long as the car stays on this road']
        : st.path.line ? ['from the navigation: the road\'s course arrives (' + st.path.points + ' points)', squares, 'the car\'s place on it is ' + (st.path.placed ? 'known' : 'not known yet (it is, once the next stretch begins)')]
            : ['none yet: the navigation sends no course of the road ahead' + (st.path.why ? ', and ' + st.path.why : '')];
    line('Road ahead', ahead, st.path.line ? C.text : C.warn);
    const m = st.match, count = (n, one, many) => n + ' ' + (n === 1 ? one : many);
    if (m) {
        const t = m.things;
        line('Along the road', [m.matched + ' of ' + m.looked + ' m lie on roads of the map', 'lanes mapped for ' + m.lanes + ' m', 'arrows on ' + count(m.arrows, 'stretch', 'stretches')], C.text);
        line('On it', [[count(t.road || 0, 'side road', 'side roads'), count(t.light || 0, 'traffic light', 'traffic lights'), count(t.stop || 0, 'stop sign', 'stop signs'),
            count(t.yield || 0, 'give-way sign', 'give-way signs')].join(', '), !st.draw ? 'drawing from the map is switched off in the settings'
            : st.only ? 'the map only (a setting): the camera only finds the car\'s lane and the road users'
            : st.first === false ? 'the camera\'s lanes are drawn, the map adds to them (a setting)' : 'the map is drawn first; the camera overrides it only when sure'], C.text, 10);
    } else line('Along the road', [st.path.line && !st.path.own && !st.path.have ? 'no square of this road is on the head unit' : 'nothing to say yet'], C.dim, 10);
    line('Download', [d.landing ? 'writing the answer to the head unit, a square at a time' : d.state === 'working' ? (d.asking > 1 ? 'asking the server for ' + d.asking + ' squares in one question' : 'asking the server for a square') : d.state === 'waiting' ? 'waiting before the next question' : d.state,
        d.total ? d.done + ' fetched, ' + d.failed + ' failed, ' + d.left + ' to go, ' + megabytes(d.wire) + ' received' : '',
        d.lastMs !== null ? 'the last answer took ' + Math.round(d.lastMs / 100) / 10 + ' s' : '', d.note,
        // the car parks' own download, which takes turns with the roads'
        pd && pk.on && (parking || (pd.note && (pd.state === 'failed' || pd.state === 'stopped'))) ? 'car parks: ' + (pd.state === 'working' ? 'asking the server for a square' : pd.state === 'waiting' ? 'waiting for their turn' : pd.state) + (pd.left ? ', ' + pd.left + ' to go' : '') + (pd.note ? ', ' + pd.note : '') : ''],
        d.state === 'failed' ? C.bad : busy ? C.live : C.dim);
    // the map for 100 miles round the car (a setting) takes the place of the row on fetching while driving
    if (wd) line('100 miles round', [wd.total === null ? 'its squares are counted once the app knows where the car is' : wd.have + ' of ' + wd.total + ' squares are on the head unit (' + share + ' %)',
        wd.why === 'complete' ? 'complete' : wd.why || (busy ? 'being fetched, the nearest first' : 'about to go on'), megabytes(wd.bytes) + ' received today'],
        wd.why === 'complete' ? C.live : /^stopped: /.test(wd.why) ? C.bad : wd.why ? C.warn : C.live);
    else line('While driving', [st.fetch ? (st.allowed ? 'squares the road leads into are fetched as you go' : 'fetching as you go is on, but map downloads are switched off') : 'nothing is fetched while driving (a setting)'], C.dim);
    // The rows stand 21 px apart. Where the page has more to say than fits above its footnotes, 19 px and half the gaps.
    const tall = (pitch, q) => Math.max(1, q.rows.length) * pitch + (pitch === 21 ? q.gap : Math.round(q.gap / 2));
    const pitch = y + queued.reduce((n, q) => n + tall(21, q), 0) > (st.note ? 406 : 436) ? 19 : 21;
    queued.forEach(q => {
        cv.text(q.title, 44, y, 17, C.faint);
        q.rows.forEach((r, i) => cv.text(scene.fit(cv, r, 18, WIDE), 250, y + i * pitch, 18, q.colour));
        y += tall(pitch, q);
    });
    if (st.note) cv.text(scene.fit(cv, st.note, 19, 1500), 44, Math.min(y + 12, 412), 19, C.warn);
    if (wd) cv.text('The map for 100 miles round the car is fetched while the app runs, the nearest squares first: many hours, and much mobile data. It ends where the room the map may take (a setting) is used up. "Stop" holds it.', 44, 440, 17, C.dim);
    else cv.text('Two buttons change their names on this page. "Get map" fetches the 12 nearest squares that are missing (each about 5 km across); it is "Stop" while that runs.', 44, 440, 17, C.dim);
    cv.text('"Remove map", pressed twice, removes the map. Before the first download: Settings, "Allow map downloads from OpenStreetMap". The head unit needs the Store\'s internet uplink.', 44, 462, 17, C.dim);
    cv.text('A download names squares of the map to OpenStreetMap\'s public server, never the car\'s place. The car\'s position stays in the app: it is not sent, not shown and not logged.', 44, 484, 17, C.faint);
    cv.text('Map data (c) OpenStreetMap contributors, Open Database Licence. An answer can take the server half a minute or more.', 44, 506, 17, C.faint);
}
// What the two buttons with a job of their own on the Map data page are called there, and everywhere else.
function buttonNames(kind, st) {
    if (kind !== 'osm') return { BTN_MORE: 'More rows', BTN_LIVE: 'Live only' };
    const going = down => !!down && (down.state === 'working' || down.state === 'waiting');
    const busy = !!st && (going(st.down) || going(st.parks && st.parks.down));
    return { BTN_MORE: busy ? 'Stop' : 'Get map', BTN_LIVE: 'Remove map' };
}
function drawService(cv, svc, scroll) {
    const st = status(svc), rows = detailRows(svc);
    cv.text(svc.name.slice(0, 44), 44, TOP + 24, 26, C.text, { font: 'bold' });
    cv.text(svc.group + '   |   service 0x' + svc.id.toString(16).toUpperCase() + '   |   ' + st[0], 760, TOP + 24, 20, st[1]);
    cv.text(svc.iface.slice(0, 110), 44, TOP + 48, 15, C.faint);
    const per = DETAIL_ROWS * COLS, pagesOf = Math.max(1, Math.ceil(rows.length / per));
    const at = ((scroll % pagesOf) + pagesOf) % pagesOf;
    rows.slice(at * per, (at + 1) * per).forEach((row, i) => {
        const col = Math.floor(i / DETAIL_ROWS), y = TOP + 72 + (i % DETAIL_ROWS) * 20, x0 = 44 + col * 778;
        if (row.head) {
            cv.text(row.text.slice(0, 44), x0, y, 17, row.bad ? C.bad : row.live ? C.live : C.dim, { font: 'bold' });
            cv.text(row.right.slice(0, 36), x0 + 440, y, 15, row.bad ? C.bad : C.dim);
        } else {
            // a long name keeps its end, a long value keeps its start and its end
            cv.text(scene.fit(cv, row.text.slice(-46), 15, 370), x0 + 14, y, 15, C.dim);
            cv.text(scene.fit(cv, row.right, 15, 356), x0 + 400, y, 15, C.text);
        }
    });
    cv.text(rows.length + ' rows' + (pagesOf > 1 ? '   |   part ' + (at + 1) + '/' + pagesOf + ' ("More rows")' : '') +
        (svc.error ? '   |   ' + svc.error : ''), 44, 508, 17, C.faint);
}
function draw(cv, model) {
    cv.clear(C.bg);
    const list = pages(model.snapshot, model.liveOnly);
    const index = Math.min(Math.max(model.page, 0), list.length - 1), page = list[index];
    let names = buttonNames(page.kind, null);
    if (page.kind === 'scene') {
        // the scale of the camera's distances (gauge.js): measured by the app, or set by the owner
        const picture = scene.build(model.snapshot, { gap: model.gap || null });
        picture.trail = model.trail || [];   // how long each traffic-light colour code lasted
        picture.asked = model.asked || null; picture.frame = model.frame || '';
        // the car park the car is in, from the downloaded map and the car's own position (maps.lot)
        picture.lot = model.lot && model.lot.view ? model.lot.view : null; picture.lotWhy = model.lot ? model.lot.why || '' : '';
        // the road ahead as the map has it: named in the small print, and drawn from unless that is switched off
        // The map only (a setting, from 0.9.4): every lane, line and bend of the road is the downloaded map's, and the
        // camera only says which lane the car is in and where the road users are (steady.js). It takes the three
        // settings on drawing from the map with it: the road's course, the downloaded map, the map first.
        const only = model.mapOnly === true, osmOn = model.osmDraw !== false || only;
        picture.mapOnly = only;
        picture.road = model.ahead || null; picture.ahead = model.mapRoad === false && !only ? null : model.ahead || null;
        // The lane row. The navigation's own, where route guidance shows one: named in the small print either way, drawn
        // from unless that is switched off. Where the navigation shows none, the downloaded map's lanes for this road
        // take its place (maps.js), in the same form, unless drawing from the map is switched off.
        const navRow = picture.nav ? picture.nav.row : null, osm = model.osm || null;
        const mapRow = !navRow && osmOn && osm && osm.row ? osm.row : null;
        picture.osm = osm; picture.osmDraw = osmOn;
        const use = navRow ? (model.navLanes === false ? null : navRow) : mapRow;
        if (picture.nav || use) picture.nav = Object.assign({}, picture.nav, { row: use });
        // The road itself. From 0.9.3 the downloaded map's lanes for this stretch are the road that is drawn, and the
        // camera overrides them only where it is sure of something else (steady.js). Switched off, the camera's lanes
        // are the road and the map only adds to them, as up to 0.9.2.
        const laid = osmOn && osm && osm.road ? osm.road : null, first = model.mapFirst !== false || only;
        picture.laid = first ? laid : null;
        // The drive view is drawn from what the memory between frames makes of the picture; the
        // details view shows each moment as the car sent it, with every number.
        const memory = model.steady || null, seen = memory ? memory.update(picture, model.now) : null;
        picture.mapped = seen ? seen.mapped : null; picture.twins = seen ? seen.twins : ''; picture.kept = seen ? seen.kept : '';
        picture.laidOut = laid && !first ? Object.assign({}, laid, { used: false, why: 'the map first is switched off in the settings' }) : seen ? seen.laid : null;
        if (navRow && picture.nav && !picture.nav.row) picture.nav = Object.assign({}, picture.nav, { row: navRow });
        picture.rowShown = navRow ? model.navLanes !== false : true;
        picture.guided = navRow && model.navLanes === false ? { used: false, why: 'switched off in the settings' } : seen ? seen.guided : null;
        // what the map places ahead: side roads, traffic lights, stop signs
        const things = osmOn && osm ? osm.things : [];
        if (seen && !model.details) drive.drawDrive(cv, picture, Object.assign(seen, { whole: (n, v, s) => memory.whole(n, v, s), things: things, marks: model.marks !== false, less: model.less | 0 }), model.now, model.smooth === true);
        else scene.drawScene(cv, picture, model.now);
    }
    else if (page.kind === 'map') drawMap(cv, model.ahead || null, model);
    else if (page.kind === 'osm') {
        const st = model.mapData ? model.mapData() : null;
        drawOsm(cv, st, model.ahead || null, model.where ? model.where() : null);
        names = buttonNames('osm', st);
    }
    else if (page.kind === 'overview') drawOverview(cv, model.snapshot, page);
    else {
        const svc = model.snapshot.filter(s => s.iface === page.iface)[0];
        if (svc) drawService(cv, svc, model.scroll);
    }
    if (page.kind !== 'scene' || model.details || !model.steady) cv.text((index + 1) + '/' + list.length + (model.liveOnly ? '   live only' : ''), 1500, 508, 17, C.faint);
    return { index: index, count: list.length, kind: page.kind, names: names };
}
module.exports = { draw, pages, detailRows, drawMap, drawOsm, buttonNames, age, rate, status, W };
