'use strict';
// Roads from OpenStreetMap for Crystal Deck Nav, from Road Sight 0.9.8 (osm.js)
// without the parts only Road Sight draws. Map data (c) OpenStreetMap
// contributors, Open Database Licence.
//
// The map is taken in squares of TILE degrees from a public Overpass server and
// kept in a slim form: drivable roads with the few tags used here. Nothing in
// this file talks to anything or touches a file.
const TILE = 0.05;      // degrees: a square of about 5.5 km by 4 km
const SCALE = 1e6;      // places are kept as whole millionths of a degree (11 cm)
// The roads a car drives on. A road is kept by its place in this list. Crystal Deck Nav's KINDS follow the same order.
const ROADS = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street',
    'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link'];

function index(v) { return Math.floor(v / TILE + 1e-9); }
// The square a place is in, by name: two whole numbers.
function keyOf(lat, lon) { return index(lat) + '_' + index(lon); }
function isKey(key) { return typeof key === 'string' && /^-?\d{1,4}_-?\d{1,4}$/.test(key); }
// Its south, west, north and east edge in degrees.
function boxOf(key) {
    const p = key.split('_').map(Number), r = v => Math.round(v * 1e4) / 1e4;
    return [r(p[0] * TILE), r(p[1] * TILE), r((p[0] + 1) * TILE), r((p[1] + 1) * TILE)];
}
// The question for one square, in the server's own language: each road's line, kind and lanes, nothing else.
// That is less than half of what the plain answer ("out tags geom") would send over the phone's connection.
function query(key) {
    return '[out:json][timeout:25];way["highway"~"^(' + ROADS.join('|') + ')$"](' + boxOf(key).join(',') + ');convert w ::id=id(),::geom=geom(),highway=t["highway"],lanes=t["lanes"],area=t["area"];out geom;';
}
function whole(v, low, high) { const n = typeof v === 'string' && /^\d{1,2}$/.test(v.trim()) ? Number(v) : typeof v === 'number' ? v : NaN; return n >= low && n <= high && Math.round(n) === n ? n : 0; }
// A road's places as { lat, lon }, from either form of answer: that list itself, or a line or ring of [lon, lat].
function placesOf(g) {
    if (Array.isArray(g)) return g;
    if (!g || !Array.isArray(g.coordinates)) return [];
    const line = g.type === 'LineString' ? g.coordinates : g.type === 'Polygon' && Array.isArray(g.coordinates[0]) ? g.coordinates[0] : [];
    return line.map(p => (Array.isArray(p) ? { lon: p[0], lat: p[1] } : null));
}
// The server's answer made slim: what is kept. Throws on anything that is not such an answer.
function slim(reply, key, day) {
    if (!reply || typeof reply !== 'object' || !Array.isArray(reply.elements)) throw new Error('not a map answer');
    const ways = [];
    reply.elements.forEach(e => {
        if (!e || (e.type !== 'way' && e.type !== 'w') || !e.tags || typeof e.tags !== 'object') return;
        const cls = ROADS.indexOf(e.tags.highway), flat = [];
        if (cls < 0 || e.tags.area === 'yes') return;
        placesOf(e.geometry).forEach(g => { if (g && typeof g.lat === 'number' && typeof g.lon === 'number' && Math.abs(g.lat) <= 90 && Math.abs(g.lon) <= 180) flat.push(Math.round(g.lat * SCALE), Math.round(g.lon * SCALE)); });
        if (flat.length < 4) return;
        // the first place whole, every further one as its step from the one before
        const p = [flat[0], flat[1]];
        for (let i = 2; i < flat.length; i += 2) p.push(flat[i] - flat[i - 2], flat[i + 1] - flat[i - 1]);
        const w = { i: typeof e.id === 'number' ? e.id : 0, c: cls, p: p }, lanes = whole(e.tags.lanes, 1, 12);
        if (lanes) w.l = lanes;
        ways.push(w);
    });
    return { v: 1, key: key, day: day, ways: ways };
}
// A slim square as the map uses it: every road with its line as [longitude, latitude]. Null for anything else.
function open(tile) {
    if (!tile || tile.v !== 1 || !Array.isArray(tile.ways)) return null;
    const ways = [];
    tile.ways.forEach(w => {
        if (!w || !Array.isArray(w.p) || w.p.length < 4 || w.p.length % 2) return;
        const pts = [];
        let lat = 0, lon = 0;
        for (let i = 0; i < w.p.length; i += 2) {
            lat = i ? lat + w.p[i] : w.p[0]; lon = i ? lon + w.p[i + 1] : w.p[1];
            pts.push([lon / SCALE, lat / SCALE]);
        }
        ways.push({ id: w.i || 0, rank: w.c, lanes: w.l || 0, pts: pts });
    });
    return { key: tile.key, day: tile.day, ways: ways };
}
module.exports = { TILE, SCALE, ROADS, keyOf, isKey, boxOf, query, slim, open };
