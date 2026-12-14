'use strict';
// Renders simulated PNG previews of all 4 Button Tester screens using the app kit's own Canvas.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const { Canvas } = require(path.join(root, '.cache', 'idrive-kit', 'kit', 'runtime', 'canvas'));
const { ButtonTracker } = require('../apps/button_tester/listen');
const { draw, PAGES } = require('../apps/button_tester/view');

function makeFakeSignals() {
    const map = {};
    return {
        async watch(iface, inst, handlers) {
            map[iface] = handlers;
            return { iface: iface, available: true, error: null, shutdown: () => Promise.resolve() };
        },
        send(iface, field, payload) {
            if (map[iface] && map[iface][field]) map[iface][field](payload);
        }
    };
}

(async () => {
    let t = Date.UTC(2026, 11, 14, 17, 25, 10);
    const sig = makeFakeSignals();
    const logs = [];
    const tracker = new ButtonTracker(sig, { info: s => logs.push(s), warn: s => logs.push('W: ' + s) }, { now: () => t });
    await tracker.start();

    // Baseline idle packets
    sig.send('de.bmw.body.Light', 'IndicatorSteeringColumnComplete', { operationColumnStalks: 0x00, statusPushButtonMainBeamAssistant: 'KEINE_BETAETIGUNG' });
    sig.send('de.bmw.body.Light', 'StatusFunctionsIndicators', { controlIndicateDirection: 'BLINKEN_AUS' });
    sig.send('de.bmw.infotainment.vehicle.Vehicle2', 'statusDisplayKombi', { statusDisplayInstrumentPackM: 'M_VIEW' });
    sig.send('de.bmw.infotainment.vehicle.CDS2', 'statusPushButtonMSA2', { statusFunctionMSA: 'MSA_DEAKTIVIERT' });
    sig.send('de.bmw.infotainment.KombiIF', 'statusKombiSelection', { statusActivationInstrumentPackBC: 0x000001BF });
    sig.send('de.bmw.infotainment.drivingexcitement.FES', 'statusFESVehicleDynamicSwitchHMI', { actualValueModeDrivingExperience: 'SPORT' });
    sig.send('de.bmw.infotainment.drivingexcitement.FES', 'statusDSCSwitchHMI', { statusDSCSwitchHMI: 'MDM' });
    sig.send('de.bmw.infotainment.misc.MDrive', 'dataDisplayGearbox', { displayProgramGearbox: 'S_MINUS' });

    // Simulate user testing buttons across wheel, stalk, dash 1-8, and iDrive
    t += 400;
    sig.send('de.bmw.infotainment.controlelements.SteeringWheelPushButton', 'statusRotaryPress', { operationPushButtonKnurlSteeringWheel: 'RAENDELRAD_GEDRUECKT' });
    t += 200;
    sig.send('de.bmw.infotainment.controlelements.SteeringWheelPushButton', 'statusRotaryPress', { operationPushButtonKnurlSteeringWheel: 'INIT__S__KEINE_BETAETIGUNG' });
    t += 300;
    sig.send('de.bmw.infotainment.controlelements.SteeringWheelPushButton', 'statusSpecialFunctionButton', { operationPushButtonSpecialFunction: 'TASTER_GEDRUECKT' });
    t += 250;
    sig.send('de.bmw.infotainment.controlelements.SteeringWheelPushButton', 'statusSpecialFunctionButton', { operationPushButtonSpecialFunction: 'KEINE_AKTION' });
    t += 300;
    sig.send('de.bmw.infotainment.controlelements.CenterStack', 'statusFunctionalBookmarkButtons', {
        statusPushButtonFBM1: 'TASTER_GEDRUECKT', statusPushButtonFBM2: 'KEINE_AKTION',
        statusPushButtonFBM3: 'TASTER_BERUEHRT', statusPushButtonFBM4: 'KEINE_AKTION',
        statusPushButtonFBM5: 'KEINE_AKTION', statusPushButtonFBM6: 'KEINE_AKTION',
        statusPushButtonFBM7: 'KEINE_AKTION', statusPushButtonFBM8: 'KEINE_AKTION'
    });
    t += 300;
    sig.send('de.bmw.infotainment.controlelements.FrontCCU', 'statusPushButtonsState', {
        frontOperationButton1: 'TASTE_KURZ_GEDRUECKT', frontOperationButton2: 'KEINE_BETAETIGUNG',
        frontOperationButton3: 'KEINE_BETAETIGUNG', frontOperationButton4: 'KEINE_BETAETIGUNG',
        frontOperationButton5: 'KEINE_BETAETIGUNG', frontOperationButton6: 'KEINE_BETAETIGUNG',
        frontOperationButton7: 'KEINE_BETAETIGUNG', frontOperationButton8: 'KEINE_BETAETIGUNG'
    });
    t += 300;
    sig.send('de.bmw.infotainment.controlelements.FrontCCU', 'statusRotaryEncoderState', {
        frontRotaryEncoderOperation: 42, frontRotaryEncoderPushButton: 'KEINE_BETAETIGUNG', frontRotaryEncoderDeflection: 'OST_KURZ_GEDRUECKT'
    });
    t += 350;
    // Simulate stalk bit b4 toggling (e.g. BC/stalk press) + FLA press
    sig.send('de.bmw.body.Light', 'IndicatorSteeringColumnComplete', { operationColumnStalks: 0x10, statusPushButtonMainBeamAssistant: 'TASTER_GEDRUECKT' });
    t += 200;
    sig.send('de.bmw.body.Light', 'IndicatorSteeringColumnComplete', { operationColumnStalks: 0x00, statusPushButtonMainBeamAssistant: 'KEINE_BETAETIGUNG' });
    t += 200;
    sig.send('de.bmw.infotainment.controlelements.SteeringWheelPushButton', 'statusSpecialFunctionButton', { operationPushButtonSpecialFunction: 'TASTER_GEDRUECKT' });

    const dir = path.join(root, 'preview');
    fs.mkdirSync(dir, { recursive: true });
    const m = tracker.model();
    const names = ['1-wheel-stalk.png', '2-dash-idrive.png', '3-event-feed.png', '4-services.png'];
    PAGES.forEach((p, idx) => {
        const cv = new Canvas(1600, 520);
        draw(cv, m, idx);
        fs.writeFileSync(path.join(dir, names[idx]), cv.png());
    });
    console.log('Rendered 4 simulated previews to ' + dir + ' (' + logs.length + ' log lines)');
})().catch(e => { console.error(e); process.exitCode = 1; });
