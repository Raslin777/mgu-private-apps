'use strict';
// Runs all tests with the head unit's Node (8.16.2), or those whose file names start with a word given. That Node has
// no test runner of its own and writes some module names without "node:", so a small stand-in for both is in here. A
// test file with newer language in it is left out, and named: the app's own files never are.
//
// Started with the PC's Node it runs one Node 8 for each test file, a few at a time.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const Module = require('module');
const root = path.join(__dirname, '..'), only = process.argv.slice(2);
const AT_ONCE = 5, SLOW = 'kit.test.cjs';       // that file waits for real time: each of its tests gets a Node of its own
const chosen = () => fs.readdirSync(path.join(root, 'tests')).filter(n => /\.test\.cjs$/.test(n) && (!only.length || only.some(o => n.indexOf(o) === 0)));

function all() {
  const exe = [path.join(root, '.cache', 'node8.exe'), path.join(root, '..', 'HUD-Blindspot', '.cache', 'node8.exe'), path.join(root, '..', '..', 'HUD-Blindspot', '.cache', 'node8.exe')].filter(p => fs.existsSync(p))[0];
  if (!exe) { console.error('No Node 8 found (looked in .cache and ../HUD-Blindspot/.cache)'); process.exit(1); }
  const jobs = [], sum = { files: 0, good: 0, bad: 0, skipped: 0, left: [], version: '' };
  chosen().forEach((f) => {
    const n = f === SLOW ? fs.readFileSync(path.join(root, 'tests', f), 'utf8').split(/^test\(/m).length - 1 : 0;
    if (n) for (let i = 0; i < n; i++) jobs.unshift(f + '#' + i); else jobs.push(f);
  });
  if (!jobs.length) { console.error('no test file of that name'); process.exit(1); }
  let busy = 0;
  const times = [];
  const next = () => {
    while (busy < AT_ONCE && jobs.length) {
      const job = jobs.shift(), from = Date.now(), child = require('child_process').spawn(exe, [__filename, '--job', job]);
      let out = '';
      busy++;
      child.stdout.on('data', (d) => { out += d; });
      child.stderr.on('data', (d) => { out += d; });
      child.on('error', (e) => { out += e.message; });
      child.on('close', () => {
        const m = /^RESULT (.*)$/m.exec(out), r = m ? JSON.parse(m[1]) : null, rest = out.replace(/^RESULT .*$/m, '').trim();
        if (r) { sum.files = r.files; sum.version = r.version; sum.good += r.good; sum.bad += r.bad; sum.skipped += r.skipped; sum.left = sum.left.concat(r.left); } else sum.bad++;
        times.push([Date.now() - from, job]);
        if (rest) console.error(r ? rest : 'FAILED: ' + job + ' ended early\n' + rest);
        busy--;
        next();
      });
    }
    if (busy || jobs.length) return;
    console.log('Node ' + sum.version + ': ' + sum.files + ' app files read, ' + sum.good + ' tests passed, ' + sum.bad + ' failed, ' + sum.skipped + ' skipped');
    sum.left.forEach(l => console.log('not run here: ' + l));
    console.log('longest: ' + times.sort((a, b) => b[0] - a[0]).slice(0, 5).map(t => t[1].replace('.test.cjs', '') + ' ' + (t[0] / 1000).toFixed(1) + ' s').join(', '));
    process.exit(sum.bad ? 1 : 0);
  };
  next();
}

const app = path.join(root, 'apps', 'ghost_race');
const wrapped = file => new vm.Script('(function(exports,require,module,__filename,__dirname){' + fs.readFileSync(file, 'utf8').replace(/^#!.*/, '') + '\n})', { filename: file });
const sources = fs.readdirSync(app).filter(f => /\.js$/.test(f));
sources.forEach(f => wrapped(path.join(app, f)));

const list = [];
function add(name, options, fn) {
  const run = typeof options === 'function' ? options : fn, o = typeof options === 'object' && options ? options : {};
  if (run && !o.skip) list.push({ name, run }); else list.push({ name, skip: true });
}
const test = add;
Object.assign(test, { test, it: add, skip: name => list.push({ name, skip: true }), describe: (name, fn) => fn(), suite: (name, fn) => fn(), before: f => list.push({ name: 'before', run: f }), after: f => list.push({ name: 'after', run: f }) });
test.default = test;
const plain = require('assert'), assert = Object.assign(function (v, m) { return plain(v, m); }, plain);
assert.match = (s, r, m) => { if (!r.test(s)) plain.fail(m || JSON.stringify(s) + ' does not match ' + r); };
assert.doesNotMatch = (s, r, m) => { if (r.test(s)) plain.fail(m || JSON.stringify(s) + ' matches ' + r); };
assert.rejects = async (p, why) => { try { await (typeof p === 'function' ? p() : p); } catch (e) { if (why instanceof RegExp) assert.match(String(e), why); return; } plain.fail('it was not refused'); };
assert.strict = assert;
const load = Module._load;
Module._load = function (name) {
  const a = Array.from(arguments);
  if (name === 'node:test' || name === 'test') return test;
  if (name === 'node:assert' || name === 'assert' || name === 'node:assert/strict') return assert;
  if (/^node:/.test(name)) a[0] = name.slice(5);
  return load.apply(this, a);
};

async function here(files, single) {
  let good = 0, bad = 0, skipped = 0;
  const left = [];
  for (const f of files) {
    const file = path.join(root, 'tests', f);
    list.length = 0;
    try { wrapped(file); require(file); } catch (e) {
      if (e instanceof SyntaxError) { left.push(f + ' (' + e.message + ')'); continue; }
      bad++; console.error('FAILED to start ' + f + '\n' + e.stack); continue;
    }
    for (const t of single === null ? list.slice() : list.slice(single, single + 1)) {
      if (t.skip) { skipped++; continue; }
      const context = { diagnostic() {}, skip() { skipped++; }, after: fn => { t.later = fn; }, name: t.name, test: async (n, o, fn) => (typeof o === 'function' ? o : fn)(context) };
      try { await t.run(context); good++; } catch (e) { bad++; console.error('FAILED ' + f + ': ' + t.name + '\n' + (e && e.stack || e)); }
      if (t.later) try { await t.later(); } catch (e) { /* only tidying up */ }
    }
  }
  console.log('RESULT ' + JSON.stringify({ version: process.version, files: sources.length, good, bad, skipped, left }));
  process.exit(bad ? 1 : 0);
}

if (!/^v8\./.test(process.version)) all();
else if (only[0] === '--job') { const job = only[1].split('#'); here([job[0]], job[1] === undefined ? null : +job[1]); } else here(chosen(), null);
