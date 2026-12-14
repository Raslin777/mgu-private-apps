'use strict';
// Live read-only SOME/IP listener & button-event tracker for BMW MGU (Node 8 compatible).
// Subscribes to steering wheel, left stalk (BC/FLA), center stack (1-8 presets), iDrive controller,
// KOMBI view, Auto Start/Stop, DSC, and Driving Experience switches. Never writes to the car.

const MAX_EVENTS = 40;
const FLASH_MS = 1800;

const SERVICES = [
    { id: 'wheel', iface: 'de.bmw.infotainment.controlelements.SteeringWheelPushButton', label: 'SteeringWheelPushButton (0xB505)' },
    { id: 'light', iface: 'de.bmw.body.Light', label: 'body.Light / Stalk (0x5532)' },
    { id: 'stack', iface: 'de.bmw.infotainment.controlelements.CenterStack', label: 'CenterStack 1-8 (0xB504)' },
    { id: 'ccu',   iface: 'de.bmw.infotainment.controlelements.FrontCCU', label: 'FrontCCU iDrive (0xB508)' },
    { id: 'veh2',  iface: 'de.bmw.infotainment.vehicle.Vehicle2', label: 'Vehicle2 KOMBI (0xB519)' },
    { id: 'cds2',  iface: 'de.bmw.infotainment.vehicle.CDS2', label: 'CDS2 Start/Stop (0xB514)' },
    { id: 'kombi', iface: 'de.bmw.infotainment.KombiIF', label: 'KombiIF BC Config (0xB51B)' },
    { id: 'fes',   iface: 'de.bmw.infotainment.drivingexcitement.FES', label: 'FES Mode & DSC (0xB50D)' },
    { id: 'mdrv',  iface: 'de.bmw.infotainment.misc.MDrive', label: 'MDrive Gearbox' }
];

function pad2(n) { return n < 10 ? '0' + n : String(n); }
function hex2(n) { return '0x' + ('0' + (n & 0xff).toString(16).toUpperCase()).slice(-2); }
function hex8(n) { return '0x' + ('00000000' + ((n >>> 0).toString(16).toUpperCase())).slice(-8); }
function bin8(n) {
    const s = ('00000000' + ((n & 0xff).toString(2))).slice(-8);
    return s.slice(0, 4) + ' ' + s.slice(4);
}
function clockStr(ts) {
    const d = new Date(ts);
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds()) + '.' + Math.floor(d.getMilliseconds() / 100);
}
function shortRaw(v) {
    if (v === null || v === undefined) return 'null';
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    if (typeof v === 'string') return v;
    try {
        const s = JSON.stringify(v);
        return s.length > 96 ? s.slice(0, 93) + '...' : s;
    } catch (e) {
        return String(v);
    }
}

