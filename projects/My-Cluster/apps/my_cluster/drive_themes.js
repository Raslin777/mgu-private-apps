'use strict';
/**
 * drive_themes.js - My Cluster: for each driving mode, a theme or the factory cluster ("Off").
 *
 * Made on 2026-12-11 for My Cluster after drive_themes.js of idv7lol 0.2.35
 * (https://github.com/ALMSTRA/idv7lol, commit 6ea6e491fab2290e7e73b76d18f685b81f2c819a,
 * Copyright (C) 2026 idv7lol contributors, GPL-3.0-or-later). What is different:
 *  - the driver's choice for each mode is kept in the hidden setting "_modeThemes" (JSON,
 *    { "<MODE>": "off" | "theme" | "<theme key>" }), so a mode can show any theme in the car,
 *    also one sent from the theme page or fetched from a library, not only one that comes with
 *    the app; the Settings list "Theme per driving mode" sets it (sheetSettings);
 *  - "Off" for a mode takes the layout down at once, with no waiting: on some cars the cluster's
 *    M Sport display flashes with a layout on it. Only the theme follows the mode with a wait
 *    (HOLD_MS, at most one change every GAP_MS, ModeFilter), and only while a layout is on the
 *    cluster;
 *  - a mode the driver has not set takes its start from the setting "Show in" of versions 0.1
 *    and 0.2.1: Comfort only (the default), Comfort and Adaptive, or any mode;
 *  - "Try 10 s" and drive recording are not taken over.
 *
 * The modes are the catalog values vehicle.js keeps as drive.mode (signals.js driveModeOf).
 * A car that has not named its mode shows nothing, unless every mode shows a theme.
 *
 * Node 8: CommonJS, builtins only.
 */
const KEY = '_modeThemes';
/** [drive.mode value, name on screen], in the order the list shows them. */
const MODES = [
  ['COMFORT', 'Comfort'],
  ['ADAPTIVE', 'Adaptive'],
  ['SPORT', 'Sport'],
  ['SPORT_PLUS', 'Sport Plus'],
  ['ECO_PRO', 'Eco Pro'],
  ['TRACK', 'Track'],
];
/** The factory cluster for that mode. */
const OFF = 'off';
/** The Theme setting's theme. */
const SAME = 'theme';
const HOLD_MS = 6000;
const GAP_MS = 20000;
/** The modes "Show in" named (versions 0.1 and 0.2.1). */
const SHOW_IN = {
  comfort: ['COMFORT'],
  'comfort-adaptive': ['COMFORT', 'ADAPTIVE'],
  any: MODES.map((m) => m[0]),
};

const isNum = (v) => typeof v === 'number' && isFinite(v);
const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** The mode's name on screen ('Sport Plus'), or the value itself. */
function modeName(mode) {
  const row = MODES.filter((m) => m[0] === mode)[0];
  return row ? row[1] : String(mode || '');
}

/** What a mode shows when the driver has not set it: from "Show in". */
function startOf(settings, mode) {
  const list = has(SHOW_IN, settings.get('showIn')) ? SHOW_IN[settings.get('showIn')] : SHOW_IN.comfort;
  return list.indexOf(mode) >= 0 ? SAME : OFF;
}

/** The driver's saved choices, from the hidden setting (read again only when its text changed). */
let parsed = { raw: null, all: {} };
function readSaved(settings) {
  const raw = String(settings.get(KEY) || '{}');
  if (raw === parsed.raw) return Object.assign({}, parsed.all);
  let all = {};
  try {
    const got = JSON.parse(raw);
    all = isObj(got) ? got : {};
  } catch (_e) {
    all = {};
  }
  parsed = { raw, all };
  return Object.assign({}, all);
}

/** What the driver chose for `mode`: OFF, SAME or a theme key. */
function choiceOf(settings, mode) {
  const saved = readSaved(settings);
  const v = saved[mode];
  return typeof v === 'string' && v ? v : startOf(settings, mode);
}

/** Keep `value` for `mode`. Returns true when it changed. */
function setChoice(settings, mode, value) {
  if (!MODES.some((m) => m[0] === mode) || typeof value !== 'string' || !value) return false;
  const all = readSaved(settings);
  if (all[mode] === value) return false;
  all[mode] = value;
  settings.set(KEY, JSON.stringify(all), 'user');
  return true;
}

/**
 * What the cluster should show now. `mode`: the car's drive.mode value or '' / null; `themeKey`:
 * the Theme setting's theme; `known(key)`: whether a theme key is in the car. Returns
 * { ok, key, mode, why, from }: ok false (why 'mode' or 'unknown') is the factory cluster, and
 * key is then the Theme setting's theme, the one to have ready; else key is the theme, from
 * 'mode' (the mode's own theme) or 'theme' (the Theme setting's). A mode's theme that is not in
 * the car any more falls back to the Theme setting's.
 */
