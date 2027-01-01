'use strict';
// The built package: what is in it, and what must not be.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const root = path.join(__dirname, '..'), app = path.join(root, 'apps', 'live_gps');
const spec = JSON.parse(fs.readFileSync(path.join(app, 'app.json'), 'utf8'));
const file = path.join(root, 'dist', 'live_gps@' + spec.version + '.tgz');

function unpack(buf) {
  const tar = zlib.gunzipSync(buf), files = {};
  for (let at = 0; at + 512 <= tar.length;) {
    const head = tar.slice(at, at + 512), text = (from, len) => head.toString('utf8', from, from + len).replace(/\0.*$/, '');
    const name = text(0, 100), size = parseInt(text(124, 12).trim() || '0', 8), kind = text(156, 1);
    if (!name) break;
    if (kind !== '5') files[(text(345, 155) ? text(345, 155) + '/' : '') + name] = tar.slice(at + 512, at + 512 + size);
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

test('versions and names agree', () => {
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version, spec.version);
  assert.strictEqual(spec.id, 'live_gps');
  assert.ok(!/waze/i.test(spec.title + spec.id), 'the app does not carry Waze\'s name');
  Object.keys(spec.signals).forEach(i => Object.keys(spec.signals[i]).filter(k => k[0] !== '_').forEach(k => assert.ok(/^(r|s|rs)$/.test(spec.signals[i][k]), 'only reads: ' + i + '.' + k)));
  const buttons = spec.screens[0].buttons.map(b => b[0]);
  assert.strictEqual(buttons[buttons.length - 1], 'BTN_SETTINGS');
});

test('the package holds the app as it is here, and nothing that does not belong in it', { skip: !fs.existsSync(file) && 'not built' }, () => {
  const files = unpack(fs.readFileSync(file)), names = Object.keys(files);
  const pack = JSON.parse(files['package/package.json'].toString('utf8'));
  assert.strictEqual(pack.version, spec.version);
  assert.deepStrictEqual(pack.mguHmi, ['ID7']);
  assert.strictEqual(pack.mguInternet, true);
  assert.strictEqual(pack.mguAppStartType, 'autostart');
  assert.ok(files['package/LICENSES/MPL-2.0.txt']);
  fs.readdirSync(app).filter(f => /\.(js|wad)$/.test(f)).forEach((f) => {
    const there = files['package/javascript/' + (f === 'main.js' ? 'app.js' : f)];
    assert.ok(there, f + ' is in the package');
    assert.ok(there.equals(fs.readFileSync(path.join(app, f))), f + ' is the same');
  });
  ['LICENSE', 'NOTICE.md', 'LICENSES/GPL-3.0.txt', 'LICENSES/MIT-app-kit.txt', 'LICENSES/MIT-Raslin777.txt', 'javascript/kit/fonts/OFL-NotoSansSC.txt'].forEach(f => assert.ok(files['package/' + f], f));
  // The notice names every font that is in it.
  const notice = files['package/NOTICE.md'].toString('utf8'), fonts = names.filter(n => /\/kit\/fonts\/.*\.json$/.test(n));
  assert.ok(fonts.length > 3);
  fonts.forEach((n) => {
    const source = JSON.parse(files[n].toString('utf8')).source, font = /^[A-Za-z ]+/.exec(source)[0].trim();
    assert.ok(notice.indexOf('**' + font) >= 0, n + ' comes from ' + source);
  });
  assert.ok(!names.some(n => /oap-sdk|\.log$|waze\.key|uplink\.json|usage\.json|\.cache|\.test\.|stub|locales\//.test(n)), names.filter(n => /oap-sdk|key|cache/.test(n)).join(' '));
  names.filter(n => /\.(js|json|md|txt)$/.test(n)).forEach((n) => {
    const text = files[n].toString('utf8');
    assert.ok(!/ak_[A-Za-z0-9]{12}|C:\\\\?Users|\/c\/Users|OneDrive/.test(text), n + ' has a key or a path of this PC in it');
  });
  assert.ok(fs.statSync(file).size < 4e6, 'size ' + fs.statSync(file).size);
});