// Normalize German BMW enum names or wire ints into crisp English labels + active level (0=idle, 1=touch, 2=pressed/active)
function decodeButton(raw, activeNums) {
    if (raw === null || raw === undefined) return { text: '--', level: 0, raw: '--' };
    const s = String(raw);
    if (typeof raw === 'number') {
        if (activeNums && activeNums[raw]) return { text: activeNums[raw].text, level: activeNums[raw].level, raw: String(raw) };
        if (raw === 0) return { text: 'idle', level: 0, raw: '0' };
        if (raw === 3 || raw === 15 || raw === 255) return { text: 'invalid', level: 0, raw: String(raw) };
        return { text: 'val ' + raw, level: 2, raw: String(raw) };
    }
    const u = s.toUpperCase();
    if (u.indexOf('UNBEFUELLT') >= 0 || u.indexOf('UNGUELTIG') >= 0 || u.indexOf('UNWIRKSAM') >= 0) return { text: 'invalid', level: 0, raw: s };
    if (u.indexOf('KEINE_AKTION') >= 0 || u.indexOf('KEINE_BETAETIGUNG') >= 0 || u.indexOf('NICHT_GEDRUECKT') >= 0 ||
        u.indexOf('MITTELSTELLUNG') >= 0 || u.indexOf('KEIN_EVENT') >= 0 || u.indexOf('BLINKEN_AUS') >= 0 ||
        u.indexOf('KEINE_AENDERUNG') >= 0) return { text: 'idle', level: 0, raw: s };
    if (u.indexOf('BERUEHRT') >= 0) return { text: 'TOUCH', level: 1, raw: s };
    if (u.indexOf('LAUTER') >= 0) return { text: 'VOL +', level: 2, raw: s };
    if (u.indexOf('LEISER') >= 0) return { text: 'VOL -', level: 2, raw: s };
    if (u.indexOf('ABWAERTS') >= 0 || u.indexOf('LINKS') >= 0) return { text: 'PREV/L', level: 2, raw: s };
    if (u.indexOf('AUFWAERTS') >= 0 || u.indexOf('RECHTS') >= 0) return { text: 'NEXT/R', level: 2, raw: s };
    if (u.indexOf('NORD') >= 0) return { text: 'UP', level: 2, raw: s };
    if (u.indexOf('SUED') >= 0) return { text: 'DOWN', level: 2, raw: s };
    if (u.indexOf('OST') >= 0) return { text: 'RIGHT', level: 2, raw: s };
    if (u.indexOf('WEST') >= 0) return { text: 'LEFT', level: 2, raw: s };
    if (u.indexOf('LANG_GEDRUECKT') >= 0) return { text: 'LONG', level: 2, raw: s };
    if (u.indexOf('KURZ_GEDRUECKT') >= 0) return { text: 'SHORT', level: 2, raw: s };
    if (u.indexOf('GEDRUECKT') >= 0 || u.indexOf('BETAETIGT') >= 0) return { text: 'PRESSED', level: 2, raw: s };
    return { text: s.slice(0, 14), level: 2, raw: s };
}

class ButtonTracker {
    constructor(signals, log, opts) {
        this.signals = signals;
        this.log = log;
        this.opts = opts || {};
        this.now = (opts && opts.now) || (() => Date.now());
        this.subs = [];
        this.services = {};
        SERVICES.forEach(s => {
            this.services[s.id] = { id: s.id, iface: s.iface, label: s.label, available: false, error: null, rx: 0, lastAt: 0, fields: {} };
        });
        this._initState();
    }

