'use strict';
const is = (v, name, n) => v === name || v === n;
// Different SOME/IP bindings return names, wire values or {name,value}.
// Reject contradictory wrappers rather than treating an unknown state as idle.
const applications = {OFF:0,TOPREARVIEW:1,SIDEVIEW:2,RFK:3,OFFROAD:20,
    DR_STANDBY:50,DR_ACTIVE:51,DR_CRASH:52,REMOTE360:60,SIGNAL_UNFILLED:255};
const modes = {AUTOMATIC_CAMERA:0,FIXED_CAMERA:1,FREE_CAMERA:2,BIRDSEYE_VIEW:3,
    TRAILER_ZOOM:4,SIDEVIEW_FRONT:5,SIDEVIEW_REAR:6,MODE_RCP:7,MODE_PMA:8,CAR_WASH:9,
    DOOR_PROTECTION:10,RFK_REARVIEW:11,RFK_SIDEVIEW:12,RFK_TRAILER_ZOOM:13,MODE_OFFROAD:20,
    MODE_RFA:30,MODE_IDL:40,MODE_MOSAIK:50,MODE_AHA:60,SIGNAL_UNFILLED:255};
const statuses = {CAMERA_INACTIVE:0,CAMERA_INITIALIZING:1,CAMERA_READY:2,CAMERA_INHIBITED:3};
function code(v,names) {
    function scalar(x) {
        if (typeof x==='string' && Object.prototype.hasOwnProperty.call(names,x)) return names[x];
        if (typeof x==='string' && /^(0|[1-9][0-9]{0,2})$/.test(x)) x=Number(x);
        return Number.isInteger(x) && x>=0 && x<=255 ? x : null;
    }
    if (!v || typeof v!=='object') return scalar(v);
    if (v.name==null) return scalar(v.value);
    const n=scalar(v.name);
    return v.value==null || n===scalar(v.value) ? n : null;
}
function cameraState(s) {
    return {application:code(s.application,applications),mode:code(s.mode,modes),
        perspective:code(s.perspective,{})};
}
function idle(s) {
    return s.application===applications.OFF ||
        (s.application===applications.DR_STANDBY && s.mode===modes.MODE_MOSAIK &&
         s.perspective!=null && s.perspective<254);
}
function unavailable(s) {
    switch (s.application) {
    case 1: return 'Surround View reported active';
    case 2: return 'Side View reported active';
    case 3: return 'Rear camera reported active';
    case 20: return 'Off-road view reported active';
    case 50: return 'Waiting for recorder standby';
    case 51: return 'Drive Recorder reported active';
    case 52: return 'Crash recording reported active';
    case 60: return 'Remote 360 reported active';
    case 255: return 'Waiting for camera mode';
    default: return 'Unknown camera mode';
    }
}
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

const ready = s => s===statuses.CAMERA_READY;
const matches = (s, i) => s && s.application===applications.TOPREARVIEW &&
    s.mode===modes.FREE_CAMERA && s.perspective===i;
// These reports can only keep a pending selection alive. They never authorize
// the receiver. The ECU maintains separate destination and current indices.
function settling(s) {
    if (!s) return false;
    if (s.application===applications.SIGNAL_UNFILLED)
        return s.mode===modes.SIGNAL_UNFILLED && s.perspective===255;
    if (s.application!==applications.TOPREARVIEW || s.perspective==null) return false;
    if (![modes.AUTOMATIC_CAMERA,modes.FIXED_CAMERA,modes.FREE_CAMERA,
        modes.BIRDSEYE_VIEW,modes.SIGNAL_UNFILLED].includes(s.mode)) return false;
    return s.perspective<=7 || [12,253,254,255].includes(s.perspective);
}
function report(s,status) {
    const val=n=>n==null?'?':n;
    const link=['Inactive','Starting','Ready','Inhibited'][status] || 'Status '+val(status);
    return 'ICAM2 '+val(s.application)+' / '+val(s.mode)+' / '+val(s.perspective)+'   '+link;
}

