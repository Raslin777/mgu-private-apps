'use strict';
/**
 * setting_theme.js - My Cluster: the Theme setting as the app's own row in Settings, with every theme
 * in the car.
 *
 * Made on 2026-12-12 for My Cluster 0.2.4. Until then the kit drew the Theme setting
 * ("clusterTheme") itself: as a drop-down on the head unit's own settings screen and as a list in
 * Settings, both with only the three themes that come with the app. With a theme that was sent or
 * downloaded on show, the drop-down's chosen row was set to the first one (Night Minimal) at every
 * start of the app, and on the owner's car the theme picked last did not come back after a
 * restart. Since 0.2.4 the setting is hidden from the kit ("hidden" in app.json): the kit draws no
 * drop-down and no row for it, and this list, which has the themes sent or downloaded too, is the
 * row "Theme" at the bottom of Settings (main.js), next to "Theme per driving mode".
 *
 * Node 8: CommonJS, builtins only.
 */

/**
 * The Theme setting as a settings object the kit's listSheet (kit/sheet.js) draws. o: { key (the
 * setting), fallback (the theme that comes with the app first), themes() -> [[key, name], ...],
 * picked() -> the key picked now, choose(key) (core.js chooseTheme), nameOf(key) }.
 */
function settingsOf(o) {
  return {
    get schema() {
      return [{ key: o.key, label: 'Theme', type: 'choice', default: o.fallback, options: o.themes() }];
    },
    shown() {
      return true;
    },
    get() {
      return o.picked();
    },
    set(_key, value) {
      o.choose(value);
    },
    display() {
      return o.nameOf(o.picked());
    },
    cycle() {
      const list = o.themes().map((t) => t[0]);
      if (!list.length) return;
      o.choose(list[(list.indexOf(o.picked()) + 1) % list.length]);
    },
  };
}

/**
 * The themes as a sheet (`sheet`: the kit's sheet.js), opened at its list: a theme picked there or
 * Back takes it away again, so Settings is back at once. A kit whose list keeps no `open` gets the
 * plain list (one row, Theme, that opens the themes).
 */
function sheetOf(sheet, settings) {
  const sh = sheet.listSheet(settings, 'Theme');
  if (!sh || !Object.prototype.hasOwnProperty.call(sh, 'open') || typeof sh.choose !== 'function')
    return sh;
  const item = settings.schema[0];
  sh.open = item;
  sh.sub = Math.max(
    0,
    item.options.findIndex((v) => v[0] === settings.get(item.key)),
  );
  const choose = sh.choose;
  sh.choose = function () {
    choose.call(this);
    return 'close';
  };
  sh.back = function () {
    return 'close';
  };
  return sh;
}

module.exports = { settingsOf, sheetOf };
