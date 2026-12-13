'use strict';
/**
 * space.js - My Cluster: how much room there is (0.2.6).
 *
 * Two numbers the head unit decides: the free space on the storage that holds the app's data
 * folder, and the room the app manager gives My Cluster itself (a disk quota for the app's user
 * on /var/opt; once it is used up a theme cannot be saved, "Unknown system error -122"). Node 8
 * has no call for either, so each is asked of the head unit's own command, df and quota, in the
 * background with a time limit; one that is missing or refuses leaves its number unknown. What
 * the data folder holds is counted here, file by file.
 *
 * Node 8: CommonJS, builtins only.
 */
const fs = require('fs');
const path = require('path');
const childProcess = require('child_process');

const WAIT_MS = 4000;
/** Asked again at most this often, unless something in the data folder changed. */
const AGAIN_MS = 30000;

/** Bytes in the files under p (0 when there is nothing). */
function sizeOf(p) {
  let st;
  try {
    st = fs.lstatSync(p);
  } catch (_e) {
    return 0;
  }
  if (!st.isDirectory()) return st.size;
  let sum = 0;
  try {
    fs.readdirSync(p).forEach((f) => {
      sum += sizeOf(path.join(p, f));
    });
  } catch (_e) {
    /* unreadable: counted as nothing */
  }
  return sum;
}

const isNum = (v) => typeof v === 'number' && isFinite(v);

/** "812 KB", "23.4 MB", "1.2 GB". */
function bytes(n) {
  if (!isNum(n)) return '?';
  if (n < 1024 * 1024) return Math.max(0, Math.round(n / 1024)) + ' KB';
  if (n < 1024 * 1024 * 1024) return (n / 1048576).toFixed(1) + ' MB';
  return (n / 1073741824).toFixed(1) + ' GB';
}

/**
 * df's answer for one folder: { total, used, free, mount } in bytes, or null. Busybox and
 * coreutils both; a long device name may push the numbers to a line of their own.
 */
