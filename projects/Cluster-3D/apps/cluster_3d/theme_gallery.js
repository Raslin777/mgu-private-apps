'use strict';

// These are local, pre-rendered images only. An online card must match the
// published theme bytes. Never resolve a filename supplied by a repository.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const index = require('./previews/index.json');
const { DEFAULT_REPO } = require('./repos');

function previewKey(t, online, tester) {
  if (!Object.prototype.hasOwnProperty.call(index, t.id)) return null;
  const asset = index[t.id];
  if (asset.version !== t.version) return null;
  if (!online && t._bundled) return asset.builtin;
  const source = String(online ? t.repo : t._source).toLowerCase();
  if (source !== DEFAULT_REPO.toLowerCase() && !(tester && source.indexOf('local/') === 0)) return null;
  if (online && (asset.sha256 !== t.sha256 || (t.previewSha256 && t.previewSha256 !== asset.previewSha256))) return null;
  if (!online && t._catalogHash && t._catalogHash !== asset.sha256) return null;
  return t.id;
}

// Three reusable thumbnail slots plus a single expanded image. The recorder
// uses image versions to avoid re-uploading on every iDrive refresh.
const slots = [];
function picture(surface, key, slot, x, y, w, h) {
  const large = slot === 3;
  const width = large ? 960 : 456, height = large ? 323 : 153;
  const id = 100 + slot;
  if (slots[slot] !== key) {
    try {
      const raw = fs.readFileSync(path.join(__dirname, 'previews', key + '-' + width + '.wad'));
      const pixels = zlib.inflateSync(raw);
      if (pixels.length !== width * height * 4) return false;
      require('./kit/record').setImage(id, width, height, pixels);
      slots[slot] = key;
    } catch (e) { return false; }
  }
  surface.image(id, x, y, w, h);
  return true;
}

module.exports = { previewKey, picture };
