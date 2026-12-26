'use strict';
// Which keys of the app's keyboard to press for a text: their names, in turn.
const path = require('path');
const { Keyboard } = require(path.join(__dirname, '..', 'apps', 'ghost_race', 'keyboard'));

function keysFor(kind, text) {
  const board = new Keyboard(kind), out = [];
  let capitals = false;
  text.split('').forEach((c) => {
    if (c === ' ') { out.push('space'); return; }
    const key = board.keys.filter(k => k.act === 'type' && k.ch.toLowerCase() === c.toLowerCase())[0];
    if (!key) throw new Error('no key for ' + c);
    if (kind === 'key' && /[a-z]/i.test(c) && (c !== c.toLowerCase()) !== capitals) { capitals = !capitals; out.push('capitals'); }
    out.push(key.name);
  });
  return out;
}
module.exports = { keysFor };
