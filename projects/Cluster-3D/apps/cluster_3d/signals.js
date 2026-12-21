'use strict';
/**
 * signals.js - the signal store keyed by catalog id, and the decoders that
 * turn BMW enum payloads into the catalog's values. No dependency on the
 * kit, so it can be unit-tested on a desktop.
 *
 * Changed for My Cluster 0.1.2 on 2026-12-05 (from idv7lol 0.2.34): driveModeOf reads the
 * driving mode from the mode's own member only and no longer searches a whole payload for a
 * mode word (it says why).
 */
class SignalStore {
  constructor() {
    this.map = {};
  }
  set(id, value, at) {
    if (value === null || value === undefined || (typeof value === 'number' && !isFinite(value)))
      return;
    this.map[id] = { value, at: at || Date.now(), valid: true };
  }
  invalidate(id) {
    const s = this.map[id];
    if (s) s.valid = false;
  }
  get(id) {
    return this.map[id];
  }
  number(id, fallback) {
    const s = this.map[id];
    return s && s.valid && typeof s.value === 'number' ? s.value : fallback;
  }
  snapshot() {
    return Object.assign({}, this.map);
  }
  ids() {
    return Object.keys(this.map);
  }
}

/**
 * FES.statusFESVehicleDynamicSwitchHMI.actualValueModeDrivingExperience, by name or wire number,
 * to the catalog's enum (as the kit's own apps read it: live_data/signals.js, ambient_config). The
 * catalog has no hybrid or electric mode: a plug-in hybrid's Hybrid and Electric read as COMFORT.
 * 0 and 61-63 carry no mode.
 */
const MODE_BY_KEY = {
  SPORT_DYNAMIC: 'SPORT',
  SPORT_EXPERT: 'SPORT_PLUS',
  SPORT_INDIVIDUAL: 'SPORT',
  COMFORT: 'COMFORT',
  COMFORT_PLUS: 'COMFORT',
  COMFORT_INDIVIDUAL: 'COMFORT',
  ECO_PRO_EFFICIENT: 'ECO_PRO',
  ECO_PRO_PLUS: 'ECO_PRO',
  ECO_PRO_INDIVIDUAL: 'ECO_PRO',
  ADAPTIVE: 'ADAPTIVE',
  PHEV_SPORT_STANDARD: 'SPORT',
  PHEV_SPORT_INDIVIDUAL: 'SPORT',
  PHEV_SPORT_PLUS: 'SPORT_PLUS',
  BOOST: 'SPORT',
  PHEV_HYBRID_STANDARD: 'COMFORT',
  PHEV_HYBRID_ECO: 'COMFORT',
  PHEV_HYBRID_COMFORT: 'COMFORT',
  PHEV_ELECTRIC_STANDARD: 'COMFORT',
  PHEV_ELECTRIC_INDIVIDUAL: 'COMFORT',
  1: 'SPORT',
  2: 'SPORT_PLUS',
  3: 'SPORT',
  4: 'COMFORT',
  5: 'COMFORT',
  6: 'COMFORT',
  7: 'ECO_PRO',
  8: 'ECO_PRO',
  9: 'ECO_PRO',
  10: 'ADAPTIVE',
  15: 'SPORT',
  16: 'SPORT',
  17: 'COMFORT',
  18: 'COMFORT',
  19: 'COMFORT',
  20: 'COMFORT',
  21: 'COMFORT',
  23: 'SPORT_PLUS',
  28: 'SPORT',
};

/** Other spellings seen in payloads, matched in order when the value isn't one of the keys above. */
const DRIVE_MODES = [
  [/ECO_?PRO|EFFICIENT|ECO/i, 'ECO_PRO'],
  [/SPORT_?PLUS|SPORT\+|SPORTPLUS/i, 'SPORT_PLUS'],
  [/TRACK|RACE/i, 'TRACK'],
  [/ADAPTIVE|ADAPTIV/i, 'ADAPTIVE'],
  [/SPORT|XTRABOOST|S_MINUS/i, 'SPORT'],
  [/COMFORT|NORMAL|BASIS|BASE/i, 'COMFORT'],
];

