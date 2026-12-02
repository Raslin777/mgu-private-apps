'use strict';
// Roads from OpenStreetMap, for what neither the car nor BMW's map service gives an app: how many
// lanes a road has, the arrows painted in them, where side roads join, and where traffic lights
// and stop signs stand. Map data (c) OpenStreetMap contributors, Open Database Licence.
//
// The map is taken in squares of TILE degrees from the public Overpass server, one request a
// square, and kept on the head unit in a slim form: drivable roads only, with the few tags used
// here. Nothing in this file talks to anything or touches a file: it makes the question, reads
// the answer and knows what a road's tags mean.
const TILE = 0.05;      // degrees: a square of about 5.5 km by 4 km
const SCALE = 1e6;      // places are kept as whole millionths of a degree (11 cm)
// The roads a car drives on, in the order of their weight. No service roads, tracks or paths.
const ROADS = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street',
    'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link'];
const CONTROLS = { traffic_signals: 'light', stop: 'stop', give_way: 'yield', mini_roundabout: 'circle' };
const CONTROL_KEYS = Object.keys(CONTROLS);

function index(v) { return Math.floor(v / TILE + 1e-9); }
// The square a place is in, by name: two whole numbers.
function keyOf(lat, lon) { return index(lat) + '_' + index(lon); }
function isKey(key) { return typeof key === 'string' && /^-?\d{1,4}_-?\d{1,4}$/.test(key); }
// Its south, west, north and east edge in degrees.
function boxOf(key) {
    const p = key.split('_').map(Number), r = v => Math.round(v * 1e4) / 1e4;
    return [r(p[0] * TILE), r(p[1] * TILE), r((p[0] + 1) * TILE), r((p[1] + 1) * TILE)];
}
// The squares round one, the nearest first: the square itself, then ring after ring, `count` in all.
function around(key, count) {
    const p = key.split('_').map(Number), out = [];
    for (let ring = 0; out.length < count && ring < 40; ring++) {
        const cells = [];
        for (let a = -ring; a <= ring; a++) for (let b = -ring; b <= ring; b++) if (Math.max(Math.abs(a), Math.abs(b)) === ring) cells.push([a, b]);
        cells.sort((m, n) => (m[0] * m[0] + m[1] * m[1]) - (n[0] * n[0] + n[1] * n[1]));
        cells.forEach(c => { if (out.length < count) out.push((p[0] + c[0]) + '_' + (p[1] + c[1])); });
    }
    return out;
}
// The question for one square, in the Overpass server's own language: the roads with their tags and their
// line, and the traffic lights, stop signs and give-way signs.
function query(key) {
    const b = boxOf(key).join(',');
    return '[out:json][timeout:25];(way["highway"~"^(' + ROADS.join('|') + ')$"](' + b + ');node["highway"~"^(' + CONTROL_KEYS.join('|') + ')$"](' + b + '););out tags geom qt;';
}

