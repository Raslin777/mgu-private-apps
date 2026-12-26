'use strict';
// The app must time a run and drive a rival exactly as the race repo does. So its rules.js and sim.js are the race
// repo's own files, turned into the head unit's kind of module. node tools/sync.cjs [--check]
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const from = path.join(__dirname, '..', '..', 'times', 'tools'), to = path.join(__dirname, '..', 'apps', 'ghost_race');
const FILES = [['run.js', 'rules.js'], ['stock/sim.mjs', 'sim.js']];
function turned(file) {
  const text = fs.readFileSync(path.join(from, file), 'utf8').replace(/\r\n/g, '\n'), names = [];
  if (/^import /m.test(text)) throw new Error(file + ' takes something from another file');
  const body = text.replace(/^export (const|function|class) (\w+)/gm, (_, kind, name) => { names.push(name); return kind + ' ' + name; });
  if (/^export/m.test(body)) throw new Error(file + ' gives something out in a way this does not know');
  return "'use strict';\n// Made by tools/sync.cjs from the race repo's tools/" + file + '. Change it there.\n' + body + 'module.exports = { ' + names.join(', ') + ' };\n';
}
// The stock cars: packed, under the one ending the app kit's builder takes for data.
const STOCK = path.join(from, '..', 'stock.json');
const packed = () => zlib.gzipSync(fs.readFileSync(STOCK), { level: 9 });
if (require.main === module) {
  const check = process.argv.includes('--check');
  FILES.forEach(([a, b]) => {
    const file = path.join(to, b), text = turned(a);
    if (!check) fs.writeFileSync(file, text);
    else if (fs.readFileSync(file, 'utf8') !== text) { console.error(b + ' is not up to date: node tools/sync.cjs'); process.exitCode = 1; }
  });
  const list = path.join(to, 'stock.wad');
  if (!check) fs.writeFileSync(list, packed());
  else if (!zlib.gunzipSync(fs.readFileSync(list)).equals(fs.readFileSync(STOCK))) { console.error('stock.wad is not up to date: node tools/sync.cjs'); process.exitCode = 1; }
}
module.exports = { FILES, turned, to, STOCK, here: fs.existsSync(STOCK) };
