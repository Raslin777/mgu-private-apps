'use strict';
// A number for this head unit, made from its serial number. It is the same after the app was removed and installed again,
// so the leaderboard's service can give the driver the name back. The serial number itself is not kept, shown, logged or
// sent; only the scrambled number goes out. It is read over the kit's link that can do nothing but read.
const crypto = require('crypto');

const HEAD_UNIT = 0x63, SERIAL = 0xF18C, WAIT_MS = 4000, MOST_MS = 9000;
const QUIET = { info() {}, warn() {}, error() {}, debug() {} };          // the link would log what other units say

// The serial number in the answer, or null. One that is empty or a filler does not count: two cars must never share one.
function serialIn(uds) {
  if (!uds || uds[0] !== 0x62 || uds[1] !== 0xF1 || uds[2] !== 0x8C) return null;
  const blank = b => b === 0 || b === 0xFF || b === 0x20, d = Array.from(uds).slice(3);
  while (d.length && blank(d[0])) d.shift();
  while (d.length && blank(d[d.length - 1])) d.pop();
  if (d.length < 3 || new Set(d).size < 3) return null;
  return '01234567890123456789'.indexOf(String.fromCharCode.apply(null, d)) >= 0 ? null : d;
}
const scrambled = d => crypto.createHash('sha256').update('ghost-race head unit ' + Buffer.from(d).toString('hex')).digest('hex');

// make: gives a link (the kit's ReadOnlyDiag). Returns a function that asks and promises the number, or '' without one.
function headUnitNumber(make, log) {
  let link = null;
  const ask = async () => {
    if (!link) { link = make(QUIET); await link.init(); }
    if (!link.ready) { link = null; return ['no link to ask over', '']; }
    link.wake(HEAD_UNIT);
    const uds = await link.read(HEAD_UNIT, SERIAL, WAIT_MS), d = serialIn(uds);
    return d ? ['found', scrambled(d)] : [!uds ? 'no answer' : uds[0] === 0x7F ? 'refused, ' + Number(uds[2]).toString(16) : 'not one to tell cars apart by', ''];
  };
  return () => {
    let timer = null;
    const late = new Promise((done) => { timer = setTimeout(() => done(['no answer in time', '']), MOST_MS); if (timer.unref) timer.unref(); });
    return Promise.race([ask().catch(() => ['the question failed', '']), late]).then((r) => { clearTimeout(timer); log.info('ghost-race serial number of the head unit: ' + r[0]); return r[1]; });
  };
}
module.exports = { headUnitNumber, serialIn, scrambled, HEAD_UNIT, SERIAL };