function choose(settings, mode, themeKey, known) {
  if (!mode) {
    const all = MODES.every((m) => choiceOf(settings, m[0]) !== OFF);
    return all
      ? { ok: true, key: themeKey, mode: '', why: '', from: 'theme' }
      : { ok: false, key: themeKey, mode: '', why: 'unknown', from: '' };
  }
  const pick = choiceOf(settings, mode);
  if (pick === OFF) return { ok: false, key: themeKey, mode, why: 'mode', from: 'mode' };
  if (pick !== SAME && known(pick)) return { ok: true, key: pick, mode, why: '', from: 'mode' };
  return { ok: true, key: themeKey, mode, why: '', from: 'theme' };
}

/**
 * The driving mode the theme follows. While a layout is on the cluster, a new mode counts once it
 * has held `holdMs`, and no sooner than `gapMs` after the last change (a change of theme rebuilds
 * the cluster's layers, and a driver turning through the modes should see one change, not one for
 * each mode passed). With no layout on the cluster (Off, the factory cluster, Show off) the new
 * mode counts at once, since nothing flashes. Whether the layout is on is not filtered: that is
 * choose() for the car's mode as it is now, so Off is never held. A change of setting (the Theme
 * setting, a mode's theme) is not filtered either.
 */
class ModeFilter {
  constructor(opts) {
    const o = opts || {};
    this.holdMs = isNum(o.holdMs) ? o.holdMs : HOLD_MS;
    this.gapMs = isNum(o.gapMs) ? o.gapMs : GAP_MS;
    this.mode = null;
    this.pending = null;
    this.since = 0;
    this.changedAt = -Infinity;
  }

  /** Feed the car's mode now (or ''), whether a layout is on the cluster, and the time. Returns the mode that counts. */
  update(mode, onCluster, now) {
    if (!mode) return this.mode;
    // the first mode, or nothing on the cluster: at once (and it does not count as a change)
    if (this.mode === null || !onCluster) {
      this.mode = mode;
      this.pending = null;
      return mode;
    }
    if (mode === this.mode) {
      this.pending = null;
      return mode;
    }
    if (mode !== this.pending || now < this.since) {
      this.pending = mode;
      this.since = now;
    }
    if (now < this.changedAt) this.changedAt = now - this.gapMs;
    if (now - this.since >= this.holdMs && now - this.changedAt >= this.gapMs) {
      this.mode = mode;
      this.pending = null;
      this.changedAt = now;
    }
    return this.mode;
  }

  /** The mode waiting to count and in how many ms it will, or null. */
  waiting(now) {
    if (!this.pending) return null;
    const left = Math.max(this.holdMs - (now - this.since), this.gapMs - (now - this.changedAt));
    return { mode: this.pending, inMs: Math.max(0, left) };
  }
}

/** The choices in short, for the Settings row and the status: 'Comfort, Adaptive' or 'Off in every mode'. */
function summary(settings, nameOf) {
  const on = MODES.filter((m) => choiceOf(settings, m[0]) !== OFF);
  if (!on.length) return 'Off in every mode';
  const parts = on.map((m) => {
    const pick = choiceOf(settings, m[0]);
    return pick === SAME ? m[1] : m[1] + ' (' + (nameOf ? nameOf(pick) : pick) + ')';
  });
  return parts.join(', ');
}

/**
 * The per-mode choices as a settings object the kit's listSheet (kit/sheet.js) draws: a row per
 * mode, its values to pick from. `o`: { settings, themes() -> [[key, name], ...], changed() }.
 */
function sheetSettings(o) {
  const values = () =>
    [
      [OFF, 'Off (factory cluster)'],
      [SAME, 'Same as Theme'],
    ].concat(o.themes());
  return {
    get schema() {
      return MODES.map((m) => ({
        key: m[0],
        label: 'In ' + m[1],
        type: 'choice',
        default: startOf(o.settings, m[0]),
        options: values(),
      }));
    },
    shown() {
      return true;
    },
    get(mode) {
      return choiceOf(o.settings, mode);
    },
    set(mode, value) {
      if (setChoice(o.settings, mode, value)) o.changed();
    },
    display(mode) {
      const now = this.get(mode);
      const v = values().filter((x) => x[0] === now)[0];
      return v ? v[1] : 'Same as Theme (' + now + ' is not in the car)';
    },
    cycle(mode) {
      const list = values().map((v) => v[0]);
      const i = list.indexOf(this.get(mode));
      this.set(mode, list[(i + 1) % list.length]);
    },
  };
}

module.exports = {
  KEY,
  MODES,
  OFF,
  SAME,
  HOLD_MS,
  GAP_MS,
  modeName,
  startOf,
  choiceOf,
  setChoice,
  choose,
  ModeFilter,
  summary,
  sheetSettings,
};
