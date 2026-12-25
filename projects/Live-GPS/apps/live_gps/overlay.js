'use strict';
// What lies over the live map: the next alert, the ones after it, the speed, the street, the trip, the state of the
// data, and the buttons. The driver looks for less than a second: the distance to the next alert is the biggest type
// on the page, everything else is quieter, and nothing blinks.
const { C, text, button } = require('./look');
const { icon, sign } = require('./icons');
const words = require('./words');

const EDGE = 14, GAP = 10;               // from the picture's edges; between two cards or buttons
const CARD = 430, CARD_H = 154, TEXT = 122, BUTTON = 80, TRIP = 420, TRIP_H = 134;    // TEXT: where a card's words start
const OLD = 300;                         // seconds after which Waze's data counts as old: more where the app asks more seldom
const TRUSTED = 900;                     // and after which the app no longer says that there is nothing ahead
const NUM = { font: 'num', literal: true }, LABEL = { literal: true }, BOLD = { font: 'bold', literal: true };
const MODES = { tilt: 'Tilted', flat: 'Flat', north: 'North' };
const GROUND = C.panel.slice(0, 7);      // of the cards: solid, or a badge of the map shines through the words

const number = v => typeof v === 'number' && isFinite(v);
const sane = v => number(v) && v < 1e7;           // metres to an alert, seconds of a trip: more than this is an error
const nothing = () => {};
const press = (act, name) => act && typeof act[name] === 'function' ? act[name] : nothing;
const plain = words.plain;

// ---- what is said about the data ----
const said = { text: '', tone: '', key: false };
function say(what, tone, key) { said.text = what; said.tone = tone; said.key = key === true; return said; }
// One thing only, the most important. tone: '' all is well | 'wait' | 'warn'. key: the page with the key helps.
// The object is the same one every time.
function status(hud) {
  const w = hud.waze || {}, age = number(w.age) ? Math.max(0, w.age) : null, map = hud.roads || '';
  const but = what => (age === null || age < 60 ? what : what + '  ·  alerts ' + words.ago(age).replace(/ ago$/, ' old'));
  if (hud.demo) return say('Simulated drive', '');
  if (w.state === 'nokey') return say('Type your API key', 'warn', true);
  if (w.state === 'badkey') return say('Key refused', 'warn', true);
  if (w.state === 'limit') return say(but('Request limit reached'), 'warn');
  if (w.state === 'offline' || map === 'offline') return say(but('No internet'), 'warn');
  if (w.state === 'place') return say('Waiting for the car\'s position', 'wait');
  if (w.state === 'busy') return say(but('Waze does not answer'), 'warn');
  if (map === 'off') return say(but('No roads saved here'), 'warn');
  if (map === 'full') return say(but('No room for more roads'), 'warn');
  if (map === 'busy') return say(but('The map server is busy'), 'warn');
  if (map === 'loading') return say('Loading roads', 'wait');
  if (age === null) return say('Asking Waze', 'wait');
  // (in steps of ten seconds: a number that changes all the time draws the eye)
  return say('Waze ' + (age >= 10 && age < 60 ? Math.floor(age / 10) * 10 + ' s ago' : words.ago(age)), age > Math.max(OLD, number(w.due) ? w.due : 0) ? 'warn' : '');
}

// ---- where the cards lie ----
// The places covered in the last picture. The map keeps its names clear of them, and a tap there is not for the map.
const covered = [], spare = [];
function cover(x, y, w, h) {
  const r = spare[covered.length] || (spare[covered.length] = { x: 0, y: 0, w: 0, h: 0 });
  r.x = x; r.y = y; r.w = w; r.h = h;
  covered.push(r);
}
function card(cv, x, y, w, h, r) {
  cv.roundRect(x, y, w, h, r, GROUND);
  cv.strokeRoundRect(x, y, w, h, r, 1.5, C.panelEdge);
  cover(x, y, w, h);
}

