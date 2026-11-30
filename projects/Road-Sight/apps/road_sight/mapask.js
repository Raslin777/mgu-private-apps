'use strict';
// The one question this app asks. Everything else it only listens to.
//
// The head unit runs a program, mapdataservice, that "will provide an API to OAP apps for an easy
// and straight forward way to access MPP Structure and attributes" (its package description). MPP
// is the most probable path: the road the car is expected to take, as a chain of map links. The
// service sends that chain by itself (field `mpp`, which the collector subscribes to). The road's
// shape and lane counts have to be asked for, link by link: getDataAttributesForLinks.
//
// That call reads from the navigation's map. It changes nothing, goes to the head unit's own
// program and not to the car, and can be switched off in the settings. The service's other method,
// configureMpp, changes how the service works for everyone and is never called.
//
// What is asked, one question at a time:
//   1. every attribute of the link the car is on, once, to learn which number brings what;
//   2. the road's attributes of the links ahead, in the direction the car drives them;
//   3. the lane counts of the same links in the other direction: the lanes against.
// Each link is asked about once and the answers are kept (ahead.js), so a car that drives on only
// asks about the link that has newly come into the path.
//
// Nothing here has run on a car. The attribute numbers are read from the name table inside the
// program (firmware 21-07): it is assumed, not confirmed, that the service's interface uses the
// same numbers.
const { Book, attributes, pathOf, idOf, keyOf } = require('./ahead');
const ATTRIBUTE = { 1: 'AbsoluteDirectionAngle', 2: 'AdasAccuracy', 3: 'AdminRoadClass', 4: 'AverageSpeedMap', 5: 'AverageSpeedWithTraffic',
    6: 'Bridge', 7: 'ControlledAccess', 8: 'CountryCode', 9: 'CrossingRestriction', 10: 'Curvature', 11: 'DangerousCurve', 12: 'DrivingSide',
    13: 'Forest', 14: 'FunctionalRoadClass', 15: 'LaneConnectivity', 16: 'LaneType', 17: 'NumberOfLanes', 18: 'Parking', 19: 'Ramp',
    20: 'Roundabout', 21: 'RouteType', 22: 'ShapePoints', 23: 'SlopePercent', 24: 'SpecialSpeed', 25: 'SpeedLimit', 26: 'SpeedLimitSource',
    27: 'SpeedLimitUnit', 28: 'StreetType', 29: 'TollGate', 30: 'TrafficLight', 31: 'TravelDirection', 32: 'Tunnel', 33: 'Urban',
    34: 'VariableSpeedSign', 35: 'WarningSign' };
const ROAD = [22, 17, 31, 28, 16, 15, 12, 30, 20, 19];   // the way the car drives: shape, lanes, direction of travel, road type, ...
const AGAINST = [17, 31, 16];                           // the other way: the lanes against
const SERVICE = 'MapData', FIELD = 'mpp', METHOD = 'getDataAttributesForLinks';
const GAP_MS = 3000;        // at most one question in this time
const CALL_MS = 4000;
const LINKS = 8;            // links of the path the app wants to know about
const RETRY_MS = 30000;     // a link that brought nothing is asked about again after this time
const FAILS_TO_REST = 3, REST_MS = 60000, RESTS_TO_STOP = 3;

