'use strict';

// Read-only callbacks for the Alpine GT. Keep providers separate: these fields
// can stay quiet between changes and disappear independently at shutdown.
const body = 'de.bmw.body.DoorsWindowsRoofMirrors';
const windows = 'de.bmw.body.doorsandwindows.WindowsRoofMaster';
const roof = 'de.bmw.body.doorsandwindows.SunProtectionRoofWindows';
const vehicle = 'de.bmw.infotainment.vehicle.Vehicle2';
const a4a = 'de.bmw.infotainment.vehicle.A4A';
const comfort = 'de.bmw.infotainment.misc.ComfortFunctionIuK';
const ambient = 'de.bmw.body.interiorillumination.AmbientLight';
const corners = ['DRD', 'PSD', 'DRDR', 'PSDR'];

function addCabinSignals(store, extra, byProvider) {
  const endpoints = {};
  let tenths = false;
  const names = {
    [windows]: 'regulator',
    [roof]: 'panorama',
    [body]: 'body',
    [a4a]: 'a4a',
    [vehicle]: 'vehicle',
    [comfort]: 'comfort',
    [ambient]: 'ambient',
  };
  function put(source, name, value) {
    if (value == null) return;
    const key = 'cabin.' + names[source] + '.' + name;
    const keys = byProvider[source] || (byProvider[source] = []);
    if (keys.indexOf(key) < 0) keys.push(key);
    store.set(key, value, Date.now());
  }
  function watch(source, field, callback) {
    const handlers = extra[source] || (extra[source] = {});
    const earlier = handlers[field];
    handlers[field] = (v) => {
      if (earlier) earlier(v);
      if (v != null) callback(v);
    };
  }
  // Switch states take precedence at the end stops. Learn both raw stops
  // for regulators whose position counts in the opposite direction.
  function position(source, v, suffix, closed, opened) {
    const status = v['statusPosition' + suffix],
      raw = v['position' + suffix];
    const key = source + suffix;
    const stops = endpoints[key] || (endpoints[key] = {});
    const measured = Number.isInteger(raw) && raw >= 0 && raw < 255;
    if (status === 0 || status === closed) {
      if (measured) stops.low = raw;
      return 0;
    }
    if (status === 2 || status === opened) {
      if (measured) stops.high = raw;
      return 1;
    }
    if (status != null && status !== 1 && status !== 'ZWISCHENSTELLUNG') return null;
    if (!measured) return raw == null && status != null ? 0.5 : null;
    const low = stops.low == null ? (stops.high === 0 ? 100 : 0) : stops.low;
    const high = stops.high == null ? (low >= 95 ? 0 : raw > 100 ? 200 : 100) : stops.high;
    if (low === high) return 0.5;
    return Math.max(0, Math.min(1, (raw - low) / (high - low)));
  }
  corners.forEach((suffix, i) => {
    for (const source of [windows, a4a]) {
      // BMW names the rear driver's notification DVDR but its values DRDR.
      const field =
        source === windows
          ? 'statusWindowsRoofMaster' + (i === 2 ? 'DVDR' : suffix)
          : 'statusA4AWindowRegulator' + suffix;
      watch(source, field, (v) =>
        put(
          source,
          'window' + i,
          position(source, v, 'WindowRegulator' + suffix, 'FENSTER_GESCHLOSSEN', 'FENSTER_OFFEN')
        )
      );
    }
  });
  for (const [source, field] of [
    [roof, 'statusPositionPanoramicRoof'],
    [a4a, 'statusSunroof2'],
    [body, 'PositionSHD'],
  ]) {
    watch(source, field, (v) => {
      put(source, 'slide', position(source, v, 'SHD', 'SHD_NICHT_GEOEFFNET', 'SHD_OFFEN'));
      put(source, 'tilt', position(source, v, 'SHDTilt', 'SHD_NICHT_GEHOBEN', 'SHD_MAXIMAL_GEHOBEN'));
    });
  }
  watch(body, 'ExteriorMirrors', (v) => {
    [v.statusExteriorMirrorDRD, v.statusExteriorMirrorFlapsPSD].forEach((value, i) => {
      if (value === 0 || value === 'AUSGEKLAPPT') put(body, 'mirror' + i, false);
      if (value === 1 || value === 'BEIGEKLAPPT') put(body, 'mirror' + i, true);
    });
  });
  for (const [source, field] of [
    [body, 'CentralLockingSystemAndPanelStatus'],
    [body, 'CentralLockingSystemAndPanelStatus2'],
    [vehicle, 'statusZVStatus'],
  ]) {
    watch(source, field, (v) => {
      const code = v.statusCentralLockingSystem;
      // Tentative ZV mapping, used only for the parked fold animation.
      if (code === 1 || code === 'ENTRIEGELT') put(source, 'locked', false);
      if (code === 2 || code === 4 || code === 'VERRIEGELT' || code === 'GESICHERT')
        put(source, 'locked', true);
    });
  }
  watch(comfort, 'statusAmbientLightInteriorColour', (v) => {
    const menu = v.statusMenuAmbientePanoramicRoofInteriorLighting;
    const match = /^FARBAUSWAHL_(\d+)$/.exec(menu);
    const slot = match ? Number(match[1]) : menu === 'AMBIENTEBELEUCHTUNG_AUS' ? 0 : menu;
    const hue = v.statusHueInteriorLighting;
    if (slot === 0) put(comfort, 'color', { slot: 0 });
    else if (Number.isInteger(hue) && hue >= 0 && hue < 3600) {
      if (hue > 359) tenths = true;
      put(comfort, 'color', { hue: tenths ? hue / 10 : hue, slot: slot >= 1 && slot <= 12 ? slot : null });
    } else if (Number.isInteger(slot) && slot >= 1 && slot <= 12) put(comfort, 'color', { slot });
  });
  watch(ambient, 'currentInteriorLightProfile', (v) => {
    const match = /^(?:COLOUR)?(\d+)$/.exec(v.currentLightProfileId);
    if (match && +match[1] >= 1 && +match[1] <= 12) put(ambient, 'profile', +match[1]);
  });
  watch(ambient, 'ambientLightActive', (v) => {
    if (v === true || v === 1 || v === false || v === 0) put(ambient, 'enabled', !!v);
  });
  watch(ambient, 'brightnessAmbientContourLine', (v) => {
    if (Number.isInteger(v) && v >= 0 && v <= 100) put(ambient, 'contourBrightness', v / 100);
  });
  watch(ambient, 'brightnessAmbientLight', (v) => {
    if (Number.isInteger(v) && v >= 0 && v <= 100) put(ambient, 'brightness', v / 100);
  });
}

function cabinInputs(store) {
  function latest(name, ...sources) {
    let best = null;
    for (const source of sources) {
      const entry = store.get('cabin.' + source + '.' + name);
      if (entry && entry.valid !== false && (!best || entry.at > best.at)) best = entry;
    }
    return best && best.value;
  }
  const color = latest('color', 'comfort') || { slot: latest('profile', 'ambient') };
  const off = latest('enabled', 'ambient') === false;
  return {
    windows: corners.map((_, i) => latest('window' + i, 'regulator', 'a4a')),
    slide: latest('slide', 'panorama', 'a4a', 'body'),
    tilt: latest('tilt', 'panorama', 'a4a'),
    mirrors: [latest('mirror0', 'body'), latest('mirror1', 'body')],
    locked: latest('locked', 'body', 'vehicle'),
    brightness: off ? 0 : latest('brightness', 'ambient'),
    contourBrightness: off ? 0 : latest('contourBrightness', 'ambient'),
    slot: color.slot,
    hue: color.hue,
  };
}
module.exports = { addCabinSignals, cabinInputs };
