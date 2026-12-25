'use strict';
// The owner's API key, in a file of its own in the app's data folder that only the app may read. get() hands it out for
// the header of a request, and nothing else does: no error, no log line and no printed object holds it.
//
// Also here: how the app's small files are written (writeWhole) and taken off (wipe).

const LEAST = 8, MOST = 200;            // characters of a key
const ALLOWED = /^[A-Za-z0-9_\-.~+/=]+$/;

function squeeze(text) { return typeof text === 'string' ? text.replace(/\s+/g, '') : ''; }
// A key as it was typed or copied, without its spaces and line ends. '' for what can be no key.
function clean(text) {
  const key = squeeze(text);
  return key.length >= LEAST && key.length <= MOST && ALLOWED.test(key) ? key : '';
}

// True when the file is gone, and also when it never was there.
function remove(fs, file) {
  try { fs.unlinkSync(file); return true; } catch (e) { return !!e && e.code === 'ENOENT'; }
}
// A file written whole or not at all: beside it first, then renamed over it. After a power cut there is the old one or
// the new one, never half of one. Only the app may read it. Throws what the file system throws. sure: waits until the
// disk has it. Else a power cut some seconds later can leave an empty file under the new name.
function writeWhole(fs, file, text, sure) {
  const beside = file + '.tmp';
  remove(fs, beside);                   // the rights below are given only to a file that is made new
  try {
    fs.writeFileSync(beside, text, { mode: 0o600 });
    if (sure) settle(fs, beside);
    fs.renameSync(beside, file);
  } catch (e) {
    remove(fs, beside);
    throw e;
  }
}
// A disk that cannot be waited for still has the file.
function settle(fs, file) {
  let fd = null;
  try { fd = fs.openSync(file, 'r+'); fs.fsyncSync(fd); } catch (e) { /* as it is */ }
  try { if (fd !== null) fs.closeSync(fd); } catch (e) { /* closed */ }
}
// Takes a file off, with what a power cut may have left beside it. One that cannot be taken off is emptied.
function wipe(fs, file) {
  remove(fs, file + '.tmp');
  if (remove(fs, file)) return true;
  try { fs.writeFileSync(file, ''); return true; } catch (e) { return false; }
}
// Why a file was not written, in words of its own: the system's would hold the path. -122 is the head unit's way to say
// that the app has used up its room.
function reason(e) {
  const code = String((e && e.code) || ''), used = !!e && (e.errno === -122 || /system error -122\b/.test(code));
  if (used || code === 'ENOSPC' || code === 'EDQUOT') return 'There is no room left on the head unit.';
  return 'The head unit did not take the file.';
}

class KeyStore {
  constructor(file, deps) {
    this.fs = (deps && deps.fs) || require('fs');
    this.file = file;
    // Not enumerable: whoever prints the app's state does not print the key with it.
    Object.defineProperty(this, 'held', { value: null, writable: true });
  }

  // The saved key, or '' where there is none, or none that can be read. The pages ask with every picture, so the file is
  // read once.
  get() {
    if (this.held === null) {
      let text = '';
      try { text = String(this.fs.readFileSync(this.file, 'utf8')); } catch (e) { text = ''; }
      this.held = clean(text);
    }
    return this.held;
  }

  // Saves a key. Returns '' or why it was not saved; the one saved before then stays.
  set(text) {
    const key = squeeze(text);
    if (!key) return 'Type your API key first.';
    if (!ALLOWED.test(key)) return 'A key holds only letters, digits and - _ . ~ + / =';
    if (key.length < LEAST) return 'That is too short for a key.';
    if (key.length > MOST) return 'That is too long for a key.';
    try { writeWhole(this.fs, this.file, key + '\n', true); } catch (e) { return 'The key was not saved. ' + reason(e); }
    this.held = key;
    return '';
  }

  // Forgets the key. Returns '' or why its file is still there.
  clear() {
    this.held = '';
    return wipe(this.fs, this.file) ? '' : 'The key is no longer used, but its file could not be removed.';
  }

  // For the page: dots and the last four characters. '' without a key.
  masked() {
    const key = this.get();
    return key ? '····' + key.slice(-4) : '';
  }
}
module.exports = { KeyStore, clean, writeWhole, wipe, reason, LEAST, MOST };