// ---- the parts ----
const NONE = [];
function wrap(cv, all, size, width) {
  const out = [];
  let line = '';
  all.forEach((w) => {
    if (line && cv.textWidth(line + ' ' + w, size, LABEL) > width) { out.push(line); line = w; } else line = line ? line + ' ' + w : w;
  });
  if (line) out.push(line);
  return out;
}
// Text in lines about as long as each other, none wider than `width` and at most `most` of them. The same text is
// asked for picture after picture, so the last ones are kept.
const kept = new Map();
function lines(cv, str, size, width, most) {
  const s = plain(str);
  if (!s) return NONE;
  const key = size + '|' + width + '|' + most + '|' + s;
  let out = kept.get(key);
  if (out) return out;
  const all = s.split(' ');
  out = wrap(cv, all, size, width);
  for (let w = width - 12; out.length > 1 && w > width * 0.5; w -= 12) {
    const tighter = wrap(cv, all, size, w);
    if (tighter.length > out.length || tighter.some(l => cv.textWidth(l, size, LABEL) > w)) break;
    out = tighter;
  }
  if (out.length > most) { out[most - 1] = out.slice(most - 1).join(' '); out.length = most; }
  if (kept.size > 20) kept.clear();
  kept.set(key, out);
  return out;
}
// '0.8 mi' with the number large. Returns the width.
function distance(cv, metres, units, x, y, size) {
  const s = words.distance(metres, units), cut = s.lastIndexOf(' '), n = metres < 8 ? 'Here' : s.slice(0, cut), small = size * 0.47;
  const w = cv.textWidth(n, size, NUM);
  text(cv, n, x, y, size, C.text, NUM);
  if (metres < 8) return w;
  const unit = s.slice(cut + 1);
  text(cv, unit, x + w + size * 0.13, y, small, C.dim, LABEL);
  return w + size * 0.13 + cv.textWidth(unit, small, LABEL);
}

// What does not lie on the driver's way is said to be elsewhere. (Behind the car or far off only the picked one can be.)
const SIDE = Object.assign(Object.create(null), { other: 'Other side', near: 'Nearby', far: 'In the area', back: 'Behind you' });
// Short names for a line that has to say which side of the road it is as well.
const SHORT = Object.assign(Object.create(null), { police: 'Police', accident: 'Accident', hazard: 'Hazard', works: 'Road work', closed: 'Closed', jam: 'Traffic',
  weather: 'Weather', camera: 'Camera' });
const OTHER = '#ffd57a';                 // the words 'Other side'
const across = item => item.on === 'other';
// The next alert ahead, or the one the driver has picked on the map or in the list.
function alertCard(cv, x, y, item, units, chosen) {
  card(cv, x, y, CARD, CARD_H, 20);
  if (chosen) cv.strokeRoundRect(x, y, CARD, CARD_H, 20, 3, C.blue);
  icon(cv, item.kind, x + 62, y + CARD_H / 2, 43, across(item));
  const left = x + TEXT, right = x + CARD - 18, room = right - left;
  let used = 0;
  if (sane(item.metres)) used = distance(cv, Math.max(0, item.metres), units, left, y + 70, 76);
  const age = number(item.age) ? words.ago(item.age) : '', up = number(item.up) && item.up >= 1 ? String(Math.floor(item.up)) : '';
  if (age && cv.textWidth(age, 22, LABEL) <= room - used - 12) text(cv, age, right, y + 34, 22, C.dim, { align: 'right' });
  const wide = up ? cv.textWidth(up, 22, LABEL) : 0;
  if (up && wide + 30 <= room - used - 12) {
    text(cv, up, right, y + 65, 22, C.dim, { align: 'right' });
    sign(cv, 'thumb', right - wide - 17, y + 57, 23, C.dim);
  }
  text(cv, plain(item.title) || 'Alert', left, y + 106, 28, C.text, { font: 'bold', width: room });
  const place = plain(item.street) || plain(item.city), side = SIDE[item.on] || '', where = side && place ? side + ', ' + place : side || place;
  if (across(item)) {
    const w = cv.textWidth(side, 24, BOLD) + 14;
    text(cv, side, left, y + 137, 24, OTHER, { font: 'bold' });
    if (place) text(cv, place, left + w, y + 137, 24, C.dim, { width: room - w });
  } else if (where) text(cv, where, left, y + 137, 24, C.dim, { width: room });
}

