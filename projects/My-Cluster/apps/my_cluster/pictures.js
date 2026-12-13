'use strict';
/**
 * pictures.js - My Cluster: the pictures of a theme, packed in one file.
 *
 * The themes that come with the app keep their pictures packed, in one file a theme next to the
 * theme's module, so they take no room in the data folder: theme_<id>.wad, made by this app's
 * build (tools/builtin-themes.cjs) from the same compiled theme the theme page would be sent.
 * Since 0.2.6 a theme sent, downloaded or taken from a stick keeps its pictures in the same kind
 * of file in its folder of the data folder (pictures.wad, usb_themes.js): unpacked, its pictures
 * took 4 to 11 MB a theme, and the head unit gives each app only so much room.
 *
 * The file: 8 bytes 'MCPICS1\n', the length of the list (32 bits, little endian), the list
 * (JSON, { "images/<name>.rgba": [offset, packed length, length] }, offsets counted from the end
 * of the list), then each picture's bytes (RGBA8, as the renderer takes them) deflated on its
 * own. A picture is inflated when the engine asks for it, and not kept.
 *
 * Node 8: CommonJS, builtins only.
 */
const fs = require('fs');
const zlib = require('zlib');

const MAGIC = 'MCPICS1\n';
const HEAD = MAGIC.length + 4;

/** Open a theme's picture file. Returns load(name) -> the picture's bytes; it throws when the picture is not there or damaged. */
function open(file) {
  const data = fs.readFileSync(file);
  if (data.length < HEAD || data.toString('latin1', 0, MAGIC.length) !== MAGIC)
    throw new Error('not a picture file: ' + file);
  const listed = data.readUInt32LE(MAGIC.length);
  if (HEAD + listed > data.length) throw new Error('picture file cut short: ' + file);
  const index = JSON.parse(data.toString('utf8', HEAD, HEAD + listed));
  const base = HEAD + listed;
  const load = (name) => {
    const entry = Object.prototype.hasOwnProperty.call(index, name) ? index[name] : null;
    if (!entry) throw new Error('no picture ' + name);
    const from = base + entry[0];
    if (from + entry[1] > data.length) throw new Error('picture ' + name + ' is cut short');
    const pixels = zlib.inflateRawSync(data.slice(from, from + entry[1]));
    if (pixels.length !== entry[2]) throw new Error('picture ' + name + ' is damaged');
    return pixels;
  };
  load.names = Object.keys(index);
  return load;
}

/**
 * The same file from pictures: { name: Buffer }. The build packs the themes that come with the
 * app at level 9 (the default); the head unit packs a theme sent or downloaded at a lower level
 * (usb_themes.js), several times faster for a few percent more room.
 */
function pack(pictures, level) {
  const index = {};
  const parts = [];
  let offset = 0;
  Object.keys(pictures)
    .sort()
    .forEach((name) => {
      const packed = zlib.deflateRawSync(pictures[name], {
        level: level === undefined ? 9 : level,
      });
      index[name] = [offset, packed.length, pictures[name].length];
      parts.push(packed);
      offset += packed.length;
    });
  const list = Buffer.from(JSON.stringify(index), 'utf8');
  const head = Buffer.alloc(HEAD);
  head.write(MAGIC, 0, 'latin1');
  head.writeUInt32LE(list.length, MAGIC.length);
  return Buffer.concat([head, list].concat(parts));
}

module.exports = { open, pack, MAGIC };
