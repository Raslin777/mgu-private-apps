'use strict';
// Stand in for the head unit only. Run the released app, kit, Car and display loop unchanged.
const EventEmitter = require('events');
const fs = require('fs');
const ok = () => Promise.resolve();
const components = {};
let cockpit;

function getByName(name) {
  if (!components[name]) {
    components[name] = Object.assign(new EventEmitter(), {
      updateResources: ok, setProperty: ok,
      setValue(row, cell, file) {
        if (name === 'MAIN_GFX' && cell === 'Graphic') {
          const png = fs.readFileSync(file);
          if (png.toString('ascii', 1, 4) !== 'PNG' || png.readUInt32BE(16) !== 1600 ||
              png.readUInt32BE(20) !== 520 || png.length < 12000) throw new Error('Empty iDrive frame');
          if (!cockpit) {
            cockpit = png;
            setImmediate(() => components.BTN_TAB.emit('action'));
          } else if (!cockpit.equals(png)) {
            console.log('Cockpit and Themes displayed');
            setImmediate(() => process.exit(0));
          }
        }
        return ok();
      },
    });
  }
  return components[name];
}

class OnlineApp extends EventEmitter {
  constructor() {
    super();
    this.startReason = 'ENTRY_POINT';
    this.rhmiApplication = Object.assign(new EventEmitter(), {
      getByName, mapEntryState: ok, openEntryState: ok,
      getResourceBundle: () => ({ createResourceHandles: ok, getResourceHandle: f => f, destroyResourceHandles: ok }),
    });
  }
  start() { return ok(); }
  registerActive() { return ok(); }
  initialized() { return ok(); }
  getLastExecutedEntryPointUuid() { return 'test'; }
}

const noop = () => {};
const logger = { info: noop, debug: noop, warn: console.warn, error: console.error };
module.exports = { OnlineApp, logging: { getSDKLogger: () => logger } };
