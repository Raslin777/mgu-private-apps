'use strict';
const fs = require('fs');
const { Canvas } = require(require('path').join(process.argv[2], 'canvas'));
const cv = new Canvas(140,140);
cv.clear([0,0,0,0]);
for (const r of [24, 46, 68]) {
    cv.arc(70, 106, r, r+10, -52, 52, r === 68 ? '#55c4ff' : '#ffffff', {round: true});
}
cv.circle(70,106,9,'#58e9bb');
fs.writeFileSync(process.argv[3],cv.png());
