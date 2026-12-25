'use strict';
// How many requests went out to the Waze API, day by day. Its seller counts every one, and the app stops at the owner's
// limit (plan.js). One small file: { last, days: { day: count } }, a day being the number of days since 1970.
//
// The head unit's clock may be wrong by years. So the day is the server's, once an answer has told the time. What was
// counted before that was counted on a guess, and moves to its day then.
const { writeWhole } = require('./keystore');

const DAY = 86400000;
const WINDOW = 31;                      // days a request counts for, today with them
const WRITE_MS = 60000;                 // the file is written at most this often: it lies on flash memory
const KEPT = 62;                        // days of use the file holds at most
const MOST = 28800;                     // requests a day can have: one in three seconds. More is a damaged file
const YEAR_2015 = Date.UTC(2015, 0, 1), YEAR_2100 = Date.UTC(2100, 0, 1);

function isDay(n) { return Number.isInteger(n) && n >= 0 && n * DAY < YEAR_2100; }

class Usage {
  // deps: fs, now, and zone() (optional): how far the day's start lies from UTC's, in minutes, east counted up. The head
  // unit runs its apps on UTC, so without it a day ends in the middle of an American evening.
  constructor(file, deps) {
    const d = deps || {};
    this.fs = d.fs || require('fs');
    this.now = d.now || Date.now;
    this.zone = d.zone || (() => 0);
    this.file = file;
    this.skew = 0;                      // the server's clock less the head unit's
    this.last = 0;                      // the latest day a server has told
    this.days = {};
    this.guess = {};                    // what was counted since a server last told the time, { day: count }
    this.added = null;                  // the day of the last request, for undo()
    this.kept = false;                  // that request is in the file already
    this.sums = { day: -1, month: 0, today: 0 };
    this.wrote = null;
    this.dirty = false;
    this._read();
  }

  _read() {
    let raw = null;
    try { raw = JSON.parse(String(this.fs.readFileSync(this.file, 'utf8'))); } catch (e) { return; }
    if (!raw || typeof raw !== 'object') return;
    if (isDay(raw.last)) this.last = raw.last;
    const days = raw.days && typeof raw.days === 'object' ? raw.days : {};
    Object.keys(days).filter(k => isDay(Number(k)) && Number.isInteger(days[k]) && days[k] > 0 && days[k] <= MOST)
      .sort((a, b) => b - a).slice(0, KEPT).forEach((k) => { this.days[Number(k)] = days[k]; });
  }

  _dayOf(ms) { return Math.floor((ms + (Number(this.zone()) || 0) * 60000) / DAY); }
  // Today, as well as it is known. It is never earlier than a day a server has told, whatever the head unit's clock says.
  _day() {
    const day = this._dayOf(this.now() + this.skew);
    return day > this.last ? day : this.last;
  }

  // Added up anew only when the day or a count has changed: the pages ask with every picture. A day still to come was
  // counted by a wrong clock not long ago, so it counts too.
  _sums() {
    const day = this._day();
    if (this.sums.day !== day) {
      let month = 0;
      Object.keys(this.days).forEach((k) => { if (Number(k) > day - WINDOW) month += this.days[k]; });
      this.sums = { day, month, today: this.days[day] || 0 };
    }
    return this.sums;
  }
  month() { return this._sums().month; }
  today() { return this._sums().today; }

  _count(day, n) {
    this.days[day] = (this.days[day] || 0) + n;
    if (!(this.days[day] > 0)) delete this.days[day];
    this.sums.day = -1;
    this.dirty = true;
  }

  // A request goes out.
  add() {
    const day = this._day();
    this.added = day;
    this.guess[day] = (this.guess[day] || 0) + 1;
    this._count(day, 1);
    const now = this.now(), due = this.wrote === null || now - this.wrote >= WRITE_MS || now < this.wrote;
    if (due) this.flush();
    this.kept = due && !this.dirty;
  }
  // The last one never left the head unit, so nobody counted it. It leaves the file too: the head unit may lose power
  // before the next request.
  undo() {
    if (this.days[this.added]) this._count(this.added, -1);
    if (this.guess[this.added]) this.guess[this.added]--;
    this.added = null;
    if (this.kept) this.flush();
    this.kept = false;
  }

  // The server's time, from the date of an answer.
  clock(server) {
    if (typeof server !== 'number' || !(server > YEAR_2015 && server < YEAR_2100)) return;
    const guessed = this._day();
    this.skew = server - this.now();
    const day = this._dayOf(server);
    // Where the day was guessed wrong, what was counted on the guess moves to today: that is the latest it can have gone
    // out. All of a day still to come moves too. What is older than KEPT days nobody asks for any more.
    Object.keys(this.days).map(Number).forEach((k) => {
      const n = k > day ? this.days[k] : guessed !== day && k < day ? Math.min(this.days[k], this.guess[k] || 0) : 0;
      if (n) { this._count(k, -n); this._count(day, n); }
      if (k <= day - KEPT && this.days[k]) this._count(k, -this.days[k]);
    });
    this.guess = {};
    this.added = null;
    if (this.last !== day) { this.last = day; this.sums.day = -1; this.dirty = true; }
  }

  // Writes what is not written yet: when the app stops, at most once a minute from add(), and to take one back.
  flush() {
    if (!this.dirty) return;
    this.wrote = this.now();            // a full disk, too, is not tried again with every request
    try {
      writeWhole(this.fs, this.file, JSON.stringify({ last: this.last, days: this.days }));
      this.dirty = false;
    } catch (e) { /* the count goes on in memory */ }
  }
}
module.exports = { Usage, WINDOW, WRITE_MS };
