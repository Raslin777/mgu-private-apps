'use strict';
const { IFACE, FIELD, MIRROR_EVENT } = require('./warnings');
const { stageOf } = require('./probe');
class WarningSource {
    constructor(signals, state, log, change, options) {
        const opts = options || {};
        this.signals = signals; this.state = state; this.log = log; this.change = change;
        this.iface = opts.iface || IFACE; this.event = opts.event || FIELD;
        this.withMirror = opts.mirror !== false; this.update = opts.update || (raw => this.state.update(raw));
        // what the log calls this source, and what of a sample is logged when it changes
        this.label = opts.label || 'blind-spot';
        this.describe = opts.describe || (sample => sample && { qualifier: sample.qualifier, left: sample.left, right: sample.right });
        this.p = null; this.stopped = false; this.last = ''; this.lastMirror = ''; this.generation = 0; this.providerAvailable = null;
        this.stage = 'starting'; this.error = '';
    }
    async start() {
        const generation = ++this.generation;
        let p = null;
        try {
            p = await this.signals.proxy(this.iface, '1');
            if (this.stopped || generation !== this.generation) { if (p.shutdown) await p.shutdown(); return; }
            this.p = p;
            const live = fn => data => { if (!this.stopped && generation === this.generation) { fn(data); this.change(); } };
            await this.signals.onAvailable(p, live(on => { this.providerAvailable = on === true; this.state.availability(on); }));
            await this.signals.on(p, this.event, live(raw => {
                if (this.providerAvailable === false) return;
                this.update(raw);
                const key = JSON.stringify(this.describe(this.state.sample));
                if (key !== this.last) { this.last = key; this.log.info(this.label + ' ' + this.iface + ': ' + key); }
            }), this.log);
            this.stage = 'subscribed';
            // Failure to subscribe to the optional raw mirror event must not take
            // away the typed warning field. Raw values are shown on the HU only.
            if (this.withMirror) try { await this.signals.on(p, MIRROR_EVENT, live(raw => {
                if (this.providerAvailable === false) return;
                this.state.updateMirror(raw);
                const mirror = this.state.mirror, key = JSON.stringify({ left: mirror.left, right: mirror.right });
                if (key !== this.lastMirror) { this.lastMirror = key; this.log.info('blind-spot raw mirror event: ' + key); }
            }), this.log); }
            catch (e) { this.log.warn('raw mirror event unavailable: ' + e.message); }
        } catch (e) {
            this.stage = stageOf(e); this.error = String(e && e.message || e).slice(0, 70);
            this.state.availability(false); this.change();
            this.log.warn(this.label + ' subscription ' + this.iface + ': ' + String(e.message || e));
            if (p && p.shutdown) await Promise.resolve(p.shutdown()).catch(() => {});
            this.p = null;
        }
    }
    // How far this subscription got: used by the check page.
    status() { return { stage: this.stage, offered: this.providerAvailable, events: this.state.updates || 0, error: this.error }; }
    stop() {
        this.stopped = true; this.generation++;
        this.state.availability(false);
        const p = this.p; this.p = null;
        if (p && p.shutdown) Promise.resolve().then(() => p.shutdown()).catch(() => {});
    }
}
module.exports = { WarningSource };