class Controller {
    constructor(io) {
        this.io = io;
        this.data = {};
        this.selection = null;
        this.message = '';
        this.lastResponse = '';
        this.job = this.pic = null;
        this.releasing = false;
        this.closed = false;
        this.revision = 0;
        this.rate = 0;
    }
    // Pictures a second, over the last full second.
    count() {
        const t=this.io.now();
        if(!this.pic || !this.meter) {this.meter={since:t,n:0};this.rate=0;}
        this.meter.n++;
        if(t-this.meter.since>=1000) {
            this.rate=Math.round((this.meter.n-1)*1000/(t-this.meter.since));
            this.meter={since:t,n:1};
        }
    }
    get(key) {
        const s = this.data[key];
        if (s && this.io.online(s.channel) && this.io.now()-s.time <= (key === 'speed' ? 700 : 1600)) return s.value;
    }
    position() { return selector(this.get('stage'),this.get('gear')); }
    cameraLabel() {
        const s=this.get('state'), status=this.get('status');
        if (!s || status==null) return 'Checking camera';
        if (idle(s) && (ready(status) || status===statuses.CAMERA_INACTIVE))
            return s.application===applications.OFF ? 'Camera idle' : 'Drive Recorder on standby';
        return report(s,status);
    }
    block() {
        if (this.closed) return 'App stopped';
        if (this.releasing) return 'Closing camera';
        const issue=this.io.receiverIssue && this.io.receiverIssue();
        if (issue) return issue;
        const speed = this.get('speed');
        if (!Number.isInteger(speed) || speed < 0 || speed >= 0xfffe) return 'Waiting for vehicle speed';
        const gear = this.position();
        if (!gear) return 'Waiting for gear position';
        if (gear === 'R') return 'Reverse selected';
        // Drive has no app speed threshold. An inhibited, lost or changed
        // camera state still ends the session without a retry.
        if (gear !== 'D' && speed > 0) return 'Park and Neutral require a stop';
        const j = this.job;
        if (j && gear !== j.gear) return 'Gear position changed';
        const state = this.get('state'), status = this.get('status');
        if (status===statuses.CAMERA_INHIBITED) return 'Vehicle has inhibited the camera';
        if (!state || status == null) return 'Waiting for camera status';
        if (!ready(status) && status!==statuses.CAMERA_INACTIVE && status!==statuses.CAMERA_INITIALIZING)
            return 'Unknown camera status';
        if (!j || !j.sent) {
            if (status===statuses.CAMERA_INITIALIZING) return 'Camera starting';
            return idle(state) ? '' : unavailable(state);
        }
        if (!ready(status) && !j.starting) return 'Camera no longer ready';
        if (matches(state,j.target)) return '';
        if (j.starting && (settling(state) || (j.previous==null && idle(state)))) return '';
        if (idle(state)) return 'Camera returned to idle';
        if (state.application===applications.TOPREARVIEW)
            return j.starting ? 'Unexpected Surround View mode' : 'Camera left the selected 3D view';
        return unavailable(state);
    }
    update(channel,key,value) {
        if (this.closed) return;
        if (this.job) this.guard();
        if (key==='state' && value!=null) value=cameraState(value);
        if (key==='status') value=code(value,statuses);
        this.data[key] = {channel,value:value === undefined ? null : value,time:this.io.now()};
        if (this.job && this.job.sent && key==='state' && value && !idle(value))
            this.job.response=report(value,this.get('status'));
        if (this.job) this.tick();
    }
    guard() {
        const j = this.job;
        if (!j) return false;
        const reason = !this.io.focused() ? 'View closed' : this.block() ||
            (this.io.now() >= j.deadline ? (this.pic ? 'Camera stream interrupted' :
                !j.starting ? 'Timeout / '+j.receiver : j.response ? 'Selected 3D angle not confirmed' :
                'Camera did not respond') : '');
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
            j = this.job = {gear:this.position()};
        }
        j.target = target;
        j.began=this.io.now();
        this.lastResponse = j.response = '';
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
            if (this.job === j) this.finish(j.cookie==null ? 'Camera connection failed' : '3D request declined');
            if (j.cookie == null) this.releasing = false;
        }
    }
    tick() {
        if (!this.guard()) return;
        const j = this.job;
        if (!j.starting) return;
        if (!j.accepted) return;
        const s=this.get('state'), linked=ready(this.get('status'));
        if (!linked || !matches(s,j.target)) {
            j.confirmedAt = null;
            this.message=settling(s) ? 'Waiting for the selected angle' :
                j.feed ? 'Changing 3D view' : 'Opening 3D view';
            return;
        }
        this.message='Confirming 3D view';
        // Wait for a second fresh report of this exact free-camera angle.
        // Time alone cannot establish that the camera has settled.
        if (j.confirmedAt == null) j.confirmedAt = this.io.now();
        if (this.data.state.time < j.confirmedAt+300) return;
        j.starting = false;
        this.message = j.receiver = j.feed ? 'Waiting for 3D video' : 'Connecting to receiver';
        j.deadline = this.io.now()+9000;
        // Throw away the response already in flight at a switch.
        j.drain = !!j.feed;
        if (!j.feed) {
            j.feed = this.io.open(pic => {
                if (this.job !== j || !this.guard() || j.starting || j.drain) {
                    j.drain = false;
                    pic.data.fill(0);
                    return;
                }
                this.count();
                this.pic = pic;
                this.revision++;
                j.deadline = this.io.now()+900;
            }, reason => { if (this.job === j) this.finish(reason); }, stage => {
                if(this.job!==j) return;
                this.io.log('View '+this.selection+' +'+(this.io.now()-j.began)+'ms '+stage);
                j.receiver=stage;
                if(!j.starting && !this.pic) this.message=stage;
            });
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
        this.lastResponse = reason ? j.response : '';
        if(reason) this.io.log('View '+this.selection+' +'+(this.io.now()-j.began)+'ms '+reason+' '+j.response);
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
module.exports = {Controller,selector};