/**
 * The driving mode in a payload of FES.statusFESVehicleDynamicSwitchHMI (its member
 * actualValueModeDrivingExperience), or of that value by itself: the catalog's name or number.
 * null for anything else.
 *
 * My Cluster 0.1.2: only that member is read. Before, a payload without it was searched as text
 * for a mode word, and the sport display's payload (acceleration and boost: no mode in it) has
 * "Sport" in two of its member names, so it read as SPORT whatever mode the car was in.
 */
function driveModeOf(raw) {
  let v = raw;
  if (raw && typeof raw === 'object') {
    if (raw.actualValueModeDrivingExperience === undefined) return null;
    v = raw.actualValueModeDrivingExperience;
  }
  if (typeof v === 'number')
    return Object.prototype.hasOwnProperty.call(MODE_BY_KEY, v) ? MODE_BY_KEY[v] : null;
  if (typeof v !== 'string') return null;
  const key = v.toUpperCase();
  if (Object.prototype.hasOwnProperty.call(MODE_BY_KEY, key)) return MODE_BY_KEY[key];
  for (const [re, mode] of DRIVE_MODES) if (re.test(v)) return mode;
  return null;
}

// The normal palette and mode filter group Comfort variants together.
// Only the display handoff needs the distinct, live Comfort Plus signal.
function panelMode(store) {
  const entry = store.get('vehicle.drive_mode_raw');
  if (!entry || !entry.valid || entry.demo) return null;
  const key = String(entry.value).trim().toUpperCase().replace(/[ -]/g, '_');
  if (/^(5|COMFORT_?PLUS|COMFORT[+])$/.test(key)) return 'COMFORT_PLUS';
  const mode = driveModeOf(key);
  return mode === 'SPORT_PLUS' || mode === 'TRACK' ? 'SPORT' : mode;
}

/*
 * The fields below were checked against an F98 X4 M Competition's own catalog
 * (/etc/oap/someip/someip-interfaces.json): their names, members and enums as written there. The SOME/IP
 * binding hands an enum over as its name or as its number, so each decoder takes either.
 */
const enumOf = (v, names) =>
  typeof v === 'string' && Object.prototype.hasOwnProperty.call(names, v) ? names[v] : v;
const member = (v, key) => (v && typeof v === 'object' ? v[key] : v);

/**
 * M cars: MDrive.controlDisplayMSystems.controlDisplayEngineMode, the engine mode M Setup shows (the driving
 * experience switch in FES stays on COMFORT on these cars). 1 KOMFORT is the mode M calls Efficient.
 * 0 FREI, 4 DUNKELSCHALTUNG, 7 SIGNAL_UNGUELTIG carry no mode.
 */
const M_ENGINE = { KOMFORT: 1, SPORT: 2, SPORT_PLUS: 3 };
function mEngineModeOf(raw) {
  const n = enumOf(member(raw, 'controlDisplayEngineMode'), M_ENGINE);
  return n === 1 ? 'COMFORT' : n === 2 ? 'SPORT' : n === 3 ? 'SPORT_PLUS' : null;
}

/**
 * Light.StatusFunctionsIndicators(2).activeFunctionIndicateDirection: 'left' | 'right' | 'both' | 'off', or
 * null for no value. Steady and tap indicating and the driver assistance's direction indicating count as
 * left / right; hazard, crash, alarm and the other warning flashers as both.
 */
