'use strict';
/**
 * vehicle.js - Read-only BMW SOME/IP vehicle signal + BC stalk button listener for Cluster 3D.
 *
 * Uses the kit's Car(ctx, groups, extra) constructor (one proxy per interface, automatic demo
 * fallback when off-car, and BMW's exact scalings) plus `de.bmw.body.Light` for live BC stalk
 * button cycling!
 *
 * Strictly read-only: NEVER writes anything to vehicle CAN/SOME/IP.
 * Strictly Node 8.16.2 compatible.
 */
const {
  SignalStore,
  indicatorsOf,
  brakeLampOf,
  lowBeamOf,
  dippedBeamOf,
  highBeamOf,
  vehicleBeamsOf,
  wiperMovingOf,
  wiperLevelOf,
  driveModeOf,
  boostOf,
  steeringDegrees,
  GEAR_TEXT,
  carUnitsOf,
  averageConsumptionOf,
  dscModeOf,
} = require('./signals');
const { parseTank } = require('./fuel');
const road = require('./road_signals');
const { carOffsetMinutes } = require('./tz');

const BC_DEBOUNCE_MS = 260;

/**
 * VehicleCondition hold guard (same proven safety logic as My Cluster & Redline):
 * 'drop' when car is off (<=5) or shutting down (12); 'wait' while waking up (8) or unknown.
 */
function holdFor(d) {
  if (!d || d.demo) return null;
  if (d.conditionKnown === false) return 'wait';
  const c = d.condition;
  if (typeof c !== 'number') return null;
  if (c <= 5 || c === 12) return 'drop';
  if (c === 8) return 'wait';
  return null;
}

/**
 * Tracks operationColumnStalks byte transitions and invokes onPress(bit, byteVal) when
 * the BC button bit rises from baseline (0 -> 1).
 * bitFilter: 'auto' (any rising non-baseline bit) or '0'..'7' (specific bit index).
 */
class BcStalkTracker {
  constructor(opts) {
    const o = opts || {};
    this.bitFilter = o.bitFilter || (() => 'auto');
    this.onPress = o.onPress || (() => {});
    this.now = o.now || (() => Date.now());
    this.baseline = null;
    this.lastByte = null;
    this.lastPressedBit = -1;
    this.pressCount = 0;
    this.lastPressAt = 0;
    this.changedBits = 0;
  }

  feed(rawByte) {
    if (typeof rawByte !== 'number' || !isFinite(rawByte)) return false;
    const b = rawByte & 0xff;
    if (this.baseline === null) {
      this.baseline = b;
      this.lastByte = b;
      return false;
    }
    const prev = this.lastByte;
    this.lastByte = b;
    if (b === prev) return false;

    const diff = (b ^ prev) & 0xff;
    this.changedBits |= diff;
    const activeNow = (b ^ this.baseline) & 0xff;
    const activePrev = (prev ^ this.baseline) & 0xff;
    const rising = activeNow & (~activePrev & 0xff);
    if (!rising) return false;

    const filter = String(this.bitFilter() || 'auto');
    let hitBit = -1;
    if (filter !== 'auto') {
      const idx = Number(filter);
      if (idx >= 0 && idx <= 7 && rising & (1 << idx)) hitBit = idx;
    } else {
      for (let i = 0; i < 8; i++) {
        if (rising & (1 << i)) {
          hitBit = i;
          break;
        }
      }
    }
    if (hitBit < 0) return false;

    const ts = this.now();
    if (ts - this.lastPressAt < BC_DEBOUNCE_MS) return false;
    this.lastPressAt = ts;
    this.lastPressedBit = hitBit;
    this.pressCount++;
    this.onPress(hitBit, b);
    return true;
  }

  status() {
    return {
      baseline: this.baseline,
      lastByte: this.lastByte,
      changedBits: this.changedBits,
      lastPressedBit: this.lastPressedBit,
      pressCount: this.pressCount,
    };
  }
}

