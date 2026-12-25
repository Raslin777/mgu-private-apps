'use strict';
// The places the driver went to last, in a small file that only the app may read. They stay on the head unit.
const { apart } = require('./geo');
const { writeWhole, wipe } = require('./keystore');
const { words, spot } = require('./waze');

const MOST = 8;
const SAME = 30;                        // metres within which two places are one

// What can be used of an entry, from the file or from the app, or null.
function entry(v) {
  const place = v && Array.isArray(v.place) ? spot(v.place[0], v.place[1]) : null;
  if (!place) return null;
  const name = words(v.name), address = words(v.address);
  return name || address ? { name, address, place } : null;
}
// A name alone does not make two places one: there is more than one 'Library'.
function same(a, b) {
  if (apart(a.place, b.place) <= SAME) return true;
  const said = v => (v.name + '\n' + v.address).toLowerCase();
  return !!a.address && said(a) === said(b);
}

class Places {
  constructor(file, deps) {
    this.fs = (deps && deps.fs) || require('fs');
    this.file = file;
    // Not enumerable, as the key is not: whoever prints the app's state does not print where its driver goes.
    Object.defineProperty(this, 'held', { value: null, writable: true });
  }

  // Read once: the page asks with every picture.
  _all() {
    if (this.held) return this.held;
    this.held = [];
    let raw = null;
    try { raw = JSON.parse(String(this.fs.readFileSync(this.file, 'utf8'))); } catch (e) { raw = null; }
    (Array.isArray(raw) ? raw : []).map(entry).forEach((e) => {
      if (e && this.held.length < MOST && !this.held.some(o => same(o, e))) this.held.push(e);
    });
    return this.held;
  }

  // [{ name, address, place }], the newest first.
  list() { return this._all().slice(); }

  // Puts a place at the front. True when it is saved; one that could not be is still there until the app stops.
  add(v) {
    const e = entry(v);
    if (!e) return false;
    this.held = [e].concat(this._all().filter(o => !same(o, e))).slice(0, MOST);
    try { writeWhole(this.fs, this.file, JSON.stringify(this.held)); return true; } catch (gone) { return false; }
  }

  // Forgets them all. True when the file is gone too.
  clear() {
    this.held = [];
    return wipe(this.fs, this.file);
  }
}
module.exports = { Places, MOST };
