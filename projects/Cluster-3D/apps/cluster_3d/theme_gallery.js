'use strict';

// These are local, pre-rendered images only. An online card must match the
// published theme bytes. Never resolve a filename supplied by a repository.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const index = require('./previews/index.json');
const { DEFAULT_REPO } = require('./repos');
const packs = require('./theme_packs');

// A picture theme brings its previews. They are looked up by their SHA-256.
function packKey(t, tester) {
  const files = ['preview_456', 'preview_960'].map((name) => t.assets.find((a) => a.name === name));
  if (!files.every(Boolean)) return null;
  if (tester) return 'pack-' + t.id;
  if (!t._files || !files.every((a) => packs.has(t._files, a))) return null;
  return 'pack:' + files.map((a) => packs.place(t._files, a)).join('|');
}

function previewKey(t, online, tester) {
  if (Array.isArray(t.assets)) return packKey(t, tester);
  if (!Object.prototype.hasOwnProperty.call(index, t.id)) return null;
  const asset = index[t.id];
  if (!online && t._bundled) return asset.version === t.version ? asset.builtin : null;
  const source = String(online ? t.repo : t._source).toLowerCase();
  if (source !== DEFAULT_REPO.toLowerCase() && !(tester && source.indexOf('local/') === 0)) return null;
  // The previous official Alpine download has the same scene settings.
  // Its geometry is supplied by this app, including the updated trunk.
  if (!online && t.id === 'alpine-gt-3d' && t.version === '2.4.0' && asset.version === '2.4.1' &&
      t._catalogHash === '7460600320c8ac49d075ac4e73b6745f6289867d2e2d8c1f42cdcf5fea8ef554') return t.id;
  if (asset.version !== t.version) return null;
  if (online && (asset.sha256 !== t.sha256 || (t.previewSha256 && t.previewSha256 !== asset.previewSha256))) return null;
  if (!online && t._catalogHash && t._catalogHash !== asset.sha256) return null;
  return t.id;
}

// A preview as RGBA. Stored as RGB, each value less its Paeth neighbour
// (tools/pack_preview.js), which is a fifth smaller than plain pixels.
function unpack(raw, w, h) {
  const d = zlib.inflateSync(raw);
  if (d.length !== w * h * 3) throw new Error('not a preview');
  const p = Buffer.alloc(w * h * 4, 255), row = w * 4;
  for (let y = 0, at = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) for (let k = i; k < i + 3; k++, at++) {
    const a = x ? p[k - 4] : 0, b = y ? p[k - row] : 0, c = x && y ? p[k - row - 4] : 0;
    const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
    p[k] = d[at] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
  }
  return p;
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
      const raw = fs.readFileSync(key.indexOf('pack:') === 0 ? key.slice(5).split('|')[large ? 1 : 0]
        : path.join(__dirname, 'previews', key + '-' + width + '.wad'));
      const pixels = unpack(raw, width, height);
      require('./kit/record').setImage(id, width, height, pixels);
      slots[slot] = key;
    } catch (e) { return false; }
  }
  surface.image(id, x, y, w, h);
  return true;
}

module.exports = { previewKey, picture, unpack };