// One of those after it: a line with a small badge.
function row(cv, x, y, h, item, units, act) {
  icon(cv, item.kind, x + 62, y + h / 2, 18, across(item));
  if (sane(item.metres)) text(cv, words.distance(item.metres, units), x + TEXT, y + h / 2 + 9, 26, C.text, { font: 'bold' });
  const room = CARD - TEXT - 88 - 10;
  let title = plain(item.title) || 'Alert';
  if (across(item)) {
    title += ', other side';
    if (cv.textWidth(title, 22, LABEL) > room) title = (SHORT[item.kind] || 'Alert') + ', other side';
  }
  text(cv, title, x + TEXT + 88, y + h / 2 + 9, cv.textWidth(title, 24, LABEL) <= room ? 24 : 22, '#cbd4de', { width: room });
  if (cv.own) cv.target(x + 6, y, CARD - 12, h, () => press(act, 'choose')(item.id), 'alert:' + item.id, 14);
}

const ahead = item => item.on === 'route' || item.on === 'road' || item.on === 'other';
const rows = [];
// The first few on the driver's road, for either side, without the one on the card. hud.next is always among them.
function after(hud, shown, most) {
  rows.length = 0;
  const items = Array.isArray(hud.items) ? hud.items : [];
  if (hud.next && hud.next.id !== shown.id) rows.push(hud.next);
  for (let i = 0; i < items.length && rows.length < most; i++) {
    const item = items[i];
    if (!item || !ahead(item) || item.id === shown.id) continue;
    let twice = false;
    for (let j = 0; j < rows.length; j++) if (rows[j].id === item.id) twice = true;
    if (!twice) rows.push(item);
  }
  return rows;
}

function alerts(cv, x, y, bottom, hud, units, act) {
  const shown = hud.chosen || hud.next;
  if (!shown) {
    const w = hud.waze || {};
    if (hud.note || !number(w.age) || w.age > TRUSTED) return;      // nothing is known: nothing is claimed
    let first = null;
    (Array.isArray(hud.items) ? hud.items : []).some((item) => { if (item && ahead(item) && sane(item.metres)) first = item; return first !== null; });
    // Not further than the app has asked for: beyond that nothing is known either.
    const far = Math.floor(Math.min(first ? first.metres : Infinity, number(hud.clear) ? hud.clear : 0) / (units === 'km' ? 1000 : 1609.344));
    if (!(far > 0)) return;
    const line = 'No alerts for ' + far + ' ' + units, wide = cv.textWidth(line, 24, LABEL) + 78;
    card(cv, x, y, wide, 50, 25);
    sign(cv, 'check', x + 32, y + 25, 28, C.good);
    text(cv, line, x + 56, y + 33, 24, '#cbd4de');
    return;
  }
  alertCard(cv, x, y, shown, units, !!hud.chosen);
  if (hud.chosen && cv.own) {
    const cx = x + CARD + GAP;
    card(cv, cx, y, 64, 64, 20);
    sign(cv, 'close', cx + 32, y + 32, 38, C.text);
    cv.target(cx, y, 64, 64, () => press(act, 'choose')(null), 'close', 20);
  }
  // The rows lie on one ground: what is on the map does not show between them.
  const h = cv.own ? 56 : 48, step = h + 8, top = y + CARD_H + GAP, first = top + 5;
  const list = after(hud, shown, Math.max(0, Math.min(3, Math.floor((bottom - top - 2) / step))));
  if (list.length) card(cv, x, top, CARD, list.length * step + 2, 18);
  for (let i = 0; i < list.length; i++) {
    if (i) cv.fillRect(x + TEXT, first + i * step - 5, CARD - TEXT - 18, 1.5, C.line);
    row(cv, x, first + i * step, h, list[i], units, act);
  }
}

function speed(cv, x, bottom, kmh, units) {
  if (!number(kmh) || kmh > 999) return;
  const w = 112, h = 88, y = bottom - h;
  card(cv, x, y, w, h, 20);
  text(cv, String(words.speed(kmh, units)), x + w / 2, y + 50, 48, C.text, { align: 'center', font: 'num' });
  text(cv, words.speedUnit(units), x + w / 2, y + 75, 22, C.dim, { align: 'center' });
}

