'use strict';
// The one question this app asks. Everything else it only listens to.
//
// The head unit runs a program, mapdataservice, that "will provide an API to OAP apps for an easy
// and straight forward way to access MPP Structure and attributes" (its package description). MPP
// is the most probable path: the road the car is expected to take, as a chain of map links. The
// service sends that chain by itself (field `mpp`, which the collector subscribes to). What the
// map holds for a link has to be asked for: getDataAttributesForLinks.
//
// That call reads from the navigation's map. It changes nothing, goes to the head unit's own
// program and not to the car, and can be switched off in the settings. The service's other method,
// configureMpp, changes how the service works for everyone and is never called.
//
// An app can ask for nine things, numbered 1 to 9 (ATTRIBUTE in ahead.js): the kind of street, the
// road class, the direction of travel, two average speeds, the speed limit, the shape points, a
// dangerous curve and a traffic light. The program turns any other number into "invalid" and
// sends nothing for it. Versions 0.6.0 to 0.7.0 asked for numbers from the program's own, longer
// list (12 to 31) and so got nothing: on the test car 712 questions were answered and none of
// them held a value. A lane count is not among the nine.
//
// Each link of the path ahead is asked about once, in the direction the car drives it, and the
// answer is kept (ahead.js): a car that drives on only asks about the links that have newly come
// into the path.
const { Book, attributes, pathOf, idOf, keyOf, ATTRIBUTE } = require('./ahead');
const ROAD = Object.keys(ATTRIBUTE).map(Number);   // all nine
const SERVICE = 'MapData', FIELD = 'mpp', METHOD = 'getDataAttributesForLinks';
const GAP_MS = 3000;        // at most one question in this time
const CALL_MS = 4000;
const LINKS = 8;            // links of the path the app wants to know about
const PER_ASK = 4;          // ... and how many of them one question names
const RETRY_MS = 30000;     // a link that brought nothing is asked about again after this time
const FAILS_TO_REST = 3, REST_MS = 60000, RESTS_TO_STOP = 3;

function list(v) { return Array.isArray(v) ? v : []; }
function question(links, ids) {
    return { linkFilter: links.map(l => ({ linkDescriptor: l.linkDescriptor, hasRange: false, range: { start: 0, end: 0 }, isPositiveDirection: l.isPositiveDirection === true })),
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
        this.state = 'waiting for the path'; this.note = '';
    }
    // The links to ask about next, or none when every link wanted is known.
    _next(path, now) {
        const book = this.book;
        return path.slice(0, LINKS).filter(l => {
            const id = idOf(l.linkDescriptor), positive = l.isPositiveDirection === true;
            return !book.has(id, positive) && now - book.tried(id, positive) >= RETRY_MS;
        }).slice(0, PER_ASK);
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
        const links = this._next(path, now);
        if (!links.length) { if (this.answered) this.state = this.book.answered() ? 'answered' : 'answered, with nothing in it'; return false; }
        const book = this.book;
        this.busy = true; this.last = now; this.asked++; this.state = 'asking';
        let pending;
        try { pending = this.signals.call(proxy, METHOD, question(links, ROAD), CALL_MS); } catch (e) { pending = Promise.reject(e); }
        Promise.resolve(pending).then(answer => {
            this.busy = false;
            if (this.stopped) return;
            const at = this.now(), entries = list(answer && answer.linksAttributes), found = {};
            this.answered++; this.streak = 0; this.rests = 0;
            this.collector.note(SERVICE, METHOD, answer);
            try {
                // each link's part of the answer is found by the link it names; where the names do not fit the
                // links asked about, or there are none, the parts are taken in the order asked
                const wanted = links.map(l => idOf(l.linkDescriptor)), named = entries.map(e => (e && e.linkDescriptor ? idOf(e.linkDescriptor) : ''));
                const byName = named.some(id => wanted.indexOf(id) >= 0);
                entries.forEach((e, i) => { const id = byName ? named[i] : wanted[i] || ''; if (id && !found[id]) found[id] = attributes(e); });
                this.note = summary(answer); this.state = 'answered';
            } catch (e) {
                // an answer in a form this app does not expect: it stays listed as sent, and the links count as not answered
                this.note = 'not understood: ' + String(e && e.message || e).slice(0, 60); this.state = 'answered';
            }
            links.forEach(l => {
                const id = idOf(l.linkDescriptor), positive = l.isPositiveDirection === true;
                if (found[id] && Object.keys(found[id]).length) book.put(id, positive, found[id], at); else book.miss(id, positive, at);
            });
            book.keep(path.map(l => idOf(l.linkDescriptor)), at);
            if (!book.answered()) this.state = 'answered, with nothing in it';
        }, error => {
            this.busy = false;
            if (this.stopped) return;
            this.failed++; this.streak++;
            const text = String(error && error.message || error).slice(0, 80);
            this.state = 'no answer: ' + text;
            this.collector.note(SERVICE, METHOD, undefined, text);
            if (this.streak >= FAILS_TO_REST) { this.streak = 0; this.rests++; this.restUntil = this.now() + REST_MS; }
        });
        return true;
    }
    status() { return { asked: this.asked, answered: this.answered, failed: this.failed, state: this.state, note: this.note, links: this.book.answered() }; }
    stop() { this.stopped = true; }
}
module.exports = { MapAsk, ATTRIBUTE, ROAD, pathOf, keyOf, question, summary, GAP_MS, REST_MS, RETRY_MS, LINKS, PER_ASK };