// Speed and engine readings that the kit holds after a dropout. Each raw sample
// says whether it carries a value. The last entry is BMW's "no value".
const FEEDS = {
  speed: ['de.bmw.infotainment.vehicle.Vehicle2', 'statusCarSpeed2', 'speedVehicleCentreOfGravity', 65535],
  rpm: ['de.bmw.infotainment.vehicle.CDS', 'statusEngineSpeed2', 'actualValueRPMEngineCrankshaft', 65535],
  oil: ['de.bmw.infotainment.vehicle.CDS', 'statusEngineTemperature', 'temperatureEngineOilDrive', 255],
  coolant: ['de.bmw.infotainment.vehicle.CDS', 'statusEngineTemperature', 'temperatureEngineDrive', 255],
  torque: ['de.bmw.infotainment.drivingexcitement.FES', 'statusActualValueTorque2', 'actualValueTorqueCrankshaft', 4095],
};
// The selector sends partial messages. The kit skips fields without a value,
// so any message after a dropout proves the gear is live again.
const GEAR = 'de.bmw.infrastructure.VehicleInformation';
function watchFeeds(ctx, store) {
  const wrapped = Object.create(ctx);
  wrapped.signals = {
    watch(iface, instance, handlers, log, options) {
      Object.keys(FEEDS).forEach((name) => {
        const feed = FEEDS[name], fn = handlers[feed[1]];
        if (feed[0] !== iface || !fn) return;
        handlers[feed[1]] = (v) => {
          const raw = v ? v[feed[2]] : null;
          store.set('reading.' + name, typeof raw === 'number' && isFinite(raw) && raw < feed[3], Date.now());
          return fn(v);
        };
      });
      if (iface === GEAR) ['statusGearboxDrive', 'DataPowerTrain2'].forEach((field) => {
        const fn = handlers[field];
        if (fn) handlers[field] = (v) => { store.set('reading.gear', true, Date.now()); return fn(v); };
      });
      return ctx.signals.watch(iface, instance, handlers, log, options);
    },
  };
  return wrapped;
}