// A road's number on a small plate: blue for the interstates, white for the U.S. highways, dark for the rest.
const plateWidth = (cv, ref, h) => cv.textWidth(ref, h * 0.65, BOLD) + h * 0.5;
function plate(cv, ref, x, y, h) {
  const w = plateWidth(cv, ref, h), inter = /^I[ -]?\d/.test(ref), us = /^US[ -]?\d/.test(ref);
  cv.roundRect(x, y, w, h, 8, us ? '#f3f6fa' : inter ? '#2456b0' : '#2a3643');
  cv.strokeRoundRect(x, y, w, h, 8, 2, us ? '#11161c' : '#e4ebf3');
  text(cv, ref, x + w / 2, y + h * 0.734, h * 0.65, us ? '#11161c' : '#ffffff', { align: 'center', font: 'bold' });
  return w;
}
const plates = ref => plain(ref).split(';').map(s => s.trim().slice(0, 9)).filter((s, i, all) => s && all.indexOf(s) === i).slice(0, 2);
function street(cv, middle, bottom, h, most, on) {
  const refs = on ? plates(on.ref) : [], ph = h - 14;
  let name = on ? plain(on.name) : '', wide = 0;
  if (refs.indexOf(name) >= 0) name = '';                           // the number again
  refs.forEach((r) => { wide += plateWidth(cv, r, ph) + 8; });
  if (!name && !refs.length) return;
  // Plates stand nearer to the pill's round end than words do.
  if (refs.length && name) wide += 4;
  const from = refs.length ? 12 : 22, room = most - from - 22 - wide, w = from + wide + (name ? Math.min(room, cv.textWidth(name, 27, BOLD)) + 22 : 4), y = bottom - h;
  let x = middle - w / 2;
  card(cv, x, y, w, h, refs.length ? 16 : h / 2);
  x += from;
  refs.forEach((r) => { x += plate(cv, r, x, y + 7, ph) + 8; });
  if (name) text(cv, name, middle + w / 2 - 22, y + h / 2 + 10, 27, C.text, { font: 'bold', width: room, align: 'right' });
}

const TRIPS = { done: ['You are there', C.good], failed: ['No route', C.warn], off: ['Off the route', C.warn], asking: ['Asking for the route', C.text] };
function trip(cv, right, bottom, t, units, act) {
  const end = t.state === 'done' || t.state === 'failed', running = t.state === 'on' && sane(t.seconds) && sane(t.metres), own = cv.own;
  const x = right - TRIP, left = x + 20, room = TRIP - 40 - (own ? 118 : 0);
  // A reason is shown whole: the card grows upwards with its lines.
  const why = running || t.state === 'done' ? NONE : lines(cv, t.text || (t.state === 'off' ? 'Getting a new one' : ''), 22, room, 3);
  const h = TRIP_H + 26 * Math.max(0, why.length - 1), y = bottom - h;
  card(cv, x, y, TRIP, h, 20);
  icon(cv, 'flag', x + 40, y + 36, 20);
  text(cv, plain(t.name) || plain(t.address) || 'Destination', x + 72, y + 45, 26, C.text, { font: 'bold', width: TRIP - 72 - 20 });
  if (running) {
    const time = words.time(t.seconds), far = words.distance(t.metres, units);
    let size = 44;
    while (size > 28 && cv.textWidth(time, size, BOLD) + 16 + cv.textWidth(far, 26, LABEL) > room) size -= 4;
    text(cv, time, left, y + 112, size, C.text, { font: 'bold' });
    text(cv, far, left + cv.textWidth(time, size, BOLD) + 16, y + 112, 26, C.dim);
  } else {
    // (while it is asked for there is a reason only where the asking has to wait)
    const what = t.state === 'asking' && why.length ? ['No route yet', C.warn] : TRIPS[t.state] || TRIPS.asking;
    text(cv, what[0], left, why.length ? y + 87 : y + 104, 28, what[1], { font: 'bold', width: room });
    for (let i = 0; i < why.length; i++) text(cv, why[i], left, y + 116 + i * 26, 22, C.dim, { width: room });
  }
  if (own) button(cv, x + TRIP - 14 - 108, bottom - 14 - 60, 108, 60, end ? 'Close' : 'Stop', press(act, 'stop'), 'stop', { size: 26 });
}

