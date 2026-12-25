'use strict';
// Draws every state of the two pages with a keyboard into .cache/shots/typing-*.png, for both forms of the picture.
// Made-up keys, and places in Chicago. Run with a part of a name to draw only those.
const fs = require('fs');
const path = require('path');
const { shot, FULL, SMALL } = require('./shot.cjs');
const { stubCanvas } = require('./stub-canvas.cjs');
const { KeyPage } = require('../apps/live_gps/keypage');
const { GoPage } = require('../apps/live_gps/gopage');

const KEY = 'ak_EXAMPLE0123oOIl1xyzQ-7mNvW9_dE4Rt5';
const LONG = 'ak_EXAMPLE0123456789abcdefghijKLMNOPQRSTuvwxyz0123456789_-ABCDEFghij';
// The head unit's Node 8 cannot make a folder that is there already.
const make = fs.mkdirSync;
fs.mkdirSync = (dir, o) => { if (!fs.existsSync(dir)) make(dir, o); };
const out = name => path.join(__dirname, '..', '.cache', 'shots', 'typing-' + name + '.png');
let now = 1000;
const clock = { now: () => now };

const waze = { state: 'ok', age: 35, wait: 25 };
const info = more => Object.assign({
  has: false, masked: '', typing: true, state: 'none', text: '', use: { month: 0, today: 0, limit: 10000 }, gap: 60, waze,
}, more);
const saved = more => info(Object.assign({
  has: true, masked: KEY.slice(-4), state: 'works', use: { month: 1284, today: 96, limit: 10000 },
}, more));
const keyAct = { save: () => '', test() {}, remove() {} };

const place = (name, address, metres) => ({ name, address, place: [-87.63, 41.88], metres });
const PLACES = [
  ['Millennium Park', '201 E Randolph St, Chicago, IL 60602', 1900],
  ['Museum of Science and Industry', '5700 S DuSable Lake Shore Dr, Chicago, IL 60637', 12400],
  ['O\'Hare International Airport', '10000 W Balmoral Ave, Chicago, IL 60666', 27300],
  ['Navy Pier', '600 E Grand Ave, Chicago, IL 60611', 3100],
  ['Wrigley Field', '1060 W Addison St, Chicago, IL 60613', 8900],
  ['Garfield Park Conservatory', '300 N Central Park Ave, Chicago, IL 60624', 7600],
  ['233 S Wacker Dr', '233 S Wacker Dr, Chicago, IL 60606', 450],
  ['Union Station', '225 S Canal St, Chicago, IL 60606', 120],
].map(p => place(p[0], p[1], p[2]));
const FOUND = [
  ['Field Museum', '1400 S DuSable Lake Shore Dr, Chicago, IL 60605', 2700],
  ['Museum of Science and Industry', '5700 S DuSable Lake Shore Dr, Chicago, IL 60637', 12400],
  ['Museum of Contemporary Art Chicago', '220 E Chicago Ave, Chicago, IL 60611', 3300],
  ['Chicago History Museum', '1601 N Clark St, Chicago, IL 60614', 4600],
  ['National Museum of Mexican Art', '1852 W 19th St, Chicago, IL 60608', 5200],
  ['Swedish American Museum', '5211 N Clark St, Chicago, IL 60640', 11800],
  ['American Writers Museum', '180 N Michigan Ave, Chicago, IL 60601', 900],
  ['Museum of Broadcast Communications', '440 W Randolph St, Chicago, IL 60606', 700],
  ['Clarke House Museum', '1827 S Indiana Ave, Chicago, IL 60616', 3500],
].map(p => place(p[0], p[1], p[2]));
// Names as they may come: far too long, with accents, without an address, without a name, with no distance.
const ODD = [
  place('The Reverend Doctor Martin Luther King Junior Memorial Community Center and Library',
    'S Dr. Martin Luther King Jr. Dr and E Pershing Rd, Bronzeville, Chicago, Cook County, Illinois 60653', 162000),
  place('Pilsen Caf\u00e9 Jumping Be\u00e1n', '1439 W 18th St, Chicago', 40),
  place('Union Station', '', 120),
  place('', '233 S Wacker Dr, Chicago, IL 60606', 450),
  place('Navy Pier', '600 E Grand Ave, Chicago, IL 60611', null),
];
const LIMIT = 'The limit of requests in the settings is reached, so no route can be asked for now.';
const go = more => Object.assign({
  has: true, typing: true, units: 'mi', state: 'idle', text: '', results: [], recent: PLACES, trip: null,
}, more);
const trip = more => Object.assign({
  name: 'Garfield Park Conservatory', address: '300 N Central Park Ave, Chicago, IL 60624',
  metres: 7600, seconds: 1080, state: 'on', text: '',
}, more);
const goAct = { search() {}, go() {}, stop() {}, forget() {}, tab() {} };

const only = process.argv[2] || '';
function draw(name, page, state, act) {
  [['full', FULL], ['small', SMALL]].forEach(([form, area]) => {
    if (only && (name + '-' + form).indexOf(only) < 0) return;
    shot(out(name + '-' + form), area, (cv) => {
      cv.fillRect(0, 0, 1600, 600, '#0a0e13');
      page().draw(cv, area, state, act);
    });
  });
}
// A page after something was typed and then some targets were pressed, by their names.
function typed(Page, state, act, str, names) {
  const page = new Page(clock);
  page.draw(stubCanvas(), FULL, state, act);
  str.split('').forEach(ch => page.board.type(ch));
  (names || []).forEach(name => press(page, state, act, name));
  return page;
}
function press(page, state, act, name) {
  const cv = stubCanvas();
  page.draw(cv, FULL, state, act);
  const t = cv.targets.filter(o => o.key === name)[0];
  if (!t) throw new Error('nothing to press is named ' + name);
  t.run();
}
const pressed = (Page, state, act, names) => typed(Page, state, act, '', names);