    _initState() {
        this.wheel = {
            spec1:  { label: 'Special 1',   text: '--', level: 0, count: 0, lastAt: 0, raw: '' },
            spec2:  { label: 'Special 2',   text: '--', level: 0, count: 0, lastAt: 0, raw: '' },
            rotBtn: { label: 'Thumb Press', text: '--', level: 0, count: 0, lastAt: 0, raw: '' },
            rotStp: { label: 'Thumb Steps', text: '--', level: 0, count: 0, lastAt: 0, raw: '' },
            ptt:    { label: 'Voice (PTT)', text: '--', level: 0, count: 0, lastAt: 0, raw: '' },
            tel:    { label: 'Phone',       text: '--', level: 0, count: 0, lastAt: 0, raw: '' },
            search: { label: 'Skip / List', text: '--', level: 0, count: 0, lastAt: 0, raw: '' },
            vol:    { label: 'Vol + / -',   text: '--', level: 0, count: 0, lastAt: 0, raw: '' },
            fav:    { label: 'FAV',         text: '--', level: 0, count: 0, lastAt: 0, raw: '' },
            fc:     { label: 'FC',          text: '--', level: 0, count: 0, lastAt: 0, raw: '' }
        };
        this.stalk = {
            byte: null,
            source: '',
            seenBits: 0,      // bitmask of bits that were ever 1
            changedBits: 0,   // bitmask of bits that ever toggled
            baseline: null,
            count: 0,
            lastAt: 0,
            fla: { label: 'Auto High-Beam (FLA)', text: '--', level: 0, count: 0, lastAt: 0, raw: '' },
            ind: { label: 'Turn Indicators',      text: '--', level: 0, count: 0, lastAt: 0, raw: '' },
            lsw: { label: 'Light Switch',         text: '--', level: 0, count: 0, lastAt: 0, raw: '' }
        };
        this.fbm = [];
        for (let i = 1; i <= 8; i++) {
            this.fbm.push({ id: i, text: '--', level: 0, count: 0, touchCount: 0, lastAt: 0, raw: '' });
        }
        this.stack = {
            mode:  { label: 'Mode',    text: '--', level: 0, count: 0, lastAt: 0, raw: '' },
            audio: { label: 'Audio',   text: '--', level: 0, count: 0, lastAt: 0, raw: '' },
            skip:  { label: 'Skip',    text: '--', level: 0, count: 0, lastAt: 0, raw: '' },
            eject: { label: 'Eject',   text: '--', level: 0, count: 0, lastAt: 0, raw: '' },
            amfm:  { label: 'AM/FM',   text: '--', level: 0, count: 0, lastAt: 0, raw: '' },
            vol:   { label: 'Vol CS',  text: '--', level: 0, count: 0, lastAt: 0, raw: '' }
        };
        this.ccu = {
            buttons: { label: 'iDrive Buttons', text: '--', level: 0, count: 0, lastAt: 0, raw: '' },
            rotary:  { label: 'iDrive Wheel',   text: '--', level: 0, count: 0, lastAt: 0, raw: '' },
            deflect: { label: 'iDrive Tilt',    text: '--', level: 0, count: 0, lastAt: 0, raw: '' },
            press:   { label: 'iDrive Press',   text: '--', level: 0, count: 0, lastAt: 0, raw: '' }
        };
        this.other = {
            kombiView: { label: 'KOMBI View',      text: '--', level: 0, count: 0, lastAt: 0, raw: '' },
            msa:       { label: 'Auto Start/Stop', text: '--', level: 0, count: 0, lastAt: 0, raw: '' },
            dsc:       { label: 'DSC Button',      text: '--', level: 0, count: 0, lastAt: 0, raw: '' },
            driveMode: { label: 'Drive Mode',      text: '--', level: 0, count: 0, lastAt: 0, raw: '' },
            gearProg:  { label: 'Gear Program',    text: '--', level: 0, count: 0, lastAt: 0, raw: '' },
            bcMask:    { label: 'Kombi BC Mask',   text: '--', level: 0, count: 0, lastAt: 0, raw: '' }
        };
        this.events = [];
        this.lastEvent = null;
        this.totalEvents = 0;
        this._prevKey = {};
    }

    clear() {
        const prevSvc = this.services;
        this._initState();
        this.services = prevSvc;
    }

    _record(svcId, field, group, label, text, raw, isActive) {
        const ts = this.now();
        const key = svcId + '.' + field + '.' + label;
        const prev = this._prevKey[key];
        const sig = text + '|' + raw;
        const changed = (prev !== undefined && prev !== sig);
        this._prevKey[key] = sig;

        // Log initial active press or any change
        if (changed || (prev === undefined && isActive)) {
            const ev = {
                id: ++this.totalEvents,
                ts: ts,
                time: clockStr(ts),
                svcId: svcId,
                field: field,
                group: group,
                label: label,
                text: text,
                raw: raw,
                active: !!isActive
            };
            this.events.unshift(ev);
            if (this.events.length > MAX_EVENTS) this.events.length = MAX_EVENTS;
            this.lastEvent = ev;
            const logChanges = !this.opts.logEveryChange || this.opts.logEveryChange();
            if (logChanges && this.log && this.log.info) {
                this.log.info('btn [' + group + '] ' + label + ' -> ' + text + ' (' + raw + ')');
            }
            return true;
        }
        return false;
    }

    _bump(svcId, field) {
        const s = this.services[svcId];
        if (!s) return;
        s.rx++;
        s.lastAt = this.now();
        s.fields[field] = (s.fields[field] || 0) + 1;
    }

    _updateSlot(slot, svcId, field, group, dec, countOnLevel) {
        const ts = this.now();
        const prevLevel = slot.level;
        const prevText = slot.text;
        slot.text = dec.text;
        slot.level = dec.level;
        slot.raw = dec.raw;
        const minLvl = countOnLevel || 2;
        if (dec.level >= minLvl && (prevLevel < minLvl || prevText !== dec.text)) {
            slot.count++;
            slot.lastAt = ts;
        }
        this._record(svcId, field, group, slot.label, dec.text, dec.raw, dec.level > 0);
    }

