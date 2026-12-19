'use strict';

// The pinned kit records IMAGE as id/version/x/y/w/h. The Store's native
// mgu-render/1 accepts x/y/w/h/radius/id. Keep the original recording intact
// for software playback, reconnects and the kit's unchanged-frame detection.
const lengths = [0, 2, 6, 0, 7, 8, 0, 9, 12, 7, 0, 0, 4, 5, 1, 10, 2, 4, 7];
module.exports = function nativePictures(words, op) {
  const out = new Uint32Array(words);
  for (let i = 0; i < out.length;) {
    const code = out[i];
    let n = lengths[code];
    if (code === op.GRAD) n = 6 + 2 * out[i + 5];
    if (code === op.CARD) n = 7 + 2 * out[i + 6];
    if (code === op.TRIS) n = 2 + 9 * out[i + 1];
    if (code === op.GLYPHS) n = 4 + 8 * out[i + 3];
    if (!n || i + n > out.length) throw Error('Invalid display record at ' + i);
    if (code === op.IMAGE) {
      const id = out[i + 1];
      out.copyWithin(i + 1, i + 3, i + 7);
      out[i + 5] = 0;
      out[i + 6] = id;
    }
    i += n;
  }
  return out;
};
