'use strict';
// The one question this app asks. Everything else it only listens to.
//
// The head unit runs a program, mapdataservice, that "will provide an API to OAP apps for an easy
// and straight forward way to access MPP Structure and attributes" (its package description). MPP
// is the most probable path: the road the car is expected to take, as a chain of map links. The
// service sends that chain by itself (field `mpp`, which the collector subscribes to). The road's
// shape, lane count and curvature have to be asked for, link by link: getDataAttributesForLinks.
//
// That call reads from the navigation's map. It changes nothing, goes to the head unit's own
// program and not to the car, and can be switched off in the settings. The service's other method,
// configureMpp, changes how the service works for everyone and is never called.
//
// Nothing here has run on a car. The attribute numbers are read from the name table inside the
// program (firmware 21-07): it is assumed, not confirmed, that the service's interface uses the
// same numbers. The first question therefore asks for every number on one link, and the answer
// shows which number brings what.
const ATTRIBUTE = { 1: 'AbsoluteDirectionAngle', 2: 'AdasAccuracy', 3: 'AdminRoadClass', 4: 'AverageSpeedMap', 5: 'AverageSpeedWithTraffic',
    6: 'Bridge', 7: 'ControlledAccess', 8: 'CountryCode', 9: 'CrossingRestriction', 10: 'Curvature', 11: 'DangerousCurve', 12: 'DrivingSide',
    13: 'Forest', 14: 'FunctionalRoadClass', 15: 'LaneConnectivity', 16: 'LaneType', 17: 'NumberOfLanes', 18: 'Parking', 19: 'Ramp',
    20: 'Roundabout', 21: 'RouteType', 22: 'ShapePoints', 23: 'SlopePercent', 24: 'SpecialSpeed', 25: 'SpeedLimit', 26: 'SpeedLimitSource',
    27: 'SpeedLimitUnit', 28: 'StreetType', 29: 'TollGate', 30: 'TrafficLight', 31: 'TravelDirection', 32: 'Tunnel', 33: 'Urban',
    34: 'VariableSpeedSign', 35: 'WarningSign' };
const ROAD = [22, 17, 10, 16, 28, 30, 20, 19, 31];   // what the picture could use: shape, lanes, curvature, lane types, ...
const SERVICE = 'MapData', FIELD = 'mpp', METHOD = 'getDataAttributesForLinks';
const GAP_MS = 5000;        // at most one question in this time
const CALL_MS = 4000;
const LINKS = 6;            // links of the path asked about at once
const FAILS_TO_REST = 3, REST_MS = 60000, RESTS_TO_STOP = 3;

function list(v) { return Array.isArray(v) ? v : []; }
// The path as the service sends it; the value may sit one level down.
function pathOf(value) {
    const v = value && typeof value === 'object' ? (value.mainPathLinks !== undefined ? value : value.value || value.mpp || null) : null;
    return v && typeof v === 'object' ? list(v.mainPathLinks).filter(l => l && typeof l === 'object' && l.linkDescriptor) : [];
}
function keyOf(link) {
    const d = link.linkDescriptor || {}, t = d.tileDescriptor || {};
    return [t.productId, t.tileId, t.updateRegionId, d.linkId, link.isPositiveDirection ? 1 : 0].join('/');
}
function question(links, ids) {
    return { linkFilter: links.map(l => ({ linkDescriptor: l.linkDescriptor, hasRange: false, range: { start: 0, end: 0 }, isPositiveDirection: l.isPositiveDirection === true })),
        attributeFilter: ids.map(id => ({ attributeId: id, liveLayerProductIds: [] })) };
}
// A short account of an answer, for the picture's small print: which attribute numbers came back
// for the first link, and how many shape points.
function summary(answer) {
    const v = answer && typeof answer === 'object' ? answer : {}, links = list(v.linksAttributes);
    if (v.LinkRequestError !== undefined && !links.length) return 'refused: ' + String(v.LinkRequestError);
    if (!links.length) return 'empty';
    const first = links[0] || {}, map = first.attributeMap;
    const entries = Array.isArray(map) ? map.map(e => (Array.isArray(e) ? e : [e && e.key, e && e.value]))
        : map && typeof map === 'object' ? Object.keys(map).map(k => [k, map[k]]) : [];
    const ids = entries.map(e => Number(e[0])).filter(n => isFinite(n)).sort((a, b) => a - b);
    let points = 0;
    entries.forEach(e => list(e[1]).forEach(a => { const c = a && a.value && a.value.coordinateListValue; if (Array.isArray(c)) points += c.length; }));
    return links.length + (links.length === 1 ? ' link' : ' links') + ', numbers ' + (ids.join(' ') || 'none') + (points ? ', ' + points + ' shape points' : '');
}
class MapAsk {
    constructor(signals, collector, log, options) {
        const opts = options || {};
        this.signals = signals; this.collector = collector; this.log = log;
        this.now = opts.now || Date.now; this.enabled = opts.enabled || (() => true);
        this.asked = 0; this.answered = 0; this.failed = 0; this.streak = 0; this.rests = 0;
        this.busy = false; this.last = 0; this.restUntil = 0; this.stopped = false;
        this.seen = ''; this.surveyed = false; this.state = 'waiting for the path'; this.note = '';
    }
    // Called about once a second. Asks when the path has a new first link, and never twice at once.
    tick() {
        if (this.stopped) return false;
        if (!this.enabled()) { this.state = 'switched off'; return false; }
        const now = this.now();
        if (this.rests >= RESTS_TO_STOP) { this.state = 'given up: no answers'; return false; }
        if (this.busy || now < this.restUntil || now - this.last < GAP_MS) return false;
        const proxy = this.collector.proxyOf(SERVICE), path = pathOf(this.collector.valueOf(SERVICE, FIELD));
        if (!proxy) { this.state = 'map service not there'; return false; }
        if (!path.length) { this.state = 'waiting for the path'; return false; }
        const key = keyOf(path[0]);
        if (key === this.seen && this.surveyed) return false;
        // first every attribute of one link, to learn the numbers; after that the road's attributes of the links ahead
        const survey = !this.surveyed, ids = survey ? Object.keys(ATTRIBUTE).map(Number) : ROAD;
        const links = survey ? path.slice(0, 1) : path.slice(0, LINKS);
        this.busy = true; this.last = now; this.asked++; this.state = 'asking';
        let pending;
        try { pending = this.signals.call(proxy, METHOD, question(links, ids), CALL_MS); } catch (e) { pending = Promise.reject(e); }
        Promise.resolve(pending).then(answer => {
            this.busy = false;
            if (this.stopped) return;
            this.answered++; this.streak = 0; this.rests = 0; this.seen = key; this.surveyed = true;
            this.note = summary(answer); this.state = 'answered';
            this.collector.note(SERVICE, METHOD, answer);
        }, error => {
            this.busy = false;
            if (this.stopped) return;
            this.failed++; this.streak++;
            const text = String(error && error.message || error).slice(0, 80);
            this.state = 'no answer: ' + text;
            this.collector.note(SERVICE, METHOD, undefined, text);
            // a survey that fails may fail on one number: the next question asks for the road's attributes only
            if (survey && this.streak >= 2) this.surveyed = true;
            if (this.streak >= FAILS_TO_REST) { this.streak = 0; this.rests++; this.restUntil = this.now() + REST_MS; }
        });
        return true;
    }
    status() { return { asked: this.asked, answered: this.answered, failed: this.failed, state: this.state, note: this.note }; }
    stop() { this.stopped = true; }
}
module.exports = { MapAsk, ATTRIBUTE, ROAD, pathOf, keyOf, question, summary, GAP_MS, REST_MS };