// The state of the data, small, its right end at `right`. It is a button where the driver has to type a key.
function state(cv, right, y, hud, act) {
  const s = status(hud);
  if (hud.note && !s.key && !(hud.waze && hud.waze.state === 'limit')) return;       // the note says why
  if (s.key && cv.own) {
    const w = Math.max(200, cv.textWidth(s.text, 26, BOLD) + 56), first = hud.waze.state === 'nokey';
    cover(right - w, y, w, 64);
    cv.roundRect(right - w, y, w, 64, 20, GROUND);
    button(cv, right - w, y, w, 64, s.text, () => press(act, 'tab')(3), 'key', { main: first, size: 26, r: 20, colour: first ? C.text : C.warn });
    return;
  }
  const w = cv.textWidth(s.text, 22, LABEL) + 54;
  card(cv, right - w, y, w, 42, 21);
  cv.circle(right - w + 24, y + 21, 5, s.tone === 'warn' ? C.warn : s.tone === 'wait' ? C.faint : C.good);
  text(cv, s.text, right - w + 38, y + 29, 22, s.tone === 'warn' ? C.text : C.dim);
}

function square(cv, x, y, run, key, label) {
  cover(x, y, BUTTON, BUTTON);
  cv.roundRect(x, y, BUTTON, BUTTON, 20, GROUND);
  button(cv, x, y, BUTTON, BUTTON, label, run, key, { r: 20, size: 26 });
}
function buttons(cv, x, top, bottom, hud, act) {
  const z = hud.zoom || {}, last = number(z.steps) ? z.steps - 1 : Infinity, m = BUTTON / 2;
  square(cv, x, top, press(act, 'zoomIn'), 'zoom-in', '');
  sign(cv, 'plus', x + m, top + m, 46, z.step <= 0 ? C.faint : C.text);
  let y = top + BUTTON + GAP;
  square(cv, x, y, press(act, 'zoomOut'), 'zoom-out', '');
  sign(cv, 'minus', x + m, y + m, 46, z.step >= last ? C.faint : C.text);
  y += BUTTON + GAP;
  if (z.auto === false) square(cv, x, y, press(act, 'zoomAuto'), 'zoom-auto', 'Auto');
  y = bottom - BUTTON;
  const mode = Object.prototype.hasOwnProperty.call(MODES, hud.mode) ? hud.mode : 'tilt';
  square(cv, x, y, press(act, 'view'), 'view', '');
  sign(cv, mode, x + m, y + 29, 38, C.text, GROUND);
  text(cv, MODES[mode], x + m, y + 69, 22, C.dim, { align: 'center' });
}

function note(cv, middle, y, n) {
  const w = 620, body = lines(cv, n.text, 25, w - 72, 3), h = 92 + body.length * 33, x = middle - w / 2;
  card(cv, x, y - h / 2, w, h, 22);
  text(cv, plain(n.title) || 'No map', middle, y - h / 2 + 56, 32, C.text, { align: 'center', font: 'bold', width: w - 60 });
  body.forEach((s, i) => text(cv, s, middle, y - h / 2 + 97 + i * 33, 25, C.dim, { align: 'center', width: w - 60 }));
}

