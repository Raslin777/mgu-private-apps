'use strict';
/**
 * theme_packs.js - themes that bring their own pictures.
 *
 * The app holds the code that draws such a theme. The pictures stay in the theme repository and
 * come with INSTALL, so the app does not grow with every photographic theme. A theme file names
 * each picture with its size and SHA-256, and the catalog holds the SHA-256 of the theme file.
 *
 * Pictures are saved under their own SHA-256, never under a name from a repository.
 *
 * Node 8: CommonJS, builtins only.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

// The files a style needs and the exact size of each once unpacked.
const STYLES = {
  'grand-touring': {
    touring_mph: 2048 * 768,       // ETC2 with alpha, one byte a pixel
    touring_kmh: 2048 * 768,       // the difference from the mph picture
    font_jost: 967680,             // the atlas font_jost.js describes
    preview_456: 456 * 153 * 3,
    preview_960: 960 * 323 * 3,
  },
};
const MOST_BYTES = 2 * 1024 * 1024; // one packed file
const FILE_RE = /^[a-zA-Z0-9_-][a-zA-Z0-9._-]*(\/[a-zA-Z0-9_-][a-zA-Z0-9._-]*)*$/;
const HASH_RE = /^[a-f0-9]{64}$/;

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const known = (style) => (Object.prototype.hasOwnProperty.call(STYLES, style) ? STYLES[style] : null);

// The checked list of a theme's files, or an error. Only names the style knows are kept.
function clean(list, style) {
  const need = known(style);
  if (!need) throw new Error('unknown picture theme');
  const given = Array.isArray(list) ? list : [];
  return Object.keys(need).map((name) => {
    const a = given.find((x) => x && x.name === name);
    if (!a) throw new Error('the theme lacks its picture ' + name);
    if (typeof a.file !== 'string' || a.file.length > 200 || !FILE_RE.test(a.file) || typeof a.sha256 !== 'string' ||
        !HASH_RE.test(a.sha256) || !Number.isInteger(a.bytes) || a.bytes < 1 || a.bytes > MOST_BYTES) {
      throw new Error('bad picture entry ' + name);
    }
    return { name: name, file: a.file, bytes: a.bytes, sha256: a.sha256 };
  });
}

const numbers = (v) => String(v).split('.').map((n) => parseInt(n, 10) || 0);
function atLeast(have, need) {
  const a = numbers(have), b = numbers(need);
  for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  return true;
}

// Whether this app can draw a pack from a catalog. Others are left out of the Online list.
function offered(entry, version) {
  if (!entry || !known(entry.style) || !/^\d+\.\d+\.\d+$/.test(String(entry.needs || '')) || !atLeast(version, entry.needs)) return false;
  try { clean(entry.assets, entry.style); return true; } catch (e) { return false; }
}

const place = (dir, item) => path.join(dir, item.sha256 + '.wad');
function has(dir, item) {
  try { return fs.statSync(place(dir, item)).size === item.bytes; } catch (e) { return false; }
}

// Checks a downloaded file against its entry and unpacks it once to be sure of its size. Stops as
// soon as it grows past that size: a small packed file could otherwise fill the memory.
function check(style, item, buf, cb) {
  const size = known(style)[item.name];
  if (buf.length !== item.bytes) return cb(new Error('wrong size for ' + item.name));
  if (sha256(buf) !== item.sha256) return cb(new Error('SHA-256 mismatch for ' + item.name));
  let total = 0, over = false;
  const done = (err) => { if (!over) { over = true; cb(err || null); } };
  const unzip = zlib.createInflate();
  unzip.on('data', (chunk) => {
    total += chunk.length;
    if (total > size && !over) {
      done(new Error('wrong content in ' + item.name));
      if (unzip.destroy) unzip.destroy(); else unzip.close();
    }
  });
  unzip.on('end', () => done(total === size ? null : new Error('wrong content in ' + item.name)));
  unzip.on('error', () => done(new Error('damaged file ' + item.name)));
  unzip.end(buf);
}

// One file of an installed theme, unpacked. Throws if storage lost or changed it.
function read(theme, name) {
  const item = (theme.assets || []).find((a) => a.name === name);
  if (!item || !theme._files) throw new Error('its picture files are missing, install the theme again');
  let raw = null;
  try { raw = fs.readFileSync(place(theme._files, item)); } catch (e) { /* told below */ }
  if (!raw || raw.length !== item.bytes || sha256(raw) !== item.sha256) {
    throw new Error('its picture files are damaged, install the theme again');
  }
  return zlib.inflateSync(raw);
}

module.exports = { STYLES, MOST_BYTES, known, clean, offered, atLeast, place, has, check, read, sha256 };