function startVehicle(ctx, opts) {
  const o = opts || {};
  const Car = o.Car || require('./kit/car');
  const store = new SignalStore();
  const log = ctx.log || console;

  const bc = new BcStalkTracker({
    bitFilter: o.bcBitFilter || (() => 'auto'),
    onPress: (bit, byteVal) => {
      log.info('Cluster 3D: BC stalk press (bit ' + bit + ', byte 0x' + byteVal.toString(16) + ')');
      if (o.onBcPress) o.onBcPress(bit, byteVal);
    },
  });

  let tank = null;
  let carUnits = null;
  let peakG = 0;

  // Both signals are notifications, and may go quiet at a steady lock.
  // Prefer the primary while it is updating. A delayed duplicate from
  // NoCRC must not undo a newer primary reading on the next render tick.
  const steeringKey = 'chassis.steering.degrees';
  const steeringSource = 'chassis.steering.source';
  const steeringRaw = 'chassis.steering.raw';
  let steeringFormat = ctx.settings && ctx.settings.get('steeringFormat');
  function setSteeringFormat(format) {
    steeringFormat = format;
    // A held wheel can stay silent. Reinterpret the retained sample once,
    // without making it look newer or reviving a disconnected provider.
    const sample = store.get(steeringRaw);
    if (!sample || !sample.valid) return;
    const angle = steeringDegrees(sample.value, format);
    if (angle === null) store.invalidate(steeringKey);
    else store.set(steeringKey, angle, sample.at);
  }
  function steering(v, source) {
    const raw = v && typeof v === 'object' ? v.actualValueSteeringAngleDriver : null;
    const degrees = steeringDegrees(raw, steeringFormat);
    if (degrees === null) return;
    const now = Date.now();
    const active = store.get(steeringSource);
    if (source === 'NoCRC' && active && active.valid && active.value === 'Primary' &&
        now >= active.at && now - active.at < 1500) return;
    store.set(steeringRaw, raw & 0xffff, now);
    store.set(steeringKey, degrees, now);
    store.set(steeringSource, source, now);
  }

  // Direction status comes from the lighting controller. Stalk bits remain
  // dedicated to the BC button and never drive the display's blinkers.
  function indicators(v) {
    store.set('light.indicators', indicatorsOf(v), Date.now());
  }

  function setBeam(key, value) {
    if (value == null) store.invalidate(key);
    else store.set(key, value, Date.now());
  }

  // Both BMW panel wrappers use the same six contacts. Keep partial
  // notifications independent. Never infer panel position from a lock.
  const contacts = [
    ['statusDoorSwitchDRD', 'fl', 'FAT_IST'],
    ['statusDoorSwitchPSD', 'fr', 'BEIFAHRERTUER_IST'],
    ['statusDoorSwitchDRDR', 'rl', 'FATH_IST'],
    ['statusDoorSwitchPSDR', 'rr', 'BFTH_IST'],
    ['statusContactBootLid', 'trunk', 'HK_IST'],
    ['statusContactBonnet', 'hood', 'MOTORHAUBE'],
  ];
  function panels(v) {
    if (!v) return;
    const t = Date.now();
    contacts.forEach(([field, key, prefix]) => {
      const x = v[field];
      if (x === 1 || x === prefix + '_OFFEN') store.set('panel.' + key, true, t);
      if (x === 0 || x === prefix + '_GESCHLOSSEN') store.set('panel.' + key, false, t);
    });
  }
  // Crystal Deck's signs. The parts arrive in separate fields.
  const next = { guiding: false, junction: null, turn: null, road: '', phone: false };
  function route(change) {
    Object.assign(next, change);
    // Crystal Deck Nav draws BMW's own route only. A phone's is not sent to the car.
    store.set('navigation.guided', next.guiding && !next.phone, Date.now());
    store.set('navigation.street', next.road, Date.now());
    if (!next.guiding || !next.junction) return store.invalidate('navigation.next');
    store.set('navigation.next', {
      name: next.junction.name, dist: next.junction.dist, turn: next.turn || 'straight', road: next.road, roadDist: '',
    }, Date.now());
  }
  const GUIDANCE = 'de.bmw.infotainment.navigation.guiding.Guidance';
  const guidance = {
    guidanceState: (v) => route({ guiding: road.guidingOf(v) }),
    guidingProvider: (v) => route({ phone: road.phoneGuides(v) }),
    nextIntersection: (v) => route({ junction: road.junctionOf(v) }),
    currentLaneGuiding: (v) => route({ turn: road.turnOf(v) }),
    currentRoad: (v) => route({ road: road.wording(v).slice(0, 24) }),
  };
  const extra = {
    'de.bmw.environmentalmodel.SignRecognitionFrontCamera': {
      TrafficSignRecognitionFrontCamera: (v) => {
        const limit = road.limitOf(v);
        // The camera lists a sign only while it sees it. The theme holds the
        // last one for a limited time.
        if (limit) store.set('road.limit', limit, Date.now());
        else if (road.limitEnds(v)) store.invalidate('road.limit');
      },
    },
    'de.bmw.body.DoorsWindowsRoofMirrors': {
      CentralLockingSystemAndPanelStatus: panels,
      CentralLockingSystemAndPanelStatus2: panels,
    },
    'de.bmw.infotainment.vehicle.Vehicle': {
      statusDayNightChangeOver: (v) => {
        const code = v && typeof v === 'object' ? v.dayNightChangeOver : v;
        // Zero / KEINE_AENDERUNG means keep the previous state.
        if (code === 1 || code === 'TAG') store.set('light.night', false);
        else if (code === 2 || code === 'NACHT') store.set('light.night', true);
        else if (code === 3 || code === 'SIGNAL_UNGUELTIG') store.invalidate('light.night');
      },
    },
    'de.bmw.infotainment.vehicle.Vehicle2': {
      statusLightStatus: (v) => {
        const beams = vehicleBeamsOf(v);
        setBeam('light.vehicle.low', beams && beams.low);
        setBeam('light.vehicle.high', beams && beams.high);
      },
    },
    'de.bmw.chassis.SteeringAngle': {
      ActualSteeringAngleDriver: v => steering(v, 'Primary'),
      actualSteeringAngleDriverNoCRC: v => steering(v, 'NoCRC'),
    },
    'de.bmw.infotainment.drivingexcitement.FES': {
      statusFESVehicleDynamicSwitchHMI: (v) => {
        // Keep the raw FES mode for M-Track handoff and diagnostics. The normal mode filter
        // deliberately groups Comfort, Comfort Plus and Individual.
        const raw = v && typeof v === 'object' ? v.actualValueModeDrivingExperience : v;
        if (typeof raw === 'string' || Number.isFinite(raw)) store.set('vehicle.drive_mode_raw', raw, Date.now());
        else store.invalidate('vehicle.drive_mode_raw');
        const m = driveModeOf(v);
        if (m) store.set('vehicle.drive_mode', m, Date.now());
        else store.invalidate('vehicle.drive_mode');
      },
      statusSwitchDriveDynamicSport2: (v) => {
        const b = boostOf(v && typeof v === 'object' ? v.displayBoostPressure : v);
        if (b === null) store.invalidate('engine.boost');
        else store.set('engine.boost', b, Date.now());
      },
      statusDSCSwitchHMI: (v) => {
        const dsc = dscModeOf(v);
        if (dsc) store.set('vehicle.dsc', dsc, Date.now());
      },
    },
    'de.bmw.infotainment.misc.MDrive': {
      dataDisplayGearbox: (v) => {
        if (!v) return;
        const p = v.displayGearboxProgram || v.statusGearboxProgram || '';
        if (p) {
          const s = String(p).toUpperCase();
          const prog = s.indexOf('M') >= 0 ? 'M' : s.indexOf('S') >= 0 ? 'S' : 'D';
          store.set('transmission.program', prog, Date.now());
        }
      },
    },
    'de.bmw.infrastructure.EnvironmentalInformation': {
      ExteriorTemperature: (v) => {
        const raw = v && typeof v === 'object' ? v.temperatureExterior : null;
        // BMW sends half-degree steps starting at -40 C. 255 is unavailable.
        if (Number.isInteger(raw) && raw >= 0 && raw < 255)
          store.set('environment.outside.temp', raw * 0.5 - 40, Date.now());
        else store.invalidate('environment.outside.temp');
      },
    },
    'de.bmw.infotainment.KombiIF': {
      statusShowTimeDate: (v) => {
        const now = Date.now();
        const offset = carOffsetMinutes(v, now);
        if (offset !== null) store.set('clock.offsetMinutes', offset, now);
      },
      statusRangeTankStatus: (v) => {
        const parsed = parseTank(v);
        if (!parsed) return;
        const t = Date.now();
        tank = parsed;
        if (parsed.litres !== null) {
          const cap = Number((ctx.settings && ctx.settings.get('fuelTank')) || 68) || 68;
          store.set('fuel.volume', parsed.litres, t);
          store.set('fuel.level', Math.max(0, Math.min(100, (parsed.litres / cap) * 100)), t);
        }
        if (parsed.rangeKm !== null) store.set('vehicle.range', parsed.rangeKm, t);
        if (parsed.odometerKm !== null) store.set('vehicle.odometer', parsed.odometerKm, t);
        if (parsed.reserve !== null) store.set('fuel.low', parsed.reserve, t);
      },
      statusBordcomputerAverage: (v) => {
        carUnits = carUnitsOf(v);
        const avg = averageConsumptionOf(v, carUnits);
        if (avg === null) store.invalidate('fuel.avg_consumption');
        else store.set('fuel.avg_consumption', avg, Date.now());
      },
      statusMenuCCMessage: (v) => {
        if (o.onCheckControl) o.onCheckControl(v);
      },
    },
    'de.bmw.body.Wiper': {
      rainSensorWiperSpeed: (v) => store.set('wiper.level', wiperLevelOf(v), Date.now()),
      wiper: (v) => {
        if (wiperMovingOf(v) === true) store.set('wiper.sweep', true, Date.now());
      },
    },
    'de.bmw.body.Light': {
      LampExterior2: (v) => {
        setBeam('light.dipped.left', dippedBeamOf(v));
        setBeam('light.dipped.right', dippedBeamOf(v, true));
        setBeam('light.main', highBeamOf(v));
      },
      LowBeam: (v) => setBeam('light.switch.low', lowBeamOf(v)),
      StatusFunctionsIndicators: indicators,
      StatusFunctionsIndicators2: indicators,
      LampExterior: (v) => store.set('light.brake', brakeLampOf(v), Date.now()),
      IndicatorSteeringColumnComplete: (v) => {
        if (v && v.operationColumnStalks !== undefined) bc.feed(v.operationColumnStalks);
      },
      IndicatorSteeringColumn: (v) => {
        if (v && v.operationColumnStalks !== undefined) bc.feed(v.operationColumnStalks);
      },
    },
  };

  // Direction fields may report only changes. Clear cached states on
  // provider loss so an interrupted stream cannot leave hazards flashing.
  const byProvider = {
    'de.bmw.chassis.SteeringAngle': [steeringKey, steeringSource, steeringRaw],
    'de.bmw.infotainment.drivingexcitement.FES': ['vehicle.drive_mode', 'vehicle.drive_mode_raw', 'engine.boost'],
    'de.bmw.infrastructure.EnvironmentalInformation': ['environment.outside.temp'],
    'de.bmw.infotainment.KombiIF': ['fuel.avg_consumption'],
    'de.bmw.environmentalmodel.SignRecognitionFrontCamera': ['road.limit'],
    [GUIDANCE]: ['navigation.next', 'navigation.guided', 'navigation.street'],
    'de.bmw.body.DoorsWindowsRoofMirrors': contacts.map((entry) => 'panel.' + entry[1]),
    'de.bmw.body.Light': [
      'light.indicators',
      'light.brake',
      'light.dipped.left',
      'light.dipped.right',
      'light.main',
      'light.switch.low',
    ],
    'de.bmw.body.Wiper': ['wiper.level', 'wiper.sweep'],
    'de.bmw.infotainment.vehicle.Vehicle': ['light.night'],
    'de.bmw.infotainment.vehicle.Vehicle2': ['light.vehicle.low', 'light.vehicle.high'],
  };
  require('./cabin_signals').addCabinSignals(store, extra, byProvider);
  const parkInputs = require('./panel_test').parkInputs(watchFeeds(ctx, store));
  const car = new Car(parkInputs.ctx, ['rpm', 'speed', 'accel', 'temps', 'gear', 'torque', 'condition'], extra);
  if (car.setRedline) car.setRedline(o.redline || 7000);
  // The kit subscribes to instance 1. Route guidance runs as Main_Instance.
  if (ctx.signals && ctx.signals.watch) {
    Promise.resolve(ctx.signals.watch(GUIDANCE, 'Main_Instance', guidance, log))
      .then((sub) => { if (sub && car.subs) car.subs.push(sub); }).catch(() => {});
  }

  // A provider can send its only reading before the kit leaves demo mode.
  // Keep those live readings and discard only simulated ones at handoff.
  function demoReading(key, value, t) {
    const current = store.get(key);
    if (current && current.valid && !current.demo) return;
    store.set(key, value, t);
    store.get(key).demo = true;
  }
  // The demo drive overwrites these. Drop them when it ends, so a simulated
  // speed or fuel level never carries over as a live one. The live readings
  // the kit already holds are written back right after.
  const SIMULATED = ['engine.rpm', 'vehicle.speed', 'engine.oil.temp', 'engine.coolant.temp', 'engine.torque',
    'chassis.g.lateral', 'chassis.g.longitudinal', 'chassis.g.peak', 'transmission.gear', 'transmission.program',
    'fuel.level', 'vehicle.range', 'vehicle.odometer'];
  let wasDemo = false;
  const sample = (d, t) => {
    if (!d) return;
    if (wasDemo && !d.demo) {
      SIMULATED.forEach((key) => store.invalidate(key));
      peakG = 0;
      for (const key of ['environment.outside.temp', 'engine.boost', 'fuel.avg_consumption', 'road.limit', 'navigation.next', 'media.track']) {
        const value = store.get(key);
        if (value && value.demo) store.invalidate(key);
      }
    }
    wasDemo = !!d.demo;
    store.set('source.demo', wasDemo, t);
    if (typeof d.rpm === 'number' && isFinite(d.rpm)) store.set('engine.rpm', d.rpm, t);
    if (typeof d.speed === 'number' && isFinite(d.speed)) store.set('vehicle.speed', d.speed, t);
    if (typeof d.oil === 'number' && isFinite(d.oil)) store.set('engine.oil.temp', d.oil, t);
    if (typeof d.coolant === 'number' && isFinite(d.coolant)) store.set('engine.coolant.temp', d.coolant, t);
    if (typeof d.torque === 'number' && isFinite(d.torque)) store.set('engine.torque', d.torque, t);
    if (typeof d.gLat === 'number' && isFinite(d.gLat)) store.set('chassis.g.lateral', d.gLat, t);
    if (typeof d.gLong === 'number' && isFinite(d.gLong)) store.set('chassis.g.longitudinal', d.gLong, t);
    if (typeof d.gLat === 'number' && typeof d.gLong === 'number') {
      const mag = Math.sqrt(d.gLat * d.gLat + d.gLong * d.gLong);
      if (mag > peakG && mag < 3.0) peakG = mag;
      store.set('chassis.g.peak', peakG, t);
    }

    // Gear text from Car's stage + gear
    if (d.stage === 'P' || d.stage === 'R' || d.stage === 'N') {
      store.set('transmission.gear', d.stage, t);
    } else if (typeof d.gear === 'number') {
      if (d.gear === -1) store.set('transmission.gear', 'R', t);
      else if (d.gear === 0) store.set('transmission.gear', d.stage || 'N', t);
      else if (d.gear >= 1 && d.gear <= 10) store.set('transmission.gear', String(d.gear), t);
    }

    if (d.demo) {
      if (!store.get('vehicle.drive_mode')) {
        store.set('vehicle.drive_mode', 'SPORT_PLUS', t);
        store.get('vehicle.drive_mode').demo = true;
      }
      store.set('fuel.level', 74, t);
      store.set('vehicle.range', 432, t);
      store.set('vehicle.odometer', 34826, t);
      demoReading('fuel.avg_consumption', 10.4, t);
      demoReading('environment.outside.temp', 19.5, t);
      demoReading('engine.boost', Math.max(-0.4, ((d.rpm || 0) - 1800) / 4200), t);
      store.set('transmission.program', 'S', t);
      demoReading('road.limit', { value: 65, unit: 'mph' }, t);
      demoReading('navigation.next', { name: 'Exit 12', dist: '1.2 mi', turn: 'right', road: 'Route 9', roadDist: '3.3 mi' }, t);
      demoReading('media.track', { title: 'Blurred Lines', artist: 'BMW Playlist' }, t);
    }
  };
  // A parked car may send nothing new for minutes after the demo ends.
  car.onSample(sample, () => { if (wasDemo && !car.data().demo) sample(car.data(), Date.now()); });

  const connected = {}, feeding = {};
  const LIVE = {
    'de.bmw.infotainment.vehicle.Vehicle2': 'speed',
    'de.bmw.infrastructure.VehicleInformation': 'gear',
    'de.bmw.infotainment.vehicle.CDS': 'engine',
  };
  const seen = {};
  const restamp = setInterval(() => {
    const d = car.data();
    for (const sub of car.subs || []) {
      parkInputs.available(sub);
      // A provider that answered even once and then went is a dropout.
      Object.keys(FEEDS).concat('gear').forEach((name) => {
        if ((name === 'gear' ? GEAR : FEEDS[name][0]) !== sub.iface) return;
        if (!sub.available && (feeding[name] || store.get('reading.' + name))) store.set('reading.' + name, false, Date.now());
        feeding[name] = sub.available;
      });
      if (
        sub.iface === 'de.bmw.infrastructure.VehicleInformation' ||
        sub.iface === 'de.bmw.infotainment.vehicle.Vehicle2'
      ) {
        // The kit retains the previous selector and speed while reconnecting.
        const name = sub.iface === 'de.bmw.infrastructure.VehicleInformation' ? 'gear' : 'speed';
        store.set('provider.' + name, !!sub.available, Date.now());
      }
      // Lost means it was there and went. A provider that never answered,
      // as on the PC, is not a dropout.
      if (LIVE[sub.iface]) {
        if (sub.available) seen[sub.iface] = true;
        store.set('provider.' + LIVE[sub.iface] + '.lost', !!seen[sub.iface] && !sub.available, Date.now());
      }
      const keys = byProvider[sub.iface];
      if (!keys) continue;
      if (connected[sub.iface] && !sub.available) keys.forEach((key) => store.invalidate(key));
      connected[sub.iface] = sub.available;
    }
    // Re-stamp slow KombiIF values every second while live.
    if (!d || d.demo || !tank) return;
    const t = Date.now();
    if (tank.litres !== null) {
      const cap = Number((ctx.settings && ctx.settings.get('fuelTank')) || 68) || 68;
      store.set('fuel.level', Math.max(0, Math.min(100, (tank.litres / cap) * 100)), t);
    }
    if (tank.rangeKm !== null) store.set('vehicle.range', tank.rangeKm, t);
    if (tank.odometerKm !== null) store.set('vehicle.odometer', tank.odometerKm, t);
  }, 1000);

  const live = () =>
    !!(car.data() && car.data().demo) ||
    (car.subs && car.subs.some((s) => s.available)) ||
    (car.lastCar > 0 && Date.now() - car.lastCar < 3000);

  const hold = () => holdFor(car.data());

  const status = () => ({
    demo: !!(car.data() && car.data().demo),
    bc: bc.status(),
    providers: (car.subs || [])
      .map((s) => s.iface.split('.').pop() + (s.available ? ' ok' : s.error ? ' err' : ' -'))
      .join(', '),
    values: store.snapshot(),
  });

  const stop = () => {
    clearInterval(restamp);
    if (car.subs) return Promise.all(car.subs.map((s) => s.shutdown()));
    return Promise.resolve();
  };

  return {
    store: store,
    car: car,
    parkedForTest: () => parkInputs.parked(car),
    bc: bc,
    live: live,
    hold: hold,
    status: status,
    carUnits: () => carUnits,
    setSteeringFormat,
    resetPeakG: () => {
      peakG = 0;
    },
    stop: stop,
  };
}

module.exports = { startVehicle, holdFor, BcStalkTracker, GEAR_TEXT };
