'use strict';
const { icon, lightIcon, layout } = require('./artwork');
class Overlay {
    constructor(factory, log) {
        this.factory = factory; this.log = log; this.client = null;
        this.layers = {}; this.sent = {}; this.geometry = ''; this.link = 'Off'; this.target = ''; this.blocked = false;
        this.frames = { left: [icon('left', false), icon('left', true)], right: [icon('right', false), icon('right', true)] };
        this.lights = { red: lightIcon('red'), green: lightIcon('green') };
        this.lightRefused = '';   // why the renderer would not take the traffic light's layer; the indicators carry on without it
    }
    connect() {
        if (this.client) return;
        const cr = this.factory(); this.client = cr;
        this.link = 'Connecting to Cluster renderer';
        cr.on('ready', () => { this.link = 'Connected'; this.target = ''; });
        cr.on('disconnected', () => {
            // Remove replayable layers immediately. Reconnect must receive a new
            // controller tick and current signal validity before it can draw.
            this.clear(); this.link = 'Connecting to Cluster renderer';
        });
        cr.on('error', error => { this.link = 'Cluster renderer unavailable'; this.log.warn(String(error.message || error)); });
        cr.on('target', (name, state, holder, reason, guideDisabled, disabled) => {
            if (name !== 'hud') return;
            this.target = disabled ? 'HUD disabled by renderer guard' : state + (reason ? ': ' + reason : '');
            if (disabled) { this.blocked = true; this.clear(); }
        });
        cr.on('refused', (op, ref, reason) => {
            // the traffic light's layer alone refused: it goes, the blind-spot indicators stay
            if (ref && ref === this.layers.light) {
                this.lightRefused = 'Traffic light layer refused: ' + reason; this.log.warn(this.lightRefused);
                cr.drop(ref); delete this.layers.light; delete this.sent.light; return;
            }
            this.target = 'HUD request refused: ' + reason;
            this.blocked = true; this.clear(); this.log.warn(this.target);
        });
        cr.connect();
    }
    clear() {
        if (this.client) Object.keys(this.layers).forEach(side => this.client.drop(this.layers[side]));
        this.layers = {}; this.sent = {}; this.geometry = '';
    }
    close() {
        this.clear();
        if (this.client) { this.client.removeAllListeners(); this.client.close(); }
        this.client = null; this.blocked = false; this.target = ''; this.link = 'Off'; this.lightRefused = '';
    }
    // `light`: the traffic light as light.js reads it, or nothing.
    update(snapshot, settings, now, light) {
        if (settings.enabled !== true) { this.close(); return; }
        this.connect();
        const cr = this.client;
        if (!cr.ready || this.blocked) return;
        const geometry = layout(cr.targets, settings);
        if (!geometry) { this.clear(); this.target = 'HUD target not supported'; return; }
        const key = JSON.stringify(geometry);
        if (key !== this.geometry) { this.clear(); this.geometry = key; }
        for (const side of ['left', 'right']) {
            // Outlines are enabled-position markers, never an all-clear or a
            // claim that the warning source is available. Only fresh valid
            // active warning data can fill them.
            const severity = snapshot.valid && snapshot.active ? snapshot[side] : 0;
            const filled = severity > 0 && (severity === 1 || Math.floor(now / 250) % 2 === 0);
            const opacity = geometry.opacity * (filled ? 1 : 0.22);
            if (!this.layers[side]) {
                const ref = cr.image({ target: 'hud', klass: 'overlay', z: 0,
                    x: geometry[side], y: geometry[side + 'Y'], w: geometry.size, h: geometry.size,
                    iw: 64, ih: 64, fps: 4, opacity: opacity,
                    visible: false, exclusive: false, prewarm: false, contend: false, guide_hold: false });
                if (!ref) { this.blocked = true; this.target = 'HUD layer refused'; this.clear(); return; }
                this.layers[side] = ref;
            }
            const stamp = filled + ':' + opacity;
            if (this.sent[side] !== stamp) {
                cr.pixels(this.layers[side], null, this.frames[side][filled ? 1 : 0]);
                cr.set(this.layers[side], { visible: true, opacity: opacity }); this.sent[side] = stamp;
            }
        }
        // The traffic light: there only while the camera follows a light whose colour is known, red or green. No
        // outline, no placeholder: an empty place says nothing, and must never be read as "no red light".
        const on = settings.trafficLight !== false && !this.lightRefused;
        const colour = on && light && light.valid && this.lights[light.colour] ? light.colour : '';
        if (!on) {
            if (this.layers.light) { cr.drop(this.layers.light); delete this.layers.light; delete this.sent.light; }
        } else if (!colour) {
            if (this.layers.light && this.sent.light !== 'hidden') { cr.set(this.layers.light, { visible: false }); this.sent.light = 'hidden'; }
        } else {
            if (!this.layers.light) {
                const ref = cr.image({ target: 'hud', klass: 'overlay', z: 0,
                    x: geometry.light, y: geometry.lightY, w: geometry.size, h: geometry.size,
                    iw: 64, ih: 64, fps: 4, opacity: geometry.opacity,
                    visible: false, exclusive: false, prewarm: false, contend: false, guide_hold: false });
                if (!ref) { this.lightRefused = 'Traffic light layer refused'; this.log.warn(this.lightRefused); return; }
                this.layers.light = ref;
            }
            const stamp = colour + ':' + geometry.opacity;
            if (this.sent.light !== stamp) {
                cr.pixels(this.layers.light, null, this.lights[colour]);
                cr.set(this.layers.light, { visible: true, opacity: geometry.opacity }); this.sent.light = stamp;
            }
        }
    }
}
module.exports = { Overlay };
