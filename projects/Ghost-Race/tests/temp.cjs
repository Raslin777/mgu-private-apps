'use strict';
// Temporary folders for the tests. They are gone again when the test's process ends. (Runs on Node 8, which cannot
// remove a folder together with what is in it.)
const fs = require('fs');
const os = require('os');
const path = require('path');
const made = [];

function remove(what) {
  if (!fs.lstatSync(what).isDirectory()) { fs.unlinkSync(what); return; }
  fs.readdirSync(what).forEach(n => remove(path.join(what, n)));
  fs.rmdirSync(what);
}
process.on('exit', () => made.forEach((d) => { try { remove(d); } catch (e) { /* the test took it away itself */ } }));

function folder(name) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ghost-race-' + name + '-'));
  made.push(d);
  return d;
}
module.exports = { folder };
