'use strict';
const sources = {
    speed:['de.bmw.infotainment.vehicle.Vehicle2', 450, {statusCarSpeed2:['speed','speedVehicleCentreOfGravity']}],
    gear:['de.bmw.infrastructure.VehicleInformation', 0, {
        statusGearboxDrive:['stage','statusActualStageDrive'], DataPowerTrain2:['gear','statusGearSelectionDrive']
    }],
    camera:['de.bmw.infotainment.video.cameraproxy.ICAM2Proxy', 350, {
        currentState:['state'], cameraProxyState:['status']
    }]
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
            ctx.signals.watch(def[0], def[3] || '1', handlers, ctx.log, {pollMs:def[1]}).then(sub => {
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
        if (!session || !session[channel] || (method !== 'clientDetach' && !online(channel))) throw Error(channel + ' service unavailable');
        const current = session;
        // signals.call defers actual dispatch to a native queue. Check the
        // operation token, speed and selector again *inside* that queue.
        const guarded = {callMethod(name, params, timeout) {
            if (session !== current || (method !== 'clientDetach' && !online(channel)) || !allowed()) throw Error('Request cancelled');
            return current[channel].proxy.callMethod(name, params, timeout);
        }};
        return ctx.signals.call(guarded, method, args, 1500);
    }
    return {start, stop, call, online};
}
module.exports = {attach, sources};
