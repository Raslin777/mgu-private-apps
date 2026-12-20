'use strict';
// The parking menu and XView3D use different enums. No direction is implied by
// a menu number, and the XView perspective byte is opaque.
const fs = require('fs');
const path = require('path');
const FREE = 'FREE_CAMERA';
const TOP = 'TOPREARVIEW';
const is = (value, name, number) => value === name || value === number;
const octet = n => Number.isInteger(n) && n >= 0 && n < 255;
const slot = n => Number.isInteger(n) && n >= 1 && n <= 8;
const top = v => !!v && is(v.application, TOP, 1);
const free = v => top(v) && is(v.mode, FREE, 2) && octet(v.perspective);

function menuSlot(raw) {
    if (typeof raw === 'number' && slot(raw - 6)) return raw - 6;
    const m = typeof raw === 'string' && /^FREE_CAMERA_([1-8])$/.exec(raw);
    return m ? Number(m[1]) : null;
}
function valid(v) {
    return !!v && (slot(v.slot) || v.slot === null) &&
        (octet(v.byte) || v.byte === null) && (v.slot !== null || v.byte !== null);
}
function title(target) {
    return target.slot ? 'View ' + target.slot : 'Learned angle';
}
function preferences(dir) {
    const file = dir && path.join(dir, 'virtual-view.json');
    return {
        read() {
            if (!file) return null;
            let v;
            try { v = JSON.parse(fs.readFileSync(file, 'utf8')); }
            catch (e) { if (e.code === 'ENOENT') return null; throw e; }
            if (!valid(v)) throw Error('Invalid saved angle');
            return {slot: v.slot, byte: v.byte};
        },
        write(v) {
            if (!file || !valid(v)) throw Error('Cannot save angle');
            fs.writeFileSync(file + '.tmp', JSON.stringify({slot:v.slot, byte:v.byte}), {mode:384});
            fs.renameSync(file + '.tmp', file);
        }
    };
}

