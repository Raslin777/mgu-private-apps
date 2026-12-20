'use strict';
const is = (v, name, n) => v === name || v === n;
const top = s => s && is(s.application, 'TOPREARVIEW', 1);
const off = s => s && is(s.application, 'OFF', 0);
const free = s => top(s) && is(s.mode, 'FREE_CAMERA', 2);
// The two BMW channels use different numbers. Stage 4 is D, but gear 4
// is ambiguous (N/P). A numbered forward gear is reported as _1 to _9.
function selector(stage, gear) {
    const a = is(stage,'P',1) ? 'P' : is(stage,'N',3) ? 'N' : is(stage,'D',4) ? 'D' : null;
    const forward = (Number.isInteger(gear) && gear >= 5 && gear <= 13) ||
        (typeof gear === 'string' && /^_[1-9]$/.test(gear));
    const b = is(gear,'P',3) ? 'P' : is(gear,'N',1) ? 'N' : forward ? 'D' : null;
    if (is(stage,'R',2) || is(gear,'R',2)) return 'R';
    if (stage !== undefined && !a) return null;
    if (is(gear,'NP',4)) return a === 'N' || a === 'P' ? a : null;
    if (gear !== undefined && !b) return null;
    return a && b && a !== b ? null : a || b;
}

// Vehicle2.statusCarSpeed2 has 64 counts per km/h. Use the raw value
// for comparison so rounding the displayed speed cannot extend a session.
const COUNTS_PER_KMH = 64;
const LIMIT_KMH = 5;
const inactive = s => is(s, 'CAMERA_INACTIVE', 0);
const ready = s => is(s, 'CAMERA_READY', 2);
const matches = (s, i) => free(s) && s.perspective === i;