const INDICATE = {
  BLINKEN_AUS: 0,
  CRASH_BLINKEN: 1,
  REVERSIER_BLINKEN: 2,
  QUITTIERUNGSBLINKEN_SCHAERFEN: 3,
  QUITTIERUNGSBLINKEN_ENTSCHAERFEN: 4,
  DWA_BLINKEN: 5,
  WARNBLINKEN_MANUELL: 6,
  DAUERBLINKEN_LINKS: 7,
  DAUERBLINKEN_RECHTS: 8,
  TIPPBLINKEN_LINKS: 9,
  TIPPBLINKEN_RECHTS: 10,
  UEBERFALLALARM: 11,
  FAS_WARNBLINKEN_AUSPRAEGUNG_1: 12,
  AUFFAHRWARNBLINKEN: 13,
  ANKUENDIGUNGSBLINKEN_OEFFNEN: 14,
  ANKUENDIGUNGSBLINKEN_SCHLIESSEN: 15,
  WARNBLINKEN_NACH_GEFAHRENBREMSUNG: 16,
  WARNBLINKEN_VON_RCP: 17,
  FAS_RICHTUNGSBLINKEN_LOWPRIO_LINKS: 18,
  FAS_RICHTUNGSBLINKEN_LOWPRIO_RECHTS: 19,
  FAS_RICHTUNGSBLINKEN_MIDPRIO_LINKS: 20,
  FAS_RICHTUNGSBLINKEN_MIDPRIO_RECHTS: 21,
  FAS_RICHTUNGSBLINKEN_HIGHPRIO_LINKS: 22,
  FAS_RICHTUNGSBLINKEN_HIGHPRIO_RECHTS: 23,
  FAS_WARNBLINKEN_AUSPRAEGUNG_2: 24,
  FAS_WARNBLINKEN_AUSPRAEGUNG_3: 25,
  ANKUENDIGUNGSBLINKEN_REMOTE_MOTORSTART: 26,
};
const LEFT = [7, 9, 18, 20, 22];
const RIGHT = [8, 10, 19, 21, 23];
const BOTH = [1, 5, 6, 11, 12, 13, 16, 17, 24, 25];
function indicatorsOf(raw) {
  const n = enumOf(member(raw, 'activeFunctionIndicateDirection'), INDICATE);
  if (!Number.isInteger(n) || n < 0 || n > 26) {
    const command = enumOf(member(raw, 'controlIndicateDirection'), {
      BLINKEN_AUS: 0, TIPP_BLINKEN_LINKS_EIN: 1, TIPP_BLINKEN_RECHTS_EIN: 2,
      DAUER_BLINKEN_LINKS_EIN: 3, DAUER_BLINKEN_RECHTS_EIN: 4, BEIDSEITIGES_BLINKEN_EIN: 8,
    });
    if (command === 1 || command === 3) return 'left';
    if (command === 2 || command === 4) return 'right';
    return command === 8 ? 'both' : command === 0 ? 'off' : null;
  }
  if (LEFT.indexOf(n) >= 0) return 'left';
  if (RIGHT.indexOf(n) >= 0) return 'right';
  if (BOTH.indexOf(n) >= 0) return 'both';
  return 'off';
}
function brakeLampOf(raw) {
  const n = enumOf(member(raw, 'controlFunctionBrakeLight'), { OFF_BL: 1, ON_BL: 2 });
  return n === 2 ? true : n === 1 ? false : null;
}

function wiperMovingOf(raw) {
  const pos = enumOf(member(raw, 'positionWiperBlade'), {
    AUFWAERTSHUB_KURZ_VOR_REGENSENSOR: 1,
    ABWAERTSHUB_KURZ_VOR_REGENSENSOR: 2,
    ABWAERTSHUB_KURZ_VOR_UMKEHRLAGE_UNTEN: 4,
    WISCHER_AUSSERHALB_PARKPOSITION: 13,
    WISCHER_INNERHALB_PARKPOSITION: 14,
  });
  if (pos === 14) return false;
  return [1, 2, 4, 13].indexOf(pos) >= 0 ? true : null;
}

// Visual levels only. The interface supplies raw speed and intensity bytes,
// with 15 and 255 reserved as their respective unavailable values.
function wiperLevelOf(raw) {
  if (!raw || !Number.isInteger(raw.speedWiper) || raw.speedWiper < 0 || raw.speedWiper >= 15) return null;
  if (!raw.speedWiper) return 0;
  const rain = raw.intensityRain;
  const intensity = Number.isInteger(rain) && rain > 0 && rain < 255 ? rain / 254 : 0;
  return Math.min(1, Math.max(0.2 + raw.speedWiper * 0.23, intensity));
}

/** The cluster's own flash, as measured on a G05: 640 ms a flash, lit for 335. */
const FLASH_MS = 640;
const FLASH_LIT_MS = 335;
const flashLit = (now) => now % FLASH_MS < FLASH_LIT_MS;

