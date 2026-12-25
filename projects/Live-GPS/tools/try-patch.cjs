'use strict';
// Loaded before the kit's emulator, in both of its processes (see try.cjs). It changes nothing on the disk.
const fs = require('fs');
const net = require('net');
const path = require('path');
const Module = require('module');
const child = require('child_process');

const root = path.join(__dirname, '..'), app = path.join(root, 'apps', 'live_gps');

// Windows has no sockets in the file system as the renderer uses them: a named pipe takes their place.
const mine = p => typeof p === 'string' && /mgu-emu-\d+\.sock$/.test(p);
if (process.platform === 'win32') {
  const pipe = p => (mine(p) ? '\\\\.\\pipe\\' + path.basename(p) : p);
  const listen = net.Server.prototype.listen, connect = net.createConnection, stat = fs.statSync;
  net.Server.prototype.listen = function (p) { const a = Array.from(arguments); a[0] = pipe(p); return listen.apply(this, a); };
  net.createConnection = function (p) { const a = Array.from(arguments); a[0] = pipe(p); return connect.apply(net, a); };
  fs.statSync = function (p) { return mine(p) ? { isSocket: () => true } : stat.apply(fs, arguments); };
}
// The package is built as for the car, and anew when a file of the app is saved.
const spawn = child.spawn, watch = fs.watch;
child.spawn = function (command, args, options) {
  if (command !== 'python3') return spawn.apply(child, arguments);
  return spawn(process.platform === 'win32' ? 'python' : 'python3', [path.join(root, 'tools', 'build.py')], options);
};
fs.watch = function (dir) { const a = Array.from(arguments); if (/apps[\\/]live_gps$/.test(String(dir))) a[0] = app; return watch.apply(fs, a); };

// The emulator starts an app's page only. This app has a background part too, and wants a car that is somewhere.
const from = 'try { await impl.start(ctx); } catch (e) { log.error(\'app start\', e); }';
const to = 'try { if (impl.background) ctx.background = await impl.background({ app: new EventEmitter(), log, settings, signals: ctx.signals, spec, dataDir: out }); ' +
  'await impl.start(ctx); global.liveGpsCar(hu); } catch (e) { log.error(\'app start\', e); }';
const compile = Module.prototype._compile;
Module.prototype._compile = function (source, file) {
  const a = Array.from(arguments);
  if (/[\\/]hu-stub\.js$/.test(file)) {
    if (source.split(from).length !== 2) throw new Error('the kit\'s emulator is not the one this was written for');
    a[0] = source.replace(from, to);
  }
  return compile.apply(this, a);
};

global.liveGpsCar = (hu) => {
  if (!process.env.LIVE_GPS_DRIVE) return;
  const { Demo } = require(path.join(app, 'demo')), { SERVICES, SPEED } = require(path.join(app, 'world'));
  const demo = new Demo(Date.now());
  let last = 0;
  setInterval(() => {
    const now = Date.now(), p = demo.step(now);
    if (now - last < 1000) return;
    last = now;
    hu.feed(SERVICES[0][1], 'currentLocation', { coordinatesValid: true, longitude: p.lon, latitude: p.lat, heading: (450 - p.heading * 180 / Math.PI) % 360, status: 1 });
    hu.feed(SPEED, 'statusCarSpeed2', { speedVehicleCentreOfGravity: Math.round(demo.kmh / 0.015625) });
  }, 200);
};
