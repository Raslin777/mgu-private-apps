'use strict';
/**
 * Stores theme previews the way apps/cluster_3d/theme_gallery.js reads them: RGB,
 * each value less its Paeth neighbour (as PNG does), deflated. Without loss.
 *
 *   node tools/pack_preview.js WIDTH HEIGHT OUT.wad < rgba      one picture
 *   node tools/pack_preview.js --all FOLDER                     repacks plain RGBA files in place
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { unpack } = require('../apps/cluster_3d/theme_gallery');

function pack(p, w, h) {
  if (p.length !== w * h * 4) throw new Error('Expected ' + w + ' x ' + h + ' RGBA');
  const o = Buffer.alloc(w * h * 3);
  for (let y = 0, at = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (p[i + 3] !== 255) throw new Error('Previews are opaque');
    for (let k = i; k < i + 3; k++, at++) {
      const a = x ? p[k - 4] : 0, b = y ? p[k - w * 4] : 0, c = x && y ? p[k - w * 4 - 4] : 0;
      const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
      o[at] = p[k] - (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
    }
  }
  const out = zlib.deflateSync(o, { level: 9, strategy: zlib.constants.Z_FILTERED });
  if (!unpack(out, w, h).equals(p)) throw new Error('Round trip failed');
  return out;
}
if (process.argv[2] === '--all') {
  let before = 0, after = 0, n = 0;
  fs.readdirSync(process.argv[3]).filter((f) => /-(456|960)\.wad$/.test(f)).forEach((f) => {
    const file = path.join(process.argv[3], f), w = /-960/.test(f) ? 960 : 456, h = w === 960 ? 323 : 153, raw = fs.readFileSync(file), plain = zlib.inflateSync(raw);
    if (plain.length !== w * h * 4) return;
    const out = pack(plain, w, h);
    before += raw.length; after += out.length; n++;
    fs.writeFileSync(file, out);
  });
  console.log(n + ' previews, ' + before + ' -> ' + after + ' bytes');
} else {
  fs.writeFileSync(process.argv[4], pack(fs.readFileSync(0), Number(process.argv[2]), Number(process.argv[3])));
}