function parseDf(text) {
  const lines = String(text || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return null;
  const unit = /(\d+)(K|k)?-blocks/.exec(lines[0]);
  const block = unit ? parseInt(unit[1], 10) * (unit[2] ? 1024 : 1) : 1024;
  const tok = lines.slice(1).join(' ').split(/\s+/);
  const n = tok.length;
  if (n < 6) return null;
  const nums = [tok[n - 5], tok[n - 4], tok[n - 3]];
  if (!nums.every((s) => /^\d+$/.test(s))) return null;
  return {
    total: parseInt(nums[0], 10) * block,
    used: parseInt(nums[1], 10) * block,
    free: parseInt(nums[2], 10) * block,
    mount: tok[n - 1],
    device: tok[0],
  };
}

/**
 * quota's answer for the app's own user: { used, limit } in bytes (limit 0: none set), or null
 * when it says nothing usable. Blocks are 1 KB; a "*" marks one over its soft limit; with a long
 * device name the numbers may come on the next line. `device` (df's) picks the line for the
 * storage of the data folder when there are several.
 */
function parseQuota(text, device) {
  const lines = String(text || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.some((l) => /^Disk quotas for .*:\s*none\s*$/i.test(l))) return { used: null, limit: 0 };
  const rows = [];
  for (let i = 0; i < lines.length; i++) {
    let tok = lines[i].split(/\s+/);
    if (tok[0].charAt(0) !== '/') continue;
    if (tok.length === 1 && i + 1 < lines.length) tok = tok.concat(lines[++i].split(/\s+/));
    const num = (s) => (/^\d+\*?$/.test(s || '') ? parseInt(s, 10) : null);
    const used = num(tok[1]);
    const soft = num(tok[2]);
    const hard = num(tok[3]);
    if (used === null || soft === null || hard === null) continue;
    rows.push({ device: tok[0], used: used * 1024, limit: (hard || soft) * 1024 });
  }
  if (!rows.length) return null;
  const mine = rows.filter((r) => r.device === device)[0] || rows.filter((r) => r.limit > 0)[0] || rows[0];
  return { used: mine.used, limit: mine.limit };
}

/** The head unit's command, its answer as text; stdout counts even with an exit code (quota says 1 when over). */
function runCommand(cmd, args, cb) {
  try {
    childProcess.execFile(
      cmd,
      args,
      {
        timeout: WAIT_MS,
        maxBuffer: 64 * 1024,
        env: { PATH: '/bin:/usr/bin:/sbin:/usr/sbin', LANG: 'C', LC_ALL: 'C' },
      },
      (err, stdout) => cb(err, String(stdout || '')),
    );
  } catch (e) {
    cb(e, '');
  }
}

/**
 * opts: { dataDir, themesDir, log, run(cmd, args, cb) (tests: in place of the head unit's
 * commands), now() }.
 */
class Space {
  constructor(opts) {
    this.opts = opts;
    this.run = opts.run || runCommand;
    this.now = opts.now || Date.now;
    this.disk = null; // parseDf, or null: not known
    this.quota = null; // parseQuota, or null: not known
    this.asked = false; // the commands were asked once
    this.at = 0;
    this.busy = false;
    this.data = 0;
    this.themes = 0;
    this.logged = '';
    this.count();
  }

  /** What the data folder holds, counted again (quick: a few files a theme). */
  count() {
    this.data = sizeOf(this.opts.dataDir);
    this.themes = sizeOf(this.opts.themesDir);
  }

  /**
   * df and quota asked again, in the background; at most every 30 s unless `force`. cb() once
   * both answered (or did not).
   */
  refresh(force, cb) {
    if (this.busy || (!force && this.asked && this.now() - this.at < AGAIN_MS)) return cb && cb();
    this.busy = true;
    this.done = cb || null;
    this.count();
    this.run('df', ['-Pk', this.opts.dataDir], (dfErr, dfOut) => {
      this.disk = parseDf(dfOut);
      if (!this.disk && dfErr && this.opts.log) this.opts.log.info('space: df: ' + (dfErr.code || dfErr.message));
      const device = this.disk && this.disk.device;
      // -w: a long device name on the numbers' line; an older quota may not know it
      this.run('quota', ['-v', '-w'], (wErr, wOut) => {
        const got = parseQuota(wOut, device);
        if (got || !wErr || wErr.code === 'ENOENT') return this._quota(got, wErr);
        return this.run('quota', ['-v'], (qErr, qOut) => this._quota(parseQuota(qOut, device), qErr));
      });
    });
    return undefined;
  }

  _quota(got, err) {
    this.quota = got;
    if (!got && err && this.opts.log) this.opts.log.info('space: quota: ' + (err.code || err.message));
    this.busy = false;
    this.asked = true;
    this.at = this.now();
    const line = this.line();
    if (line !== this.logged && this.opts.log) this.opts.log.info('space: ' + line);
    this.logged = line;
    const cb = this.done;
    this.done = null;
    if (cb) cb();
  }

  /** Bytes My Cluster may still write: the smaller of its quota's rest and the free space; null when neither is known. */
  room() {
    const left = this.quota && this.quota.limit > 0 && isNum(this.quota.used) ? Math.max(0, this.quota.limit - this.quota.used) : null;
    const free = this.disk ? this.disk.free : null;
    if (left === null) return free;
    if (free === null) return left;
    return Math.min(left, free);
  }

  /** The head unit's part, in words. */
  headUnitText() {
    if (this.disk) return bytes(this.disk.free) + ' free of ' + bytes(this.disk.total);
    return this.asked ? 'free space not shown on this head unit' : 'asking…';
  }

  /** My Cluster's part, in words. */
  appText() {
    const q = this.quota;
    if (q && q.limit > 0 && isNum(q.used))
      return bytes(q.used) + ' used of ' + bytes(q.limit) + ' allowed, ' + bytes(Math.max(0, q.limit - q.used)) + ' left';
    if (q && q.limit === 0) return 'no limit set';
    return this.asked ? 'its limit is not shown on this head unit' : 'asking…';
  }

  /** The Status page's line. */
  line() {
    return (
      'Head unit: ' +
      this.headUnitText() +
      '  ·  My Cluster: ' +
      this.appText() +
      '  ·  data folder ' +
      bytes(this.data) +
      ', themes ' +
      bytes(this.themes)
    );
  }

  /** Settings' row, short. */
  short() {
    const q = this.quota;
    const app =
      q && q.limit > 0 && isNum(q.used)
        ? 'My Cluster ' + bytes(Math.max(0, q.limit - q.used)) + ' left of ' + bytes(q.limit)
        : 'My Cluster uses ' + bytes(this.data);
    const hu = this.disk ? 'head unit ' + bytes(this.disk.free) + ' free' : '';
    return [app, hu].filter(Boolean).join(' · ');
  }
}

module.exports = { Space, parseDf, parseQuota, bytes, sizeOf, AGAIN_MS };
