'use strict';
// The fonts, the emblem and the road, crystal and classic scenes are stored
// deflated. As they are, they would take the app past the 20 MB a head unit gives an app.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

module.exports = (file) => zlib.inflateSync(fs.readFileSync(path.resolve(__dirname, file)));