/** Light.LowBeam.statusLowBeam: 1 FAHRLICHT_EINSCHALTEN on, 0 off, 3 no value. */
function lowBeamOf(raw) {
  const n = enumOf(member(raw, 'statusLowBeam'), {
    FAHRLICHT_AUSSCHALTEN: 0,
    FAHRLICHT_EINSCHALTEN: 1,
  });
  return n === 1 ? true : n === 0 ? false : null;
}
/** Light.LampExterior2.controlFunctionMainBeam (high beam): 1 OFF_MAB off, 2 / 5 / 6 / 7 ON_MAB_MODE_1-4 on. */
function highBeamOf(raw) {
  const n = enumOf(member(raw, 'controlFunctionMainBeam'), {
    OFF_MAB: 1,
    ON_MAB_MODE_1: 2,
    ON_MAB_MODE_2: 5,
    ON_MAB_MODE_3: 6,
    ON_MAB_MODE_4: 7,
  });
  return n === 1 ? false : [2, 5, 6, 7].indexOf(n) >= 0 ? true : null;
}
/** Light.LampExterior.controlFunctionRearFogLamp: ON_RFLI_* (2, 3, 8, 9) on, OFF_RFLI_* (1, 4) off. */
function rearFogOf(raw) {
  const n = enumOf(member(raw, 'controlFunctionRearFogLamp'), {
    OFF_RFLI_OFF_TRM: 1,
    ON_RFLI_OFF_TRM: 2,
    ON_RFLI_ON_TRM: 3,
    OFF_RFLI_ON_TRM: 4,
    ON_RFLI_SYNC: 8,
    ON_RFLI_ASYNC: 9,
  });
  return [2, 3, 8, 9].indexOf(n) >= 0 ? true : n === 1 || n === 4 ? false : null;
}
/**
 * Light.LampExterior2.controlFunctionDippedBeamLeftHand: the dipped (low) beam lamp itself, so it goes out
 * when the lights do (Light.LowBeam's "driving light on" stays on with automatic lights). 1 OFF_DIPB_L off;
 * 2 ON, 3-5 LOW levels, 6 ON_DIPB_ENBN on; 7 no value.
 */
const DIPPED = {
  OFF_DIPB_L: 1, OFF_DIPB_R: 1,
  ON_DIPB_L: 2, ON_DIPB_R: 2,
  LOW_DIPB_L: 3, LOW_DIPB_R: 3,
  LOW_LEVEL_2_DIPB_L: 4, LOW_LEVEL_2_DIPB_R: 4,
  LOW_LEVEL_3_DIPB_L: 5, LOW_LEVEL_3_DIPB_R: 5,
  ON_DIPB_ENBN_L: 6, ON_DIPB_ENBN_R: 6,
};
function dippedBeamOf(raw, right) {
  const key = right ? 'controlFunctionDippedBeamRightHand' : 'controlFunctionDippedBeamLeftHand';
  const n = enumOf(member(raw, key), DIPPED);
  return n === 1 ? false : [2, 3, 4, 5, 6].indexOf(n) >= 0 ? true : null;
}

// Vehicle2 also reports the momentary main-beam flasher. Ignore the initial
// and invalid frames, whose default zero values would look like lights off.
function vehicleBeamsOf(raw) {
  if (!raw || enumOf(raw.statusLightStatusError, { LAMPENZUSTANDS_MINUS_SIGNALE_SIND_IN_ORDNUNG: 0 }) !== 0)
    return null;
  function on(value) {
    const n = enumOf(value, { AUS: 0, EIN: 1 });
    return n === 1 ? true : n === 0 ? false : null;
  }
  return { low: on(raw.statusDippedBeam), high: on(raw.statusMainBeam_headlightFlasher) };
}
/**
 * The electric parking brake: Vehicle2.statusStandstillFunctions.statusParkingBrake. 1 FESTGESTELLT and
 * 4 applying count as on; 0 NICHT_FESTGESTELLT and 2 releasing as off; 13-15 no value.
 */