const NONE = info(), WORKS = saved(), GO = go();
draw('key-empty', () => new KeyPage(clock), NONE, keyAct);
draw('key-typed', () => typed(KeyPage, NONE, keyAct, KEY), NONE, keyAct);
draw('key-capitals', () => typed(KeyPage, NONE, keyAct, KEY.slice(0, 18), ['capitals']), NONE, keyAct);
draw('key-hidden', () => typed(KeyPage, NONE, keyAct, KEY, ['show']), NONE, keyAct);
draw('key-long', () => typed(KeyPage, NONE, keyAct, LONG, ['clear']), NONE, keyAct);
// A finger on one of the characters: that one can be taken off, and another goes in there.
const marked = (str, at) => () => { const p = typed(KeyPage, NONE, keyAct, str); p.board.at = at; return p; };
draw('key-marked', marked(KEY, 20), NONE, keyAct);
draw('key-start', marked(KEY, 0), NONE, keyAct);
draw('key-long-start', marked(LONG, 9), NONE, keyAct);
draw('key-locked', () => typed(KeyPage, NONE, keyAct, KEY.slice(0, 18)), info({ typing: false }), keyAct);
draw('key-change', () => {
  const p = pressed(KeyPage, WORKS, keyAct, ['side']);
  KEY.slice(0, 9).split('').forEach(ch => p.board.type(ch));
  return p;
}, WORKS, keyAct);
const full = { save: () => 'There is no room to save the key.' };
draw('key-reason', () => typed(KeyPage, NONE, full, KEY, ['main']), NONE, keyAct);
draw('key-works', () => new KeyPage(clock), WORKS, keyAct);
draw('key-saved', () => new KeyPage(clock), saved({ state: 'saved', use: { month: 0, today: 0, limit: 0 } }), keyAct);
draw('key-testing', () => new KeyPage(clock),
  saved({ state: 'testing', use: { month: 8450, today: 312, limit: 10000 } }), keyAct);
draw('key-refused', () => typed(KeyPage, NONE, keyAct, KEY, ['main']),
  saved({ state: 'refused', text: 'Waze\'s server did not accept the key.' }), keyAct);
draw('key-failed', () => pressed(KeyPage, WORKS, keyAct, ['remove']),
  saved({ state: 'failed', text: 'No internet connection.', use: { month: 10000, today: 1204, limit: 10000 } }), keyAct);
draw('key-driving', () => new KeyPage(clock), saved({ typing: false }), keyAct);

draw('go-idle', () => new GoPage(clock), GO, goAct);
draw('go-first', () => new GoPage(clock), go({ recent: [] }), goAct);
draw('go-typed', () => typed(GoPage, GO, goAct, 'museum of con'), GO, goAct);
draw('go-asking', () => typed(GoPage, GO, goAct, 'museum', ['main']), go({ state: 'asking' }), goAct);
draw('go-found', () => typed(GoPage, GO, goAct, 'museum', ['main']), go({ state: 'found', results: FOUND }), goAct);
const ODDS = go({ state: 'found', results: ODD, units: 'km' });
const late = trip({ name: ODD[0].name, address: ODD[0].address, state: 'asking', text: LIMIT });
const ENDLESS = 'the very long name of a place that does not fit into the field at all';
draw('go-odd', () => typed(GoPage, GO, goAct, ENDLESS, ['main']),
  Object.assign({}, ODDS, { trip: late }), goAct);
draw('go-odd-list', () => typed(GoPage, GO, goAct, 'the very long name of a place', ['main']), ODDS, goAct);
const MANY = go({ state: 'found', results: FOUND });
draw('go-scrolled', () => {
  const p = typed(GoPage, GO, goAct, 'museum', ['main']);
  p.draw(stubCanvas(), FULL, MANY, goAct);
  p.scroll(130);
  return p;
}, MANY, goAct);
draw('go-off', () => new GoPage(clock), go({ trip: trip({ state: 'off' }) }), goAct);
draw('go-off-why', () => new GoPage(clock), go({ typing: false, trip: trip({ state: 'off', text: LIMIT }) }), goAct);
draw('go-nothing', () => typed(GoPage, GO, goAct, 'musseum', ['main']), go({ state: 'nothing' }), goAct);
draw('go-failed', () => typed(GoPage, GO, goAct, 'museum', ['main']),
  go({ state: 'failed', text: 'The internet connection dropped. Press Search to try again.' }), goAct);
draw('go-trip', () => new GoPage(clock), go({ trip: trip() }), goAct);
draw('go-driving', () => new GoPage(clock), go({ typing: false }), goAct);
draw('go-driving-trip', () => new GoPage(clock), go({ typing: false, trip: trip({ state: 'off' }) }), goAct);
draw('go-done', () => new GoPage(clock), go({ trip: trip({ state: 'done' }) }), goAct);
draw('go-noroute', () => new GoPage(clock),
  go({ trip: trip({ state: 'failed', text: 'No route came back for this place.' }) }), goAct);
draw('go-forget', () => pressed(GoPage, GO, goAct, ['head']), GO, goAct);
draw('go-nokey', () => new GoPage(clock), go({ has: false, recent: [] }), goAct);
draw('go-nokey-trip', () => new GoPage(clock), go({ has: false, recent: [], trip: trip() }), goAct);
