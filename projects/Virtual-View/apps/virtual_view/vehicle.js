'use strict';
// All writes are single requests to BMW's existing parking controls. We never
// start a video player, take an ICAM client slot or suppress a parking warning.
const sources = {
    speed:['de.bmw.infotainment.vehicle.Vehicle2', 450, {statusCarSpeed2:['speed','speedVehicleCentreOfGravity']}],
    gear:['de.bmw.infrastructure.VehicleInformation', 0, {
        statusGearboxDrive:['stage','statusActualStageDrive'], DataPowerTrain2:['gear','statusGearSelectionDrive']
    }],
    xview:['de.bmw.dass.XView3D', 500, {CurrentState:['state'], PosAngleFreecamera:['angle']}],
    menu:['de.bmw.dass.parking.parkmenu.userinteraction.UserInteractionParkmenu', 500, {
        selectedCameraMode:['mode'], selectedCamera:['camera']
    }],
    video:['de.bmw.infotainment.video.videodisplaystatus.VideoDisplayStatus', 750, {
        videoDisplayStatus:['video','cameraPlayerState']
    }],
    launcher:['de.bmw.dass.parking.ParkmenuInstrumentCluster', 0, {}]
};

function attach(ctx, receive) {
    let session = null;
    function online(channel) {
        const sub = session && session[channel];
        return !!(sub && sub.available && !sub.error && sub.proxy);
    }
    function start() {
        if (session) return;
        const current = session = {};
        Object.keys(sources).forEach(channel => {
            const def = sources[channel], handlers = {};
            Object.keys(def[2]).forEach(field => {
                const pair = def[2][field];
                handlers[field] = value => {
                    if (session !== current) return;
                    receive(channel, pair[0], pair[1] ? (value && typeof value === 'object' ? value[pair[1]] : null) : value);
                };
            });
            ctx.signals.watch(def[0], '1', handlers, ctx.log, {pollMs:def[1]}).then(sub => {
                if (session !== current) return sub.shutdown();
                current[channel] = sub;
                if (sub.error) ctx.log.warn(channel + ': ' + sub.error);
            }).catch(e => ctx.log.warn(channel + ': ' + String(e)));
        });
    }
    function stop() {
        if (!session) return;
        const previous = session;
        session = null;
        Object.keys(previous).forEach(key => previous[key].shutdown());
    }
    async function call(channel, method, args, allowed) {
        if (!online(channel)) throw Error(channel + ' service unavailable');
        const current = session;
        // signals.call defers actual dispatch to a native queue. Check the
        // operation token, speed and selector again *inside* that queue.
        const guarded = {callMethod(name, params, timeout) {
            if (session !== current || !online(channel) || !allowed()) throw Error('Request cancelled');
            return current[channel].proxy.callMethod(name, params, timeout);
        }};
        return ctx.signals.call(guarded, method, args, 1500);
    }
    return {start, stop, call, online};
}
module.exports = {attach, sources};
