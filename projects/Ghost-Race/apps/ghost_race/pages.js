'use strict';
// The app's seven pages, and what a press does on each: a finger, the iDrive controller (both through the kit's targets),
// or the head unit's own button bar where the app cannot draw its own buttons.
const { World } = require('./world');
const { RacePage } = require('./racepage');
const { NightPage } = require('./nightpage');
const { RivalsPage } = require('./rivalspage');
const { GroupPage } = require('./grouppage');
const { BoardPage } = require('./boardpage');
const { RunsPage } = require('./runspage');
const { DriverPage } = require('./driverpage');
const { Cursor } = require('./keyboard');
const { C } = require('./look');

const TABS = ['Race', 'Race Night', 'Rivals', 'Groups', 'Leaderboard', 'My runs', 'Driver'];
const RACE = 0, NIGHT = 1, RIVALS = 2, GROUPS = 3, BOARD = 4, RUNS = 5, DRIVER = 6;
const BUTTONS = ['BTN_ONE', 'BTN_TWO', 'BTN_THREE', 'BTN_FOUR', 'BTN_FIVE'];
const NAMES = ['Left', 'Right', 'Up', 'Down', 'Press'];

class Pages {
  constructor(world) {
    const w = this.world = world, now = () => w.now();
    this.page = RACE;
    this.fresh = true;          // something was pressed: the next picture must not wait
    this.all = [new RacePage(), new NightPage(now), new RivalsPage(now), new GroupPage(now), new BoardPage(), new RunsPage(now), new DriverPage(now)];
    this.cursor = new Cursor();
    const racing = () => { const on = w.race.state === 'run' || w.race.state === 'lights'; if (on) w.say('Finish this race first.', true); return on; };
    this.act = {
      safe: () => { w.store.set('safe', true); if (!w.store.data.name) this.open(DRIVER); },
      course: k => w.setCourse(k), rivals: () => this.open(RIVALS), driver: () => this.open(DRIVER), lights: () => w.startLights(), again: () => w.again(),
      post: r => w.post(r), cancelPost: r => w.cancelPost(r), show: k => w.show(k), filter: c => w.setFilter(c), clear: () => w.clearFilter(), within: () => w.nextWithin(),
      // groups: put in or take out, make, name, drop; add: mark them in the list of rivals; and see only one group
      member: (id, e) => w.toggle(id, e), take: (id, m) => w.take(id, m), newGroup: e => w.newGroup(e), dropGroup: id => w.dropGroup(id),
      nameGroup: (id, name) => { const why = w.groups.rename(id, name); w.stamp++; return why; },
      add: (id) => { w.adding = id; w.stamp++; this.open(RIVALS); }, added: () => this.open(GROUPS),
      raceGroup: (id) => { w.clearFilter(); w.setFilter({ group: id }); this.open(RIVALS); },
      boardGroup: (id) => { this.all[BOARD].group = id; this.open(BOARD); },
      board: c => { w.store.set('board', c); w.stamp++; }, refresh: () => w.refresh(true), remove: id => w.removeRun(id),
      internet: () => w.checkInternet(), cancelName: () => w.cancelName(), car: c => { w.store.set('car', Object.assign({}, w.store.data.car, c)); }, name: (n, cb) => w.takeName(n, (r) => { this.fresh = true; cb(r); }), code: (c, cb) => w.useCode(c, (r) => { this.fresh = true; cb(r); }),
      // race nights: say what is missing and where it is typed; count a run; race for one; look at one
      need: (why) => { w.say(why, true); this.open(DRIVER); }, count: (r, n) => w.nights.count(r, n), night: (code) => { this.all[NIGHT].see(code); this.open(NIGHT); },
      nightRace: (n) => { if (racing()) return; if (w.race.state === 'done') w.again(); w.nights.race(n, () => { this.fresh = true; this.open(RACE); }); },
      race: (e) => {
        if (racing()) return;
        if (e.type === 'stock') { w.raceStock(e.i); this.open(RACE); } else if (e.type === 'own') { w.raceOwn(e.run.id); this.open(RACE); }
        else if (e.type === 'racer') w.say(e.name + (e.model ? ' has no time in this race.' : ' is not on the leaderboard now.'), true);
        else if (e.type === 'gone') w.say('This car is no longer in the list.', true);
        else if (e.s === null) w.say(e.line.name + ' has no time in this race.', true);
        else w.raceBoard(e.line, (ok) => { this.fresh = true; if (ok) this.open(RACE); });
      },
    };
  }
  open(i) {
    const w0 = this.world;
    if (!(i >= 0 && i < TABS.length) || i === this.page) return;
    this.all[this.page].leave && this.all[this.page].leave();
    if (this.page === RIVALS && w0.adding) { w0.adding = null; w0.stamp++; }
    this.page = i; this.fresh = true; this.cursor.home();
    if (i === BOARD) { this.world.refresh(); this.world.nights.wantCrowns(); }
  }
  // Whether pictures have to follow quickly: something moves.
  get lively() { const s = this.world.race.state; return this.page === RACE && (s === 'run' || s === 'lights'); }

  draw(cv, area, now) {
    const w = this.world, from = cv.targets.length;
    this.fresh = false;
    cv.fillRect(area.x, area.y, area.w, area.h, C.page);
    if (this.page === RACE) w.arm(now);
    this.all[this.page].draw(cv, area, w, now, this.act);
    if (!cv.own) this.cursor.follow(cv, from, '');
    for (let i = from; i < cv.targets.length; i++) { const t = cv.targets[i], run = t.run; t.run = () => { this.fresh = true; return run(); }; }
  }
  scroll(dy) {
    const page = this.all[this.page], moved = page.scroll ? page.scroll(dy) : false;
    if (moved) this.fresh = true;
    return moved;
  }
  names() { return NAMES; }
  // Button i of the head unit's own bar.
  bar(i) {
    this.fresh = true;
    [() => this.cursor.move(-1, 0), () => this.cursor.move(1, 0), () => this.cursor.move(0, -1), () => this.cursor.move(0, 1), () => this.cursor.press()][i]();
  }
}
module.exports = { Pages, World, TABS, RACE, NIGHT, RIVALS, GROUPS, BOARD, RUNS, DRIVER, BUTTONS, NAMES };
