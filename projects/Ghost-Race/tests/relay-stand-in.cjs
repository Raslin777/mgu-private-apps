'use strict';
// The relay as it is written, on small tables of its own instead of Cloudflare's database, with a clock the test sets.
// get: what the app asks the internet with.
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const folder = path.join(__dirname, '..', '..', 'relay'), index = path.join(folder, 'src', 'index.js');
const missing = (!fs.existsSync(index) || Number(process.versions.node.split('.')[0]) < 22) && 'needs the relay beside the app and a newer Node';

async function relay(clock) {
  const worker = (await import(pathToFileURL(index).href)).default, { database } = await import(pathToFileURL(path.join(folder, 'tests', 'd1.mjs')).href);
  const all = [], free = { limit: async () => ({ success: true }) }, state = { off: false, old: false };
  const env = { GITHUB_TOKEN: 'x', RACE_REPO: 'a/b', PAUSED: '', LIMIT_SENDER: free, LIMIT_ALL: free, LIMIT_NIGHTS: free, DB: database() };
  if (clock) env.NOW = clock;
  const fail = (cb, status, body) => cb(Object.assign(new Error('HTTP ' + status), { status, body }));
  const get = (url, o, cb) => {
    const at = new URL(url);
    if (state.off) { setImmediate(() => cb(new Error('no way there'))); return; }
    if (!/workers\.dev$/.test(at.host)) { setImmediate(() => fail(cb, 404, '')); return; }
    if (state.old && /nights/.test(at.pathname)) { setImmediate(() => fail(cb, 404, '{"ok":false,"error":"not_found"}')); return; }
    const body = o.json ? JSON.stringify(o.json) : undefined; all.push([at.pathname, body]);
    worker.fetch(new Request(url, o.json ? { method: 'POST', headers: { 'content-type': 'application/json' }, body } : {}), env)
      .then(async (r) => { const t = await r.text(); if (r.ok) cb(null, Buffer.from(t), { headers: {} }); else fail(cb, r.status, t); }).catch(e => setImmediate(() => { throw e; }));
  };
  return { get, all, env, state, page: async code => (await worker.fetch(new Request('https://x.workers.dev/n/' + code), env)).text() };
}
module.exports = { relay, missing };
