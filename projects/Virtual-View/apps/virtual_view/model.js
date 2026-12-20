'use strict';

// HmiMain3D uses 20251 for the parking player. Its free-camera tile
// accepts 0..7 as individual perspectives. 99 is not a numbered preset.
const PARKING = 20251;
const is = (v, name, n) => v === name || v === n;
const top = s => s && is(s.application, 'TOPREARVIEW', 1);
const off = s => s && is(s.application, 'OFF', 0);
const free = s => top(s) && is(s.mode, 'FREE_CAMERA', 2);
const regular = s => top(s) && (free(s) || is(s.mode,'AUTOMATIC_CAMERA',0) ||
    is(s.mode,'FIXED_CAMERA',1) || is(s.mode,'BIRDSEYE_VIEW',3));
const video = v => is(v,'VIDEO_ACTIVE',2);
const parking = v => v && v.visibleContext === PARKING;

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

class Controller {
    constructor(io) {
        this.io = io;
        this.data = {};
        this.sequence = 0;
        this.job = null;
        this.closed = false;
        this.selection = null;
        this.message = '';
    }
    get(key, since) {
        const s = this.data[key];
        if (s && s.seq > (since || 0) && this.io.online(s.channel) &&
            this.io.now() - s.time <= 1600) return s.value;
    }
    block() {
        if (this.closed) return 'App stopped';
        const speed = this.get('speed');
        if (speed !== 0) return speed > 0 && speed < 65535 ? 'Stop the vehicle' : 'Waiting for zero speed';
        const position = selector(this.get('stage'), this.get('gear'));
        if (position === 'R') return 'BMW rear camera in control';
        if (!position) return 'Waiting for gear position';
        if (this.job && this.job.position !== position) return 'Gear position changed';
        const s = this.get('state');
        if (!s) return 'Waiting for Surround View';
        if (!off(s) && !regular(s)) return 'BMW camera busy';
        const degraded = this.get('degraded');
        if (degraded !== undefined && !is(degraded,'NO_DEGRADATION',0)) return 'Check Surround View';
        if (!Number.isInteger((this.get('context') || {}).visibleContext)) return 'Waiting for iDrive';
        return '';
    }
    update(channel, key, value) {
        if (this.closed) return;
        // Catch gaps even when the first new sample beats the timer.
        if (this.job && this.block()) this.finish(this.block());
        this.data[key] = {channel, value:value === undefined ? null : value,
            time:this.io.now(), seq:++this.sequence};
        const j = this.job;
        if (!j) return;
        if (this.block()) return this.finish(this.block());
        if (key === 'state') {
            if (j.active && off(value)) return this.finish('BMW closed the camera.');
            if (regular(value)) j.active = true;
            if (j.matched && (!free(value) || value.perspective !== j.angle))
                return this.finish('BMW changed the camera angle.');
        }
        if (key === 'context') {
            if (j.entered && !parking(value)) return this.finish('Parking View closed.');
            if (!j.entered && parking(value)) {
                j.entered = true;
                j.since = this.sequence - 1;
            }
        }
    }
    finish(message) {
        this.job = null;
        this.message = message;
        this.io.log(message);
    }
    stop() { this.closed = true; this.job = null; }
    press(key) {
        if (this.closed || !this.io.focused()) return;
        if (this.job) {
            if (key === 'CANCEL') this.finish('Request cancelled.');
            return;
        }
        if (!/^VIEW[1-8]$/.test(key) || this.block()) return;
        this.selection = Number(key[4]);
        const now = this.io.now();
        this.job = {angle:this.selection - 1, start:now, expires:now + 7500,
            position:selector(this.get('stage'),this.get('gear')),
            entered:parking(this.get('context')), active:regular(this.get('state')),
            since:this.sequence, pending:false, assisted:false, launched:false, sent:false};
        this.message = 'Opening BMW Parking View...';
        this.tick();
    }
    // Every call is guarded again in the kit queue. A successful method
    // return is never treated as evidence of a picture on the screen.
    send(j, channel, method, params, ready) {
        j.pending = true;
        const allowed = () => this.job === j && !this.block() && this.io.now() < j.expires && ready();
        this.io.call(channel, method, params, () => {
            if (!allowed()) return false;
            j.since = this.sequence;
            return true;
        }).then(reply => {
            if (this.job !== j) return;
            j.pending = false;
            const code = reply && reply.errorCode;
            if (channel === 'launcher' && code !== undefined &&
                !is(code,'OK',0) && !is(code,'NO_CHANGE',3)) {
                this.io.log('iDrive response ' + code);
                return this.finish('iDrive declined the parking screen request.');
            }
            this.io.log(method + ' dispatched for view ' + (j.angle + 1));
        }).catch(e => {
            if (this.job !== j) return;
            j.pending = false;
            this.io.log(method + ': ' + String(e));
            // A native takeover may have made the queued launch redundant.
            if ((channel === 'assist' || channel === 'launcher') && parking(this.get('context'))) return;
            if (channel === 'das' && video(this.get('das'))) return;
            if (channel === 'assist' && this.io.focused()) return;
            this.finish(channel === 'das' ? 'Parking video unavailable.' : 'BMW camera request unavailable.');
        });
    }
    playing(since) {
        const das = this.get('das',since), display = this.get('video',since);
        if (is(this.get('watchdog'),'WATCHDOG_BAD',2)) return false;
        return (video(das) || video(display)) &&
            (this.get('das') === undefined || video(das)) &&
            (this.get('video') === undefined || video(display));
    }
    canStartVideo(j) {
        const s = this.get('state',j.since);
        // Wait for a new read of BOTH players after the angle matched.
        // NO_DATA is a running player with no input, never an idle player.
        return parking(this.get('context',j.since)) && free(s) && s.perspective === j.angle &&
            is(this.get('das',j.matchedSeq),'VIDEO_IDLE',0) &&
            is(this.get('video',j.matchedSeq),'VIDEO_IDLE',0) &&
            is(this.get('watchdog',j.matchedSeq),'WATCHDOG_IDLE',0);
    }
    tick() {
        const j = this.job;
        if (!j) return;
        const now = this.io.now(), s = this.get('state');
        if (this.block()) return this.finish(this.block());
        const matched = free(s) && s.perspective === j.angle;
        if (now >= j.expires) {
            return this.finish(!j.entered ? 'BMW Parking View unavailable.' :
                matched ? 'Parking video unconfirmed.' : 'BMW did not confirm this 3D angle.');
        }
        if (j.pending) return;
        if (!parking(this.get('context'))) {
            if (j.entered) return this.finish('Parking View closed.');
            if (j.assisted && now - j.start < 1000) return;
            if (now - j.start >= 3000)
                return this.finish('BMW Parking View unavailable.');
            if (!this.io.focused()) return;
            const canOpen = () => this.io.focused() && !parking(this.get('context'));
            // On cars with a menu provider, give BMW the first opportunity
            // to activate its own parking session and bring it to the front.
            if (now - j.start < 1000 && !j.assisted && !j.launched && off(s) && this.io.online('assist')) {
                j.assisted = true;
                return this.send(j,'assist','assistSelectCameraMode',
                    {cameraMode:'FREE_CAMERA',activationPointReached:false},
                    () => canOpen() && off(this.get('state')));
            }
            if (!j.launched && this.io.online('launcher')) {
                j.launched = true;
                return this.send(j,'launcher','requestGraphicalContext',
                    {initiator:'A4A',context:{visibleContext:PARKING,focusIndex:0,listIndex:0}},canOpen);
            }
            return;
        }
        if (!j.deadlineSet) {
            j.deadlineSet = true;
            j.expires = Math.min(j.expires, now + 4500);
        }
        // Require a current sample from the displayed parking session.
        if (!this.get('state',j.since)) return;
        if (matched) {
            if (!j.matched) {
                j.matched = true;
                j.matchedAt = now;
                j.matchedSeq = this.sequence;
            }
            if (this.playing(j.since) && parking(this.get('context',j.since)))
                return this.finish('BMW reported View ' + (j.angle + 1) + ' with video active.');
            this.message = 'Waiting for BMW video...';
            // Give the native parking service a chance to start the layer.
            // Never pulse its watchdog or stop the shared player on exit.
            if (!j.started && now - j.matchedAt >= 800 && this.canStartVideo(j)) {
                j.started = true;
                this.send(j,'das','startVideo',{watchdog:'WD_ACTIVE'},() => this.canStartVideo(j));
            }
            return;
        }
        if (j.sent) return;
        j.sent = true;
        this.message = 'Opening View ' + (j.angle + 1) + '...';
        this.send(j,'xview','changePerspective',
            {xView3DState:{application:'TOPREARVIEW',mode:'FREE_CAMERA',perspective:j.angle}},
            () => parking(this.get('context')) && (off(this.get('state')) || regular(this.get('state'))));
    }
}
module.exports = {Controller, PARKING};