class Controller {
    constructor(io) {
        this.io = io;
        this.data = {};
        this.selection = null;
        this.message = '';
        this.job = this.pic = null;
        this.releasing = false;
        this.closed = false;
        this.revision = 0;
    }
    get(key) {
        const s = this.data[key];
        if (s && this.io.online(s.channel) && this.io.now()-s.time <= (key === 'speed' ? 700 : 1600)) return s.value;
    }
    position() { return selector(this.get('stage'),this.get('gear')); }
    block() {
        if (this.closed) return 'App stopped';
        if (this.releasing) return 'Closing camera';
        const speed = this.get('speed');
        if (!Number.isInteger(speed) || speed < 0 || speed >= 0xfffe) return 'Waiting for vehicle speed';
        const gear = this.position();
        if (!gear) return 'Waiting for gear position';
        if (gear === 'R') return 'Reverse selected';
        if (speed >= LIMIT_KMH*COUNTS_PER_KMH) return 'Available below '+LIMIT_KMH+' km/h';
        if (gear !== 'D' && speed > 0) return 'Stop in Park or Neutral';
        const j = this.job;
        if (j && gear !== j.gear) return 'Gear position changed';
        const state = this.get('state'), status = this.get('status');
        if (!state || status == null) return 'Waiting for camera status';
        if (!j || !j.sent) return off(state) && inactive(status) ? '' : 'Camera in use or unavailable';
        if (!ready(status) && !(j.starting && (inactive(status) || is(status,'CAMERA_INITIALIZING',1))))
            return 'Camera unavailable';
        if (matches(state,j.target)) return '';
        // ICAM2 uses 254 during a camera flight. Only tolerate it while
        // waiting for the requested free view, with the screen blank.
        if (j.starting && matches(state,254)) return '';
        if (j.starting && (j.previous == null ? off(state) : matches(state,j.previous))) return '';
        return '3D view unavailable';
    }
    update(channel,key,value) {
        if (this.closed) return;
        if (this.job) this.guard();
        this.data[key] = {channel,value:value === undefined ? null : value,time:this.io.now()};
        if (this.job) this.tick();
    }
    guard() {
        const j = this.job;
        if (!j) return false;
        const reason = !this.io.focused() ? 'View closed' : this.block() ||
            (this.io.now() >= j.expires ? 'View closed' :
                this.io.now() >= j.deadline ? (this.pic ? 'Camera stream interrupted' : 'Camera did not respond') : '');
        if (reason) this.finish(reason);
        return !reason;
    }
    press(key) {
        if (key === 'CANCEL') return this.finish('');
        if (!/^VIEW[1-8]$/.test(key) || !this.io.focused() || this.block()) return;
        const target = Number(key.slice(-1))-1;
        let j = this.job;
        if (j) {
            if (!this.guard()) return;
            if (j.target === target) return this.finish('');
            if (!this.pic) return;
            j.previous = j.target;
            this.clear();
        } else {
            j = this.job = {gear:this.position(),expires:this.io.now()+60000};
        }
        j.target = target;
        this.selection = target+1;
        j.starting = true;
        j.accepted = false;
        j.confirmedAt = null;
        j.deadline = this.io.now()+10000;
        this.message = j.feed ? 'Changing 3D view' : 'Opening 3D view';
        this.request(j);
    }
    async request(j) {
        const allowed = () => this.job === j && this.guard();
        try {
            if (j.cookie == null) {
                const result = await this.io.call('camera','clientAttach',{type:'CLIENT_INDIRECT'},allowed);
                const id = result && typeof result === 'object' ? result.cookie : result;
                if (!Number.isInteger(id) || id<0 || id>0xffffffff) throw Error('Invalid camera client');
                j.cookie = id;
                if (this.job !== j) return this.release(j);
            }
            if (!allowed()) return;
            const desiredState = {application:'TOPREARVIEW',mode:'FREE_CAMERA',perspective:j.target};
            await this.io.call('camera','changeState',{cookie:j.cookie,desiredState},() => {
                if (!allowed()) return false;
                j.sent = true;
                return true;
            });
            if (this.job !== j) return;
            j.accepted = true;
            this.tick();
        } catch (e) {
            this.io.log('Camera request failed: '+String(e));
            if (this.job === j) this.finish('Camera request declined');
            if (j.cookie == null) this.releasing = false;
        }
    }
    tick() {
        if (!this.guard()) return;
        const j = this.job;
        if (!j.starting || !j.accepted) return;
        if (!ready(this.get('status')) || !matches(this.get('state'),j.target)) {
            j.confirmedAt = null;
            return;
        }
        // Wait for a second fresh report of this exact free-camera angle.
        // Time alone cannot establish that the camera has settled.
        if (j.confirmedAt == null) j.confirmedAt = this.io.now();
        if (this.data.state.time < j.confirmedAt+300) return;
        j.starting = false;
        this.message = 'Waiting for 3D video';
        j.deadline = this.io.now()+7000;
        // Throw away the response already in flight at a switch.
        j.drain = !!j.feed;
        if (!j.feed) {
            j.feed = this.io.open(pic => {
                if (this.job !== j || !this.guard() || j.starting || j.drain) {
                    j.drain = false;
                    pic.data.fill(0);
                    return;
                }
                this.pic = pic;
                this.revision++;
                j.deadline = this.io.now()+900;
            }, reason => { if (this.job === j) this.finish(reason); });
        }
    }
    clear() {
        if (this.pic) this.pic.data.fill(0);
        this.pic = null;
        this.revision++;
        this.io.clear();
    }
    finish(reason) {
        const j = this.job;
        if (!j) return;
        this.job = null;
        this.message = reason;
        this.releasing = true;
        if (j.feed) j.feed.close();
        this.clear();
        // An outstanding attach will release its own cookie when it returns.
        if (j.cookie != null) this.release(j);
    }
    async release(j) {
        try {
            await this.io.call('camera','clientDetach',{cookie:j.cookie},() => true);
        } catch (e) {
            this.message = 'Camera release unconfirmed';
            this.io.log('Camera detach failed: '+String(e));
        }
        this.releasing = false;
    }
    stop() { this.closed = true; this.finish(''); }
}
module.exports = {Controller,selector,LIMIT_KMH};