class Controller {
    constructor(io) {
        this.io = io;
        this.data = {};
        this.job = null;
        this.closed = false;
        this.message = 'Choose Learn to save the angle behind your car.';
        this.favorite = null;
        try { this.favorite = io.prefs.read(); }
        catch (e) { this.message = 'Could not read favorite. Select and save a new view.'; }
        this.target = this.favorite || {slot:1, byte:null};
    }
    get(field, age) {
        const sample = this.data[field];
        if (sample && this.io.online(sample.channel) && this.io.now() - sample.time <= (age || 1600))
            return sample.value;
        return undefined;
    }
    block() {
        if (this.closed) return 'App stopped';
        const speed = this.get('speed');
        if (speed !== 0) return speed > 0 && speed < 65535 ? 'Stop the vehicle' : 'Waiting for zero speed';
        const a = this.get('stage'), b = this.get('gear');
        if (a === undefined && b === undefined) return 'Waiting for Park data';
        if ((a !== undefined && !is(a,'P',1)) || (b !== undefined && !is(b,'P',3)))
            return 'Check selector. Park required';
        return '';
    }
    update(channel, field, value) {
        if (this.closed) return;
        // A gap between samples must cancel a pending action even if a delayed
        // timer and the next good sample arrive on the same event-loop turn.
        if (this.job && this.block()) this.finish(this.block());
        this.data[field] = {channel, value: value === undefined ? null : value, time:this.io.now()};
        if (this.job && this.block()) this.finish(this.block());
        if (this.job && field === 'state' && this.job.entered && !top(value)) {
            if (this.job.kind === 'learn') this.completeLearning();
            else this.finish('BMW closed the parking view.');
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
            if (key === 'LEARN') this.finish('Cancelled.');
            return;
        }
        const blocked = this.block();
        if (blocked) { this.message = blocked; return; }
        if (key === 'NEXT' || key === 'PREV' || /^SLOT[1-8]$/.test(key)) {
            const number = this.target.slot || (key === 'NEXT' ? 8 : 1);
            this.target = {slot:key.indexOf('SLOT') === 0 ? Number(key[4]) : (number + (key === 'NEXT' ? 0 : 6)) % 8 + 1, byte:null};
            this.message = 'Choose Open, or select Use button and press the BMW parking button.';
        } else if (key === 'SAVE') {
            try {
                this.io.prefs.write(this.target);
                this.favorite = this.target;
                this.message = title(this.target) + ' saved as your favorite.';
            } catch (e) { this.message = 'Could not save. Check app storage.'; }
        } else if (key === 'FAV') {
            if (!this.favorite) { this.message = 'Select a view and choose Save first.'; return; }
            this.target = this.favorite;
            this.message = 'Favorite selected. Choose Open or Use button.';
        } else if (key === 'LEARN' || key === 'ARM' || key === 'OPEN') {
            if (top(this.get('state'))) { this.message = 'Close BMW Parking View first.'; return; }
            const now = this.io.now();
            const kind = key === 'LEARN' ? 'learn' : key === 'ARM' ? 'arm' : 'open';
            const j = this.job = {kind, start:now, expires:now + (kind === 'learn' ? 90000 : kind === 'arm' ? 20000 : 5500),
                target:this.target, phase:'waiting', entered:false};
            if (kind === 'learn') this.message = 'Open BMW 3D View, hold an angle for 2 s, then close it.';
            if (kind === 'arm') this.message = 'Press the BMW parking button now.';
            if (kind === 'open') {
                this.message = 'Requesting BMW Parking View...';
                this.send(j, 'launcher', 'parkmenuRequestedByUser', {}, () => this.io.focused() && !top(this.get('state')));
            }
        }
    }
    send(j, channel, method, args, ready) {
        j.pending = true;
        const allowed = () => this.job === j && !this.block() && this.io.now() < j.expires && ready();
        this.io.call(channel, method, args, allowed).then(() => {
            if (this.job !== j) return;
            j.pending = false;
            this.io.log(method + ' dispatched. Waiting for BMW state.');
        }).catch(e => {
            if (this.job !== j) return;
            this.io.log(method + ' failed: ' + String(e));
            this.finish(channel === 'launcher' ? 'Open unavailable. Choose Use button instead.' :
                'Request stopped. Use the BMW controls.');
        });
    }
    completeLearning() {
        const j = this.job;
        if (!j.learned) { this.finish('No stable 3D angle. Choose Learn and hold the view for 2 s.'); return; }
        this.target = j.learned;
        this.finish(title(this.target) + ' captured. Choose Save to keep it.');
    }
    tick() {
        const j = this.job;
        if (!j) return;
        const now = this.io.now();
        if (this.block()) { this.finish(this.block()); return; }
        if (now >= j.expires) {
            if (j.kind === 'learn') this.completeLearning();
            else this.finish(j.entered ? 'No matching view confirmed. Use BMW controls.' :
                'No parking view detected. Try Use button.');
            return;
        }
        const state = this.get('state');
        if (!top(state)) {
            if (j.entered) this.finish('Lost camera status. Use BMW controls.');
            return;
        }
        if (!j.entered) {
            j.entered = true;
            this.io.log('Parking active: mode=' + state.mode + ' perspective=' + state.perspective);
            if (j.kind !== 'learn') j.expires = Math.min(j.expires, now + 4500);
        }
        const slotNow = is(this.get('mode'),FREE,3) && this.data.mode.time >= j.start &&
            this.data.camera && this.data.camera.time >= j.start ? menuSlot(this.get('camera')) : null;
        if (j.kind === 'learn') {
            if (!free(state)) { j.candidate = null; return; }
            const pair = {slot:slotNow, byte:state.perspective};
            if (!j.candidate || j.candidate.slot !== pair.slot || j.candidate.byte !== pair.byte) {
                j.learned = null; j.candidate = pair; j.since = now;
            }
            if (now - j.since >= 800 && j.learned !== j.candidate) {
                j.learned = j.candidate;
                this.io.log('Stable BMW view ' + JSON.stringify(pair) + ' raw angle ' + this.get('angle'));
            }
            return;
        }
        if (j.pending) return;
        // The camera selection must belong to this session, and mode and
        // camera state must both reflect the native 3D screen.
        const t = j.target;
        const useByte = t.byte !== null && (!t.slot || !this.io.online('menu') || this.get('mode') === undefined);
        const match = () => free(this.get('state')) && (useByte ?
            this.get('state').perspective === t.byte :
            slotNow === t.slot &&
            (t.byte === null || this.get('state').perspective === t.byte));
        if (match()) {
            const video = is(this.get('video'),'VIDEO_ACTIVE',2);
            this.finish(title(t) + ' state matched.' + (video ? ' BMW reports active video.' : ' Check BMW video.'));
            return;
        }
        if (j.phase === 'sent') return;
        if (useByte) {
            j.phase = 'sent';
            this.send(j,'xview','changePerspective',{xView3DState:{application:TOP,mode:FREE,perspective:t.byte}},
                () => top(this.get('state')) && !match());
        } else if (is(this.get('mode'), FREE, 3) && free(state)) {
            j.phase = 'sent';
            this.send(j,'menu','hmiSelectCamera',{cameraSelection:'FREE_CAMERA_' + t.slot},
                () => free(this.get('state')) && is(this.get('mode'), FREE, 3) && !match());
        } else if (j.phase === 'waiting') {
            j.phase = 'mode';
            this.send(j,'menu','hmiSelectCameraMode',{cameraMode:FREE},
                () => top(this.get('state')) && !match());
        }
    }
}
module.exports = {Controller, preferences, menuSlot, title, top, free};