function parkingBrakeOf(raw) {
  const n = enumOf(member(raw, 'statusParkingBrake'), {
    PARKBREMSE_MECHANISCH_NICHT_FESTGESTELLT: 0,
    PARKBREMSE_MECHANISCH_FESTGESTELLT: 1,
    PARKBREMSE_IM_STELLVORGANG_LOESEN: 2,
    PARKBREMSE_IM_STELLVORGANG_FESTSTELLEN: 4,
  });
  return n === 1 || n === 4 ? true : n === 0 || n === 2 ? false : null;
}
/**
 * FES.statusDSCSwitchHMI.displayStatusDSC2, the DSC button's state: 0 DSC_EIN 'ON', 1 DSC_AUS 'OFF',
 * 2 ANFAHRHILFE_AKTIV 'DTC', 4 TRAKTIONSMODUS_EIN 'MDM' (the traction mode, M Dynamic Mode on an M car);
 * 13-15 no value.
 */
function dscModeOf(raw) {
  const n = enumOf(member(raw, 'displayStatusDSC2'), {
    DSC_EIN: 0,
    DSC_AUS: 1,
    ANFAHRHILFE_AKTIV: 2,
    TRAKTIONSMODUS_EIN: 4,
  });
  return n === 0 ? 'ON' : n === 1 ? 'OFF' : n === 2 ? 'DTC' : n === 4 ? 'MDM' : null;
}
/**
 * The older display data (displaydataserver.DisplayDataServer.functionalLibraryData), which cars without
 * DisplayDataServer2's set speed fill: ldmSymColor 1 LDM_ACTIVE regulating, 3 LDM_STANDBY, 0 LDM_OFF, and
 * cruiseCtrlSpeedHUD the set speed. { active, speed } or null.
 */
function cruiseHudOf(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const c = enumOf(raw.ldmSymColor, {
    LDM_OFF: 0,
    LDM_ACTIVE: 1,
    LDM_UEBERTRETEN: 2,
    LDM_STANDBY: 3,
    LDM_CRITICAL: 4,
    LDM_BRAKE_ONLY: 5,
  });
  if (typeof c !== 'number' || c > 5) return null;
  const v = raw.cruiseCtrlSpeedHUD;
  return {
    active: c === 1 || c === 2,
    speed: c !== 0 && typeof v === 'number' && v > 0 && v < 400 ? v : null,
  };
}
/** CDS.statusHandBrake.statusContactHandBrake: 2 HANDBREMSE_ANGEZOGEN applied, 1 HANDBREMSE_GELOEST released. */
function handBrakeOf(raw) {
  const n = enumOf(member(raw, 'statusContactHandBrake'), {
    HANDBREMSE_GELOEST: 1,
    HANDBREMSE_ANGEZOGEN: 2,
  });
  return n === 2 ? true : n === 1 ? false : null;
}
/**
 * DisplayDataServer2.functionalLibraryData: the cruise display the factory cluster draws.
 * ldmSetSpeed.ldmSetSpeedColour 1 ACTIVE_GREEN = regulating, 2 INACTIVE_GREY = standby, 0 OFF;
 * ldmSetSpeed.ldmSetSpeedValue the set speed (as the cluster shows it). { active, speed } or null.
 */
function cruiseOf(raw) {
  const s = member(raw, 'ldmSetSpeed');
  if (!s || typeof s !== 'object') return null;
  const c = enumOf(s.ldmSetSpeedColour, { OFF: 0, ACTIVE_GREEN: 1, INACTIVE_GREY: 2 });
  if (typeof c !== 'number' || c > 2) return null;
  const v = s.ldmSetSpeedValue;
  return {
    active: c === 1,
    speed: c !== 0 && typeof v === 'number' && v > 0 && v < 400 ? v : null,
  };
}
/** KombiIF.statusBordcomputerTravelData.wayPassed: the trip computer's distance in km, 65535 no value. */
function tripOf(raw) {
  const v = member(raw, 'wayPassed');
  return typeof v === 'number' && v >= 0 && v < 65535 ? v : null;
}
// BMW reports trip 1 in tenths of the selected consumption unit. Keep
// full precision in L/100 km until the renderer formats the selected units.
function averageConsumptionOf(raw, units) {
  const v = member(raw, 'consumptionAverage1BC1');
  if (!Number.isInteger(v) || v <= 0 || v >= 65535) return null;
  const value = v / 10;
  switch ((units || carUnitsOf(raw)).consumption) {
    case 'l_100km': return value;
    case 'mpg_us': return 235.215 / value;
    case 'mpg_uk': return 282.481 / value;
    case 'km_l': return 100 / value;
    default: return null;
  }
}