// A picked alert that is not in the picture: a small card near the car, with an arrow the way there, the alert's badge and
// how far it is. The badge alone would look like a report beside the car. It stays between the other cards, whatever they
// hold, and off the car. Drawn after them, so that the map keeps clear of it too. metres: as the big card has them.
// Returns its place.
const TIP = [[0, 0], [0, 0], [0, 0], [0, 0]];
function drawAway(cv, area, cam, alert, metres, units) {
  const e = alert.at2[0] - cam.e, n = alert.at2[1] - cam.n, far = Math.hypot(e, n);
  if (!(far > 0)) return null;
  const dx = (e * cam.cos - n * cam.sin) / far, dy = -(e * cam.sin + n * cam.cos) / far;
  const line = words.distance(sane(metres) ? metres : far, units), w = 100 + cv.textWidth(line, 26, BOLD), h = 48, half = w / 2;
  const x0 = cam.cx - 260 + half, x1 = cam.cx + 250 - half, y0 = area.y + 122, y1 = area.y + area.h - 113;
  const reach = Math.max(0, Math.min(dx > 0 ? (x1 - cam.cx) / dx : dx < 0 ? (x0 - cam.cx) / dx : Infinity, dy > 0 ? (y1 - cam.cy) / dy : dy < 0 ? (y0 - cam.cy) / dy : Infinity));
  let x = cam.cx + dx * reach;
  const y = Math.max(y0, Math.min(y1, cam.cy + dy * reach));
  // Not on the car itself. Straight behind it is always the right side: the car's direction is never quite steady.
  if (Math.abs(x - cam.cx) < half + 54 && Math.abs(y - cam.cy) < h / 2 + 54) x = cam.cx + (dx < -0.25 ? -half - 54 : half + 54);
  const left = x - half, top = y - h / 2, ax = left + 27;
  card(cv, left, top, w, h, h / 2);
  cv.strokeRoundRect(left, top, w, h, h / 2, 3, C.blue);
  TIP[0][0] = ax + dx * 14; TIP[0][1] = y + dy * 14; TIP[1][0] = ax - dx * 10 - dy * 11; TIP[1][1] = y - dy * 10 + dx * 11;
  TIP[2][0] = ax - dx * 5; TIP[2][1] = y - dy * 5; TIP[3][0] = ax - dx * 10 + dy * 11; TIP[3][1] = y - dy * 10 - dx * 11;
  cv.quad(TIP, C.text);
  icon(cv, alert.kind, left + 62, y, 15, alert.other === true);
  text(cv, line, left + 84, y + 9, 26, C.text, { font: 'bold' });
  return covered[covered.length - 1];
}

// Who made the map and the reports: their licences ask for it. The fonts have no copyright sign, so it is drawn.
const CREDIT = '#98a4b2';
function credits(cv, middle, bottom, demo) {
  const line = 'OpenStreetMap contributors  ·  ' + (demo ? 'Invented reports' : 'Traffic data: Waze via OpenWeb Ninja');
  const sign = 17, w = sign + cv.textWidth(line, 16, LABEL) + 20, x = middle - w / 2, cx = x + 10 + 6, cy = bottom - 11.5;
  cv.roundRect(x, bottom - 21, w, 20, 6, '#0a0e13a8');
  cover(x, bottom - 21, w, 20);
  cv.arc(cx, cy, 5.1, 6.2, 0, 360, CREDIT);
  cv.arc(cx, cy, 1.8, 3, 135, 405, CREDIT);          // the c in it: open to the right
  text(cv, line, x + 10 + sign, bottom - 6, 16, CREDIT);
}

// Draws everything over the map. Returns the places it covers, [{ x, y, w, h }]: the same array each time, good until
// the next picture.
function drawOverlay(cv, area, hud, act) {
  covered.length = 0;
  const h = hud || {}, units = h.units === 'km' ? 'km' : 'mi', own = cv.own === true;
  const left = area.x + EDGE, right = area.x + area.w - EDGE, top = area.y + EDGE, bottom = area.y + area.h - EDGE;
  const middle = area.x + area.w / 2, inner = own ? right - BUTTON - GAP - 2 : right, low = area.h < 520;
  credits(cv, middle, area.y + area.h - 2, h.demo);
  street(cv, middle, area.y + area.h - (low ? 27 : 30), low ? 48 : 54, Math.min(540, 2 * (inner - TRIP - 12 - middle)), h.street);
  speed(cv, left, bottom, h.kmh, units);
  if (h.note) note(cv, middle, area.y + area.h * 0.44, h.note);
  state(cv, inner, top, h, act);
  alerts(cv, left, top, bottom - 88 - GAP, h, units, act);
  if (own) buttons(cv, right - BUTTON, top, bottom, h, act);
  if (h.trip) trip(cv, inner, bottom, h.trip, units, act);
  return covered;
}
module.exports = { drawAway, drawOverlay, status, plain, sane, OTHER };
