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
        const a = this.get('stage'), b = this.get('gear');
        if (a === undefined && b === undefined) return 'Waiting for Park';
        if ((a !== undefined && !is(a,'P',1)) || (b !== undefined && !is(b,'P',3)))
            return 'Shift to Park';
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
        this.job = {angle:this.selection - 1, start:now, expires:now + 10000,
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
                return this.finish('iDrive declined. Use the BMW parking button.');
            }
            this.io.log(method + ' dispatched for view ' + (j.angle + 1));
        }).catch(e => {
            if (this.job !== j) return;
            j.pending = false;
            this.io.log(method + ': ' + String(e));
            // A native takeover may have made the queued launch redundant.
            if (channel !== 'xview' && parking(this.get('context'))) return;
            if (channel === 'assist' && this.io.focused()) return;
            this.finish('Request unavailable. Use the BMW parking button.');
        });
    }
    playing(since) {
        const das = this.get('das',since), display = this.get('video',since);
        return (das !== undefined || display !== undefined) &&
            (das === undefined || video(das)) && (display === undefined || video(display));
    }
    tick() {
        const j = this.job;
        if (!j) return;
        const now = this.io.now(), s = this.get('state');
        if (this.block()) return this.finish(this.block());
        const matched = free(s) && s.perspective === j.angle;
        if (now >= j.expires) {
            return this.finish(j.entered && matched ? 'Video unconfirmed. Use the BMW controls.' :
                'View unavailable. Use the BMW parking button.');
        }
        if (j.pending) return;
        if (!parking(this.get('context'))) {
            if (j.entered) return this.finish('Parking View closed.');
            if (j.assisted && now - j.start < 1000) return;
            if (now - j.start >= 2400 || !this.io.online('launcher'))
                this.message = 'Press the BMW parking button to open this view.';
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
            if (!j.launched && this.io.online('launcher') && now - j.start < 2400) {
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
            j.matched = true;
            if (this.playing(j.since) && this.get('context',j.since))
                return this.finish('BMW reported View ' + (j.angle + 1) + ' with video active.');
            this.message = 'Waiting for BMW video...';
            return;
        }
        if (j.sent) return;
        if (j.matched) return this.finish('BMW changed the camera angle.');
        j.sent = true;
        this.message = 'Opening View ' + (j.angle + 1) + '...';
        this.send(j,'xview','changePerspective',
            {xView3DState:{application:'TOPREARVIEW',mode:'FREE_CAMERA',perspective:j.angle}},
            () => parking(this.get('context')) && (off(this.get('state')) || regular(this.get('state'))));
    }
}
module.exports = {Controller, PARKING};