/**
 * KombiIF.statusBordcomputerAverage: the units the car's own board computer shows, as the kit's
 * Live Data app reads them (cauliflowermossgrape/idrive7-apps apps/live_data/signals.js):
 * statusUnitOfMeasurementSpeedBC (1 KM_S_H__KM, 2 MPH__MLS) and
 * statusUnitOfMeasurementConsumptionBC (1 l/100 km, 2 mpg UK, 3 mpg US, 4 km/l). Null for a member
 * the car does not send or a value not known.
 */
function carUnitsOf(raw) {
  const speed = enumOf(member(raw, 'statusUnitOfMeasurementSpeedBC'), {
    KM_S_H__KM: 1,
    MPH__MLS: 2,
  });
  const cons = enumOf(member(raw, 'statusUnitOfMeasurementConsumptionBC'), {
    VERBRAUCH_IN_L_S_100KM: 1,
    VERBRAUCH_IN_MPG_UK: 2,
    VERBRAUCH_IN_MPG_US: 3,
    VERBRAUCH_IN_KM_S_L: 4,
  });
  if (!raw || typeof raw !== 'object') return { speed: null, consumption: null };
  return {
    speed: speed === 1 ? 'kmh' : speed === 2 ? 'mph' : null,
    consumption:
      cons === 1
        ? 'l_100km'
        : cons === 2
          ? 'mpg_uk'
          : cons === 3
            ? 'mpg_us'
            : cons === 4
              ? 'km_l'
              : null,
  };
}

// Positive angles turn the scene right. The G12 Primary trace has a
// near-0x80 low byte at center. Restore the UInt16 byte order BEFORE
// applying BMW's offset (32767 steps) and converting to degrees.
// Never infer the format from a particular sample: the ranges overlap.
function steeringDegrees(raw, format) {
  if (!Number.isInteger(raw) || raw < -32768 || raw > 65535) return null;
  const word = raw & 0xffff;
  if (word === 0xffff) return null;
  let steps;
  if (format === 'signed') {
    steps = word >= 0x8000 ? 65536 - word : -word;
  } else {
    const angle = ((word & 0xff) << 8) | (word >>> 8);
    steps = 0x7fff - angle;
  }
  const degrees = steps * 0.04395;
  return Math.abs(degrees) <= 900 ? degrees : null;
}

/** FES.statusSwitchDriveDynamicSport2.displayBoostPressure: hundredths of a bar, 255 = no value. */
function boostOf(raw) {
  return Number.isInteger(raw) && raw >= 0 && raw < 255 ? raw / 100 : null;
}

const GEAR_TEXT = (gear, stage) => {
  if (stage === 'P' || stage === 'R' || stage === 'N') return stage;
  if (typeof gear === 'number') {
    if (gear === -1) return 'R';
    if (gear === 0) return stage || 'N';
    return String(gear);
  }
  return stage || null;
};

module.exports = {
  SignalStore,
  driveModeOf,
  panelMode,
  boostOf,
  steeringDegrees,
  GEAR_TEXT,
  mEngineModeOf,
  indicatorsOf,
  brakeLampOf,
  wiperMovingOf,
  wiperLevelOf,
  flashLit,
  lowBeamOf,
  highBeamOf,
  rearFogOf,
  handBrakeOf,
  dippedBeamOf,
  vehicleBeamsOf,
  parkingBrakeOf,
  dscModeOf,
  cruiseHudOf,
  cruiseOf,
  tripOf,
  averageConsumptionOf,
  carUnitsOf,
};
