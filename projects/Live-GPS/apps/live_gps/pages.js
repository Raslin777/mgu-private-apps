'use strict';
// The app's pages, and what a press does on each: a finger, the iDrive controller (both through the kit's
// targets), or the head unit's own button bar where the app cannot draw its own buttons.
const { World } = require('./world');
const { MapView } = require('./mapview');
const { Camera } = require('./camera');
const { drawOverlay, drawAway } = require('./overlay');
const { AlertsPage } = require('./alertspage');
const { KeyPage } = require('./keypage');
const { GoPage } = require('./gopage');
const { C } = require('./look');
const { drawHud, move } = require('./hudpage');

const TABS = ['Map', 'Alerts', 'Go to', 'API key', 'HUD'];
const MAP = 0, ALERTS = 1, GO = 2, KEY = 3, HUD = 4;
// The bar's five free buttons, by page.
const BUTTONS = ['BTN_ONE', 'BTN_TWO', 'BTN_THREE', 'BTN_FOUR', 'BTN_FIVE'];
const NAMES = [
  ['Zoom in', 'Zoom out', 'View', 'Auto zoom', 'Next alert'],
  ['Down', 'Up', 'Show on map', 'Page down', 'Page up'],
  ['Left', 'Right', 'Up', 'Down', 'Press'],
  ['Left', 'Right', 'Up', 'Down', 'Press'],
  ['Left', 'Right', 'Up', 'Down', 'Reset'],
];
const DRAFT_MS = 5 * 60000;   // a half typed key is forgotten after this long away from its page

class Pages {
  constructor(world) {
    this.world = world;
    this.page = MAP;
    this.fresh = true;          // something was pressed: the next picture must not wait
    this.map = new MapView();
    this.cam = new Camera();
    this.alerts = new AlertsPage();
    this.key = new KeyPage();
    this.goto = new GoPage();
    this.hits = [];
    this.leftKeyAt = null;
    const w = world, did = fn => (...a) => { this.fresh = true; return fn(...a); };
    this.act = {
      zoomIn: did(() => w.zoomBy(-1)), zoomOut: did(() => w.zoomBy(1)), zoomAuto: did(() => w.zoomAuto()), view: did(() => w.nextView()),
      choose: did(id => w.choose(id)), stop: did(() => w.endTrip()), tab: did(i => this.open(i)),
    };
    this.keyAct = { save: did(text => w.saveKey(text)), test: did(() => w.testKey()), remove: did(() => w.removeKey()) };
    this.goAct = {
      search: did(text => w.search(text)), go: did((place) => { w.go(place); this.open(MAP); }), stop: did(() => w.endTrip()),
      forget: did(() => w.places.clear()), tab: did(i => this.open(i)),
    };
  }

  open(i) {
    if (!(i >= 0 && i < TABS.length)) return;
    if (i === KEY) this.leftKeyAt = null; else if (this.page === KEY) this.leftKeyAt = this.world.now();
    if (this.page === HUD) this.world.guideUntil = 0;
    this.page = i;
    this.fresh = true;
  }

  // One picture. area: the part of it the driver sees. smooth: the head unit's renderer draws it.
  draw(cv, area, now, dt, smooth) {
    const w = this.world;
    this.fresh = false;
    w.shownAt = now;
    // While the car moves nothing can be typed: that time does not count.
    if (this.leftKeyAt !== null && !w.typing(now)) this.leftKeyAt = now;
    if (this.leftKeyAt !== null && this.page !== KEY && now - this.leftKeyAt > DRAFT_MS) { this.key.clearDraft(); this.leftKeyAt = null; }
    if (this.page === MAP) {
      const scene = w.scene(now, dt, this.cam, area, smooth, this.map.keep);
      this.hits = this.map.draw(cv, area, scene, this.cam) || [];
      // The map keeps its names clear of the cards, and takes no tap on them: in the next picture.
      const hud = w.hud(now);
      this.map.keep = drawOverlay(cv, area, hud, this.act) || null;
      if (scene.away && !hud.note) drawAway(cv, area, this.cam, scene.away, hud.chosen ? hud.chosen.metres : null, hud.units);
      return;
    }
    this.hits = [];
    const from = cv.targets.length;
    cv.fillRect(area.x, area.y, area.w, area.h, C.page);
    if (this.page === ALERTS) this.alerts.draw(cv, area, w.hud(now), this.act);
    else if (this.page === GO) this.goto.draw(cv, area, w.goInfo(now), this.goAct);
    else if (this.page === HUD) drawHud(cv, area, w, now);
    else this.key.draw(cv, area, w.keyInfo(now), this.keyAct);
    // Whatever is pressed shows at once. A page that does not move would else show a typed letter some time later, and
    // take the press on Save that follows it for one that comes too early.
    for (let i = from; i < cv.targets.length; i++) {
      const t = cv.targets[i], run = t.run;
      t.run = () => { this.fresh = true; return run(); };
    }
  }

  // A tap on the page beside everything that can be pressed: on the map it is for the alert under the finger. One on a
  // card is not for the map.
  tap(x, y) {
    if (this.page !== MAP) return;
    if (this.map.keep && this.map.keep.some(k => x >= k.x && x <= k.x + k.w && y >= k.y && y <= k.y + k.h)) return;
    let best = null, far = Infinity;
    this.hits.forEach((h) => { const d = Math.hypot(h.x - x, h.y - y); if (d <= h.r + 16 && d < far) { far = d; best = h.id; } });
    this.act.choose(best);
  }
  scroll(dy) {
    const page = this.page === ALERTS ? this.alerts : this.page === GO ? this.goto : null;
    const moved = page ? page.scroll(dy) : false;
    if (moved) this.fresh = true;
    return moved;
  }

  names() { return NAMES[this.page]; }
  // Button i of the head unit's own bar.
  bar(i) {
    this.fresh = true;
    const w = this.world;
    if (this.page === MAP) [() => w.zoomBy(-1), () => w.zoomBy(1), () => w.nextView(), () => w.zoomAuto(), () => this._nextAlert()][i]();
    else if (this.page === ALERTS) [() => this.alerts.move(1), () => this.alerts.move(-1), () => this.alerts.press(), () => this.alerts.move(5), () => this.alerts.move(-5)][i]();
    else if (this.page === HUD) move(w, i);
    else {
      const page = this.page === GO ? this.goto : this.key;
      [() => page.move(-1, 0), () => page.move(1, 0), () => page.move(0, -1), () => page.move(0, 1), () => page.press()][i]();
    }
  }
  _nextAlert() {
    const w = this.world, list = w.items.filter(o => o.on !== 'far' && o.on !== 'back');
    if (!list.length) return;
    const at = list.map(o => o.id).indexOf(w.chosen);
    w.choose(list[(at + 1) % list.length].id);
  }
}
module.exports = { Pages, World, TABS, BUTTONS, NAMES };