    _handleStalkByte(field, val) {
        if (typeof val !== 'number' || !isFinite(val)) return;
        const b = val & 0xff;
        const ts = this.now();
        const prev = this.stalk.byte;
        this.stalk.byte = b;
        this.stalk.source = field;
        if (this.stalk.baseline === null) {
            this.stalk.baseline = b;
        } else {
            const diff = (prev ^ b) & 0xff;
            if (diff) {
                this.stalk.changedBits |= diff;
                this.stalk.count++;
                this.stalk.lastAt = ts;
            }
        }
        this.stalk.seenBits |= b;
        const txt = hex2(b) + ' [' + bin8(b) + ']';
        this._record('light', field, 'STALK', 'operationColumnStalks', txt, 'dec=' + b + ' diff=' + hex2(prev === null ? 0 : (prev ^ b)), prev !== null && prev !== b);
    }

    async start() {
        const watchOne = async (svcId, handlers) => {
            const meta = this.services[svcId];
            const wrapped = {};
            Object.keys(handlers).forEach(f => {
                wrapped[f] = v => {
                    this._bump(svcId, f);
                    try { handlers[f](v); } catch (e) { if (this.log) this.log.warn(svcId + '.' + f + ': ' + e); }
                };
            });
            const sub = await this.signals.watch(meta.iface, '1', wrapped, this.log);
            this.subs.push({ id: svcId, sub: sub });
            meta.available = !!sub.available;
            meta.error = sub.error || null;
        };

        // 1. Steering wheel push buttons (0xB505)
        await watchOne('wheel', {
            statusSpecialFunctionButton: v => this._updateSlot(this.wheel.spec1, 'wheel', 'statusSpecialFunctionButton', 'WHEEL', decodeButton(v && v.operationPushButtonSpecialFunction, { 1: { text: 'PRESSED', level: 2 } })),
            statusSpecialFunctionButton2: v => this._updateSlot(this.wheel.spec2, 'wheel', 'statusSpecialFunctionButton2', 'WHEEL', decodeButton(v && v.operationPushButtonSpecialFunction2, { 1: { text: 'PRESSED', level: 2 } })),
            statusRotaryPress: v => this._updateSlot(this.wheel.rotBtn, 'wheel', 'statusRotaryPress', 'WHEEL', decodeButton(v && v.operationPushButtonKnurlSteeringWheel, { 1: { text: 'PRESSED', level: 2 } })),
            statusRotarySteps: v => {
                const n = v && v.operationStepsKnurlSteeringWheel;
                if (typeof n !== 'number') return;
                const active = (n !== 0 && n !== 255);
                this._updateSlot(this.wheel.rotStp, 'wheel', 'statusRotarySteps', 'WHEEL', { text: active ? 'step ' + n : '0', level: active ? 2 : 0, raw: String(n) });
            },
            statusPTTButton1: v => this._updateSlot(this.wheel.ptt, 'wheel', 'statusPTTButton1', 'WHEEL', decodeButton(v && v.operationPushButtonPTTSteeringWheel, { 1: { text: 'TOUCH', level: 1 }, 2: { text: 'PRESSED', level: 2 } })),
            statusTelephoneButton: v => this._updateSlot(this.wheel.tel, 'wheel', 'statusTelephoneButton', 'WHEEL', decodeButton(v && v.operationPushButtonTelephoneSteeringWheel, { 1: { text: 'PRESSED', level: 2 } })),
            statusSearchSwitch1: v => this._updateSlot(this.wheel.search, 'wheel', 'statusSearchSwitch1', 'WHEEL', decodeButton(v && v.operationPushButtonAudioAutomaticTuningSteeringWheel, { 1: { text: 'PREV/L', level: 2 }, 2: { text: 'NEXT/R', level: 2 } })),
            statusAudioVolumeButton: v => this._updateSlot(this.wheel.vol, 'wheel', 'statusAudioVolumeButton', 'WHEEL', decodeButton(v && v.operationPushButtonAudioAudioVolumeSteeringWheel, { 1: { text: 'VOL +', level: 2 }, 2: { text: 'VOL -', level: 2 } })),
            operationSteerWheelFAV: v => this._updateSlot(this.wheel.fav, 'wheel', 'operationSteerWheelFAV', 'WHEEL', decodeButton(v && v.operationSteerWheelFAV)),
            operationSteerWheelFC: v => this._updateSlot(this.wheel.fc, 'wheel', 'operationSteerWheelFC', 'WHEEL', decodeButton(v && v.operationSteerWheelFC))
        });

        // 2. Left stalk / BC / FLA / lights (0x5532)
        await watchOne('light', {
            IndicatorSteeringColumnComplete: v => {
                if (!v) return;
                if (v.operationColumnStalks !== undefined) this._handleStalkByte('IndicatorSteeringColumnComplete', v.operationColumnStalks);
                if (v.statusPushButtonMainBeamAssistant !== undefined) {
                    this._updateSlot(this.stalk.fla, 'light', 'IndicatorSteeringColumnComplete', 'STALK',
                        decodeButton(v.statusPushButtonMainBeamAssistant, { 1: { text: 'PRESSED', level: 2 } }));
                }
            },
            IndicatorSteeringColumn: v => {
                if (v && v.operationColumnStalks !== undefined) this._handleStalkByte('IndicatorSteeringColumn', v.operationColumnStalks);
            },
            StatusFunctionsIndicators: v => {
                const raw = v && (v.controlIndicateDirection !== undefined ? v.controlIndicateDirection : v.activeFunctionIndicateDirection);
                this._updateSlot(this.stalk.ind, 'light', 'StatusFunctionsIndicators', 'STALK', decodeButton(raw));
            },
            statusOperationLightExterior: v => {
                const raw = v && (v.recognitionEventLampSwitch || v.statusLampSwitch);
                this._updateSlot(this.stalk.lsw, 'light', 'statusOperationLightExterior', 'LIGHT', decodeButton(raw));
            }
        });

        // 3. Center stack & 1-8 functional bookmark buttons (0xB504)
        await watchOne('stack', {
            statusFunctionalBookmarkButtons: v => {
                if (!v) return;
                const ts = this.now();
                for (let i = 1; i <= 8; i++) {
                    const key = 'statusPushButtonFBM' + i;
                    if (v[key] === undefined) continue;
                    const dec = decodeButton(v[key], { 1: { text: 'TOUCH', level: 1 }, 2: { text: 'PRESSED', level: 2 } });
                    const slot = this.fbm[i - 1];
                    const prevLvl = slot.level;
                    slot.text = dec.text;
                    slot.level = dec.level;
                    slot.raw = dec.raw;
                    if (dec.level === 2 && prevLvl < 2) { slot.count++; slot.lastAt = ts; }
                    else if (dec.level === 1 && prevLvl === 0) { slot.touchCount++; slot.lastAt = ts; }
                    this._record('stack', 'statusFunctionalBookmarkButtons', 'DASH', 'Preset ' + i + ' (FBM' + i + ')', dec.text, dec.raw, dec.level > 0);
                }
            },
            statusPushButtonMode: v => this._updateSlot(this.stack.mode, 'stack', 'statusPushButtonMode', 'DASH', decodeButton(v && v.statusPushButtonMode, { 1: { text: 'PRESSED', level: 2 } })),
            statusPushButtonAudio: v => this._updateSlot(this.stack.audio, 'stack', 'statusPushButtonAudio', 'DASH', decodeButton(v && v.statusPushButtonAudio, { 1: { text: 'PRESSED', level: 2 } })),
            statusPushButtonSkip: v => this._updateSlot(this.stack.skip, 'stack', 'statusPushButtonSkip', 'DASH', decodeButton(v && v.statusPushButtonSkip, { 1: { text: 'PREV/L', level: 2 }, 2: { text: 'NEXT/R', level: 2 } })),
            statusPushButtonEject: v => this._updateSlot(this.stack.eject, 'stack', 'statusPushButtonEject', 'DASH', decodeButton(v && v.statusPushButtonEjectDVD, { 1: { text: 'PRESSED', level: 2 } })),
            statusPushButtonAmFmTP: v => this._updateSlot(this.stack.amfm, 'stack', 'statusPushButtonAmFmTP', 'DASH', decodeButton(v && v.statusPushButtonAmFmTrafficInformation, { 1: { text: 'PRESSED', level: 2 } })),
            statusAudioVolumeButtonCS: v => {
                if (!v) return;
                const dir = decodeButton(v.statusRotaryControllerDirectionOfRotation);
                const inc = v.statusRotaryControllerIncrements;
                const txt = dir.level > 0 ? dir.text + ' (' + inc + ')' : 'idle';
                this._updateSlot(this.stack.vol, 'stack', 'statusAudioVolumeButtonCS', 'DASH', { text: txt, level: dir.level, raw: shortRaw(v) });
            }
        });

        // 4. iDrive Controller (FrontCCU 0xB508)
        await watchOne('ccu', {
            statusPushButtonsState: v => {
                if (!v) return;
                const active = [];
                for (let i = 1; i <= 8; i++) {
                    const dec = decodeButton(v['frontOperationButton' + i]);
                    if (dec.level > 0) active.push('B' + i + ':' + dec.text);
                }
                const txt = active.length ? active.join(' ') : 'idle';
                this._updateSlot(this.ccu.buttons, 'ccu', 'statusPushButtonsState', 'iDRIVE', { text: txt, level: active.length ? 2 : 0, raw: active.length ? active.join(',') : 'idle' });
            },
            statusRotaryEncoderState: v => {
                if (!v) return;
                const press = decodeButton(v.frontRotaryEncoderPushButton);
                const tilt = decodeButton(v.frontRotaryEncoderDeflection);
                this._updateSlot(this.ccu.press, 'ccu', 'statusRotaryEncoderState', 'iDRIVE', press);
                this._updateSlot(this.ccu.deflect, 'ccu', 'statusRotaryEncoderState', 'iDRIVE', tilt);
                const rot = v.frontRotaryEncoderOperation;
                if (typeof rot === 'number') {
                    const prev = this.ccu.rotary.raw;
                    const changed = prev !== '' && prev !== String(rot);
                    this._updateSlot(this.ccu.rotary, 'ccu', 'statusRotaryEncoderState', 'iDRIVE', { text: 'pos ' + rot, level: changed ? 2 : 0, raw: String(rot) });
                }
            }
        });

        // 5. Vehicle2 KOMBI view (0xB519)
        await watchOne('veh2', {
            statusDisplayKombi: v => {
                const raw = v && v.statusDisplayInstrumentPackM;
                const txt = raw === undefined ? '--' : String(raw).replace('_VIEW', '').replace('SIGNAL_', '');
                this._updateSlot(this.other.kombiView, 'veh2', 'statusDisplayKombi', 'KOMBI', { text: txt, level: raw ? 1 : 0, raw: String(raw) }, 1);
            }
        });

        // 6. Auto Start/Stop button (CDS2 0xB514)
        await watchOne('cds2', {
            statusPushButtonMSA2: v => {
                const raw = v && v.statusFunctionMSA;
                const s = String(raw || '');
                const txt = s.indexOf('DEAKTIVIERT') >= 0 ? 'OFF' : s.indexOf('AKTIVIERT') >= 0 ? 'ON' : s || '--';
                this._updateSlot(this.other.msa, 'cds2', 'statusPushButtonMSA2', 'BTN', { text: txt, level: raw ? 2 : 0, raw: s });
            }
        });

        // 7. KombiIF BC enabled mask (0xB51B)
        await watchOne('kombi', {
            statusKombiSelection: v => {
                if (!v) return;
                const mask = v.statusActivationInstrumentPackBC;
                const txt = typeof mask === 'number' ? hex8(mask) : shortRaw(mask);
                this._updateSlot(this.other.bcMask, 'kombi', 'statusKombiSelection', 'KOMBI', { text: txt, level: 1, raw: shortRaw(v) }, 1);
            }
        });

        // 8. FES Driving Experience & DSC button (0xB50D)
        await watchOne('fes', {
            statusFESVehicleDynamicSwitchHMI: v => {
                const raw = v && v.actualValueModeDrivingExperience;
                const txt = raw === undefined ? '--' : String(raw).slice(0, 12);
                this._updateSlot(this.other.driveMode, 'fes', 'statusFESVehicleDynamicSwitchHMI', 'FES', { text: txt, level: 1, raw: String(raw) }, 1);
            },
            statusDSCSwitchHMI: v => {
                const raw = v && (v.statusDSCSwitchHMI || v.statusDSC || shortRaw(v));
                const txt = raw === undefined ? '--' : String(raw).slice(0, 12);
                this._updateSlot(this.other.dsc, 'fes', 'statusDSCSwitchHMI', 'FES', { text: txt, level: 1, raw: String(raw) }, 1);
            }
        });

        // 9. MDrive gearbox program
        await watchOne('mdrv', {
            dataDisplayGearbox: v => {
                const raw = v && (v.displayProgramGearbox || shortRaw(v));
                const txt = raw === undefined ? '--' : String(raw).slice(0, 12);
                this._updateSlot(this.other.gearProg, 'mdrv', 'dataDisplayGearbox', 'MDRV', { text: txt, level: 1, raw: String(raw) }, 1);
            }
        });
    }

