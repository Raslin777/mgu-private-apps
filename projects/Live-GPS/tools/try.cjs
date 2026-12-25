'use strict';
// The whole app in a browser window on this PC: the kit's emulator, which runs the real app process and draws it with
// the head unit's own drawing engine (as WebAssembly). Mouse = finger; the page has the controller and the settings.
//
//   node tools/try.cjs [--port 8077] [--drive] [--offline]
//
// --drive    the car drives the simulated route, but all else is real: roads and reports come from the internet
// --offline  the app finds no internet
//
// What the app saves (the key too, if one is typed) lies in .cache/idrive-kit/preview/emu/live_gps on this PC.
// The kit's emulator is made for Linux and macOS and knows no background part: try-patch.cjs adds what is missing.
const fs = require('fs');
const dns = require('dns');
const path = require('path');
const { spawn } = require('child_process');

const root = path.join(__dirname, '..'), kit = path.join(root, '.cache', 'idrive-kit');
const args = process.argv.slice(2), has = (name) => { const i = args.indexOf(name); if (i >= 0) args.splice(i, 1); return i >= 0; };
const drive = has('--drive'), offline = has('--offline');
const data = path.join(kit, 'preview', 'emu', 'live_gps');
fs.mkdirSync(data, { recursive: true });
fs.mkdirSync(path.join(kit, 'apps', 'live_gps'), { recursive: true });
['app.json', 'icon.png'].forEach(f => fs.copyFileSync(path.join(root, 'apps', 'live_gps', f), path.join(kit, 'apps', 'live_gps', f)));
// The first time it opens with the app's simulated drive on: something to look at without a key.
const saved = path.join(data, 'settings.json'), first = !fs.existsSync(saved), values = first ? {} : JSON.parse(fs.readFileSync(saved, 'utf8'));
if (first || drive) fs.writeFileSync(saved, JSON.stringify(Object.assign(values, { simulate: !drive })));
const lease = path.join(data, 'uplink.json');
if (offline) { if (fs.existsSync(lease)) fs.unlinkSync(lease); } else fs.writeFileSync(lease, JSON.stringify({ interface: 'pc', dns: dns.getServers() }));

const env = Object.assign({}, process.env, { LIVE_GPS_DRIVE: drive ? '1' : '' });
const child = spawn(process.execPath, ['-r', path.join(__dirname, 'try-patch.cjs'), path.join(kit, 'kit', 'tools', 'emu.js'), 'live_gps'].concat(args), { stdio: 'inherit', env });
child.on('exit', code => process.exit(code || 0));
['SIGINT', 'SIGTERM'].forEach(s => process.on(s, () => child.kill()));