function list(v) { return Array.isArray(v) ? v : []; }
// `against`: the links are asked about in the direction opposite to the one the car drives them in.
function question(links, ids, against) {
    return { linkFilter: links.map(l => ({ linkDescriptor: l.linkDescriptor, hasRange: false, range: { start: 0, end: 0 }, isPositiveDirection: (l.isPositiveDirection === true) !== (against === true) })),
        attributeFilter: ids.map(id => ({ attributeId: id, liveLayerProductIds: [] })) };
}
// A short account of an answer: which attribute numbers came back for the first link, and how many shape points.
function summary(answer) {
    const v = answer && typeof answer === 'object' ? answer : {}, links = list(v.linksAttributes);
    if (v.LinkRequestError !== undefined && !links.length) return 'refused: ' + String(v.LinkRequestError);
    if (!links.length) return 'empty';
    const attrs = attributes(links[0]), ids = Object.keys(attrs).map(Number).sort((a, b) => a - b);
    let points = 0;
    ids.forEach(id => attrs[id].forEach(a => { const c = a.value && a.value.coordinateListValue; if (Array.isArray(c)) points += c.length; }));
    return links.length + (links.length === 1 ? ' link' : ' links') + ', numbers ' + (ids.join(' ') || 'none') + (points ? ', ' + points + ' shape points' : '');
}
class MapAsk {
    constructor(signals, collector, log, options) {
        const opts = options || {};
        this.signals = signals; this.collector = collector; this.log = log;
        this.now = opts.now || Date.now; this.enabled = opts.enabled || (() => true);
        this.book = opts.book || new Book();
        this.asked = 0; this.answered = 0; this.failed = 0; this.streak = 0; this.rests = 0;
        this.busy = false; this.last = 0; this.restUntil = 0; this.stopped = false;
        this.surveyed = false; this.state = 'waiting for the path'; this.note = '';
    }
    // What to ask next about this path, or null when everything wanted is known.
    _next(path, now) {
        if (!this.surveyed) return { kind: 'survey', links: path.slice(0, 1), ids: Object.keys(ATTRIBUTE).map(Number), against: false };
        const book = this.book, head = path.slice(0, LINKS);
        const open = against => head.filter(l => {
            const id = idOf(l.linkDescriptor), positive = (l.isPositiveDirection === true) !== against;
            return !book.has(id, positive) && now - book.tried(id, positive) >= RETRY_MS;
        });
        const mine = open(false);
        if (mine.length) return { kind: 'ahead', links: mine, ids: ROAD, against: false };
        const other = open(true);
        return other.length ? { kind: 'against', links: other, ids: AGAINST, against: true } : null;
    }
    // Called about once a second. Asks one question when something about the path is not known yet, and never two at once.
    tick() {
        if (this.stopped) return false;
        if (!this.enabled()) { this.state = 'switched off'; return false; }
        const now = this.now();
        if (this.rests >= RESTS_TO_STOP) { this.state = 'given up: no answers'; return false; }
        if (this.busy || now < this.restUntil || now - this.last < GAP_MS) return false;
        const proxy = this.collector.proxyOf(SERVICE), path = pathOf(this.collector.valueOf(SERVICE, FIELD));
        if (!proxy) { this.state = 'map service not there'; return false; }
        if (!path.length) { this.state = 'waiting for the path'; return false; }
        const job = this._next(path, now);
        if (!job) { if (this.answered) this.state = 'answered'; return false; }
        const book = this.book, survey = job.kind === 'survey', way = l => (l.isPositiveDirection === true) !== job.against;
        this.busy = true; this.last = now; this.asked++; this.state = 'asking';
        let pending;
        try { pending = this.signals.call(proxy, METHOD, question(job.links, job.ids, job.against), CALL_MS); } catch (e) { pending = Promise.reject(e); }
        Promise.resolve(pending).then(answer => {
            this.busy = false;
            if (this.stopped) return;
            const at = this.now(), entries = list(answer && answer.linksAttributes), found = {};
            this.answered++; this.streak = 0; this.rests = 0; this.surveyed = true;
            this.collector.note(SERVICE, METHOD, answer);
            try {
                // each link's part of the answer is found by the link it names; an answer that names none is taken in the order asked
                const byName = entries.some(e => e && e.linkDescriptor);
                entries.forEach((e, i) => { const id = byName ? idOf(e && e.linkDescriptor) : job.links[i] ? idOf(job.links[i].linkDescriptor) : ''; if (id && !found[id]) found[id] = attributes(e); });
                if (survey && entries.length) book.numbers = Object.keys(attributes(entries[0])).map(Number).sort((a, b) => a - b);
                this.note = summary(answer); this.state = 'answered';
            } catch (e) {
                // an answer in a form this app does not expect: it stays listed as sent, and the links count as not answered
                this.note = 'not understood: ' + String(e && e.message || e).slice(0, 60); this.state = 'answered';
            }
            job.links.forEach(l => {
                const id = idOf(l.linkDescriptor);
                if (found[id] && Object.keys(found[id]).length) book.put(id, way(l), found[id], at); else book.miss(id, way(l), at);
            });
            book.keep(path.map(l => idOf(l.linkDescriptor)), at);
        }, error => {
            this.busy = false;
            if (this.stopped) return;
            this.failed++; this.streak++;
            const text = String(error && error.message || error).slice(0, 80);
            this.state = 'no answer: ' + text;
            this.collector.note(SERVICE, METHOD, undefined, text);
            // a survey that fails may fail on one number: after two tries the road's attributes are asked for instead
            if (survey && this.streak >= 2) this.surveyed = true;
            if (this.streak >= FAILS_TO_REST) { this.streak = 0; this.rests++; this.restUntil = this.now() + REST_MS; }
        });
        return true;
    }
    status() { return { asked: this.asked, answered: this.answered, failed: this.failed, state: this.state, note: this.note, links: this.book.size() }; }
    stop() { this.stopped = true; }
}
module.exports = { MapAsk, ATTRIBUTE, ROAD, AGAINST, pathOf, keyOf, question, summary, GAP_MS, REST_MS, RETRY_MS, LINKS };