    refreshAvailability() {
        this.subs.forEach(item => {
            const meta = this.services[item.id];
            if (meta && item.sub) {
                meta.available = !!item.sub.available;
                if (item.sub.error) meta.error = item.sub.error;
            }
        });
    }

    stop() {
        const list = this.subs.slice();
        this.subs = [];
        list.forEach(item => { try { item.sub && item.sub.shutdown && item.sub.shutdown(); } catch (e) {} });
    }

    model() {
        this.refreshAvailability();
        const now = this.now();
        const svcList = SERVICES.map(s => this.services[s.id]);
        const liveCount = svcList.filter(s => s.available || s.rx > 0).length;
        return {
            now: now,
            flashMs: FLASH_MS,
            wheel: this.wheel,
            stalk: this.stalk,
            fbm: this.fbm,
            stack: this.stack,
            ccu: this.ccu,
            other: this.other,
            events: this.events,
            lastEvent: this.lastEvent,
            totalEvents: this.totalEvents,
            services: svcList,
            liveCount: liveCount
        };
    }

    logSummary() {
        if (!this.log || !this.log.info) return;
        const m = this.model();
        this.log.info('=== BUTTON TESTER SUMMARY (' + m.liveCount + '/' + m.services.length + ' services live, ' + m.totalEvents + ' events) ===');
        m.services.forEach(s => {
            const fstr = Object.keys(s.fields).map(k => k + ':' + s.fields[k]).join(', ');
            this.log.info('svc ' + s.id + ' (' + (s.available ? 'AVAIL' : s.error ? 'ERR' : 'wait') + ') rx=' + s.rx + (fstr ? ' [' + fstr + ']' : '') + (s.error ? ' err=' + s.error : ''));
        });
        this.log.info('stalk byte=' + (m.stalk.byte === null ? 'none' : hex2(m.stalk.byte) + ' (' + bin8(m.stalk.byte) + ')') +
            ' seenBits=' + hex2(m.stalk.seenBits) + ' changedBits=' + hex2(m.stalk.changedBits) + ' fla=' + m.stalk.fla.text + ' x' + m.stalk.fla.count);
        Object.keys(m.wheel).forEach(k => {
            const w = m.wheel[k];
            if (w.count > 0 || w.text !== '--') this.log.info('wheel ' + w.label + ': ' + w.text + ' x' + w.count + ' (' + w.raw + ')');
        });
        const fbmHit = m.fbm.filter(b => b.count > 0 || b.touchCount > 0).map(b => 'FBM' + b.id + '(p' + b.count + '/t' + b.touchCount + ')');
        if (fbmHit.length) this.log.info('dash presets: ' + fbmHit.join(', '));
        m.events.slice(0, 12).forEach(ev => {
            this.log.info('ev #' + ev.id + ' ' + ev.time + ' [' + ev.group + '] ' + ev.label + ' -> ' + ev.text + ' (' + ev.raw + ')');
        });
    }
}

module.exports = { ButtonTracker, SERVICES, hex2, bin8, hex8 };