function whole(v, low, high) { const n = typeof v === 'string' && /^\d{1,2}$/.test(v.trim()) ? Number(v) : typeof v === 'number' ? v : NaN; return n >= low && n <= high && Math.round(n) === n ? n : 0; }
// 1: only along the way as it is mapped; -1: only against it; 0: both ways.
function onewayOf(t) {
    const v = String(t.oneway === undefined ? '' : t.oneway);
    if (v === 'yes' || v === 'true' || v === '1') return 1;
    if (v === '-1' || v === 'reverse') return -1;
    if (v === 'no' || v === 'false' || v === '0') return 0;
    return t.highway === 'motorway' || t.junction === 'roundabout' || t.junction === 'circular' ? 1 : 0;
}
// Which direction of travel a sign stands for: 1 along its road as mapped, -1 against, 0 not said.
function facing(t) {
    const v = String(t.direction || t['traffic_signals:direction'] || '');
    return v === 'forward' ? 1 : v === 'backward' ? -1 : 0;
}
// The arrows of a road's lanes as mapped, kept only in the form the map documents: lanes parted by "|", arrows by ";".
function turnText(v) { return typeof v === 'string' && v.length <= 160 && /^[a-z_;|]+$/.test(v) ? v : ''; }
// The Overpass server's answer for one square, made slim: what is kept on the head unit. Throws on anything
// that is not such an answer.
function slim(reply, key, day) {
    if (!reply || typeof reply !== 'object' || !Array.isArray(reply.elements)) throw new Error('not a map answer');
    const ways = [], nodes = [];
    reply.elements.forEach(e => {
        if (!e || typeof e !== 'object' || !e.tags || typeof e.tags !== 'object') return;
        const t = e.tags;
        if (e.type === 'way' && Array.isArray(e.geometry)) {
            const cls = ROADS.indexOf(t.highway);
            if (cls < 0 || t.area === 'yes') return;
            const flat = [];
            e.geometry.forEach(g => { if (g && typeof g.lat === 'number' && typeof g.lon === 'number' && Math.abs(g.lat) <= 90 && Math.abs(g.lon) <= 180) flat.push(Math.round(g.lat * SCALE), Math.round(g.lon * SCALE)); });
            if (flat.length < 4) return;
            // the first place whole, every further one as its step from the one before
            const p = [flat[0], flat[1]];
            for (let i = 2; i < flat.length; i += 2) p.push(flat[i] - flat[i - 2], flat[i + 1] - flat[i - 1]);
            const w = { i: typeof e.id === 'number' ? e.id : 0, c: cls, p: p }, one = onewayOf(t);
            if (one) w.o = one;
            if (t.junction === 'roundabout' || t.junction === 'circular') w.r = 1;
            const l = whole(t.lanes, 1, 12), f = whole(t['lanes:forward'], 1, 12), b = whole(t['lanes:backward'], 1, 12), both = whole(t['lanes:both_ways'], 1, 2);
            if (l) w.l = l;
            if (f) w.f = f;
            if (b) w.b = b;
            if (both) w.m = both;
            const turn = turnText(t['turn:lanes']), tf = turnText(t['turn:lanes:forward']), tb = turnText(t['turn:lanes:backward']);
            if (turn) w.t = turn;
            if (tf) w.tf = tf;
            if (tb) w.tb = tb;
            const layer = typeof t.layer === 'string' && /^-?\d$/.test(t.layer) ? Number(t.layer) : t.bridge && t.bridge !== 'no' ? 1 : t.tunnel && t.tunnel !== 'no' ? -1 : 0;
            if (layer) w.y = layer;
            ways.push(w);
        } else if (e.type === 'node' && CONTROLS[t.highway] && typeof e.lat === 'number' && typeof e.lon === 'number') {
            nodes.push([CONTROL_KEYS.indexOf(t.highway), facing(t), Math.round(e.lat * SCALE), Math.round(e.lon * SCALE)]);
        }
    });
    return { v: 1, key: key, day: day, ways: ways, nodes: nodes };
}
// A slim square as the rest of the app uses it: every road with its line as [longitude, latitude] in degrees.
// Returns null for anything that is not a slim square of this form.
function open(tile) {
    if (!tile || tile.v !== 1 || !Array.isArray(tile.ways) || !Array.isArray(tile.nodes)) return null;
    const ways = [];
    tile.ways.forEach(w => {
        if (!w || !Array.isArray(w.p) || w.p.length < 4 || w.p.length % 2) return;
        const pts = [];
        let lat = 0, lon = 0;
        for (let i = 0; i < w.p.length; i += 2) {
            lat = i ? lat + w.p[i] : w.p[0]; lon = i ? lon + w.p[i + 1] : w.p[1];
            pts.push([lon / SCALE, lat / SCALE]);
        }
        ways.push({ id: w.i, cls: ROADS[w.c] || 'residential', rank: w.c, one: w.o || 0, round: w.r === 1, lanes: w.l || 0, f: w.f || 0, b: w.b || 0, middle: w.m || 0,
            turn: w.t || '', tf: w.tf || '', tb: w.tb || '', layer: w.y || 0, pts: pts });
    });
    const nodes = tile.nodes.filter(n => Array.isArray(n) && n.length >= 4 && CONTROL_KEYS[n[0]]).map(n => ({ kind: CONTROLS[CONTROL_KEYS[n[0]]], facing: n[1] || 0, at: [n[3] / SCALE, n[2] / SCALE] }));
    return { key: tile.key, day: tile.day, ways: ways, nodes: nodes };
}

// The arrows painted in the lanes, from the left: one list of directions for each lane, in the names the lane row
// of the navigation uses. "none" and an empty place are a lane without an arrow.
const ARROW = { through: 'STRAIGHT_ON', left: 'LEFT', slight_left: 'SLIGHT_LEFT', sharp_left: 'HARD_LEFT', right: 'RIGHT', slight_right: 'SLIGHT_RIGHT',
    sharp_right: 'HARD_RIGHT', reverse: 'UTURN_LEFT' };
function arrowsOf(text) {
    if (!text) return null;
    return text.split('|').map(lane => lane.split(';').map(a => ARROW[a]).filter((a, i, all) => a && all.indexOf(a) === i));
}
// The lanes a road has in the direction driven. `forward`: driven along the way as it is mapped.
//   n        how many, or null where the map does not say
//   arrows   the arrows of each lane from the left, or null
//   how      '' where the map says it for this direction; else what was assumed
function lanesFor(way, forward) {
    const along = way.one === 1 ? forward : way.one === -1 ? !forward : null;   // on a one-way road: driven the right way?
    if (along === false) return { n: null, arrows: null, how: 'against a one-way road' };
    let n = null, how = '', arrows;
    if (along) { n = way.lanes || (forward ? way.f : way.b) || null; arrows = arrowsOf(way.turn || (forward ? way.tf : way.tb)); }
    else {
        n = (forward ? way.f : way.b) || null;
        arrows = arrowsOf(forward ? way.tf : way.tb);
        if (!n && way.lanes) {
            // only the total is mapped: the lanes that are for both directions come off, the rest is shared out evenly;
            // an odd rest is taken as having one lane in the middle for turning
            const rest = way.lanes - way.middle;
            n = rest <= 1 ? 1 : rest % 2 ? (rest - 1) / 2 : rest / 2;
            how = rest % 2 && rest > 1 ? 'half of ' + rest + ', taking one as a middle lane' : 'half of ' + way.lanes;
        }
    }
    if (arrows && !n) n = arrows.length;
    if (arrows && arrows.length !== n) arrows = null;        // arrows that do not fit the count are not used
    if (arrows && !arrows.some(a => a.length)) arrows = null;
    return { n: n, arrows: arrows, how: how };
}
module.exports = { TILE, ROADS, CONTROLS, keyOf, isKey, boxOf, around, query, slim, open, lanesFor, arrowsOf, onewayOf };
